// POST /api/crm/quien { tel } o { contact_id } — ¿la persona de este chat ya es cliente de otro? (17/12/2026)
// Un vendedor ve solo sus clientes, así que el panel de la extensión le decía "Todavía no es cliente"
// frente a un cliente de otro vendedor o de la casa. Acá se contesta lo mínimo para que no lo trate
// como nuevo: nombre, código y de quién es, y sus cargas en curso (código, estado y fecha estimada)
// para poder contestarle si le escribe a él. No devuelve saldos, importes ni datos de contacto.
// Si el cliente es de quien pregunta (o pregunta alguien que ve todo) no hace falta: va cliente null.
import { usuarioConRol } from "../../../../lib/auth-server";

export const dynamic = "force-dynamic";
const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const sbh = () => { const k = process.env.SUPABASE_SERVICE_ROLE; return { apikey: k, Authorization: `Bearer ${k}` }; };
const leer = (p) => fetch(`${SB_URL}/rest/v1${p}`, { headers: sbh(), cache: "no-store" }).then((r) => r.json()).then((r) => (Array.isArray(r) ? r : [])).catch(() => []);
const SEL = "id,client_code,first_name,last_name,company_name,vendedor_id";
const ult10 = (t) => String(t || "").replace(/\D/g, "").slice(-10);

export async function POST(req) {
  const u = await usuarioConRol(req, ["admin", "empleado"]);
  if (!u) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!u.esVendedor) return Response.json({ ok: true, cliente: null });
  const b = await req.json().catch(() => ({}));
  let clientId = null, tel = ult10(b.tel);
  if (/^[0-9a-f-]{36}$/i.test(String(b.contact_id || ""))) {
    const k = (await leer(`/crm_contacts?id=eq.${b.contact_id}&select=client_id,phone`))[0];
    if (k) { clientId = k.client_id; tel = ult10(k.phone) || tel; }
  }
  if (!clientId && tel.length === 10) clientId = (await leer(`/crm_contacts?phone=like.*${tel}&client_id=not.is.null&select=client_id&limit=1`))[0]?.client_id || null;
  let cl = clientId ? (await leer(`/clients?id=eq.${clientId}&select=${SEL}`))[0] : null;
  if (!cl && tel.length === 10) { const l = await leer(`/clients?whatsapp_digitos=like.*${tel}&select=${SEL}&limit=2`); if (l.length === 1) cl = l[0]; }
  if (!cl) return Response.json({ ok: true, cliente: null });
  const duenio = cl.vendedor_id || (await leer(`/profiles?role=eq.admin&select=id&order=created_at.asc&limit=1`))[0]?.id || null;
  if (duenio === u.id) return Response.json({ ok: true, cliente: null });
  const [perfil, enCurso] = await Promise.all([
    duenio ? leer(`/profiles?id=eq.${duenio}&select=nombre`) : [],
    leer(`/operations?client_id=eq.${cl.id}&status=not.in.(cancelada,operacion_cerrada)&delivery_completed_at=is.null&select=id,operation_code,status,eta,channel&order=created_at.desc&limit=6`),
  ]);
  const p = perfil[0] || null;
  const ops = enCurso.map((o) => ({ id: o.id, code: o.operation_code, status: o.status, eta: o.eta || null, channel: o.channel || null, entregada: false }));
  return Response.json({ ok: true, cliente: { ops, nombre: [cl.first_name, cl.last_name].filter(Boolean).join(" ").trim() || cl.company_name || "", client_code: cl.client_code || "", de: String(p?.nombre || "").trim().split(/\s+/)[0] || "otro vendedor" } });
}
