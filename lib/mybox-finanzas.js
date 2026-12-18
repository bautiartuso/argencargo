// Cuenta financiera de MyBox para el panel único de Finanzas de Argencargo (14/12/2026).
// Es la MISMA cuenta que hace el Resumen financiero de MyBox (su app/admin/sections/Finanzas.js),
// copiada tal cual como función pura para que los números coincidan con los que ya se ven allá.
// Si se cambia una regla allá, hay que cambiarla acá. Recibe las filas crudas de MyBox
// (finance_entries, packages, cargas, operations, clients) y el período pedido.

const MESES3 = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const ORIGEN_LABEL = { usa: "USA", china: "China", espana: "España" };
const TIPO_LABEL = { aereo: "Aéreo", maritimo: "Marítimo" };
const CATEGORIAS_MANUALES = [
  { value: "embalaje", label: "Cintas y embalajes" },
  { value: "comisiones", label: "Comisiones financieras" },
  { value: "equipamiento", label: "Equipamiento" },
  { value: "logistica", label: "Logística y combustible" },
  { value: "marketing", label: "Marketing" },
  { value: "oficina", label: "Oficina" },
  { value: "salarios", label: "Salarios" },
  { value: "software", label: "Software" },
  { value: "otros", label: "Otros" },
];
const CATEGORIAS_AUTO = [
  { value: "flete_internacional", label: "Flete internacional" },
  { value: "envio_domicilio", label: "Envío a domicilio" },
  { value: "despacho", label: "Despacho (Via Cargo/Andreani)" },
  { value: "diferencia_cambio", label: "Diferencia de cambio" },
];
export const CATEGORIA_LABEL = Object.fromEntries([...CATEGORIAS_MANUALES, ...CATEGORIAS_AUTO].map((c) => [c.value, c.label]));
export { ORIGEN_LABEL as MB_ORIGEN_LABEL };
// Gastos que salen de operar (no son fijos). El flete internacional ya está en el costo de cada bulto.
const CAT_AUTO = new Set(CATEGORIAS_AUTO.map((c) => c.value));
const CAT_OPERATIVOS_RES = new Set(["envio_domicilio", "despacho", "diferencia_cambio"]);

// rango / rangoAnt: { desde: "AAAA-MM-DD" | null, hasta: "AAAA-MM-DD" | null }. Sin desde = todo el historial.
export function calcularMyBox({ entries = [], packages = [], cargas = [], operations = [], clients = [] }, rango, rangoAnt) {
  const en = (r) => (fecha) => {
    if (!r || !r.desde) return true;
    const f = fecha ? String(fecha).slice(0, 10) : null;
    return !!f && f >= r.desde && f <= r.hasta;
  };
  const enPeriodo = en(rango);
  const enAnterior = rangoAnt ? en(rangoAnt) : () => false;

  const cargaById = Object.fromEntries(cargas.map((c) => [c.id, c]));
  const opById = Object.fromEntries(operations.map((o) => [o.id, o]));
  const clientById = Object.fromEntries(clients.map((c) => [c.id, c]));
  const nomCli = (cid) => {
    const c = clientById[cid];
    return c ? `${c.first_name} ${c.last_name || ""}`.trim() : "—";
  };

  // ===== Entró · Salió (asientos, sin movimientos entre cajas) =====
  let ingresos = 0, egresos = 0, ingresosAnt = 0, egresosAnt = 0;
  let envioDomicilioPagado = 0;
  const catAct = {}, catAnt = {};
  for (const e of entries) {
    if (e.is_transfer) continue;
    const monto = Number(e.amount || 0);
    const cat = e.category || "otros";
    if (enPeriodo(e.date)) {
      if (e.type === "ingreso") ingresos += monto;
      else {
        egresos += monto;
        catAct[cat] = (catAct[cat] || 0) + monto;
        if (cat === "envio_domicilio") envioDomicilioPagado += monto;
      }
    }
    if (enAnterior(e.date)) {
      if (e.type === "ingreso") ingresosAnt += monto;
      else {
        egresosAnt += monto;
        catAnt[cat] = (catAnt[cat] || 0) + monto;
      }
    }
  }
  const ganancia = ingresos - egresos;
  const baseMargen = ingresos > 0 ? ingresos : egresos;
  const margen = baseMargen > 0 ? (ganancia / baseMargen) * 100 : 0;
  const entregas = operations.filter((o) => o.delivered_at && enPeriodo(o.delivered_at)).length;

  // ===== Cash disponible (SIN filtro) =====
  // Misma regla que Argencargo (14/12/2026): lo cobrado menos lo gastado desde el día uno. No se
  // mira la CC de la financiera: los movimientos entre cajas (retiros, dolarizaciones, pases a la
  // CC de Argencargo) no son plata que entra ni que sale.
  let cash = 0;
  // Pesos y dólares físicos por caja: solo para el tope de "Dolarizar pesos"
  const cajas = {
    efectivo_ars: { ars: 0, usd: 0 },
    efectivo_usd: { usd: 0 },
    crypto: { usd: 0 },
  };
  for (const e of entries) {
    const signo = e.type === "ingreso" ? 1 : -1;
    if (!e.is_transfer) cash += signo * Number(e.amount || 0);
    const caja = cajas[e.wallet];
    if (caja) {
      caja.usd += signo * Number(e.amount || 0);
      if (caja.ars !== undefined && e.monto_ars != null) caja.ars += signo * Number(e.monto_ars);
    }
  }

  // ===== A cobrar (SIN filtro) =====
  const ingresoPorOp = {};
  for (const p of packages) ingresoPorOp[p.operation_id] = (ingresoPorOp[p.operation_id] || 0) + Number(p.ingreso_usd || 0);
  const pagadoPorOp = {};
  for (const e of entries) {
    if (e.type === "ingreso" && e.operation_id) pagadoPorOp[e.operation_id] = (pagadoPorOp[e.operation_id] || 0) + Number(e.amount || 0);
  }
  let pendiente = 0, pendienteEntregadas = 0, nEntregadasDeben = 0, nEnProceso = 0;
  const pendientePorCliente = {};
  for (const o of operations) {
    if (o.paid_at) continue;
    const saldoOp =
      (ingresoPorOp[o.id] || 0) + Number(o.delivery_cost_usd || 0) + Number(o.extra_charge_usd || 0) + Number(o.debt_applied_usd || 0) -
      (pagadoPorOp[o.id] || 0) - Number(o.credit_applied_usd || 0) - Number(o.debt_registered_usd || 0) - Number(o.discount_applied_usd || 0);
    if (saldoOp > 0.005) {
      pendiente += saldoOp;
      if (o.delivered_at) { pendienteEntregadas += saldoOp; nEntregadasDeben++; } else nEnProceso++;
      pendientePorCliente[o.client_id] = (pendientePorCliente[o.client_id] || 0) + saldoOp;
    }
  }
  const deudores = Object.entries(pendientePorCliente).map(([cid, s]) => [nomCli(cid), s]).sort((a, b) => b[1] - a[1]);

  // ===== Ganancia de cada bulto: sobre lo NETO de su operación =====
  // Lo que la operación factura por sus bultos es el precio de los bultos + recargos − descuento, y a eso se le
  // resta la comisión de la financiera de sus cobros. `fact` es ese neto completo (devengado, cobrado o no);
  // `cobrado` es la parte que ya entró según cuánto de la operación se pagó.
  const comisionPorOp = {};
  for (const e of entries) {
    if (e.type === "gasto" && e.operation_id && e.category === "comisiones") comisionPorOp[e.operation_id] = (comisionPorOp[e.operation_id] || 0) + Number(e.amount || 0);
  }
  const aCobrarPorOp = {}, cobradoPorOp = {}, netoBultosPorOp = {};
  for (const o of operations) {
    aCobrarPorOp[o.id] = (ingresoPorOp[o.id] || 0) + Number(o.delivery_cost_usd || 0) + Number(o.extra_charge_usd || 0) - Number(o.discount_applied_usd || 0);
    cobradoPorOp[o.id] = (pagadoPorOp[o.id] || 0) + Number(o.credit_applied_usd || 0);
    netoBultosPorOp[o.id] = (ingresoPorOp[o.id] || 0) + Number(o.extra_charge_usd || 0) - Number(o.discount_applied_usd || 0) - (comisionPorOp[o.id] || 0);
  }
  const ratioCobro = (opId) => {
    const total = aCobrarPorOp[opId] || 0;
    if (total <= 0.005) return 0;
    return Math.min(1, (cobradoPorOp[opId] || 0) / total);
  };
  const bultos = [];
  for (const p of packages) {
    const cg = cargaById[p.carga_id];
    if (!cg) continue;
    const ingOp = ingresoPorOp[p.operation_id] || 0;
    const fact = ingOp > 0.005 ? (netoBultosPorOp[p.operation_id] || 0) * (Number(p.ingreso_usd || 0) / ingOp) : 0;
    const cobrado = fact * ratioCobro(p.operation_id);
    // El flete local de recepción está absorbido en cost_flete (cargas nuevas); cost_local solo trae datos de cargas viejas
    const costo = Number(p.cost_flete_usd || 0) + Number(p.cost_local_usd || 0);
    bultos.push({
      p, cg, tipo: cg.tipo === "aereo" ? "aereo" : "maritimo", origen: cg.origin, fecha: String(cg.fecha || "").slice(0, 10),
      kg: Number(p.peso_prorrateado || 0), cbm: Number(p.cbm || 0), fact, cobrado, costo, gan: cobrado - costo,
      clientId: opById[p.operation_id]?.client_id,
    });
  }
  const bultosPeriodo = bultos.filter((b) => enPeriodo(b.fecha));

  const agrupar = (lista, clave, base) => {
    const out = {};
    for (const b of lista) {
      const k = clave(b);
      if (k == null) continue;
      if (!out[k]) out[k] = { ...base(b), n: 0, kg: 0, cbm: 0, fact: 0, cobrado: 0, costo: 0, gan: 0, cargas: new Set(), clientes: new Set() };
      const g = out[k];
      g.n++; g.kg += b.kg; g.cbm += b.cbm; g.fact += b.fact; g.cobrado += b.cobrado; g.costo += b.costo; g.gan += b.gan;
      g.cargas.add(b.cg.id);
      if (b.clientId) g.clientes.add(b.clientId);
    }
    return out;
  };
  const porServicio = Object.values(agrupar(bultosPeriodo, (b) => `${b.tipo}|${b.origen}`, (b) => ({ tipo: b.tipo, origen: b.origen, label: `${TIPO_LABEL[b.tipo]} ${ORIGEN_LABEL[b.origen] || b.origen || ""}`.trim() })))
    .sort((a, b) => b.gan - a.gan);
  const porCarga = agrupar(bultosPeriodo, (b) => b.cg.id, (b) => ({ cg: b.cg, tipo: b.tipo, origen: b.origen, fecha: b.fecha }));

  // Flete local: lo que se cobra por envíos a domicilio contra lo que cuesta hacerlos
  let fleteLocalCobrado = 0, nEnvios = 0;
  for (const o of operations) {
    if (Number(o.delivery_cost_usd || 0) > 0 && enPeriodo(o.delivery_confirmed_at)) {
      fleteLocalCobrado += Number(o.delivery_cost_usd);
      nEnvios++;
    }
  }

  // Mejores clientes: ganancia de sus bultos menos los gastos cargados a sus operaciones
  const ganCli = {}, opsCli = {};
  for (const b of bultosPeriodo) {
    if (!b.clientId) continue;
    ganCli[b.clientId] = (ganCli[b.clientId] || 0) + b.gan;
    (opsCli[b.clientId] = opsCli[b.clientId] || new Set()).add(b.p.operation_id);
  }
  for (const e of entries) {
    // Las comisiones de la financiera ya están descontadas en la ganancia de los bultos
    if (e.type === "gasto" && e.operation_id && e.category !== "comisiones" && enPeriodo(e.date)) {
      const op = opById[e.operation_id];
      if (op) ganCli[op.client_id] = (ganCli[op.client_id] || 0) - Number(e.amount || 0);
    }
  }
  const cobradoPorCliente = {};
  for (const o of operations) cobradoPorCliente[o.client_id] = (cobradoPorCliente[o.client_id] || 0) + (cobradoPorOp[o.id] || 0);
  const topClientes = Object.entries(ganCli)
    .filter(([cid]) => (cobradoPorCliente[cid] || 0) > 0.005)
    .map(([cid, gan]) => ({ nombre: nomCli(cid), gan, ops: opsCli[cid]?.size || 0 }))
    .sort((a, b) => b.gan - a.gan)
    .slice(0, 8);

  // ===== Por mes: últimos 12 =====
  const hoy = new Date();
  const meses = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    meses.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, label: `${MESES3[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, actual: i === 0 });
  }
  const mesIdx = Object.fromEntries(meses.map((m, i) => [m.key, i]));
  const caja = meses.map((m) => ({ ...m, a: 0, b: 0, fij: 0 }));
  const res = meses.map((m) => ({ ...m, a: 0, b: 0, fij: 0, cargas: {}, fijos: [], otrosIng: [], operativos: 0, envios: 0 }));
  for (const e of entries) {
    if (e.is_transfer) continue;
    const i = mesIdx[String(e.date || "").slice(0, 7)];
    if (i == null) continue;
    const monto = Number(e.amount || 0);
    if (e.type === "ingreso") {
      caja[i].a += monto;
      // Los cobros de operaciones ya están en lo cobrado de cada bulto; acá entran los ingresos sueltos
      // El pago a cuenta tampoco: es plata que paga cargas, y esas ya suman por lo que facturan
      if (!e.operation_id && e.category !== "pago_cuenta") { res[i].a += monto; res[i].otrosIng.push(e); }
    } else {
      caja[i].b += monto;
      const cat = e.category || "otros";
      // La comisión de la financiera de una operación con bultos ya va restada en lo que facturaron sus bultos
      if (cat === "comisiones" && e.operation_id && (ingresoPorOp[e.operation_id] || 0) > 0.005) continue;
      if (CAT_OPERATIVOS_RES.has(cat)) { res[i].b += monto; res[i].operativos += monto; }
      else if (!CAT_AUTO.has(cat)) { res[i].fij += monto; res[i].fijos.push(e); }
    }
  }
  // Devengado: cada carga suma en su mes lo que FACTURÓ (neto de descuentos y comisiones), esté cobrado o no;
  // si sumara solo lo cobrado, el mes en curso daría pérdida mientras las cargas no se terminan de cobrar.
  for (const b of bultos) {
    const i = mesIdx[b.fecha.slice(0, 7)];
    if (i == null) continue;
    res[i].a += b.fact;
    res[i].b += b.costo;
    const c = (res[i].cargas[b.cg.id] = res[i].cargas[b.cg.id] || { cg: b.cg, tipo: b.tipo, n: 0, kg: 0, cbm: 0, cobrado: 0, costo: 0 });
    c.n++; c.kg += b.kg; c.cbm += b.cbm; c.cobrado += b.fact; c.costo += b.costo;
  }
  for (const o of operations) {
    if (!(Number(o.delivery_cost_usd || 0) > 0)) continue;
    const i = mesIdx[String(o.delivery_confirmed_at || "").slice(0, 7)];
    if (i == null) continue;
    res[i].a += Number(o.delivery_cost_usd);
    res[i].envios += Number(o.delivery_cost_usd);
  }
  caja.forEach((m) => { m.neto = m.a - m.b; });
  res.forEach((m) => { m.neto = m.a - m.b - m.fij; m.nCargas = Object.keys(m.cargas).length; });

  // ===== Comparativa de gastos por categoría: este período, el anterior y los últimos 6 meses =====
  const finRef = rango.hasta ? new Date(`${rango.hasta}T12:00:00`) : hoy;
  const seis = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(finRef.getFullYear(), finRef.getMonth() - i, 1);
    seis.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, label: MESES3[d.getMonth()] });
  }
  const seisIdx = Object.fromEntries(seis.map((m, i) => [m.key, i]));
  const catSeis = {};
  for (const e of entries) {
    if (e.is_transfer || e.type === "ingreso") continue;
    const i = seisIdx[String(e.date || "").slice(0, 7)];
    if (i == null) continue;
    const cat = e.category || "otros";
    (catSeis[cat] = catSeis[cat] || [0, 0, 0, 0, 0, 0])[i] += Number(e.amount || 0);
  }
  const todasCat = new Set([...Object.keys(catAct), ...Object.keys(catAnt), ...Object.keys(catSeis)]);
  const filaCat = (c) => ({ cat: c, label: CATEGORIA_LABEL[c] || c, act: catAct[c] || 0, ant: catAnt[c] || 0, seis: catSeis[c] || [0, 0, 0, 0, 0, 0] });
  const categorias = [...todasCat].map(filaCat).filter((x) => x.act > 0.005 || x.ant > 0.005 || x.seis.some((v) => v > 0.005));
  const catOperativos = categorias.filter((x) => CAT_AUTO.has(x.cat)).sort((a, b) => b.act - a.act || b.ant - a.ant);
  const catFijos = categorias.filter((x) => !CAT_AUTO.has(x.cat)).sort((a, b) => b.act - a.act || b.ant - a.ant);

  // ── Agregado para el panel único: cada operación que debe, con su fecha, para ver la antigüedad ──
  const pendOps = [];
  for (const o of operations) {
    if (o.paid_at) continue;
    const saldoOp =
      (ingresoPorOp[o.id] || 0) + Number(o.delivery_cost_usd || 0) + Number(o.extra_charge_usd || 0) + Number(o.debt_applied_usd || 0) -
      (pagadoPorOp[o.id] || 0) - Number(o.credit_applied_usd || 0) - Number(o.debt_registered_usd || 0) - Number(o.discount_applied_usd || 0);
    if (saldoOp > 0.005) pendOps.push({ id: o.id, code: o.operation_code || "", clientId: o.client_id, nombre: nomCli(o.client_id), saldo: saldoOp, fecha: String(o.delivered_at || o.created_at || "").slice(0, 10), entregada: !!o.delivered_at });
  }

  // Lo que entró en el período por concepto, para compararlo con lo que salió por ese mismo concepto
  // (panel único de Argencargo). Un cobro de una operación se reparte entre el envío a domicilio y el
  // flete según lo que pesa cada uno en lo que esa operación tenía para cobrar. La suma es `ingresos`.
  const ingAct = { flete: 0, local: 0, otros_ing: 0 };
  for (const e of entries) {
    if (e.is_transfer || e.type !== "ingreso" || !enPeriodo(e.date)) continue;
    const monto = Number(e.amount || 0);
    const total = e.operation_id ? aCobrarPorOp[e.operation_id] || 0 : 0;
    if (total > 0.005) {
      const local = monto * Math.min(1, Math.max(0, Number(opById[e.operation_id]?.delivery_cost_usd || 0)) / total);
      ingAct.local += local; ingAct.flete += monto - local;
    } else ingAct.otros_ing += monto;
  }

  return {
    ingAct,
    ingresos, egresos, ganancia, margen, ingresosAnt, egresosAnt, entregas,
    cash,
    pendiente, pendienteEntregadas, nEntregadasDeben, nEnProceso, deudores, pendOps,
    bultos, bultosPeriodo, porServicio, porCarga: Object.values(porCarga),
    fleteLocalCobrado, fleteLocalPagado: envioDomicilioPagado, nEnvios,
    topClientes, caja, res, seis, catOperativos, catFijos, catAct,
    nomCli,
  };
}
