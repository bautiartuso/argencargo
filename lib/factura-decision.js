// ¿Se factura o no? (23/12/2026). Las operaciones del aéreo courier de un responsable inscripto no se
// cierran solas: quedan entregadas hasta que se decide si se le factura. La decisión no tiene columna
// propia: vale que la op ya tenga una factura emitida, o que esté marcada "no se factura" en Facturación
// (cs_settings facturas_omitidas, la misma marca de la cruz de "Por facturar").
// Al decidir (emitir la factura u omitirla), /api/facturas llama al cierre de esa operación; el mail con
// los papeles (cron legajo-mail) espera lo mismo si la op se cerró a mano sin decidir.
const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";

// Operaciones cerradas a mano antes de esta fecha no esperan la decisión para recibir el mail.
export const DESDE_DECISION = "2026-12-23T03:00:00Z";

async function sb(path) {
  const clave = process.env.SUPABASE_SERVICE_ROLE;
  const r = await fetch(`${SB_URL}/rest/v1${path}`, { cache: "no-store", headers: { apikey: clave, Authorization: `Bearer ${clave}` } });
  try { return { ok: r.ok, body: await r.json() }; } catch { return { ok: r.ok, body: null }; }
}

// La op tiene que traer channel, service_type, retenida_at, liberada_rg_at, sin_legajo_at y clients(tax_condition).
export const pideDecision = (o) =>
  o?.channel === "aereo_blanco" && o.service_type !== "gestion_integral" && !o.retenida_at && !o.liberada_rg_at && !o.sin_legajo_at
  && o.clients?.tax_condition === "responsable_inscripto";

// De las ops que piden decisión, cuáles todavía no la tienen. Devuelve un Set de ids.
// Si no se puede leer (base caída), devuelve todas: mejor esperar que cerrar de más.
export async function sinDecidir(ops) {
  const cand = (ops || []).filter(pideDecision);
  const falta = new Set(cand.map((o) => o.id));
  if (!falta.size) return falta;
  const [f, om] = await Promise.all([
    sb(`/invoices?operation_id=in.(${[...falta].join(",")})&status=eq.emitida&select=operation_id,tipo_cbte`),
    sb(`/cs_settings?key=eq.facturas_omitidas&select=value`),
  ]);
  if (!f.ok || !Array.isArray(f.body) || !om.ok || !Array.isArray(om.body)) return falta;
  for (const x of f.body) if (Number(x.tipo_cbte || 11) !== 13) falta.delete(x.operation_id);
  const lista = Array.isArray(om.body[0]?.value) ? om.body[0].value : [];
  for (const id of lista) falta.delete(id);
  return falta;
}
