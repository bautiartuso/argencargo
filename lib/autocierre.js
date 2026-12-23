// Cierre de las operaciones que ya están entregadas y cobradas completas. Lo usan la pasada de cada
// hora (/api/cron/autocierre) y la app del reparto, que la cierra en el momento en que el repartidor
// la entrega (11/12/2026: antes quedaba en "lista para retirar" hasta la pasada siguiente).
// Hace lo mismo que cerrar a mano: status operacion_cerrada + el mail de cierre (con el pedido de
// reseña, salvo que la op o el cliente lo tengan apagado). Gestión Integral queda afuera: su cierre
// liquida la comisión del socio y lo decide el panel GI.
import { hoyAR } from "./fecha-ar";
import { sinDecidir } from "./factura-decision";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const BASE_URL = process.env.PUBLIC_BASE_URL || "https://www.argencargo.com.ar";

async function sb(path, opts = {}) {
  const clave = process.env.SUPABASE_SERVICE_ROLE;
  const r = await fetch(`${SB_URL}${path}`, {
    ...opts,
    cache: "no-store",
    headers: { apikey: clave, Authorization: `Bearer ${clave}`, "Content-Type": "application/json", ...(opts.headers || {}) },
  });
  const txt = await r.text();
  try { return { ok: r.ok, body: JSON.parse(txt) }; } catch { return { ok: r.ok, body: null }; }
}

// Saldo a favor que cubrió toda la operación (14/12/2026): queda cobrada, y así la cierra la regla de
// abajo. Lo normal es que la marque la base al aplicar el crédito (aplicar_saldo_cc); esta pasada agarra
// las que se aplicaron a mano desde el admin. Antes quedaban en "Entregadas con saldo pendiente" como
// PAGADO, sin cerrarse, y el portal las mostraba con pago pendiente.
export async function cobrarCubiertasPorSaldo() {
  const r = await sb(`/rest/v1/operations?status=eq.entregada&is_collected=not.is.true&credit_applied_usd=gt.0&budget_total=gt.0&or=(service_type.is.null,service_type.neq.gestion_integral)&select=id,operation_code,budget_total,debt_applied_usd,total_anticipos,credit_applied_usd,discount_applied_usd`);
  const ops = Array.isArray(r.body) ? r.body : [];
  if (!ops.length) return [];
  const p = await sb(`/rest/v1/operation_client_payments?operation_id=in.(${ops.map((o) => o.id).join(",")})&select=operation_id,amount_usd`);
  if (!p.ok || !Array.isArray(p.body)) return [];
  const pagado = {};
  for (const x of p.body) pagado[x.operation_id] = (pagado[x.operation_id] || 0) + Number(x.amount_usd || 0);
  const hechas = [];
  for (const o of ops) {
    const saldo = Number(o.budget_total || 0) + Number(o.debt_applied_usd || 0) - Number(o.total_anticipos || 0) - Number(o.credit_applied_usd || 0) - Number(o.discount_applied_usd || 0) - (pagado[o.id] || 0);
    if (saldo > 0.01) continue;
    const u = await sb(`/rest/v1/operations?id=eq.${o.id}&is_collected=not.is.true`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ is_collected: true, collection_date: hoyAR() }) });
    if (u.ok && Array.isArray(u.body) && u.body.length) hechas.push(o.operation_code);
  }
  return hechas;
}

// soloId: mira una sola operación (la que se acaba de entregar). Sin él, todas las que correspondan.
export async function cerrarEntregadas({ soloId } = {}) {
  const una = soloId && /^[0-9a-f-]{36}$/i.test(String(soloId)) ? `id=eq.${soloId}&` : "";
  if (soloId && !una) return { cerradas: [], errores: [], sin_legajo: [], sin_factura: [] };
  const r = await sb(`/rest/v1/operations?${una}status=eq.entregada&is_collected=is.true&delivery_completed_at=not.is.null&or=(service_type.is.null,service_type.neq.gestion_integral)&select=id,operation_code,closed_at,channel,service_type,retenida_at,liberada_rg_at,sin_legajo_at,clients(tax_condition)`);
  const ops = Array.isArray(r.body) ? r.body : [];
  // Responsable inscripto del aéreo courier (23/12/2026): no se cierra sola hasta decidir si se le factura.
  const faltaDecidir = await sinDecidir(ops);
  // Aéreo courier: sin legajo completo (DSI + factura del courier) no se cierra (22/10/2026).
  const aereos = ops.filter((o) => o.channel === "aereo_blanco").map((o) => o.id);
  let legajo = null;
  if (aereos.length) {
    const l = await sb(`/rest/v1/legajo_docs?operation_id=in.(${aereos.join(",")})&borrado_at=is.null&select=operation_id,tipo`);
    if (l.ok && Array.isArray(l.body)) legajo = l.body; // si la tabla no existe todavía, no se bloquea
  }
  const sinLegajo = [], sinFactura = [], cerradas = [], errores = [];
  for (const o of ops) {
    // Retenida por Aduana: no hay legajo del courier que exigir.
    if (o.channel === "aereo_blanco" && !o.retenida_at && !o.liberada_rg_at && !o.sin_legajo_at && legajo && !["dsi", "factura_courier"].every((t) => legajo.some((d) => d.operation_id === o.id && d.tipo === t))) { sinLegajo.push(o.operation_code); continue; }
    if (faltaDecidir.has(o.id)) { sinFactura.push(o.operation_code); continue; }
    const p = await sb(`/rest/v1/operations?id=eq.${o.id}&status=eq.entregada`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "operacion_cerrada", closed_at: o.closed_at || new Date().toISOString() }),
    });
    if (!p.ok || !Array.isArray(p.body) || !p.body.length) { errores.push(o.operation_code); continue; }
    cerradas.push(o.operation_code);
    // Mail de cierre, igual que al cerrar desde el admin (notify ya respeta silenciada / sin reseña / ya enviado).
    try {
      await fetch(`${BASE_URL}/api/notify`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.CRON_SECRET}` },
        body: JSON.stringify({ op_id: o.id, trigger: "cerrada" }),
      });
    } catch (e) { console.error("[autocierre] notify", o.operation_code, e); }
  }
  return { cerradas, errores, sin_legajo: sinLegajo, sin_factura: sinFactura };
}
