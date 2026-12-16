// Objetivos del vendedor: de dónde sale su comisión, mes por mes (08/12/2026).
//
// Regla que pidió Bautista: una operación recién cuenta cuando está CERRADA y COBRADA DEL TODO. Antes
// de eso no aparece en ningún lado (ni como "en camino").
//  - Mes en el que entra: el del día en que se cumplieron las dos cosas (el cierre, o el último cobro
//    si se terminó de cobrar después). Así un mes ya pasado no cambia cuando alguien paga tarde.
//  - Cerradas a cuenta corriente: lo que quedó sin cobrar pasa a la cuenta del cliente. Lo que el
//    cliente debe HOY se le asigna a sus operaciones más nuevas; las que quedan cubiertas cuentan (con
//    fecha del pago que las terminó de cubrir) y las otras esperan.
//  - Ganancia de cada operación: la misma cuenta que Finanzas (cobrado, con la deuda vieja repartida
//    por lib/reparto-deudas, menos los costos de la op), menos la comisión de la financiera del cobro.
//  - Varios vendedores (16/12/2026): cada operación es del vendedor de su cliente (clients.vendedor_id;
//    si el cliente no tiene, el de su ficha del CRM; si tampoco, del dueño, que es un vendedor más).
//    Cada uno cobra sobre el limpio de SUS operaciones (deVendedor): su ganancia menos la parte de
//    los gastos del mes de la empresa que le toca, repartidos en proporción a la ganancia que trajo
//    cada vendedor. Las comisiones ya pagadas no entran en esos gastos (si no, se pisaría la cola).
//  - Lo que viene de MyBox (operations.mybox_op_id) no le cuenta a ningún vendedor.
//  - Limpio del mes (cuenta de toda la empresa): esa ganancia menos los gastos cargados a mano en el libro diario.
//  - Las cuentas propias del dueño no cuentan (crm_ajustes.comision_cuentas_propias).
//  - Los escalones de la comisión tampoco están en el código: crm_ajustes.comision_escalones.
//
// Solo corre en el servidor, con la clave de servicio: el vendedor no lee estas tablas; recibe el
// resultado ya armado por /api/crm/objetivos.
import { repartirDeudas, cobradoPropio } from "./reparto-deudas";
import { comisionDe, escalonesValidos } from "./comision";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const TOL = 2; // diferencias de redondeo (USD) que no cuentan como deuda
const n = (v) => Number(v || 0);
const r2 = (v) => Math.round(n(v) * 100) / 100;

const sbh = () => { const k = process.env.SUPABASE_SERVICE_ROLE; return { apikey: k, Authorization: `Bearer ${k}` }; };
// Supabase corta en 1000 filas: se lee de a tandas hasta que no haya más.
async function todo(tabla, query) {
  const out = [];
  for (let desde = 0; desde < 50000; desde += 1000) {
    const r = await fetch(`${SB_URL}/rest/v1/${tabla}?${query}`, { headers: { ...sbh(), Range: `${desde}-${desde + 999}` }, cache: "no-store" });
    if (!r.ok) throw new Error(`${tabla}: ${r.status}`);
    const j = await r.json();
    if (!Array.isArray(j)) break;
    out.push(...j);
    if (j.length < 1000) break;
  }
  return out;
}

// Día en hora de Argentina. Una fecha sola ("2026-11-23") se devuelve tal cual.
export const diaAR = (v) => {
  if (!v) return "";
  const s = String(v);
  if (s.length <= 10) return s;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s.slice(0, 10) : new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 10);
};
const usdEntrada = (e) => (e.currency === "ARS" && n(e.exchange_rate) > 0 ? n(e.amount) / n(e.exchange_rate) : n(e.amount));

const COLS_OP = "id,mybox_op_id,operation_code,client_id,status,closed_at,created_at,channel,service_type,description,is_collected,collected_amount,collection_currency,collection_exchange_rate,collection_date,collection_method,collection_fee_pct,budget_total,discount_applied_usd,total_anticipos,credit_applied_usd,debt_applied_usd,extra_charge_usd,lost_in_customs_at,lost_in_customs_reason,cost_flete,cost_impuestos_reales,cost_gasto_documental,cost_seguro,cost_flete_local,cost_otros,budget_taxes,budget_flete,delivered_at,delivery_completed_at,clients(first_name,last_name,client_code,account_balance_usd)";

export async function leerBase() {
  const [ops, cobros, proveedores, gestiones, libroTodo, cuenta, ajustes, notas, cliVend, fichaVend, perfiles, pagadas] = await Promise.all([
    todo("operations", `select=${COLS_OP}&status=neq.cancelada&order=created_at.asc`),
    todo("operation_client_payments", "select=operation_id,amount_usd,amount_ars,currency,exchange_rate,commission_pct,payment_date&order=payment_date.asc"),
    todo("operation_supplier_payments", "select=operation_id,amount_usd,type,is_paid&is_paid=eq.true"),
    todo("payment_management", "select=operation_id,client_amount_usd,client_paid_amount_usd,client_paid,giro_amount_usd,cost_comision_giro,giro_status"),
    todo("finance_entries", "select=id,type,date,amount,currency,exchange_rate,auto_generated&type=eq.gasto&auto_generated=eq.false&order=date.asc"),
    todo("client_account_movements", "select=client_id,type,amount_usd,movement_date,created_at,description&type=in.(payment,adjustment)&amount_usd=gt.0&order=created_at.asc"),
    todo("crm_ajustes", "select=clave,valor&clave=in.(comision_escalones,comision_cuentas_propias)"),
    todo("comision_ops", "select=operation_id,nota"),
    todo("clients", "select=id,vendedor_id&vendedor_id=not.is.null"),
    todo("crm_contacts", "select=client_id,vendedor_id&vendedor_id=not.is.null&client_id=not.is.null"),
    todo("profiles", "select=id,role,nombre,email,is_vendedor,vendedor_desde&role=in.(admin,empleado)&order=created_at.asc"),
    todo("vendedor_liquidaciones", "select=finance_entry_id&finance_entry_id=not.is.null"),
  ]);
  const esComision = new Set(pagadas.map((x) => x.finance_entry_id));
  const libro = libroTodo.filter((e) => !esComision.has(e.id));
  // De quién es cada cliente: manda lo cargado en el cliente; si no tiene, lo de su ficha del CRM.
  const vendedorDe = {};
  fichaVend.forEach((c) => { vendedorDe[c.client_id] = c.vendedor_id; });
  cliVend.forEach((c) => { vendedorDe[c.id] = c.vendedor_id; });
  const vendedores = perfiles.filter((p) => p.role === "admin" || p.is_vendedor).map((p) => ({ id: p.id, nombre: p.nombre || String(p.email || "").split("@")[0], email: p.email || "", duenio: p.role === "admin", desde: p.vendedor_desde ? String(p.vendedor_desde).slice(0, 7) : null }));
  const duenio = vendedores.find((v) => v.duenio)?.id || null;
  const aj = Object.fromEntries(ajustes.map((a) => [a.clave, a.valor]));
  return { ops, cobros, proveedores, gestiones, libro, cuenta, notas, vendedorDe, vendedores, duenio, escalones: escalonesValidos(aj.comision_escalones), propias: Array.isArray(aj.comision_cuentas_propias) ? aj.comision_cuentas_propias : [] };
}

// Ganancia de una operación. Misma cuenta que Finanzas → Resultado (FinanceDashboard.calcGan en
// app/admin/page.js) más la comisión de la financiera (analizarOp del mismo archivo). Si se cambia
// una, cambiar la otra.
function gananciaDe(o, ctx, cubiertoCC) {
  const pagos = ctx.cobrosDe[o.id] || [];
  let cobro = 0, comision = 0;
  if (!o.lost_in_customs_at) {
    const cash = cobradoPropio(o, ctx.cobrosDe);
    const bt = n(o.budget_total);
    const cashOp = n(o.extra_charge_usd) > 0.01 ? cash : (bt > 0 ? Math.min(cash, bt) : cash);
    cobro = cashOp + n(o.credit_applied_usd) + n(ctx.reparto.recibe[o.id]) + n(cubiertoCC);
    const comPagos = pagos.reduce((s, x) => {
      const pct = n(x.commission_pct);
      if (pct <= 0) return s;
      const tc = n(x.exchange_rate);
      return s + (x.currency === "ARS" && tc > 0 ? (n(x.amount_ars) * pct / 100) / tc : n(x.amount_usd) * pct / 100);
    }, 0);
    comision = comPagos > 0 ? comPagos : (o.collection_method === "transferencia" ? cashOp * n(o.collection_fee_pct) / 100 : 0);
  }
  const esGI = o.service_type === "gestion_integral";
  const proveedor = esGI ? (ctx.proveedoresDe[o.id] || []).reduce((s, p) => s + (p.type === "refund" ? -1 : 1) * n(p.amount_usd), 0) : 0;
  const gest = ctx.gestionesDe[o.id] || [];
  const gestIng = gest.reduce((s, p) => s + (p.client_paid ? n(p.client_paid_amount_usd ?? p.client_amount_usd) : 0), 0);
  const gestCosto = gest.reduce((s, p) => s + (p.giro_status === "confirmado" ? n(p.giro_amount_usd) + n(p.cost_comision_giro) : 0), 0);
  const cobrado = cobro + gestIng;
  const costo = n(o.cost_flete) + proveedor + n(o.cost_impuestos_reales) + n(o.cost_gasto_documental) + n(o.cost_seguro) + n(o.cost_flete_local) + n(o.cost_otros) + gestCosto + comision;
  // partes: el costo abierto por concepto, para explicar una operación que dio pérdida.
  const partes = [["Flete", n(o.cost_flete)], ["Impuestos", n(o.cost_impuestos_reales)], ["Proveedor", proveedor], ["Gasto documental", n(o.cost_gasto_documental)], ["Seguro", n(o.cost_seguro)], ["Flete local", n(o.cost_flete_local)], ["Otros", n(o.cost_otros)], ["Giro al exterior", gestCosto], ["Financiera", comision]]
    .filter((x) => Math.abs(x[1]) >= 0.5).map(([l, v]) => ({ l, v: r2(v) }));
  return { cobrado: r2(cobrado), costo: r2(costo), ganancia: r2(cobrado - costo), partes };
}

// Por qué una operación dio pérdida, con lo que se puede leer de sus números (08/12/2026). Es una
// pista para quien mira la comisión; el motivo de fondo lo escribe el dueño en la nota de la operación.
function porQuePerdio(o, g) {
  if (o.lost_in_customs_at) return /^extrav/i.test(o.lost_in_customs_reason || "") ? "La extravió el courier: no se cobró y los costos quedaron" : "Se perdió en aduana: no se cobró y los costos quedaron";
  const u = (v) => `USD ${Math.round(v).toLocaleString("es-AR")}`;
  const bt = n(o.budget_total), tax = n(o.budget_taxes), desc = n(o.discount_applied_usd);
  if (bt > 0 && desc >= bt - 1) return `Se bonificó completa (descuento de ${u(desc)})`;
  const m = [];
  if (bt > 0 && Math.abs(bt - tax) < 1 && n(o.cost_flete) > 1) m.push("Al cliente se le cobraron solo los impuestos: el flete quedó afuera del presupuesto");
  else if (bt > 0 && n(o.budget_flete) > 0 && n(o.cost_flete) - n(o.budget_flete) > 5) m.push(`El flete costó ${u(n(o.cost_flete) - n(o.budget_flete))} más de lo que se cobró`);
  if (tax > 0 && n(o.cost_impuestos_reales) - tax > 5) m.push(`Los impuestos costaron ${u(n(o.cost_impuestos_reales) - tax)} más de lo presupuestado`);
  if (desc > 5) m.push(`Tuvo un descuento de ${u(desc)}`);
  if (bt > 0 && bt - desc - g.cobrado > 5 && !m.length) m.push(`Se cobraron ${u(bt - desc - g.cobrado)} menos que lo presupuestado`);
  return m.join(" · ") || "Los costos superaron lo cobrado";
}

const porClave = (lista, clave) => { const m = {}; (lista || []).forEach((x) => { (m[x[clave]] = m[x[clave]] || []).push(x); }); return m; };

// Devuelve { meses: { "AAAA-MM": { ops: [...], gastos } }, pendientes, porCobrar } con TODAS las operaciones que
// cuentan, cada una en el mes en que terminó de cerrarse y cobrarse.
export function armarObjetivos(base) {
  const propias = new Set((base.propias || []).map((c) => String(c).trim().toUpperCase()));
  const ops = (base.ops || []).filter((o) => !o.mybox_op_id && !propias.has(String(o.clients?.client_code || "").trim().toUpperCase()));
  const activos = new Set((base.vendedores || []).map((v) => v.id));
  const vend = (o) => { const v = base.vendedorDe?.[o.client_id]; return (v && activos.has(v) ? v : base.duenio) || null; };
  const cobrosDe = porClave(base.cobros, "operation_id");
  const ctx = { cobrosDe, proveedoresDe: porClave(base.proveedores, "operation_id"), gestionesDe: porClave(base.gestiones, "operation_id"), reparto: repartirDeudas(ops, cobrosDe) };
  const opPorId = {}; ops.forEach((o) => { opPorId[o.id] = o; });
  // Fecha en que una op pagó deuda vieja de otra (lo que repartió lib/reparto-deudas).
  const repartoA = {};
  ctx.reparto.movimientos.forEach((m) => { const de = opPorId[m.de]; (repartoA[m.a] = repartoA[m.a] || []).push({ monto: m.monto, fecha: diaAR(de?.collection_date || de?.closed_at) }); });

  const cuentaDe = porClave(base.cuenta, "client_id");
  const porCliente = porClave(ops.filter((o) => o.client_id), "client_id");
  const cuenta = []; let pendientes = 0;
  const notaDe = {}; (base.notas || []).forEach((x) => { notaDe[x.operation_id] = x; });
  const nombreDe = (o) => { const cl = o.clients || {}; return `${cl.first_name || ""} ${cl.last_name || ""}`.trim() || cl.client_code || "—"; };
  const canalDe = (o) => (o.service_type === "gestion_integral" ? "gi" : (o.channel || "otro"));
  // Por cobrar (09/12/2026): lo que todavía no entra en la comisión porque falta cobrarlo. Cerradas con
  // saldo en cuenta corriente, y las que ya llegaron (listas para retirar o entregadas) sin cobrar.
  const porCobrar = [];

  Object.entries(porCliente).forEach(([clientId, lista]) => {
    const cerradas = lista.filter((o) => o.status === "operacion_cerrada" && o.is_collected).sort((a, b) => String(a.closed_at || "").localeCompare(String(b.closed_at || "")));
    if (!cerradas.length) return;
    // Lo que el cliente debe hoy: su cuenta corriente en rojo + deuda vieja pasada a una op todavía sin cobrar.
    const saldo = n(lista[0].clients?.account_balance_usd);
    let deuda = Math.max(0, -saldo) + lista.filter((o) => o.status !== "operacion_cerrada" && !o.is_collected).reduce((s, o) => s + n(o.debt_applied_usd), 0);
    const info = cerradas.map((o) => {
      const cierre = diaAR(o.closed_at);
      const ultPago = (cobrosDe[o.id] || []).reduce((mx, p) => (String(p.payment_date || "").slice(0, 10) > mx ? String(p.payment_date).slice(0, 10) : mx), "");
      const cobro = ultPago || diaAR(o.collection_date) || cierre;
      if (o.lost_in_customs_at) return { o, cierre, fecha: cierre, falta: 0, recibe: 0 };
      const debe = Math.max(0, n(o.budget_total) - n(o.discount_applied_usd));
      const pago = cobradoPropio(o, cobrosDe) + n(o.credit_applied_usd) + n(o.total_anticipos);
      const recibe = n(ctx.reparto.recibe[o.id]);
      return { o, cierre, fecha: cobro > cierre ? cobro : cierre, falta: Math.max(0, debe - pago - recibe), recibe };
    });
    // La deuda de hoy cae sobre las operaciones más nuevas (lo viejo se paga primero).
    for (let i = info.length - 1; i >= 0; i--) {
      const x = info[i];
      if (x.falta <= TOL) { x.debe = 0; continue; }
      x.debe = Math.min(x.falta, deuda); deuda -= x.debe;
    }
    // Fecha en que quedó cubierta cada una: primero lo que le pagó otra op, después los pagos a cuenta en orden.
    // Solo el pago a cuenta es plata que entró; un ajuste a favor salda la deuda pero no es ingreso.
    // Excepción: antes del 11/10/2026 no existía "pago a cuenta" y las transferencias del cliente se
    // anotaban como ajuste (salvo las bajas de deuda), así que esos ajustes viejos sí son plata.
    const pagos = (cuentaDe[clientId] || []).map((m) => {
      const fecha = String(m.movement_date || "").slice(0, 10) || diaAR(m.created_at);
      const plata = m.type === "payment" || (fecha < "2026-10-11" && !/^baja de deuda/i.test(String(m.description || "")));
      return { resto: n(m.amount_usd), plata, fecha };
    }).sort((a, b) => a.fecha.localeCompare(b.fecha));
    info.forEach((x) => {
      (repartoA[x.o.id] || []).forEach((m) => { if (m.fecha > x.fecha) x.fecha = m.fecha; });
      x.cubierto = 0;
      if (x.falta <= TOL) return;
      if (x.debe > TOL) {
        pendientes++;
        porCobrar.push({ id: x.o.id, vendedor: vend(x.o), codigo: x.o.operation_code, clienteId: x.o.client_id, cliente: nombreDe(x.o), canal: canalDe(x.o), estado: "cuenta", desde: x.cierre, saldo: r2(x.debe) });
        return;
      }
      let falta = x.falta;
      for (const p of pagos) {
        if (falta <= 0.005) break;
        if (p.resto <= 0.005) continue;
        const usa = Math.min(p.resto, falta); p.resto -= usa; falta -= usa;
        if (p.plata) x.cubierto += usa;
        if (p.fecha > x.fecha) x.fecha = p.fecha;
      }
    });
    info.forEach((x) => {
      if (x.debe > TOL) return;
      const { partes, ...g } = gananciaDe(x.o, ctx, x.cubierto);
      const fila = { id: x.o.id, vendedor: vend(x.o), codigo: x.o.operation_code, clienteId: x.o.client_id || null, cliente: nombreDe(x.o), canal: canalDe(x.o), cerro: x.cierre, fecha: x.fecha, ...g };
      // Pérdida: va con su porqué (lo que dicen los números + la nota del dueño). Cuenta siempre: resta
      // del limpio del mes como cualquier otra operación (decisión de Bautista, 09/12/2026).
      if (g.ganancia <= -5) fila.perdida = { motivo: porQuePerdio(x.o, g), partes, nota: notaDe[x.o.id]?.nota || "" };
      cuenta.push(fila);
    });
  });
  // Las que ya llegaron y todavía no se cobraron (el resto, en viaje o en aduana, no se muestra).
  ops.forEach((o) => {
    if (o.is_collected || o.lost_in_customs_at || !["entregada", "operacion_cerrada"].includes(o.status)) return;
    const saldo = Math.max(0, n(o.budget_total) - n(o.discount_applied_usd) - n(o.total_anticipos) - n(o.credit_applied_usd) - cobradoPropio(o, cobrosDe));
    if (saldo <= TOL) return;
    const entregada = o.status === "operacion_cerrada" || !!o.delivery_completed_at;
    porCobrar.push({ id: o.id, vendedor: vend(o), codigo: o.operation_code, clienteId: o.client_id || null, cliente: nombreDe(o), canal: canalDe(o), estado: entregada ? "entregada" : "retirar", desde: diaAR(o.delivery_completed_at || o.delivered_at || o.closed_at), saldo: r2(saldo) });
  });
  porCobrar.sort((a, b) => b.saldo - a.saldo);

  const meses = {};
  const mes = (k) => (meses[k] = meses[k] || { ops: [], gastos: 0 });
  cuenta.forEach((x) => { if (x.fecha) mes(x.fecha.slice(0, 7)).ops.push(x); });
  (base.libro || []).forEach((e) => { const d = String(e.date || "").slice(0, 10); if (d) mes(d.slice(0, 7)).gastos += usdEntrada(e); });
  return { meses, pendientes, porCobrar };
}

// La cuenta de UN vendedor: sus operaciones y la parte de los gastos del mes que le toca, en
// proporción a la ganancia que trajo (quien trajo el 30 % de la ganancia carga con el 30 % de los gastos).
export function deVendedor(armado, vendedorId) {
  const meses = {};
  Object.entries(armado.meses || {}).forEach(([k, m]) => {
    const ops = m.ops.filter((x) => x.vendedor === vendedorId);
    const propia = ops.reduce((s, x) => s + x.ganancia, 0), total = m.ops.reduce((s, x) => s + x.ganancia, 0);
    const parte = propia > 0 && total > 0 ? Math.min(1, propia / total) : 0;
    meses[k] = { ops, gastos: r2(n(m.gastos) * parte), parte };
  });
  return { meses, pendientes: armado.pendientes, porCobrar: (armado.porCobrar || []).filter((x) => x.vendedor === vendedorId) };
}

// Resumen de un año para la pantalla: los 12 meses con su limpio y comisión, y el detalle de cada uno.
export function resumenAnio(armado, anio, hoy, escalones) {
  const mesHoy = String(hoy || "").slice(0, 7);
  const lista = [];
  for (let m = 1; m <= 12; m++) {
    const k = `${anio}-${String(m).padStart(2, "0")}`;
    if (k > mesHoy) break;
    const d = armado.meses[k] || { ops: [], gastos: 0 };
    const ops = [...d.ops].sort((a, b) => (b.fecha || "").localeCompare(a.fecha || "") || String(b.codigo).localeCompare(String(a.codigo)));
    const ganancia = r2(ops.reduce((s, x) => s + x.ganancia, 0));
    const gastos = r2(d.gastos);
    const limpio = r2(ganancia - gastos);
    const c = comisionDe(limpio, escalones);
    lista.push({ mes: k, enCurso: k === mesHoy, nOps: ops.length, cobrado: r2(ops.reduce((s, x) => s + x.cobrado, 0)), costo: r2(ops.reduce((s, x) => s + x.costo, 0)), ganancia, gastos, limpio, pct: c.pct, comision: c.comision, ops });
  }
  return lista;
}

// Márgenes para estimar la ganancia de lo que está en juego en el Seguimiento (08/12/2026).
// Qué parte de lo cobrado quedó de ganancia: por servicio (últimos seis meses) y por cliente (toda su
// historia). Se guarda la proporción y no un monto para que el Seguimiento la aplique sobre el mismo
// número que muestra en la fila. Es una estimación para ordenar, no una cuenta.
const MARGENES_V = 2;
export function margenesDe(armado, hoy) {
  const d = new Date(`${hoy}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 6);
  const desde = d.toISOString().slice(0, 10);
  const canales = {}; const clientes = {};
  Object.values(armado.meses).forEach((m) => m.ops.forEach((o) => {
    if (o.clienteId && o.cobrado > 0) { const c = (clientes[o.clienteId] = clientes[o.clienteId] || { cobrado: 0, g: 0 }); c.cobrado += o.cobrado; c.g += o.ganancia; }
    if (o.fecha >= desde && o.cobrado > 0) [o.canal, "todos"].forEach((k) => { const a = (canales[k] = canales[k] || { n: 0, cobrado: 0, ganancia: 0 }); a.n++; a.cobrado += o.cobrado; a.ganancia += o.ganancia; });
  }));
  return {
    v: MARGENES_V,
    canales: Object.fromEntries(Object.entries(canales).map(([k, a]) => [k, { n: a.n, margen: a.cobrado > 0 ? Math.round((a.ganancia / a.cobrado) * 1000) / 1000 : 0 }])),
    clientes: Object.fromEntries(Object.entries(clientes).map(([k, c]) => [k, Math.round((c.g / c.cobrado) * 1000) / 1000])),
  };
}

// Los márgenes cambian despacio y armarlos lee todas las operaciones: se guardan un día en crm_ajustes.
export async function margenesGuardados(hoy) {
  const r = await fetch(`${SB_URL}/rest/v1/crm_ajustes?clave=eq.margenes_cache&select=valor,updated_at`, { headers: sbh(), cache: "no-store" });
  const fila = r.ok ? (await r.json())?.[0] : null;
  if (fila?.valor?.v === MARGENES_V && fila.valor.canales && Date.now() - new Date(fila.updated_at).getTime() < 24 * 3600e3) return fila.valor;
  const valor = margenesDe(armarObjetivos(await leerBase()), hoy);
  await fetch(`${SB_URL}/rest/v1/crm_ajustes?on_conflict=clave`, { method: "POST", headers: { ...sbh(), "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ clave: "margenes_cache", valor, updated_at: new Date().toISOString() }) }).catch(() => {});
  return valor;
}

// Años que tienen algo para mostrar (para el selector).
export const aniosCon = (armado, hoy) => {
  const s = new Set([String(hoy || "").slice(0, 4)]);
  Object.entries(armado.meses).forEach(([k, d]) => { if (d.ops.length) s.add(k.slice(0, 4)); });
  return [...s].filter(Boolean).sort();
};
