// POST /api/crm/candidatos { contact_id } o { nombre } — cuentas que pueden ser de la persona de un chat
// que no está vinculado a ningún cliente (17/12/2026). El panel de la extensión de WhatsApp Web las
// propone en vez de decir "Todavía no es cliente": quien escribe muchas veces no es el titular (un
// socio o un familiar con el mismo apellido). Solo lee; vincular lo hace quien atiende con un toque.
import { usuarioConRol } from "../../../../lib/auth-server";
import { candidatosCliente } from "../../../../lib/crm-candidatos";

export const dynamic = "force-dynamic";
const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const sbh = () => { const k = process.env.SUPABASE_SERVICE_ROLE; return { apikey: k, Authorization: `Bearer ${k}` }; };

export async function POST(req) {
  const u = await usuarioConRol(req, ["admin", "empleado"]);
  if (!u) return Response.json({ error: "No autorizado" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  let nombres = [String(b.nombre || "").slice(0, 80)];
  if (/^[0-9a-f-]{36}$/i.test(String(b.contact_id || ""))) {
    const con = await fetch(`${SB_URL}/rest/v1/crm_contacts?id=eq.${b.contact_id}&select=client_id,name,wa_name`, { headers: sbh(), cache: "no-store" }).then((r) => r.json()).then((r) => (Array.isArray(r) ? r[0] : null)).catch(() => null);
    if (!con || con.client_id) return Response.json({ ok: true, candidatos: [] });
    nombres = [con.name, con.wa_name, ...nombres];
  }
  const l = await candidatosCliente({ nombres, soloVendedor: u.esVendedor ? u.id : null, max: 3 });
  return Response.json({ ok: true, candidatos: l.map((x) => ({ id: x.id, client_code: x.code, first_name: x.first_name, last_name: x.last_name, company_name: x.company_name, nombre: x.nombre, motivo: x.motivo, importaciones: x.importaciones, en_curso: x.en_curso })) });
}
