// POST /api/presupuesto/[token]/cuenta  { email, password }
// El cliente crea SU cuenta del portal desde el link del presupuesto (15/12/2026). Cuando avanza con
// Marítimo Carga LCL/FCL la operación nace sola, aunque sea alguien que todavía no era cliente: en ese
// caso la ficha se crea mínima (nombre + WhatsApp) y sin cuenta. Desde acá la cuenta queda atada a esa
// ficha, así entra al portal y ve su importación (si se registrara por el portal se duplicaría la ficha).
// Mismo armado que /api/cotizacion/[token]/cuenta (Gestión Integral). Solo funciona si la cotización ya
// tiene operación y la ficha todavía no tiene cuenta.
import { cuentaDeCotizacion, avisarAdmins } from "../../../../../lib/op-desde-cotizacion";

export const dynamic = "force-dynamic";
const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";

export async function POST(req, { params }) {
  const SB = process.env.SUPABASE_SERVICE_ROLE;
  if (!SB) return Response.json({ error: "Server config missing" }, { status: 500 });
  const sb = async (path, init = {}) => {
    const r = await fetch(`${SB_URL}${path}`, { ...init, cache: "no-store", headers: { apikey: SB, Authorization: `Bearer ${SB}`, "Content-Type": "application/json", ...(init.headers || {}) } });
    const txt = await r.text(); let body = null; try { body = JSON.parse(txt); } catch {}
    return { status: r.status, body };
  };
  const { token } = await params;
  let b = {}; try { b = await req.json(); } catch {}
  const email = String(b.email || "").trim().toLowerCase();
  const password = String(b.password || "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return Response.json({ error: "Revisá el email" }, { status: 400 });
  if (password.length < 6) return Response.json({ error: "La contraseña tiene que tener al menos 6 caracteres" }, { status: 400 });

  const q = await sb(`/rest/v1/quotes?public_token=eq.${encodeURIComponent(token || "")}&select=id,operation_id&limit=1`);
  const quote = Array.isArray(q.body) ? q.body[0] : null;
  if (!quote) return Response.json({ error: "Cotización no encontrada" }, { status: 404 });
  const { operacion, cliente: cl } = await cuentaDeCotizacion(quote);
  if (!cl) return Response.json({ error: "Primero confirmá la cotización" }, { status: 400 });
  if (cl.auth_user_id) return Response.json({ error: "Ya tenés cuenta. Entrá al portal.", tiene_cuenta: true }, { status: 409 });

  const u = await sb(`/auth/v1/admin/users`, { method: "POST", body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { role: "cliente", first_name: cl.first_name || "", last_name: cl.last_name || "" } }) });
  if (u.status >= 400 || !u.body?.id) {
    const ya = /already|registered|exists/i.test(JSON.stringify(u.body || ""));
    if (!ya) console.error("[presupuesto/cuenta] alta de usuario", u.status, JSON.stringify(u.body || "").slice(0, 200));
    return Response.json({ error: ya ? "Ese email ya tiene una cuenta. Entrá al portal con él o usá otro email." : "No se pudo crear la cuenta. Escribinos por WhatsApp y lo resolvemos." }, { status: ya ? 409 : 500 });
  }
  const uid = u.body.id;
  // Ata la cuenta a la ficha solo si sigue sin cuenta: si dos lo hacen a la vez, gana uno y el otro se deshace.
  const link = await sb(`/rest/v1/clients?id=eq.${cl.id}&auth_user_id=is.null`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ auth_user_id: uid, ...(!cl.email || cl.email === "—" ? { email } : {}) }) });
  if (!Array.isArray(link.body) || !link.body.length) {
    await sb(`/auth/v1/admin/users/${uid}`, { method: "DELETE" });
    if (link.status >= 400) console.error("[presupuesto/cuenta] atar ficha", link.status, JSON.stringify(link.body || "").slice(0, 200));
    return Response.json(link.status >= 400 ? { error: "No se pudo crear la cuenta. Escribinos por WhatsApp y lo resolvemos." } : { error: "Ya tenés cuenta. Entrá al portal.", tiene_cuenta: true }, { status: link.status >= 400 ? 500 : 409 });
  }
  // El perfil lo crea el trigger de alta; por las dudas, se asegura.
  const p = await sb(`/rest/v1/profiles?id=eq.${uid}&select=id`);
  if (!Array.isArray(p.body) || !p.body.length) await sb(`/rest/v1/profiles`, { method: "POST", body: JSON.stringify({ id: uid, role: "cliente", email }) });

  await avisarAdmins({ title: `👤 Cuenta creada · ${cl.client_code || ""}`.trim(), body: `${`${cl.first_name || ""} ${cl.last_name && cl.last_name !== "—" ? cl.last_name : ""}`.trim() || "El cliente"} creó su cuenta del portal desde el presupuesto${operacion ? ` (${operacion})` : ""}.` }).catch(() => null);
  return Response.json({ ok: true });
}
