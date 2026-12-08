// /api/crm/mails — CRM → Mails (08/12/2026): la secuencia de mails a la base de clientes.
// La ven y la manejan el admin y el vendedor: editar los textos, activarla o pausarla, mandarse una
// prueba y dar de baja a alguien. El tope de mails por día lo cambia solo el admin.
import { usuarioConRol } from "../../../../lib/auth-server";
import { enviarEmail } from "../../../../lib/email";
import { sb, leerAjustes, guardarAjustes, numeros, mandarTanda, revisarRespuestas, armarMail, tieneLink } from "../../../../lib/crm-mails";

export const maxDuration = 60;
export const dynamic = "force-dynamic";
const mal = (error, status = 400) => Response.json({ error }, { status });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function quien(req) {
  const u = await usuarioConRol(req);
  return u && (u.role === "admin" || u.esVendedor) ? u : null;
}

async function estado() {
  const [ajustes, n, pasos, resp, ult] = await Promise.all([
    leerAjustes(), numeros(),
    sb("/crm_mail_pasos?select=orden,asunto,cuerpo,espera_dias,activo&order=orden.asc").then((r) => r.json()),
    sb("/crm_mail_personas?estado=eq.respondio&select=client_id,ultimo_paso,respondio_at,respuesta,motivo,clients(first_name,last_name,email,whatsapp)&order=respondio_at.desc&limit=60").then((r) => r.json()),
    sb("/crm_mail_envios?select=client_id,paso,email,enviado_at,ok,clients(first_name,last_name)&order=enviado_at.desc&limit=40").then((r) => r.json()),
  ]);
  // La ficha del CRM de quien respondió (si tiene WhatsApp cargado), para abrirle el chat.
  const ids = (Array.isArray(resp) ? resp : []).map((p) => p.client_id);
  const contactos = ids.length ? await sb(`/crm_contacts?client_id=in.(${ids.join(",")})&select=id,client_id`).then((r) => r.json()).catch(() => []) : [];
  const porCliente = Object.fromEntries((Array.isArray(contactos) ? contactos : []).map((c) => [c.client_id, c.id]));
  return {
    ajustes: { activa: !!ajustes.activa, tope: Number(ajustes.tope) || 0 },
    numeros: n || {},
    pasos: Array.isArray(pasos) ? pasos : [],
    respondieron: (Array.isArray(resp) ? resp : []).map((p) => ({ ...p, contact_id: porCliente[p.client_id] || null })),
    ultimos: Array.isArray(ult) ? ult : [],
  };
}

export async function GET(req) {
  try {
    if (!(await quien(req))) return mal("Sin permiso", 403);
    return Response.json(await estado());
  } catch (e) { return mal(e.message, 500); }
}

export async function POST(req) {
  try {
    const u = await quien(req);
    if (!u) return mal("Sin permiso", 403);
    const b = await req.json().catch(() => ({}));
    const accion = String(b.accion || "");

    if (accion === "paso") {
      const orden = Number(b.orden);
      if (!(orden >= 1 && orden <= 12)) return mal("Paso inválido");
      const asunto = String(b.asunto || "").replace(/\s+/g, " ").trim().slice(0, 140);
      const cuerpo = String(b.cuerpo || "").replace(/\r/g, "").trim().slice(0, 4000);
      if (tieneLink(asunto) || tieneLink(cuerpo)) return mal("El mail no puede llevar links");
      const espera_dias = Math.max(0, Math.min(90, Math.round(Number(b.espera_dias) || 0)));
      const r = await sb("/crm_mail_pasos?on_conflict=orden", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ orden, asunto, cuerpo, espera_dias, activo: b.activo !== false, updated_at: new Date().toISOString(), updated_by: u.id }) });
      if (!r.ok) return mal("No se pudo guardar");
    } else if (accion === "quitar_paso") {
      // Solo el último, para no dejar huecos en la numeración.
      const pasos = await sb("/crm_mail_pasos?select=orden&order=orden.desc&limit=1").then((r) => r.json());
      const ult = pasos?.[0]?.orden;
      if (!ult || Number(b.orden) !== ult) return mal("Solo se puede quitar el último mail");
      const usado = await sb(`/crm_mail_envios?paso=eq.${ult}&select=id&limit=1`).then((r) => r.json());
      if (Array.isArray(usado) && usado.length) return mal("Ese mail ya se envió: apagalo en vez de quitarlo");
      await sb(`/crm_mail_pasos?orden=eq.${ult}`, { method: "DELETE" });
    } else if (accion === "activar") {
      if (b.activa) {
        const pasos = await sb("/crm_mail_pasos?activo=is.true&select=asunto,cuerpo").then((r) => r.json());
        if (!Array.isArray(pasos) || !pasos.some((p) => p.asunto?.trim() && p.cuerpo?.trim())) return mal("Cargá al menos un mail antes de activar");
      }
      await guardarAjustes({ activa: !!b.activa, [b.activa ? "activada_por" : "pausada_por"]: u.email });
    } else if (accion === "tope") {
      if (u.role !== "admin") return mal("Sin permiso", 403);
      const tope = Math.round(Number(b.tope));
      if (!(tope >= 0 && tope <= 2000)) return mal("Tope inválido");
      await guardarAjustes({ tope });
    } else if (accion === "prueba") {
      const p = await sb(`/crm_mail_pasos?orden=eq.${Number(b.orden)}&select=orden,asunto,cuerpo`).then((r) => r.json());
      if (!p?.[0]?.asunto?.trim() || !p[0].cuerpo?.trim()) return mal("Guardá el asunto y el texto primero");
      const m = armarMail(p[0], (u.email || "").split("@")[0], null);
      const r = await enviarEmail({ to: u.email, subject: m.asunto, html: m.html, text: m.text, trigger: "secuencia_prueba", reply_to: "info@argencargo.com.ar" });
      if (!r.ok) return mal("No se pudo enviar la prueba");
      return Response.json({ ok: true, a: u.email });
    } else if (accion === "tanda") {
      const [r] = await Promise.all([mandarTanda(), revisarRespuestas().catch(() => null)]);
      return Response.json({ ok: true, tanda: r, ...(await estado()) });
    } else if (accion === "baja" || accion === "seguir") {
      if (!UUID.test(String(b.client_id || ""))) return mal("Falta la persona");
      if (accion === "baja") {
        await sb(`/clients?id=eq.${b.client_id}`, { method: "PATCH", body: JSON.stringify({ marketing_opt_out: true }) });
        await sb(`/crm_mail_personas?client_id=eq.${b.client_id}`, { method: "PATCH", body: JSON.stringify({ motivo: "baja" }) });
      } else {
        // Vuelve a recibir la secuencia desde donde había quedado.
        await sb(`/crm_mail_personas?client_id=eq.${b.client_id}`, { method: "PATCH", body: JSON.stringify({ estado: "activa", respondio_at: null, respuesta: null, motivo: null }) });
      }
    } else return mal("Acción inválida");

    return Response.json({ ok: true, ...(await estado()) });
  } catch (e) { return mal(e.message, 500); }
}
