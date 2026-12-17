// GET /api/crm/objetivos?anio=2026 — la comisión del vendedor, mes por mes, con las operaciones que
// la arman (08/12/2026). Toda la cuenta está en lib/objetivos.js y corre acá, con la clave de
// servicio: quien mira la pantalla no lee las tablas de finanzas, recibe el resultado armado (por
// operación: cobrado, costo y ganancia; de los gastos del mes, solo el total).
// Lo ven el admin y el vendedor (empleado con la marca is_vendedor). El empleado común no: no ve
// ganancias ni costos. Al vendedor la cuenta le corre desde su mes de arranque (vendedor_desde):
// los meses anteriores le llegan en cero.
// 09/12/2026: suma `porCobrar` (lo que ya llegó o cerró y falta cobrar, con la ficha del CRM de cada
// cliente para abrirle el chat) y, en cada operación con pérdida, el porqué. POST { id, nota } (solo
// admin): la nota del dueño sobre esa pérdida. La pérdida cuenta siempre (resta del limpio del mes).
import { usuarioConRol } from "../../../../lib/auth-server";
import { leerBase, armarObjetivos, deVendedor, resumenAnio, aniosCon } from "../../../../lib/objetivos";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const VACIO = { nOps: 0, cobrado: 0, costo: 0, ganancia: 0, gastos: 0, limpio: 0, pct: 0, comision: 0, ops: [] };

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const sb = (p, o = {}) => { const k = process.env.SUPABASE_SERVICE_ROLE; return fetch(`${SB_URL}/rest/v1${p}`, { ...o, cache: "no-store", headers: { apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json", ...(o.headers || {}) } }); };

export async function POST(req) {
  const u = await usuarioConRol(req, ["admin"]);
  if (!u) return Response.json({ error: "Sin permiso" }, { status: 403 });
  try {
    const b = await req.json().catch(() => ({}));
    const id = String(b.id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Falta la operación" }, { status: 400 });
    // Solo se anota sobre una operación que hoy da pérdida en la cuenta de la comisión.
    const armado = armarObjetivos(await leerBase());
    const op = Object.values(armado.meses).flatMap((m) => m.ops).find((x) => x.id === id);
    if (!op || !op.perdida) return Response.json({ error: "Esa operación no dio pérdida" }, { status: 400 });
    const r = await sb("/comision_ops?on_conflict=operation_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ operation_id: id, nota: String(b.nota || "").replace(/\s+/g, " ").trim().slice(0, 300) || null, updated_at: new Date().toISOString(), updated_by: u.id }) });
    if (!r.ok) return Response.json({ error: "No se pudo guardar" }, { status: 500 });
    return Response.json({ ok: true });
  } catch (e) { return Response.json({ error: "No se pudo guardar" }, { status: 500 }); }
}

export async function GET(req) {
  const u = await usuarioConRol(req);
  if (!u || !(u.role === "admin" || u.esVendedor)) return Response.json({ error: "Sin permiso" }, { status: 403 });
  try {
    const hoy = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    const pedido = new URL(req.url).searchParams.get("anio");
    const base = await leerBase();
    // Cada uno ve lo suyo; el dueño puede pedir la de otro vendedor (?vendedor=).
    const pedidoV = new URL(req.url).searchParams.get("vendedor");
    const quien = u.role === "admin" && base.vendedores.some((v) => v.id === pedidoV) ? pedidoV : u.id;
    const armado = deVendedor(armarObjetivos(base), quien);
    const desde = base.vendedores.find((v) => v.id === quien)?.desde || null;
    const anios = aniosCon(armado, hoy).filter((a) => !desde || a >= desde.slice(0, 4));
    const anio = /^\d{4}$/.test(pedido || "") && anios.includes(pedido) ? pedido : hoy.slice(0, 4);
    let meses = resumenAnio(armado, anio, hoy, base.escalones);
    if (desde) meses = meses.map((m) => (m.mes < desde ? { ...m, ...VACIO } : m));
    // La ficha del CRM de cada cliente que debe, para abrirle el chat desde la lista.
    const porCobrar = armado.porCobrar || [];
    const ids = [...new Set(porCobrar.map((x) => x.clienteId).filter(Boolean))];
    const fichas = ids.length ? await sb(`/crm_contacts?client_id=in.(${ids.join(",")})&select=id,client_id`).then((r) => r.json()).catch(() => []) : [];
    const fichaDe = Object.fromEntries((Array.isArray(fichas) ? fichas : []).map((c) => [c.client_id, c.id]));
    // Lo que ya se le liquidó y se le pagó (día y medio), lo más nuevo arriba.
    const liqs = await sb(`/vendedor_liquidaciones?vendedor_id=eq.${quien}&select=mes,comision_usd,liquidada_at,pagada_at,medio&order=mes.desc&limit=36`).then((r) => r.json()).catch(() => []);
    const pagos = (Array.isArray(liqs) ? liqs : []).map((l) => ({ mes: l.mes, comision: Number(l.comision_usd || 0), liquidada: l.liquidada_at, pagada: l.pagada_at, medio: l.medio || null }));
    return Response.json({ hoy, anio, anios: anios.length ? anios : [hoy.slice(0, 4)], escalones: base.escalones, desde, meses, pagos, esAdmin: u.role === "admin", porCobrar: porCobrar.map(({ clienteId, ...x }) => ({ ...x, ficha: fichaDe[clienteId] || null })) });
  } catch (e) {
    return Response.json({ error: "No se pudo armar la cuenta" }, { status: 500 });
  }
}
