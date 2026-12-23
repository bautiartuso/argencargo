// GET/POST /api/admin/bot — bandeja de conversaciones del bot de WhatsApp (solo admin).
//
// GET            → lista de conversaciones (cliente matcheado por WhatsApp, último mensaje,
//                  no leídos, modo humano, ventana de 24 h abierta o no).
// GET ?phone=X   → hilo completo de ese número (bot_messages) + marca como visto.
// POST {phone, action:"reply", text}   → responde por el número del bot (texto libre: solo
//                                        llega con la ventana de 24 h abierta; si Meta lo
//                                        rechaza, devuelve el motivo).
// POST {phone, action:"human", on}     → pausa (on=true) o devuelve (on=false) a Argy.
//
// Todo con service role: bot_messages no tiene policies, así que el cliente nunca la toca.

import { sendWaText, sendWaTemplate, ensureWaTemplate, uploadWaMedia, forwardWaMedia, sendWaMediaTemplate, waNumber, waTemplateText } from "../../../../lib/wa";
import { fetchDolar } from "../../../../lib/dolar";
import { armarRecordatorioPago, lineasCuenta } from "../../../../lib/recordatorio-pago";
import { igBotConfig, igTexts, igSaveTexts, igStats } from "../../../../lib/ig";
import { payloadVerificado } from "../../../../lib/auth-server";
import { avisarCoordinada } from "../../../../lib/aviso-coordinada";
import { esCuentaPropia, listaCuentasPropias, CUENTAS_PROPIAS_QUERY } from "../../../../lib/cuentas-propias";

export const maxDuration = 60;
export const runtime = "nodejs";
const BASE_URL = process.env.PUBLIC_BASE_URL || "https://www.argencargo.com.ar";

// ── Envío de un archivo por el número del bot ───────────────────────────────
// Sube a storage (bot-adjuntos) + a Meta; primero mensaje libre (gratis, con ventana de
// 24 h); si Meta lo rechaza, plantilla con adjunto (documento_adjunto / imagen_adjunta).
async function enviarArchivo({ phone, buffer, mime, filename, caption, nombreCliente, descripcion }) {
  const safe = String(filename || "archivo").replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80);
  const path = `${Date.now()}_${safe}`;
  const up = await fetch(`${SB_URL}/storage/v1/object/bot-adjuntos/${path}`, { method: "POST", headers: { Authorization: `Bearer ${SB_SERVICE}`, apikey: SB_SERVICE, "Content-Type": mime }, body: buffer });
  if (!up.ok) return { error: `No se pudo guardar el archivo (${up.status})` };
  const fileUrl = `${SB_URL}/storage/v1/object/public/bot-adjuntos/${path}`;
  const kind = /^image\//.test(mime) ? "image" : "document";
  const mediaId = await uploadWaMedia(buffer, mime, safe);
  if (!mediaId) return { error: "WhatsApp no aceptó el archivo (¿formato o tamaño?)" };
  // Con la ventana de 24 h cerrada (el cliente no escribió en el último día) el mensaje libre
  // "sale" ok pero Meta lo rechaza después por webhook ("Re-engagement message"), así que el
  // fallback a plantilla nunca se disparaba y el cliente no recibía nada (25/09/2026, Lucia).
  // Se mira la ventana ANTES: cerrada → directo a la plantilla con adjunto.
  const conv = await sb(`/bot_conversations?phone=eq.${encodeURIComponent(phone)}&select=last_user_at&limit=1`).catch(() => null);
  const lastUser = Array.isArray(conv?.body) && conv.body[0]?.last_user_at ? Date.parse(conv.body[0].last_user_at) : 0;
  const ventanaAbierta = lastUser > 0 && Date.now() - lastUser < 23.5 * 3600 * 1000;
  let r = ventanaAbierta ? await forwardWaMedia(phone, mediaId, kind, caption || "", safe) : null;
  let via = "libre";
  if (!r?.ok) {
    r = await sendWaMediaTemplate(phone, kind === "document" ? "documento_adjunto" : "imagen_adjunta", { kind, mediaId, filename: safe }, [nombreCliente || "Hola", descripcion || (caption ? caption : "un archivo")]);
    via = "plantilla";
  }
  if (!r?.ok) return { error: r?.error || "Meta rechazó el envío", url: fileUrl };
  if (via === "libre") {
    // lib/wa ya dejó la fila del envío (con wamid): se completa con el adjunto en vez de duplicarla.
    const upd = await sb(`/bot_messages?wamid=eq.${encodeURIComponent(r.id || "")}`, { method: "PATCH", body: JSON.stringify({ role: "human", content: caption || null, media_url: fileUrl, media_type: kind }) });
    if (!(Array.isArray(upd.body) && upd.body.length)) await sb(`/bot_messages`, { method: "POST", body: JSON.stringify({ phone, role: "human", content: caption || null, media_url: fileUrl, media_type: kind, wamid: r.id || null }) });
  } else {
    // La plantilla ya quedó logueada por lib/wa (texto); se agrega la URL del adjunto.
    await sb(`/bot_messages?wamid=eq.${encodeURIComponent(r.id || "")}`, { method: "PATCH", body: JSON.stringify({ media_url: fileUrl, media_type: kind }) }).catch(() => {});
  }
  await sb(`/bot_conversations?on_conflict=phone`, { method: "POST", body: JSON.stringify({ phone, admin_seen_at: new Date().toISOString(), updated_at: new Date().toISOString() }) });
  return { ok: true, url: fileUrl, via };
}

// PDF de la factura pública (misma página que ve el cliente) con Chromium en el servidor.
async function facturaPdf(token) {
  const { urlToPdf } = await import("../../../../lib/chromium");
  return urlToPdf(`${BASE_URL}/factura/${token}`);
}

const fmtNum = (pv, n) => `${String(pv).padStart(5, "0")}-${String(n).padStart(8, "0")}`;


const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const SB_SERVICE = process.env.SUPABASE_SERVICE_ROLE;

async function sb(path, opts = {}) {
  const r = await fetch(`${SB_URL}/rest/v1${path}`, {
    ...opts,
    headers: {
      apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json",
      Prefer: opts.method === "POST" ? "resolution=merge-duplicates,return=representation" : opts.method === "PATCH" ? "return=representation" : undefined,
      ...(opts.headers || {}),
    },
  });
  const t = await r.text();
  let b = null; try { b = JSON.parse(t); } catch {}
  return { status: r.status, body: b };
}

// El rol del usuario se recuerda 10 minutos por token (21/10/2026): la solapa Bot pide la lista
// cada 30 s y el chat cada 10 s, y cada pedido pagaba una consulta a profiles de más.
const _roles = new Map();
async function isAdmin(req) {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  const tok = auth.slice(7);
  const hit = _roles.get(tok);
  if (hit && Date.now() - hit.t < 10 * 60e3) return hit.ok;
  try {
    const payload = (await payloadVerificado(tok));
    if (payload.exp && payload.exp * 1000 < Date.now()) return false;
    const p = await sb(`/profiles?select=role&id=eq.${payload.sub}`);
    const ok = Array.isArray(p.body) && ["admin","empleado"].includes(p.body[0]?.role);
    _roles.set(tok, { t: Date.now(), ok });
    if (_roles.size > 200) _roles.delete(_roles.keys().next().value);
    return ok;
  } catch { return false; }
}

const digits = (s) => String(s || "").replace(/\D/g, "");
const H24 = 24 * 3600 * 1000;
const windowOpen = (lastUserAt) => !!lastUserAt && Date.now() - new Date(lastUserAt).getTime() < H24;

const rowToConv = (r) => ({
  phone: r.phone,
  client: r.client_id ? { id: r.client_id, nombre: r.client_nombre || r.client_codigo || "", codigo: r.client_codigo } : (r.label ? { id: null, nombre: r.label, codigo: null } : null),
  human_mode: !!r.human_mode,
  last_user_at: r.last_user_at,
  admin_seen_at: r.admin_seen_at,
  last_at: r.last_at || r.updated_at,
  last: r.last_role ? { role: r.last_role, content: r.last_media_type ? `📎 ${r.last_media_type === "document" ? "documento" : "imagen"}${r.last_content ? ` · ${r.last_content}` : ""}` : r.last_content } : null,
  unread: !!r.last_user_at && (!r.admin_seen_at || new Date(r.last_user_at) > new Date(r.admin_seen_at)),
  window_open: windowOpen(r.last_user_at),
});

export async function GET(req) {
  if (!(await isAdmin(req))) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!SB_SERVICE) return Response.json({ error: "Server config missing" }, { status: 500 });
  const url = new URL(req.url);
  const phone = digits(url.searchParams.get("phone"));

  // Solapa Bot → Instagram: textos editables, si está conectado y cuántas derivaciones hizo.
  if (url.searchParams.get("instagram") === "1") {
    const [cfg, textos, stats] = await Promise.all([igBotConfig(), igTexts(), igStats()]);
    return Response.json({ ...textos, configured: cfg.ok, source: cfg.source, username: cfg.username || null, app_secret: !!process.env.META_APP_SECRET, verify_token: !!process.env.IG_VERIFY_TOKEN, stats });
  }

  // Globo del menú: cuántas conversaciones tienen mensajes del cliente sin ver.
  if (url.searchParams.get("count") === "1") {
    const r = await sb(`/bot_conversations?select=phone,last_user_at,admin_seen_at&last_user_at=not.is.null`);
    const n = (Array.isArray(r.body) ? r.body : []).filter((c) => !c.admin_seen_at || new Date(c.last_user_at) > new Date(c.admin_seen_at)).length;
    return Response.json({ unread: n });
  }

  if (phone) {
    const since = url.searchParams.get("since") || "";
    // Última semana nada más (21/10/2026): los mensajes viejos no sirven en el panel y la conversación
    // entera tardaba. Con ?all=1 se trae todo (botón "Ver mensajes anteriores").
    const todo = url.searchParams.get("all") === "1";
    const desde = new Date(Date.now() - 7 * 86400e3).toISOString();
    const filtroFecha = since ? `&created_at=gt.${encodeURIComponent(since)}` : (todo ? "" : `&created_at=gte.${encodeURIComponent(desde)}`);
    const [conv, msgs, older] = await Promise.all([
      sb(`/rpc/bot_conversations_list`, { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ p_phone: phone }) }),
      // Con ?since= solo los mensajes nuevos (11/10/2026): el chat abierto se actualiza cada pocos
      // segundos y antes bajaba la conversación entera cada vez (egress de Supabase).
      sb(`/bot_messages?phone=eq.${phone}${filtroFecha}&select=id,role,content,media_url,media_type,wamid,delivered_at,read_at,failed_at,error,created_at&order=created_at.asc&limit=500`),
      (!since && !todo) ? sb(`/bot_messages?phone=eq.${phone}&created_at=lt.${encodeURIComponent(desde)}&select=id&limit=1`) : Promise.resolve({ body: [] }),
    ]);
    const hayAnteriores = Array.isArray(older.body) && older.body.length > 0;
    const row = Array.isArray(conv.body) && conv.body[0] ? conv.body[0] : { phone, human_mode: false, last_user_at: null };
    // Marcar visto sin bloquear la respuesta.
    sb(`/bot_conversations?on_conflict=phone`, { method: "POST", body: JSON.stringify({ phone, admin_seen_at: new Date().toISOString() }) }).catch(() => {});
    const c = rowToConv(row);
    // Facturas emitidas del cliente que todavía no se mandaron por el bot (chips en el chat).
    let facturas = [];
    if (c.client?.id && !since) {
      const f = await sb(`/invoices?client_id=eq.${c.client.id}&status=eq.emitida&wa_sent_at=is.null&select=id,punto_venta,numero,importe,fecha,operations(operation_code)&order=created_at.desc&limit=5`);
      facturas = (Array.isArray(f.body) ? f.body : []).map((x) => ({ id: x.id, numero: fmtNum(x.punto_venta, x.numero), importe: Number(x.importe || 0), fecha: x.fecha, op: x.operations?.operation_code || null }));
    }
    return Response.json({ phone, human_mode: c.human_mode, last_user_at: c.last_user_at, window_open: c.window_open, client: c.client, messages: Array.isArray(msgs.body) ? msgs.body : [], has_older: hayAnteriores, ...(since ? { incremental: true } : { facturas_pendientes: facturas }) });
  }

  const r = await sb(`/rpc/bot_conversations_list`, { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({}) });
  const list = (Array.isArray(r.body) ? r.body : []).map(rowToConv);
  return Response.json({ conversations: list });
}

export async function POST(req) {
  if (!(await isAdmin(req))) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!SB_SERVICE) return Response.json({ error: "Server config missing" }, { status: 500 });

  // Instagram: guardar los dos textos (JSON, antes del multipart de adjuntos).
  if ((req.headers.get("content-type") || "").includes("application/json")) {
    const peek = await req.clone().json().catch(() => null);
    if (peek?.action === "instagram_settings") {
      try { await igSaveTexts({ dm_text: peek.dm_text, comment_text: peek.comment_text }); } catch (e) { return Response.json({ error: e.message }, { status: 400 }); }
      return Response.json({ ok: true, ...(await igTexts()) });
    }
    // Entrega coordinada a mano desde la operación: sale la misma confirmación que por el link.
    if (peek?.action === "coordinada") {
      const r = await avisarCoordinada(String(peek.op_id || ""), { simular: !!peek.simular }).catch((e) => ({ ok: false, error: e.message }));
      return Response.json(r, { status: r.ok || r.motivo ? 200 : 400 });
    }
  }

  // Adjunto desde el chat (multipart: phone, caption, file).
  if ((req.headers.get("content-type") || "").includes("multipart/form-data")) {
    const fd = await req.formData();
    const phone = digits(fd.get("phone"));
    const file = fd.get("file");
    if (!phone || !file || typeof file === "string") return Response.json({ error: "Falta phone o file" }, { status: 400 });
    if (file.size > 20 * 1024 * 1024) return Response.json({ error: "Máximo 20 MB" }, { status: 400 });
    const buffer = Buffer.from(await file.arrayBuffer());
    const conv = await sb(`/rpc/bot_conversations_list`, { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ p_phone: phone }) });
    const nombre = Array.isArray(conv.body) && conv.body[0]?.client_nombre ? conv.body[0].client_nombre.split(" ")[0] : "Hola";
    const r = await enviarArchivo({ phone, buffer, mime: file.type || "application/octet-stream", filename: file.name, caption: String(fd.get("caption") || "").trim(), nombreCliente: nombre, descripcion: String(fd.get("caption") || "").trim() || "un archivo" });
    return Response.json(r, { status: r.ok ? 200 : 400 });
  }

  const body = await req.json().catch(() => ({}));

  // Factura emitida → PDF → WhatsApp del cliente por el bot.
  if (body.action === "factura") {
    const inv = await sb(`/invoices?id=eq.${encodeURIComponent(body.invoice_id || "")}&select=id,public_token,punto_venta,numero,importe,client_id,operation_id,wa_sent_at,operations(operation_code,client_id),clients(first_name,whatsapp)&limit=1`);
    const f = Array.isArray(inv.body) && inv.body[0];
    if (!f) return Response.json({ error: "Factura no encontrada" }, { status: 404 });
    let cli = f.clients || null;
    if (!cli?.whatsapp && f.operations?.client_id) {
      const c2 = await sb(`/clients?id=eq.${f.operations.client_id}&select=first_name,whatsapp&limit=1`);
      cli = Array.isArray(c2.body) && c2.body[0] ? c2.body[0] : cli;
    }
    const phone = digits(body.phone) || digits(cli?.whatsapp);
    if (!phone) return Response.json({ error: "El cliente no tiene WhatsApp cargado" }, { status: 400 });
    const numero = fmtNum(f.punto_venta, f.numero);
    const opCode = f.operations?.operation_code || null;
    let buffer;
    try { buffer = await facturaPdf(f.public_token); }
    catch (e) { console.error("[admin/bot] pdf", e.message); return Response.json({ error: `No se pudo generar el PDF: ${e.message}` }, { status: 500 }); }
    const r = await enviarArchivo({
      // 17/11/2026 (Bautista): el mensaje dice "la factura de tu operación", sin "C" ni el número.
      phone, buffer, mime: "application/pdf", filename: `Factura-${opCode || numero}.pdf`,
      caption: `Factura${opCode ? ` · ${opCode}` : ` ${numero}`}`,
      nombreCliente: cli?.first_name || "Hola", descripcion: opCode ? `la factura de tu operación ${opCode}` : "tu factura",
    });
    if (r.ok) await sb(`/invoices?id=eq.${f.id}`, { method: "PATCH", body: JSON.stringify({ wa_sent_at: new Date().toISOString() }) });
    return Response.json(r, { status: r.ok ? 200 : 400 });
  }

  // Recordatorio de pago por el bot (01/12/2026). El bot manda el cobro una sola vez por operación; esto lo
  // vuelve a mandar cuando el admin lo pide, a una operación ya entregada con saldo, con el total en pesos
  // del momento y la cuenta para transferir (plantilla ri_saldo_pendiente). Sin `enviar` solo devuelve el
  // texto exacto, para mostrarlo antes de mandar: nada le llega al cliente sin que alguien lo confirme.
  if (body.action === "recordar_pago") {
    const id = String(body.op_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Falta la operación" }, { status: 400 });
    const o = await sb(`/operations?id=eq.${id}&select=id,operation_code,description,budget_total,debt_applied_usd,total_anticipos,credit_applied_usd,discount_applied_usd,collected_amount,is_collected,collection_currency,collection_exchange_rate,delivery_completed_at,bot_pay_reminder_count,sent_notifications,clients(first_name,whatsapp)&limit=1`);
    const op = Array.isArray(o.body) && o.body[0];
    if (!op) return Response.json({ error: "Operación no encontrada" }, { status: 404 });
    if (!op.delivery_completed_at) return Response.json({ error: "Esa operación todavía no se entregó" }, { status: 400 });
    if (!waNumber(op.clients?.whatsapp)) return Response.json({ error: "El cliente no tiene WhatsApp cargado" }, { status: 400 });
    // Mismo saldo que el panel de Entregas y el cobro automático: los cobros registrados pisan al legacy.
    const pg = await sb(`/operation_client_payments?operation_id=eq.${id}&select=amount_usd`);
    const pag = (Array.isArray(pg.body) ? pg.body : []).reduce((t, x) => t + Number(x.amount_usd || 0), 0);
    const legacy = !op.is_collected ? 0 : op.collection_currency === "ARS" ? (Number(op.collection_exchange_rate) > 0 ? Number(op.collected_amount || 0) / Number(op.collection_exchange_rate) : 0) : Number(op.collected_amount || 0);
    const saldo = Math.round(Math.max(0, Number(op.budget_total || 0) + Number(op.debt_applied_usd || 0) - Number(op.total_anticipos || 0) - (pag > 0 ? pag : legacy) - Number(op.credit_applied_usd || 0) - Number(op.discount_applied_usd || 0)) * 100) / 100;
    if (saldo <= 0.005) return Response.json({ error: "Esa operación no tiene saldo pendiente" }, { status: 400 });
    const d = await fetchDolar({ signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const tc = Number(d?.venta) > 0 ? Number(d.venta) : 0;
    if (!tc) return Response.json({ error: "No pude leer el dólar. Probá de nuevo en un momento." }, { status: 502 });
    const stg = await sb(`/gi_settings?select=payment_alias,payment_titular&limit=1`);
    const rec = armarRecordatorioPago({ op, saldo, tc, lineas: lineasCuenta(Array.isArray(stg.body) && stg.body[0] ? stg.body[0] : {}) });
    const ars = rec.ars;
    const texto = waTemplateText(rec.plantilla, rec.params);
    if (!body.enviar) return Response.json({ ok: true, vista: true, texto, ars, tc, saldo, con_monto: rec.conMonto, informado: rec.informado, veces: Number(op.bot_pay_reminder_count || 0) });
    const estado = await ensureWaTemplate(rec.plantilla);
    if (estado !== "APPROVED") return Response.json({ error: estado === "PENDING" || estado === "IN_APPEAL" ? "La plantilla del recordatorio está en revisión de Meta. Probá de nuevo en un rato." : "La plantilla del recordatorio no está disponible en Meta." }, { status: 400 });
    const w = await sendWaTemplate(op.clients.whatsapp, rec.plantilla, rec.params);
    if (!w?.ok) return Response.json({ error: w?.skipped ? "WhatsApp no configurado" : (w?.error || "Meta rechazó el envío") }, { status: 400 });
    await sb(`/operations?id=eq.${id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ bot_pay_reminder_at: new Date().toISOString(), bot_pay_reminder_count: Number(op.bot_pay_reminder_count || 0) + 1, ...(rec.conMonto ? { sent_notifications: { ...(op.sent_notifications || {}), wa_pago_ars: ars, wa_pago_tc: tc } } : {}) }) });
    await sb(`/op_communications`, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ operation_id: id, type: "whatsapp", direction: "out", content: rec.conMonto ? `Recordatorio de pago por el bot: total a abonar $ ${ars.toLocaleString("es-AR")} (USD ${saldo} × TC ${tc}) con los datos para transferir.` : "Recordatorio de pago por el bot: sin monto, sigue valiendo el total informado antes." }) }).catch(() => {});
    return Response.json({ ok: true, enviado: true, ars, tc, saldo });
  }

  const phone = digits(body.phone);
  if (!phone) return Response.json({ error: "Falta phone" }, { status: 400 });

  if (body.action === "human") {
    const on = !!body.on;
    await sb(`/bot_conversations?on_conflict=phone`, { method: "POST", body: JSON.stringify({ phone, human_mode: on }) });
    await sb(`/bot_messages`, { method: "POST", body: JSON.stringify({ phone, role: "system", content: on ? "Conversación tomada por un humano — Argy en pausa" : "Conversación devuelta a Argy" }) });
    return Response.json({ ok: true, human_mode: on });
  }

  // Comprobante que quedó sin acreditar (16/12/2026): el admin confirma que la plata entró y se acredita con
  // lo que ya leyó el bot (monto, moneda, referencia), en la operación donde quedó guardado el comprobante.
  if (body.action === "acreditar") {
    const mr = await sb(`/bot_messages?id=eq.${Number(body.message_id) || 0}&role=eq.user&select=id,content,media_url&limit=1`);
    const m = Array.isArray(mr.body) ? mr.body[0] : null;
    if (!m?.media_url) return Response.json({ error: "Ese mensaje no tiene comprobante" }, { status: 400 });
    const c = String(m.content || "");
    const mm = c.match(/^(USDT|ARS)\s+([\d.]+(?:,\d+)?)/);
    const monto = mm ? Number(mm[2].replace(/\./g, "").replace(",", ".")) : 0;
    if (!(monto > 0)) return Response.json({ error: "No se pudo leer el monto del comprobante: cargá el cobro desde la operación" }, { status: 400 });
    const archivo = String(m.media_url).split("/").pop();
    const nr = await sb(`/op_communications?content=ilike.*${encodeURIComponent(archivo)}*&select=operation_id,operations(operation_code)&order=created_at.desc&limit=1`);
    const op = Array.isArray(nr.body) ? nr.body[0]?.operations?.operation_code : null;
    if (!op) return Response.json({ error: "Ese comprobante no quedó atado a ninguna operación: cargá el cobro desde la operación" }, { status: 400 });
    const comunes = { accion: "acreditar", op, referencia: (c.match(/ · ref ([A-Za-z0-9-]+)/) || [])[1] || "", receipt_url: m.media_url, fecha: (c.match(/ · el (\d{2}\/\d{2}\/\d{4})/) || [])[1] || "" };
    let pedido = { ...comunes, metodo: "cripto", monto_usd: monto };
    if (mm[1] === "ARS") {
      const d = await fetchDolar({ signal: AbortSignal.timeout(4000) }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (!(Number(d?.venta) > 0)) return Response.json({ error: "No se pudo traer el dólar del día: probá de nuevo" }, { status: 502 });
      // Si el comprobante dice que entró a una cuenta propia, se acredita ahí y no en la financiera (23/12/2026).
      const dest = (c.match(/ · a ([^·]+?)(?= · |$)/) || [])[1] || "";
      const propia = esCuentaPropia(dest, listaCuentasPropias(await sb(CUENTAS_PROPIAS_QUERY).catch(() => null)));
      pedido = { ...comunes, monto_ars: monto, tc: Number(d.venta), ...(propia ? { destino: "propia" } : {}) };
    }
    const r = await fetch(`${BASE_URL}/api/bot/entrega`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.CRON_SECRET}` }, body: JSON.stringify(pedido) }).then((x) => x.json()).catch((e) => ({ error: e.message }));
    if (!r?.ok && !r?.duplicado) return Response.json({ error: r?.error || "No se pudo acreditar" }, { status: 400 });
    await sb(`/bot_messages?id=eq.${m.id}`, { method: "PATCH", body: JSON.stringify({ content: `${c.replace(/ · ⛔ no acreditado:[\s\S]*$/, "")} · ✅ acreditado a mano` }) });
    return Response.json({ ...r, ok: true, op });
  }

  if (body.action === "reply") {
    const text = String(body.text || "").trim().slice(0, 4000);
    if (!text) return Response.json({ error: "Texto vacío" }, { status: 400 });
    // Ventana de 24 h (13/11/2026, aviso a Facundo de AC-0338): Meta acepta el texto libre y recién después
    // avisa por webhook que lo rechazó ("Re-engagement message"), así que mirar la respuesta del envío no
    // alcanza: el panel lo mostraba como enviado y nunca llegaba. Si el cliente no escribió en las últimas
    // 24 h, va directo por la plantilla.
    const nums = [...new Set([phone, waNumber(phone)].filter(Boolean))];
    const ult = await sb(`/bot_messages?phone=in.(${nums.join(",")})&role=eq.user&created_at=gte.${encodeURIComponent(new Date(Date.now() - 23.5 * 3600e3).toISOString())}&select=id&limit=1`);
    const ventanaAbierta = Array.isArray(ult.body) && ult.body.length > 0;
    let r = ventanaAbierta ? await sendWaText(phone, text) : { ok: false, error: "fuera de la ventana de 24 h" };
    let viaPlantilla = false;
    if (!r?.ok) {
      const msg = r?.skipped ? "WhatsApp no configurado" : (r?.error || "Meta rechazó el envío");
      const cerrada = /24|window|re-engagement|131047|131026/i.test(String(msg));
      if (!cerrada) return Response.json({ error: msg }, { status: 400 });
      // Sin ventana de 24 h (el cliente no escribió): sale igual con la plantilla mensaje_argencargo.
      const estado = await ensureWaTemplate("mensaje_argencargo");
      if (estado !== "APPROVED") {
        return Response.json({ error: estado === "PENDING" || estado === "IN_APPEAL"
          ? "El cliente no escribió en las últimas 24 h. La plantilla para escribirle igual está en revisión de Meta (suele tardar minutos): probá de nuevo en un rato."
          : "El cliente no escribió en las últimas 24 h y la plantilla para escribirle no está disponible en Meta." }, { status: 400 });
      }
      const conv = await sb(`/rpc/bot_conversations_list`, { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ p_phone: phone }) });
      const nombre = Array.isArray(conv.body) && conv.body[0]?.client_nombre ? conv.body[0].client_nombre.split(" ")[0] : "!";
      r = await sendWaTemplate(phone, "mensaje_argencargo", [nombre, text]);
      if (!r?.ok) return Response.json({ error: r?.error || "Meta rechazó la plantilla" }, { status: 400 });
      viaPlantilla = true;
    }
    if (viaPlantilla) {
      // sendWaTemplate ya lo registró como mensaje del bot; se marca como escrito por un humano.
      if (r.id) await sb(`/bot_messages?wamid=eq.${encodeURIComponent(r.id)}`, { method: "PATCH", body: JSON.stringify({ role: "human" }) });
    } else await sb(`/bot_messages`, { method: "POST", body: JSON.stringify({ phone, role: "human", content: text, wamid: r.id || null }) });
    await sb(`/bot_conversations?on_conflict=phone`, { method: "POST", body: JSON.stringify({ phone, admin_seen_at: new Date().toISOString() }) });
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Acción desconocida" }, { status: 400 });
}
