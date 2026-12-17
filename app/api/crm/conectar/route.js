// /api/crm/conectar — alta del número comercial en el CRM (coexistencia, 30/10/2026).
//
// POST {code, phone_number_id, waba_id, business_id} → lo manda el navegador al terminar el
// Embedded Signup de Meta (app/crm/page.js). Pasos, cada uno informado por separado:
//   1. cambia el code por un token de negocio (no vence; queda en crm_numbers, que solo lee el servidor)
//   2. suscribe la app a la WABA nueva (si no, Meta no manda los webhooks de ese número)
//   3. se asegura de que la app esté suscripta a los campos del CRM (ecos, agenda, historial, cuenta)
//   4. pide la agenda y los últimos 6 meses de chats (Meta deja pedirlos una sola vez, dentro de las 24 h)
//   5. lee el número y lo guarda
// POST {accion:"reintentar", phone_number_id} → repite 2, 3 y 5 con el token guardado.
// POST {accion:"propia", waba_id?} → el número ya quedó conectado desde el celu pero el alta de Meta no
//   devolvió code porque la cuenta de WhatsApp está en el MISMO portfolio que la app (error 3441128,
//   23/11/2026: "is in the business portfolio of the app you're connecting to"). No hace falta
//   compartirla: el token permanente del usuario del sistema ya la ve. Se busca el número en las cuentas
//   del portfolio y se hacen los pasos 2 a 5 con ese token.
// GET → estado para la pantalla Conexión (sin el token).
//
// Env: NEXT_PUBLIC_META_APP_ID (id de la app de Meta) · la clave secreta de esa app es alguna de
// WA_APP_SECRET / META_APP_SECRET / IG_APP_SECRET (se prueban en orden) · WA_VERIFY_TOKEN · PUBLIC_BASE_URL
import { usuarioConRol } from "../../../../lib/auth-server";
import { GRAPH_CRM, tokenVigente, tokenPermanenteSirve } from "../../../../lib/crm-wa";
import { adsConfigured, probarCuenta } from "../../../../lib/meta-ads";

export const maxDuration = 60;
const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const APP_ID = () => process.env.NEXT_PUBLIC_META_APP_ID || "";
const SECRETOS = () => [process.env.WA_APP_SECRET, process.env.META_APP_SECRET, process.env.IG_APP_SECRET].filter(Boolean);
const CAMPOS = ["messages", "smb_message_echoes", "smb_app_state_sync", "history", "account_update"];

const sbh = () => { const k = process.env.SUPABASE_SERVICE_ROLE; return { apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json" }; };
async function graph(path, { token, method = "GET", body, form } = {}) {
  const r = await fetch(`${GRAPH_CRM}/${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : form ? new URLSearchParams(form) : undefined });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(d?.error?.message ? `${d.error.message} (código ${d.error.code}${d.error.error_subcode ? "/" + d.error.error_subcode : ""})` : `HTTP ${r.status}`);
  return d;
}
const numeroGuardado = async (pid) => (await fetch(`${SB_URL}/rest/v1/crm_numbers?phone_number_id=eq.${encodeURIComponent(pid)}&select=*`, { headers: sbh(), cache: "no-store" }).then((r) => r.json()).catch(() => []))?.[0] || null;

// 1. code → token de negocio. Se prueba cada clave secreta cargada hasta dar con la de esta app.
async function canjear(code) {
  let ultimo = "sin clave secreta cargada";
  for (const secret of SECRETOS()) {
    try {
      const d = await graph(`oauth/access_token?client_id=${APP_ID()}&client_secret=${secret}&code=${encodeURIComponent(code)}`);
      if (d?.access_token) return { token: d.access_token, secret };
    } catch (e) { ultimo = e.message; }
  }
  throw new Error(ultimo);
}

// 3. Campos del webhook de la app (a nivel app, para todas las WABAs). Lee los actuales y agrega los que faltan.
async function asegurarCampos(secret) {
  const appToken = `${APP_ID()}|${secret}`;
  const d = await graph(`${APP_ID()}/subscriptions?access_token=${appToken}`);
  const wa = (d?.data || []).find((s) => s.object === "whatsapp_business_account");
  const tiene = (wa?.fields || []).map((f) => (typeof f === "string" ? f : f.name));
  const faltan = CAMPOS.filter((c) => !tiene.includes(c));
  if (!faltan.length) return { campos: tiene, agregados: [] };
  const callback = wa?.callback_url || `${process.env.PUBLIC_BASE_URL || "https://www.argencargo.com.ar"}/api/bot/whatsapp`;
  await graph(`${APP_ID()}/subscriptions`, { method: "POST", form: { access_token: appToken, object: "whatsapp_business_account", callback_url: callback, verify_token: process.env.WA_VERIFY_TOKEN || "", fields: [...new Set([...tiene, ...CAMPOS])].join(","), include_values: "true" } });
  return { campos: [...new Set([...tiene, ...CAMPOS])], agregados: faltan, callback };
}

async function pasosComunes(token, secret, waba_id, phone_number_id, pasos) {
  try { await graph(`${waba_id}/subscribed_apps`, { token, method: "POST" }); pasos.push({ k: "suscripcion", ok: true, t: "App suscripta a la cuenta de WhatsApp del número" }); }
  catch (e) { pasos.push({ k: "suscripcion", ok: false, t: `No se pudo suscribir la app a la cuenta: ${e.message}` }); }
  if (secret) {
    try { const c = await asegurarCampos(secret); pasos.push({ k: "campos", ok: true, t: c.agregados.length ? `Campos del webhook agregados: ${c.agregados.join(", ")}` : "Campos del webhook ya estaban", campos: c.campos }); }
    catch (e) { pasos.push({ k: "campos", ok: false, t: `No se pudieron revisar los campos del webhook: ${e.message}` }); }
  }
  let info = null;
  try { info = await graph(`${phone_number_id}?fields=display_phone_number,verified_name,is_on_biz_app,platform_type,quality_rating`, { token }); pasos.push({ k: "numero", ok: true, t: `Número ${info.display_phone_number || ""} · ${info.is_on_biz_app ? "sigue en la app del celu" : "NO figura en la app del celu"} · ${info.platform_type || ""}` }); }
  catch (e) { pasos.push({ k: "numero", ok: false, t: `No se pudo leer el número: ${e.message}` }); }
  return info;
}

// 4. Agenda e historial: Meta deja pedir cada uno una sola vez (y dentro de las 24 h del alta).
async function pedirSync(token, phone_number_id, pasos, ya = {}) {
  const sync = {}; const ahora = new Date().toISOString();
  for (const tipo of ["smb_app_state_sync", "history"]) {
    const nombre = tipo === "history" ? "Historial de chats" : "Agenda";
    if (ya[tipo]) { pasos.push({ k: tipo, ok: true, t: `${nombre}: ya se había pedido` }); continue; }
    try { const d = await graph(`${phone_number_id}/smb_app_data`, { token, method: "POST", body: { messaging_product: "whatsapp", sync_type: tipo } }); sync[tipo] = ahora; pasos.push({ k: tipo, ok: true, t: `${nombre} pedido${d?.request_id ? ` (pedido ${d.request_id})` : ""}` }); }
    catch (e) { pasos.push({ k: tipo, ok: false, t: `${nombre}: ${e.message}` }); }
  }
  return sync;
}

// Cuentas de WhatsApp que ve el token permanente, por tres caminos (el que ande): la que se pasa a mano,
// las que figuran en los permisos del token y las del portfolio dueño de la cuenta del bot.
async function cuentasVisibles(token, secret, wabaManual, pasos) {
  const ids = new Set(); const notas = [];
  if (wabaManual) ids.add(String(wabaManual));
  if (secret) {
    try { const d = await graph(`debug_token?input_token=${encodeURIComponent(token)}&access_token=${APP_ID()}|${secret}`); for (const g of d?.data?.granular_scopes || []) if (String(g.scope || "").startsWith("whatsapp_business")) for (const t of g.target_ids || []) ids.add(String(t)); }
    catch (e) { notas.push(`permisos del token: ${e.message}`); }
  }
  const wabaBot = process.env.WA_WABA_ID || "1010822298672112";
  try {
    const d = await graph(`${wabaBot}?fields=owner_business_info`, { token });
    const biz = d?.owner_business_info?.id;
    if (biz) { const l = await graph(`${biz}/owned_whatsapp_business_accounts?fields=id,name&limit=100`, { token }); for (const w of l?.data || []) ids.add(String(w.id)); }
  } catch (e) { notas.push(`cuentas del portfolio: ${e.message}`); }
  if (notas.length) pasos.push({ k: "busqueda", ok: true, t: `Búsqueda parcial (${notas.join(" · ")})` });
  return [...ids];
}

export async function POST(req) {
  const u = await usuarioConRol(req, ["admin"]);
  if (!u) return Response.json({ error: "No autorizado" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const pasos = [];
  const ahora = new Date().toISOString();
  // Conectado desde la ficha de un vendedor: el número nace a su nombre.
  let deVendedor = null;
  if (/^[0-9a-f-]{36}$/i.test(String(b.vendedor || ""))) {
    const v = await fetch(`${SB_URL}/rest/v1/profiles?id=eq.${b.vendedor}&select=id,role,is_vendedor`, { headers: sbh(), cache: "no-store" }).then((r) => r.json()).catch(() => []);
    if (Array.isArray(v) && v[0] && (v[0].role === "admin" || v[0].is_vendedor)) deVendedor = v[0].id;
  }
  const aNombre = deVendedor ? { vendedor_id: deVendedor } : {};

  // Encender / apagar el envío desde el sistema (tope mensual en crm_numbers.send_cap).
  if (b.accion === "envio") {
    const r = await fetch(`${SB_URL}/rest/v1/crm_numbers?phone_number_id=eq.${encodeURIComponent(b.phone_number_id || "")}`, { method: "PATCH", headers: { ...sbh(), Prefer: "return=minimal" }, body: JSON.stringify({ send_enabled: !!b.enabled, updated_at: ahora }) });
    return Response.json({ ok: r.ok });
  }
  if (b.accion === "probar_ads") return Response.json(await probarCuenta());
  if (b.accion === "reintentar") {
    const n = await numeroGuardado(b.phone_number_id);
    if (!n) return Response.json({ error: "Ese número no está guardado" }, { status: 404 });
    const token = await tokenVigente(n);
    if (!token) return Response.json({ ok: false, pasos: [{ k: "token", ok: false, t: "Ningún token sirve para este número: venció el del alta y el usuario del sistema todavía no tiene asignada esta cuenta de WhatsApp" }] });
    pasos.push({ k: "token", ok: true, t: token === process.env.WA_TOKEN ? "Usando el token permanente del usuario del sistema" : "Usando el token del alta (vence a los 60 días)" });
    const secret = SECRETOS()[0] || null;
    const info = await pasosComunes(token, secret, n.waba_id, n.phone_number_id, pasos);
    await fetch(`${SB_URL}/rest/v1/crm_numbers?phone_number_id=eq.${encodeURIComponent(n.phone_number_id)}`, { method: "PATCH", headers: { ...sbh(), Prefer: "return=minimal" }, body: JSON.stringify({ display_phone: info?.display_phone_number || n.display_phone, is_on_biz_app: info?.is_on_biz_app ?? n.is_on_biz_app, updated_at: ahora }) });
    return Response.json({ ok: pasos.every((p) => p.ok), pasos });
  }

  if (b.accion === "propia") {
    const token = process.env.WA_TOKEN;
    if (!token) return Response.json({ ok: false, pasos: [{ k: "token", ok: false, t: "Falta WA_TOKEN (el token permanente del usuario del sistema) en Vercel" }] });
    const secret = SECRETOS()[0] || null;
    const botPhone = String(process.env.WA_PHONE_ID || "");
    const cuentas = await cuentasVisibles(token, secret, b.waba_id, pasos);
    const candidatos = [];
    for (const w of cuentas) {
      try { const d = await graph(`${w}/phone_numbers?fields=id,display_phone_number,verified_name,is_on_biz_app,platform_type`, { token }); for (const n of d?.data || []) if (String(n.id) !== botPhone) candidatos.push({ ...n, waba_id: w }); }
      catch (e) { pasos.push({ k: "cuenta", ok: true, t: `Cuenta ${w}: no se pudo leer (${e.message})` }); }
    }
    pasos.push({ k: "cuentas", ok: cuentas.length > 0, t: cuentas.length ? `Cuentas de WhatsApp a la vista: ${cuentas.length} · números además del bot: ${candidatos.map((n) => `${n.display_phone_number || n.id}${n.is_on_biz_app ? " (en la app del celu)" : ""}`).join(", ") || "ninguno"}` : "El token permanente no ve ninguna cuenta de WhatsApp" });
    // Con más de un número en la cuenta se toma el que todavía no está guardado: es el que se acaba de conectar.
    const ya = await fetch(`${SB_URL}/rest/v1/crm_numbers?select=phone_number_id`, { headers: sbh(), cache: "no-store" }).then((r) => r.json()).catch(() => []);
    const guardados = new Set((Array.isArray(ya) ? ya : []).map((x) => String(x.phone_number_id)));
    const nuevos = candidatos.filter((x) => !guardados.has(String(x.id)));
    const enApp = candidatos.filter((x) => x.is_on_biz_app);
    const n = (b.phone_number_id && candidatos.find((x) => String(x.id) === String(b.phone_number_id))) || (nuevos.length === 1 ? nuevos[0] : null) || (enApp.length === 1 ? enApp[0] : null) || (candidatos.length === 1 ? candidatos[0] : null);
    if (!n) { pasos.push({ k: "numero_id", ok: false, t: candidatos.length ? "Hay más de un número posible: no elijo a ciegas" : "No aparece el número conectado. Si recién lo conectaste, puede faltar asignarle la cuenta de WhatsApp al usuario del sistema" }); return Response.json({ ok: false, pasos }); }
    const info = await pasosComunes(token, secret, n.waba_id, n.id, pasos);
    const previo = await numeroGuardado(n.id);
    const sync = await pedirSync(token, n.id, pasos, { smb_app_state_sync: previo?.sync_contacts_at, history: previo?.sync_history_at });
    const fila = { phone_number_id: n.id, waba_id: n.waba_id, display_phone: info?.display_phone_number || n.display_phone_number || null, status: "conectado", is_on_biz_app: info?.is_on_biz_app ?? n.is_on_biz_app ?? null, updated_at: ahora, ...aNombre, ...(previo ? {} : { connected_at: ahora }), ...(sync.smb_app_state_sync ? { sync_contacts_at: sync.smb_app_state_sync } : {}), ...(sync.history ? { sync_history_at: sync.history } : {}) };
    const g = await fetch(`${SB_URL}/rest/v1/crm_numbers?on_conflict=phone_number_id`, { method: "POST", headers: { ...sbh(), Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(fila) });
    pasos.push({ k: "guardado", ok: g.ok, t: g.ok ? "Número guardado en el CRM" : `No se pudo guardar el número (${g.status})` });
    return Response.json({ ok: pasos.every((p) => p.ok), pasos });
  }

  const { code, waba_id, business_id } = b;
  let phone_number_id = b.phone_number_id || null;
  if (!code || !waba_id) return Response.json({ error: "Faltan code o waba_id" }, { status: 400 });
  if (!APP_ID()) return Response.json({ error: "Falta NEXT_PUBLIC_META_APP_ID en Vercel" }, { status: 500 });

  let token, secret;
  try { ({ token, secret } = await canjear(code)); pasos.push({ k: "token", ok: true, t: "Token de negocio obtenido" }); }
  catch (e) { return Response.json({ ok: false, pasos: [{ k: "token", ok: false, t: `Meta no entregó el token: ${e.message}` }] }); }

  // En coexistencia el FINISH de Meta puede traer solo la cuenta (waba_id): el número se busca en ella.
  if (!phone_number_id) {
    try {
      const d = await graph(`${waba_id}/phone_numbers?fields=id,display_phone_number,is_on_biz_app`, { token });
      const lista = d?.data || [];
      const n = lista.find((p) => p.is_on_biz_app) || lista[0];
      if (!n?.id) throw new Error("la cuenta no tiene números");
      phone_number_id = n.id;
      pasos.push({ k: "numero_id", ok: true, t: `Número encontrado en la cuenta: ${n.display_phone_number || n.id}${lista.length > 1 ? ` (hay ${lista.length}; se tomó el que está en la app del celu)` : ""}` });
    } catch (e) { pasos.push({ k: "numero_id", ok: false, t: `No se pudo encontrar el número en la cuenta: ${e.message}` }); return Response.json({ ok: false, pasos }); }
  }

  const info = await pasosComunes(token, secret, waba_id, phone_number_id, pasos);

  // 4. Sincronizaciones (una sola vez cada una). Se piden ahora; Meta las manda por el webhook en pedazos.
  const sync = await pedirSync(token, phone_number_id, pasos);

  const fila = { phone_number_id, waba_id, business_id: business_id || null, display_phone: info?.display_phone_number || null, token, status: "conectado", connected_at: ahora, sync_contacts_at: sync.smb_app_state_sync || null, sync_history_at: sync.history || null, is_on_biz_app: info?.is_on_biz_app ?? null, updated_at: ahora, ...aNombre };
  const g = await fetch(`${SB_URL}/rest/v1/crm_numbers?on_conflict=phone_number_id`, { method: "POST", headers: { ...sbh(), Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(fila) });
  pasos.push({ k: "guardado", ok: g.ok, t: g.ok ? "Número guardado en el CRM" : `No se pudo guardar el número (${g.status})` });
  return Response.json({ ok: pasos.every((p) => p.ok), pasos });
}

async function contar(tabla) {
  const r = await fetch(`${SB_URL}/rest/v1/${tabla}?select=id&limit=1`, { headers: { ...sbh(), Prefer: "count=exact" }, cache: "no-store" });
  const cr = r.headers.get("content-range") || "";
  return Number(cr.split("/")[1]) || 0;
}

export async function GET(req) {
  const u = await usuarioConRol(req, ["admin", "empleado"]);
  if (!u) return Response.json({ error: "No autorizado" }, { status: 401 });
  // El vendedor ve solo su número, y sin los datos de la cuenta de Meta.
  if (u.esVendedor) {
    const mias = await fetch(`${SB_URL}/rest/v1/crm_numbers?select=phone_number_id,display_phone,status,send_enabled,send_month,send_count,send_cap,vendedor_id&vendedor_id=eq.${u.id}&order=connected_at.asc`, { headers: sbh(), cache: "no-store" }).then((r) => r.json()).catch(() => []);
    return Response.json({ numeros: Array.isArray(mias) ? mias : [] });
  }
  const [numeros, contactos, mensajes] = await Promise.all([
    fetch(`${SB_URL}/rest/v1/crm_numbers?select=phone_number_id,waba_id,business_id,display_phone,status,disconnect_reason,connected_at,disconnected_at,sync_contacts_at,sync_history_at,history_progress,is_on_biz_app,send_enabled,send_month,send_count,send_cap,vendedor_id,updated_at&order=connected_at.asc`, { headers: sbh(), cache: "no-store" }).then((r) => r.json()).catch(() => []),
    contar("crm_contacts"), contar("crm_messages"),
  ]);
  // Por número: ¿el token permanente del usuario del sistema ya le sirve? (si no, cuando venza el del alta se corta la API)
  const nums = Array.isArray(numeros) ? await Promise.all(numeros.map(async (n) => ({ ...n, token_permanente: await tokenPermanenteSirve(n) }))) : [];
  let campos = null;
  if (u.role === "admin" && APP_ID() && SECRETOS().length) {
    try { const d = await graph(`${APP_ID()}/subscriptions?access_token=${APP_ID()}|${SECRETOS()[0]}`); const wa = (d?.data || []).find((s) => s.object === "whatsapp_business_account"); campos = { callback: wa?.callback_url || null, fields: (wa?.fields || []).map((f) => (typeof f === "string" ? f : f.name)), faltan: CAMPOS.filter((c) => !(wa?.fields || []).map((f) => (typeof f === "string" ? f : f.name)).includes(c)) }; }
    catch (e) { campos = { error: e.message }; }
  }
  return Response.json({ numeros: nums, contactos, mensajes, campos, env: { app_id: !!APP_ID(), config_id: !!process.env.NEXT_PUBLIC_META_ES_CONFIG_ID, secreto: SECRETOS().length > 0, wa_token: !!process.env.WA_TOKEN, ads: adsConfigured(), anthropic: !!process.env.ANTHROPIC_API_KEY } });
}
