// POST /api/crm/responder {contact_id} — "¿Qué responder?" (14/12/2026). Lee los últimos mensajes del
// chat, lo que se sabe de la persona (cargas en curso, cotizaciones, resumen) y las respuestas
// publicadas del Chatbot, y arma el borrador del próximo mensaje con la voz de Bautista. No guarda ni
// manda nada: el texto va a la caja de mensaje (WhatsApp Web por la extensión, o el chat del CRM) y lo
// manda quien atiende. Los audios, fotos y documentos no se leen.
// Va con el modelo principal y sin respaldo: el económico y el de respaldo escriben con otra voz.
// Las instrucciones y la base de respuestas son iguales en cada pedido: van con caché de prompt (5 min),
// así los toques seguidos pagan esa parte al 10 %. Por eso la base se lee en un orden fijo.
import { usuarioConRol } from "../../../../lib/auth-server";
import { callClaudeText, limpiarJson, esSinSaldo } from "../../../../lib/anthropic";
import { VOZ_BAUTI } from "../../../../lib/crm-mensaje";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const sbh = () => { const k = process.env.SUPABASE_SERVICE_ROLE; return { apikey: k, Authorization: `Bearer ${k}` }; };
const leer = (p) => fetch(`${SB_URL}/rest/v1${p}`, { headers: sbh(), cache: "no-store" }).then((r) => r.json()).then((r) => (Array.isArray(r) ? r : [])).catch(() => []);

const VISTA = { image: "[foto]", video: "[video]", audio: "[audio]", document: "[documento]", sticker: "[sticker]", location: "[ubicación]", contacts: "[contacto]", media_placeholder: "[adjunto]" };
const ar = (iso) => new Date(new Date(iso).getTime() - 3 * 3600e3);
const dos = (v) => String(v).padStart(2, "0");
const diaHora = (iso) => { const d = ar(iso); return `${dos(d.getUTCDate())}/${dos(d.getUTCMonth() + 1)} ${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())}`; };
const dia = (iso) => { const s = String(iso || ""); return s.length >= 10 ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : ""; };
const ESTADO = { pendiente: "pendiente", en_deposito_origen: "en el depósito de origen", en_preparacion: "en preparación", en_transito: "en tránsito", arribo_argentina: "arribó a Argentina", en_aduana: "en aduana", entregada: "lista para retirar" };
const via = (ch) => (/^maritimo/.test(String(ch || "")) ? "marítimo" : /^aereo/.test(String(ch || "")) ? "aéreo" : "");
const FISCAL = { responsable_inscripto: "responsable inscripto", monotributista: "monotributista", consumidor_final: "consumidor final" };

const SCHEMA = { type: "object", additionalProperties: false, required: ["texto", "aviso"], properties: { texto: { type: "string" }, aviso: { type: "string" } } };

const sistema = (base) => `Trabajás en Argencargo, una empresa argentina que importa mercadería de China y Estados Unidos para sus clientes (courier aéreo y marítimo). Te paso un chat de WhatsApp entre quien atiende ("Nosotros") y una persona ("Cliente"), lo que se sabe de esa persona y la base de respuestas de la empresa. Escribí el borrador del próximo mensaje que mandamos nosotros.

Qué contestar:
- Respondé lo último que dijo el cliente y todavía no tiene respuesta (pueden ser varios mensajes seguidos). Si lo último del chat es nuestro, escribí un mensaje corto que siga la charla donde quedó.
- Los datos de la empresa (requisitos, plazos, formas de pago, cómo se trabaja) salen SOLO de la base de respuestas, del chat y de los datos de la persona. No inventes precios, plazos, fechas, tarifas ni requisitos. Si para contestar hace falta un dato que no está, el mensaje pide lo que falta o dice que lo revisás y le confirmás.
- Si el cliente pregunta algo que la base contesta, usá esa respuesta adaptada a lo que preguntó: solo la parte que hace falta, no la base entera.
- No cotices ni des precios nuevos: si pide una cotización, pedile lo que falte para cotizar o decile que se la pasás.
- Seguí el hilo: no saludes de nuevo si la charla ya viene en curso, no repitas lo que ya se dijo y no te presentes.
- Los audios, fotos y documentos no los podés ver (aparecen como [audio], [foto], [documento]). Si lo último del cliente es un audio o un archivo y no hay texto que alcance para contestar, dejá "texto" vacío y explicalo en "aviso".

Cómo escribir:
${VOZ_BAUTI}
- Es un mensaje de WhatsApp: corto, como mucho cuatro o cinco renglones, un renglón por idea. Sin markdown, sin asteriscos y sin listas.

Devolvé:
- texto: el mensaje listo para pegar en WhatsApp (vacío si no se puede armar).
- aviso: una nota corta para quien atiende, solo si hace falta (por ejemplo "confirmá la fecha antes de mandar" o "lo último es un audio, no lo pude escuchar"). Máximo 90 caracteres. Si no hace falta, vacío.

BASE DE RESPUESTAS DE LA EMPRESA
${base || "(vacía)"}`;

export async function POST(req) {
  const u = await usuarioConRol(req);
  if (!u) return Response.json({ error: "Sin permiso" }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  if (!/^[0-9a-f-]{36}$/i.test(String(b.contact_id || ""))) return Response.json({ error: "Falta el contacto" }, { status: 400 });
  const con = (await leer(`/crm_contacts?id=eq.${b.contact_id}&select=id,name,wa_name,client_id,stage,summary,pending`))[0];
  if (!con) return Response.json({ error: "Contacto inexistente" }, { status: 404 });

  const deQuien = con.client_id ? `or=(client_id.eq.${con.client_id},crm_contact_id.eq.${con.id})` : `crm_contact_id=eq.${con.id}`;
  const [msgs, base, cliente, ops, cots] = await Promise.all([
    leer(`/crm_messages?contact_id=eq.${con.id}&deleted=is.false&type=not.in.(reaction,revoke,edit,unsupported)&select=direction,type,text,ts&order=ts.desc&limit=40`),
    leer(`/crm_respuestas?estado=eq.publicada&select=categoria,pregunta,respuesta&order=categoria.asc,orden.asc,created_at.asc,id.asc`),
    con.client_id ? leer(`/clients?id=eq.${con.client_id}&select=first_name,last_name,tax_condition`) : [],
    con.client_id ? leer(`/operations?client_id=eq.${con.client_id}&status=not.in.(cancelada,operacion_cerrada)&delivery_completed_at=is.null&select=operation_code,status,channel,description,eta&order=created_at.desc&limit=6`) : [],
    leer(`/quotes?${deQuien}&select=quote_number,status,created_at,channel_name&order=created_at.desc&limit=3`),
  ]);
  if (!msgs.length) return Response.json({ error: "Este chat no tiene mensajes guardados" }, { status: 404 });

  const cl = cliente[0];
  const nombre = (cl ? `${cl.first_name || ""} ${cl.last_name || ""}`.trim() : "") || con.name || con.wa_name || "";
  const persona = [
    `Nombre: ${nombre || "no se sabe"}`,
    cl ? `Ya es cliente${FISCAL[cl.tax_condition] ? ` (${FISCAL[cl.tax_condition]})` : ""}` : "Todavía no es cliente",
    ops.length ? `Cargas en curso:\n${ops.map((o) => `- ${[o.operation_code, via(o.channel), ESTADO[o.status] || o.status, o.eta ? `llega aprox. el ${dia(o.eta)}` : "", o.description ? `"${String(o.description).slice(0, 60)}"` : ""].filter(Boolean).join(" · ")}`).join("\n")}` : "",
    cots.length ? `Cotizaciones que se le pasaron:\n${cots.map((q) => `- ${[q.quote_number ? `AGC-${String(q.quote_number).padStart(5, "0")}` : "", dia(q.created_at), q.channel_name || ""].filter(Boolean).join(" · ")}`).join("\n")}` : "",
    con.summary ? `Resumen de la charla hasta ahora: ${String(con.summary).slice(0, 900)}` : "",
    con.pending ? `Pendiente anotado: ${String(con.pending).slice(0, 300)}` : "",
  ].filter(Boolean).join("\n");
  const baseTxt = base.map((r) => `[${r.categoria || "General"}] ${String(r.pregunta || "").trim()}\n${String(r.respuesta || "").trim()}`).join("\n\n").slice(0, 40000);
  const chat = [...msgs].reverse().map((m) => `[${diaHora(m.ts)}] ${m.direction === "out" ? "Nosotros" : "Cliente"}: ${String(m.text || VISTA[m.type] || `[${m.type}]`).slice(0, 2500)}`).join("\n");
  const pedido = `PERSONA\n${persona}\n\nCHAT (lo más viejo arriba; ahora son las ${diaHora(new Date().toISOString())})\n${chat}`;

  try {
    const out = await callClaudeText({ system: [{ type: "text", text: sistema(baseTxt), cache_control: { type: "ephemeral" } }], user: pedido, max_tokens: 700, json_schema: SCHEMA, feature: "crm-responder", sin_respaldo: true });
    let r = null;
    try { r = JSON.parse(limpiarJson(out)); } catch {}
    const texto = String(r?.texto || "").replace(/\*\*/g, "").trim().slice(0, 2500);
    const aviso = String(r?.aviso || "").replace(/\s+/g, " ").trim().slice(0, 140);
    if (!texto && !aviso) return Response.json({ error: "No se pudo armar una respuesta" }, { status: 502 });
    return Response.json({ ok: true, texto, aviso });
  } catch (e) {
    return Response.json({ error: esSinSaldo(e) ? "La IA no está disponible en este momento" : "No se pudo armar la respuesta" }, { status: 502 });
  }
}
