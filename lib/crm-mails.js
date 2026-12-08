// CRM → Mails (08/12/2026): la secuencia de mails a la base de clientes.
// Sale de a pocos por día (tope del panel) sin pasarse del cupo de la cuenta de Resend, que comparte
// con los avisos operativos (arribos, retiros, bultos): esos van primero, así que se les deja lugar.
// Los mails van en texto simple, sin links en el cuerpo; la baja va en el encabezado del correo y
// respondiendo BAJA. Quien responde sale de la secuencia.
import { enviarEmail } from "./email";
import { gm, hdr } from "./gmail";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const sbh = (extra = {}) => { const k = process.env.SUPABASE_SERVICE_ROLE; return { apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json", ...extra }; };
export const sb = (p, o = {}) => fetch(`${SB_URL}/rest/v1${p}`, { ...o, headers: sbh(o.headers || {}), cache: "no-store" });
const rpc = (fn, body = {}) => sb(`/rpc/${fn}`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());

export const AJUSTES_BASE = { activa: false, tope: 55, limite: 100, limite_mes: 3000 };
const RESERVA_DIA = 35;   // mails del día que se guardan para los avisos operativos
const RESERVA_MES = 400;  // ídem, del mes
const POR_CORRIDA = 70;   // Resend acepta 2 por segundo: 70 mails espaciados entran en un minuto
const PIE = "Si no querés recibir más estos mails, respondé BAJA.";
const SITIO = "https://www.argencargo.com.ar";

export async function leerAjustes() {
  const r = await sb("/crm_ajustes?clave=eq.mails&select=valor").then((x) => x.json()).catch(() => []);
  return { ...AJUSTES_BASE, ...((Array.isArray(r) && r[0]?.valor) || {}) };
}
export async function guardarAjustes(cambios) {
  const valor = { ...(await leerAjustes()), ...cambios };
  await sb("/crm_ajustes?on_conflict=clave", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ clave: "mails", valor, updated_at: new Date().toISOString() }) });
  return valor;
}
export const numeros = () => rpc("crm_mail_numeros");

// El mail no lleva links (pedido de Bautista): se rechaza al guardar.
export const tieneLink = (t) => /(https?:\/\/|www\.)\S+/i.test(String(t || ""));

const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const primerNombre = (n) => { const p = String(n || "").trim().split(/\s+/)[0] || ""; return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : ""; };
const poner = (t, nombre) => String(t || "").replace(/\{\s*nombre\s*\}/gi, nombre).replace(/[ \t]+([,.!?])/g, "$1").trim();

// Arma el mail de un paso para una persona: asunto, texto plano y el mismo texto en HTML sin adornos.
export function armarMail(paso, nombre, clientId) {
  const n = primerNombre(nombre);
  const asunto = poner(paso.asunto, n);
  const cuerpo = poner(paso.cuerpo, n).replace(/\r/g, "");
  const text = `${cuerpo}\n\n${PIE}`;
  const parrafos = cuerpo.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a">${parrafos}<p style="margin:22px 0 0;font-size:12px;color:#8a8f98">${PIE}</p></div>`;
  const headers = clientId ? { "List-Unsubscribe": `<${SITIO}/api/marketing/optout?cid=${clientId}>, <mailto:info@argencargo.com.ar?subject=BAJA>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : null;
  return { asunto, text, html, headers };
}

const hoyFeriado = async () => {
  const hoy = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const r = await sb(`/holidays_calendar?country=eq.argentina&start_date=lte.${hoy}&end_date=gte.${hoy}&select=id&limit=1`).then((x) => x.json()).catch(() => []);
  return Array.isArray(r) && r.length > 0;
};
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

// Manda la tanda que toca. Respeta: la secuencia activa, el tope del día, el cupo de la cuenta (día y
// mes, dejando lugar a los avisos operativos) y cuántos entran en una corrida.
export async function mandarTanda() {
  const aj = await leerAjustes();
  if (!aj.activa) return { ok: true, enviados: 0, motivo: "pausada" };
  const n = await numeros();
  const lugar = Math.min(
    Number(aj.tope) - Number(n.hoy || 0),
    Number(aj.limite) - RESERVA_DIA - Number(n.cuenta_hoy || 0),
    Number(aj.limite_mes) - RESERVA_MES - Number(n.cuenta_mes || 0),
    POR_CORRIDA,
  );
  if (!(lugar > 0)) return { ok: true, enviados: 0, motivo: Number(aj.tope) - Number(n.hoy || 0) <= 0 ? "tope del día" : "cupo de la cuenta" };
  const cola = await rpc("crm_mail_cola", { p_limite: lugar });
  if (!Array.isArray(cola)) return { ok: false, enviados: 0, error: cola?.message || "No se pudo armar la tanda" };
  let enviados = 0, fallidos = 0, corte = null;
  for (const f of cola) {
    const m = armarMail(f, f.nombre, f.client_id);
    const r = await enviarEmail({ to: f.email, subject: m.asunto, html: m.html, text: m.text, headers: m.headers, trigger: `secuencia:${f.paso}`, client_id: f.client_id, reply_to: "info@argencargo.com.ar" });
    // Cupo o límite de velocidad de Resend: se corta la tanda sin anotar nada (se reintenta en la próxima).
    if (!r.ok && (r.status === 429 || r.status === 0 || r.status >= 500 || /quota|rate.?limit/i.test(r.error || ""))) { corte = r.error || `HTTP ${r.status}`; break; }
    await rpc("crm_mail_registrar", { p_client: f.client_id, p_paso: f.paso, p_email: f.email, p_ok: !!r.ok, p_error: r.ok ? null : r.error });
    if (r.ok) enviados++; else fallidos++;
    await pausa(600);
  }
  return { ok: true, enviados, fallidos, corte, quedaban: cola.length - enviados - fallidos };
}

// Respuestas: mira lo que entró a la casilla desde la última revisión y marca a quien contestó.
export async function revisarRespuestas() {
  const ult = await sb("/crm_ajustes?clave=eq.mails_revisado&select=valor").then((x) => x.json()).then((r) => r?.[0]?.valor?.at || null).catch(() => null);
  const desde = Math.floor((ult ? new Date(ult).getTime() : Date.now() - 3 * 864e5) / 1000) - 600;
  const ahora = new Date().toISOString();
  const lista = await gm(`/messages?q=${encodeURIComponent(`in:inbox after:${desde}`)}&maxResults=80`);
  const ids = (lista.messages || []).map((m) => m.id);
  const filas = [];
  for (let i = 0; i < ids.length; i += 8) {
    const lote = await Promise.all(ids.slice(i, i + 8).map((id) => gm(`/messages/${id}?format=metadata&metadataHeaders=From`).catch(() => null)));
    for (const m of lote) {
      if (!m) continue;
      const de = hdr(m.payload?.headers, "From");
      const email = (de.match(/<([^>]+)>/)?.[1] || de).trim().toLowerCase();
      if (email.includes("@")) filas.push({ email, at: new Date(Number(m.internalDate) || Date.now()).toISOString(), texto: m.snippet || "" });
    }
  }
  const marcadas = filas.length ? await rpc("crm_mail_respuestas", { p: filas }) : 0;
  await sb("/crm_ajustes?on_conflict=clave", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ clave: "mails_revisado", valor: { at: ahora }, updated_at: ahora }) });
  return { revisados: filas.length, marcadas: Number(marcadas) || 0 };
}

export const esDiaHabil = async () => {
  const d = new Date(Date.now() - 3 * 3600000).getUTCDay();
  return d >= 1 && d <= 5 && !(await hoyFeriado());
};
