// De quién es cada cliente (16/12/2026): el vendedor de su ficha de cliente; si no, el de su chat; si
// no, del dueño. Lo usan las pantallas del CRM que el vendedor ve solo con lo suyo (Operaciones,
// Depósito, Reclamos). Corre en el servidor, con la clave de servicio.
const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
export const leer = async (p) => { const k = process.env.SUPABASE_SERVICE_ROLE; const r = await fetch(`${SB_URL}/rest/v1${p}`, { cache: "no-store", headers: { apikey: k, Authorization: `Bearer ${k}` } }); const j = await r.json().catch(() => []); return Array.isArray(j) ? j : []; };
export const escribir = (p, o = {}) => { const k = process.env.SUPABASE_SERVICE_ROLE; return fetch(`${SB_URL}/rest/v1${p}`, { ...o, cache: "no-store", headers: { apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json", ...(o.headers || {}) } }); };
const trozos = (a, n = 80) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
export const enLotes = async (ids, armar) => (await Promise.all(trozos(ids).map((t) => leer(armar(t.join(",")))))).flat();

export async function duenios(clientIds) {
  const [cli, fichas, perfiles] = await Promise.all([
    enLotes(clientIds, (l) => `/clients?select=id,client_code,first_name,last_name,company_name,vendedor_id&id=in.(${l})`),
    enLotes(clientIds, (l) => `/crm_contacts?select=id,client_id,vendedor_id,last_msg_at&client_id=in.(${l})&order=last_msg_at.desc.nullslast`),
    leer("/profiles?select=id,role,nombre,email,is_vendedor,created_at&role=in.(admin,empleado)&order=created_at.asc"),
  ]);
  const duenio = perfiles.find((p) => p.role === "admin")?.id || null;
  const vendedores = perfiles.filter((p) => p.role === "admin" || p.is_vendedor).map((p) => ({ id: p.id, nombre: p.nombre || String(p.email || "").split("@")[0] }));
  const activos = new Set(vendedores.map((v) => v.id));
  const ficha = {}; fichas.forEach((f) => { if (!ficha[f.client_id]) ficha[f.client_id] = f; });
  const porId = {}; cli.forEach((c) => { const v = c.vendedor_id || ficha[c.id]?.vendedor_id; porId[c.id] = { codigo: c.client_code || "", nombre: `${c.first_name || ""} ${c.last_name || ""}`.trim() || c.company_name || "—", empresa: c.company_name || "", chat: ficha[c.id]?.id || null, vendedor: v && activos.has(v) ? v : duenio }; });
  return { porId, vendedores, duenio };
}
