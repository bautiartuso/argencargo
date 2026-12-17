// Vendedores (16/12/2026) — Admin → Vendedores. Solo el dueño.
// Cada vendedor (el dueño es uno más) cobra comisión sobre la ganancia de las operaciones de SUS
// clientes: la cuenta es la de lib/objetivos.js (deVendedor). A fin de mes se liquida: el número
// queda congelado en vendedor_liquidaciones y, al pagarlo, se carga el gasto en el libro diario.
//   GET                → vendedores con sus últimos meses, sus números de WhatsApp y cuántos clientes llevan
//   GET ?clientes=1    → todos los clientes con operaciones, facturado y de qué vendedor son
//   POST {accion:"asignar", clientes:[id], vendedor}   pasa clientes a un vendedor
//   POST {accion:"numero", phone_number_id, vendedor}  de quién es un número conectado al CRM
//   POST {accion:"registros", vendedor}                a quién le quedan los que se registran solos
//   POST {accion:"liquidar", vendedor, mes}            congela la comisión de un mes terminado
//   POST {accion:"anular", id}                         deshace una liquidación sin pagar
//   POST {accion:"pago", vendedor, monto, fecha, medio, nota}  un pago al vendedor (fin de mes, adelanto
//                                                      o una parte): carga el gasto y concilia las liquidaciones
//   POST {accion:"borrar_pago", pago}                  deshace un pago cargado por error (y su gasto)
//   POST {accion:"editar", vendedor, nombre, desde}    nombre y mes desde el que cobra comisión
//   POST {accion:"nuevo", nombre, email, password, desde}  crea la cuenta de un vendedor
// El GET trae además la actividad de cada uno en el CRM (30 días), sus operaciones en curso, lo que
// tiene por cobrar y el último informe de la IA (que se arma en /api/admin/vendedores/informe).
import { usuarioConRol } from "../../../../lib/auth-server";
import { leerBase, armarObjetivos, deVendedor } from "../../../../lib/objetivos";
import { comisionDe } from "../../../../lib/comision";
import { armarCuenta } from "../../../../lib/vendedor-cuenta";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const sb = (p, o = {}) => { const k = process.env.SUPABASE_SERVICE_ROLE; return fetch(`${SB_URL}/rest/v1${p}`, { ...o, cache: "no-store", headers: { apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json", ...(o.headers || {}) } }); };
const leer = (p) => sb(p).then((r) => r.json()).then((r) => (Array.isArray(r) ? r : [])).catch(() => []);
async function todos(p) { const out = []; for (let d = 0; d < 20000; d += 1000) { const r = await sb(p, { headers: { Range: `${d}-${d + 999}` } }).then((x) => x.json()).catch(() => []); if (!Array.isArray(r)) break; out.push(...r); if (r.length < 1000) break; } return out; }
const r2 = (v) => Math.round(Number(v || 0) * 100) / 100;
const UUID = /^[0-9a-f-]{36}$/i;
const hoyAR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const mesAnterior = (k, n = 1) => { const d = new Date(Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1 - n, 1)); return d.toISOString().slice(0, 7); };
const ultimoDia = (k) => new Date(Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)), 0)).toISOString().slice(0, 10);
const MEDIOS = ["transferencia", "efectivo"];

// La cuenta de un vendedor en un mes: sus operaciones cerradas y cobradas, la ganancia y la comisión.
function mesDe(armado, v, k, escalones) {
  const propio = deVendedor(armado, v.id).meses[k] || { ops: [], gastos: 0 };
  const antes = !!(v.desde && k < v.desde);
  const ops = antes ? [] : [...propio.ops].sort((a, b) => b.ganancia - a.ganancia);
  const ganancia = r2(ops.reduce((s, x) => s + x.ganancia, 0));
  const gastos = antes ? 0 : r2(propio.gastos);
  const limpio = r2(ganancia - gastos);
  const c = comisionDe(limpio, escalones);
  // trajo: el limpio de sus operaciones aunque todavía no cobrara comisión (para ver la historia).
  const trajo = r2(propio.ops.reduce((s, x) => s + x.ganancia, 0) - propio.gastos);
  return { mes: k, trajo, nOps: ops.length, cobrado: r2(ops.reduce((s, x) => s + x.cobrado, 0)), ganancia, gastos, limpio, pct: c.pct, comision: c.comision, proximo: c.proximo, ops: ops.map((x) => ({ id: x.id, codigo: x.codigo, cliente: x.cliente, fecha: x.fecha, cobrado: x.cobrado, costo: x.costo, ganancia: x.ganancia })) };
}

// Una liquidación queda pagada cuando los pagos acumulados del vendedor la cubren (de la más vieja a
// la más nueva). Se llama después de cada pago, de borrar uno y de liquidar un mes.
async function conciliar(vid) {
  const [liqs, pagos] = await Promise.all([
    leer(`/vendedor_liquidaciones?vendedor_id=eq.${vid}&select=id,comision_usd,pagada_at&order=mes.asc`),
    leer(`/vendedor_pagos?vendedor_id=eq.${vid}&select=monto_usd,medio&order=fecha.asc,created_at.asc`),
  ]);
  const pagado = pagos.reduce((s, p) => s + Number(p.monto_usd || 0), 0); const ultimo = pagos[pagos.length - 1];
  let acum = 0;
  for (const l of liqs) {
    acum = r2(acum + Number(l.comision_usd || 0));
    const cubierta = !!ultimo && pagado + 0.005 >= acum;
    if (cubierta && !l.pagada_at) await sb(`/vendedor_liquidaciones?id=eq.${l.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ pagada_at: new Date().toISOString(), medio: ultimo.medio }) });
    else if (!cubierta && l.pagada_at) await sb(`/vendedor_liquidaciones?id=eq.${l.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ pagada_at: null, medio: null }) });
  }
}

export async function GET(req) {
  const u = await usuarioConRol(req, ["admin"]);
  if (!u) return Response.json({ error: "Sin permiso" }, { status: 403 });
  try {
    const hoy = hoyAR(), mesHoy = hoy.slice(0, 7);
    const base = await leerBase();
    if (new URL(req.url).searchParams.get("clientes")) {
      const propias = new Set((base.propias || []).map((c) => String(c).trim().toUpperCase()));
      const cl = await todos("/clients?select=id,client_code,first_name,last_name,company_name,created_at&order=created_at.desc");
      const porCl = {};
      (base.ops || []).forEach((o) => { if (!o.client_id || o.mybox_op_id) return; const x = (porCl[o.client_id] = porCl[o.client_id] || { n: 0, fact: 0, ult: "" }); x.n++; x.fact += Number(o.budget_total || 0); const f = String(o.created_at || "").slice(0, 10); if (f > x.ult) x.ult = f; });
      // Las cargas del marítimo por etapas viven en otra tabla: también cuentan como operación.
      (await todos("/maritime_shipments?select=client_id,created_at&client_id=not.is.null")).forEach((m) => { const x = (porCl[m.client_id] = porCl[m.client_id] || { n: 0, fact: 0, ult: "" }); x.n++; const f = String(m.created_at || "").slice(0, 10); if (f > x.ult) x.ult = f; });
      const activos = new Set(base.vendedores.map((v) => v.id));
      const filas = cl.filter((c) => !propias.has(String(c.client_code || "").trim().toUpperCase())).map((c) => {
        const x = porCl[c.id] || { n: 0, fact: 0, ult: "" }; const v = base.vendedorDe[c.id];
        return { id: c.id, codigo: c.client_code || "", nombre: `${c.first_name || ""} ${c.last_name || ""}`.trim() || c.company_name || "—", alta: String(c.created_at || "").slice(0, 10), ops: x.n, facturado: r2(x.fact), ultima: x.ult || null, vendedor: v && activos.has(v) ? v : base.duenio };
      });
      return Response.json({ clientes: filas, vendedores: base.vendedores });
    }
    const armado = armarObjetivos(base);
    const meses = [0, 1, 2, 3, 4, 5].map((i) => mesAnterior(mesHoy, i));
    const [liqs, nums, act, infs, totalCli, reg, pagos] = await Promise.all([
      leer(`/vendedor_liquidaciones?select=id,vendedor_id,mes,n_ops,ganancia_usd,gastos_usd,pct,comision_usd,liquidada_at,pagada_at,medio&order=mes.desc&limit=400`),
      leer("/crm_numbers?select=phone_number_id,display_phone,status,vendedor_id&order=connected_at.asc"),
      sb("/rpc/vendedores_actividad", { method: "POST", body: JSON.stringify({ p_dias: 30 }) }).then((r) => r.json()).then((r) => (Array.isArray(r) ? r : [])).catch(() => []),
      leer("/vendedor_informes?select=id,vendedor_id,desde,hasta,n_chats,n_mensajes,informe,created_at&order=created_at.desc&limit=40"),
      sb("/clients?select=id", { headers: { Prefer: "count=exact", Range: "0-0" } }).then((r) => Number(String(r.headers.get("content-range") || "").split("/")[1]) || 0).catch(() => 0),
      leer("/crm_ajustes?clave=eq.vendedor_registros&select=valor"),
      leer("/vendedor_pagos?select=id,vendedor_id,fecha,monto_usd,medio,nota&order=fecha.desc&limit=1000"),
    ]);
    // Quien se registra solo en el portal sin haber hablado queda de este vendedor (del dueño si no hay).
    const registros = base.vendedores.some((x) => x.id === reg[0]?.valor) ? reg[0].valor : base.duenio;
    const asignados = Object.keys(base.vendedorDe).length;
    const enCurso = {}; (base.ops || []).forEach((o) => { if (o.mybox_op_id || o.status === "operacion_cerrada") return; const w = base.vendedorDe[o.client_id]; const de = w && base.vendedores.some((x) => x.id === w) ? w : base.duenio; enCurso[de] = (enCurso[de] || 0) + 1; });
    const nCli = {}; Object.values(base.vendedorDe).forEach((v) => { nCli[v] = (nCli[v] || 0) + 1; });
    const vendedores = base.vendedores.map((v) => ({
      ...v,
      cuenta: armarCuenta(liqs.filter((x) => x.vendedor_id === v.id), pagos.filter((x) => x.vendedor_id === v.id), meses.filter((k) => !liqs.some((x) => x.vendedor_id === v.id && x.mes === k)).map((k) => ({ mes: k, comision: mesDe(armado, v, k, base.escalones).comision, enCurso: k === mesHoy }))),
      numeros: nums.filter((x) => x.vendedor_id === v.id).map((x) => ({ numero: x.display_phone, estado: x.status })),
      clientes: v.duenio ? Math.max(0, totalCli - asignados) + (nCli[v.id] || 0) : nCli[v.id] || 0,
      actividad: act.find((x) => x.vendedor_id === v.id) || null,
      opsEnCurso: enCurso[v.id] || 0,
      porCobrar: r2(deVendedor(armado, v.id).porCobrar.reduce((s, x) => s + Number(x.saldo || 0), 0)),
      informe: infs.find((x) => x.vendedor_id === v.id) || null,
      meses: meses.map((k) => {
        const m = mesDe(armado, v, k, base.escalones);
        const l = liqs.find((x) => x.vendedor_id === v.id && x.mes === k) || null;
        // Un mes liquidado muestra lo que se liquidó, aunque la cuenta de hoy dé distinto.
        return { ...m, enCurso: k === mesHoy, terminado: hoy >= ultimoDia(k), liquidacion: l ? { id: l.id, nOps: l.n_ops, ganancia: Number(l.ganancia_usd), gastos: Number(l.gastos_usd || 0), limpio: r2(Number(l.ganancia_usd) - Number(l.gastos_usd || 0)), pct: Number(l.pct), comision: Number(l.comision_usd), el: l.liquidada_at, pagada: l.pagada_at, medio: l.medio || null } : null };
      }),
    }));
    return Response.json({ hoy, mes: mesHoy, escalones: base.escalones, registros, vendedores, sinVendedor: nums.filter((x) => !x.vendedor_id).map((x) => ({ id: x.phone_number_id, numero: x.display_phone, estado: x.status })) });
  } catch (e) {
    console.error("[vendedores]", e.message);
    return Response.json({ error: "No se pudo armar la cuenta" }, { status: 500 });
  }
}

export async function POST(req) {
  const u = await usuarioConRol(req, ["admin"]);
  if (!u) return Response.json({ error: "Sin permiso" }, { status: 403 });
  try {
    const b = await req.json().catch(() => ({}));
    const base = await leerBase();
    const v = base.vendedores.find((x) => x.id === b.vendedor) || null;
    const MIN = { Prefer: "return=minimal" };

    if (b.accion === "asignar") {
      const ids = [...new Set((Array.isArray(b.clientes) ? b.clientes : []).filter((x) => UUID.test(String(x))))];
      if (!v || !ids.length) return Response.json({ error: "Faltan los clientes o el vendedor" }, { status: 400 });
      // Los del dueño van sin vendedor cargado: es el valor por defecto.
      const destino = v.duenio ? null : v.id;
      for (let i = 0; i < ids.length; i += 80) {
        const tanda = ids.slice(i, i + 80);
        const r = await sb(`/clients?id=in.(${tanda.join(",")})`, { method: "PATCH", headers: MIN, body: JSON.stringify({ vendedor_id: destino }) });
        if (!r.ok) return Response.json({ error: "No se pudieron pasar todos los clientes" }, { status: 500 });
        // Las fichas del CRM que el dueño había tomado por la línea también quedan con el nuevo vendedor.
        await sb(`/crm_contacts?client_id=in.(${tanda.join(",")})`, { method: "PATCH", headers: MIN, body: JSON.stringify({ vendedor_id: destino }) });
      }
      return Response.json({ ok: true, pasados: ids.length });
    }

    if (b.accion === "registros") {
      if (!v) return Response.json({ error: "Falta el vendedor" }, { status: 400 });
      const r = await sb("/crm_ajustes?on_conflict=clave", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ clave: "vendedor_registros", valor: v.duenio ? null : v.id, updated_at: new Date().toISOString() }) });
      return r.ok ? Response.json({ ok: true }) : Response.json({ error: "No se pudo guardar" }, { status: 500 });
    }

    if (b.accion === "numero") {
      if (!v || !/^\d+$/.test(String(b.phone_number_id || ""))) return Response.json({ error: "Falta el número o el vendedor" }, { status: 400 });
      const r = await sb(`/crm_numbers?phone_number_id=eq.${b.phone_number_id}`, { method: "PATCH", headers: MIN, body: JSON.stringify({ vendedor_id: v.id, updated_at: new Date().toISOString() }) });
      if (!r.ok) return Response.json({ error: "No se pudo guardar" }, { status: 500 });
      // Los chats que ya habían entrado por ese número sin dueño (y sin cliente) pasan a ser del vendedor.
      if (!v.duenio) await sb(`/crm_contacts?phone_number_id=eq.${b.phone_number_id}&vendedor_id=is.null&client_id=is.null`, { method: "PATCH", headers: MIN, body: JSON.stringify({ vendedor_id: v.id }) });
      return Response.json({ ok: true });
    }

    if (b.accion === "liquidar") {
      const mes = String(b.mes || "");
      if (!v || !/^\d{4}-\d{2}$/.test(mes)) return Response.json({ error: "Falta el vendedor o el mes" }, { status: 400 });
      if (hoyAR() < ultimoDia(mes)) return Response.json({ error: "Ese mes todavía no terminó" }, { status: 400 });
      const ya = (await leer(`/vendedor_liquidaciones?vendedor_id=eq.${v.id}&mes=eq.${mes}&select=id,pagada_at`))[0];
      if (ya?.pagada_at) return Response.json({ error: "Ese mes ya está pagado" }, { status: 400 });
      const m = mesDe(armarObjetivos(base), v, mes, base.escalones);
      const fila = { vendedor_id: v.id, mes, n_ops: m.nOps, ganancia_usd: m.ganancia, gastos_usd: m.gastos, pct: m.pct, comision_usd: m.comision, detalle: m.ops, liquidada_at: new Date().toISOString(), liquidada_por: u.id };
      const r = await sb("/vendedor_liquidaciones?on_conflict=vendedor_id,mes", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(fila) });
      if (r.ok) await conciliar(v.id);
      return r.ok ? Response.json({ ok: true, comision: m.comision }) : Response.json({ error: "No se pudo liquidar" }, { status: 500 });
    }

    if (b.accion === "editar") {
      if (!v) return Response.json({ error: "Falta el vendedor" }, { status: 400 });
      const nombre = String(b.nombre || "").replace(/\s+/g, " ").trim().slice(0, 60);
      const desde = /^\d{4}-\d{2}$/.test(String(b.desde || "")) ? `${b.desde}-01` : null;
      if (!nombre) return Response.json({ error: "Falta el nombre" }, { status: 400 });
      const r = await sb(`/profiles?id=eq.${v.id}`, { method: "PATCH", headers: MIN, body: JSON.stringify({ nombre, vendedor_desde: desde }) });
      return r.ok ? Response.json({ ok: true }) : Response.json({ error: "No se pudo guardar" }, { status: 500 });
    }

    if (b.accion === "nuevo") {
      const nombre = String(b.nombre || "").replace(/\s+/g, " ").trim().slice(0, 60);
      const email = String(b.email || "").trim().toLowerCase(); const password = String(b.password || "");
      const desde = /^\d{4}-\d{2}$/.test(String(b.desde || "")) ? `${b.desde}-01` : `${hoyAR().slice(0, 7)}-01`;
      if (!nombre) return Response.json({ error: "Falta el nombre" }, { status: 400 });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return Response.json({ error: "El mail no es válido" }, { status: 400 });
      if (password.length < 8) return Response.json({ error: "La contraseña tiene que tener al menos 8 caracteres" }, { status: 400 });
      if ((await leer(`/profiles?select=id&email=eq.${encodeURIComponent(email)}&limit=1`)).length) return Response.json({ error: "Ya hay una cuenta con ese mail" }, { status: 400 });
      const k = process.env.SUPABASE_SERVICE_ROLE; const H = { apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json" };
      const alta = await fetch(`${SB_URL}/auth/v1/admin/users`, { method: "POST", headers: H, cache: "no-store", body: JSON.stringify({ email, password, email_confirm: true }) });
      const d = await alta.json().catch(() => ({}));
      if (!alta.ok || !d.id) return Response.json({ error: /already|registered|exists/i.test(d.msg || d.message || "") ? "Ya hay una cuenta con ese mail" : "No se pudo crear la cuenta" }, { status: 400 });
      // El perfil nace como cliente (trigger de alta); acá pasa a ser vendedor.
      const p = await sb(`/profiles?id=eq.${d.id}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ role: "empleado", is_vendedor: true, email, nombre, vendedor_desde: desde }) });
      const filas = await p.json().catch(() => []);
      if (!p.ok || !Array.isArray(filas) || !filas.length) { await fetch(`${SB_URL}/auth/v1/admin/users/${d.id}`, { method: "DELETE", headers: H }); return Response.json({ error: "No se pudo crear la cuenta" }, { status: 500 }); }
      return Response.json({ ok: true, id: d.id });
    }

    if (b.accion === "pago") {
      const monto = r2(String(b.monto ?? "").replace(",", "."));
      const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(b.fecha || "")) ? b.fecha : hoyAR();
      const medio = MEDIOS.includes(b.medio) ? b.medio : null;
      const nota = String(b.nota || "").replace(/\s+/g, " ").trim().slice(0, 200) || null;
      if (!v) return Response.json({ error: "Falta el vendedor" }, { status: 400 });
      if (!(monto > 0) || monto > 200000) return Response.json({ error: "Falta el monto" }, { status: 400 });
      if (!medio) return Response.json({ error: "Falta cómo se pagó" }, { status: 400 });
      if (fecha > hoyAR()) return Response.json({ error: "El día del pago no puede ser futuro" }, { status: 400 });
      // El gasto va al mes de la comisión más vieja que falta pagar; si no hay, es un adelanto del mes del pago.
      const debe = (await leer(`/vendedor_liquidaciones?vendedor_id=eq.${v.id}&pagada_at=is.null&comision_usd=gt.0&select=mes&order=mes.asc&limit=1`))[0];
      const periodo = debe?.mes || fecha.slice(0, 7);
      const detalle = `${debe ? "Comisión" : "Adelanto de comisión"} ${v.nombre} ${periodo}`;
      const g = await sb("/finance_entries", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ date: fecha, type: "gasto", category: "salarios", detail: detalle, description: `Salarios — ${detalle}`, amount: monto, currency: "USD", payment_method: medio, is_paid: true, auto_generated: false, periodo }) });
      const d = await g.json().catch(() => null);
      if (!g.ok || !Array.isArray(d) || !d[0]) return Response.json({ error: "No se pudo cargar el gasto en el libro diario" }, { status: 500 });
      const r = await sb("/vendedor_pagos", { method: "POST", headers: MIN, body: JSON.stringify({ vendedor_id: v.id, fecha, monto_usd: monto, medio, nota, finance_entry_id: d[0].id, created_by: u.id }) });
      if (!r.ok) { await sb(`/finance_entries?id=eq.${d[0].id}`, { method: "DELETE", headers: MIN }); return Response.json({ error: "No se pudo guardar el pago" }, { status: 500 }); }
      await conciliar(v.id);
      return Response.json({ ok: true });
    }

    if (b.accion === "borrar_pago") {
      const pid = String(b.pago || "");
      if (!UUID.test(pid)) return Response.json({ error: "Falta el pago" }, { status: 400 });
      const p = (await leer(`/vendedor_pagos?id=eq.${pid}&select=id,vendedor_id,finance_entry_id`))[0];
      if (!p) return Response.json({ error: "Ese pago no existe" }, { status: 404 });
      const r = await sb(`/vendedor_pagos?id=eq.${pid}`, { method: "DELETE", headers: MIN });
      if (!r.ok) return Response.json({ error: "No se pudo borrar" }, { status: 500 });
      if (p.finance_entry_id) await sb(`/finance_entries?id=eq.${p.finance_entry_id}`, { method: "DELETE", headers: MIN });
      await conciliar(p.vendedor_id);
      return Response.json({ ok: true });
    }

    const id = String(b.id || "");
    if (!UUID.test(id)) return Response.json({ error: "Falta la liquidación" }, { status: 400 });
    const liq = (await leer(`/vendedor_liquidaciones?id=eq.${id}&select=id,pagada_at`))[0];
    if (!liq) return Response.json({ error: "Esa liquidación no existe" }, { status: 404 });
    if (liq.pagada_at) return Response.json({ error: "Esa liquidación ya está pagada" }, { status: 400 });

    if (b.accion === "anular") {
      const r = await sb(`/vendedor_liquidaciones?id=eq.${id}`, { method: "DELETE", headers: MIN });
      return r.ok ? Response.json({ ok: true }) : Response.json({ error: "No se pudo anular" }, { status: 500 });
    }

    return Response.json({ error: "Acción desconocida" }, { status: 400 });
  } catch (e) {
    console.error("[vendedores]", e.message);
    return Response.json({ error: "No se pudo guardar" }, { status: 500 });
  }
}
