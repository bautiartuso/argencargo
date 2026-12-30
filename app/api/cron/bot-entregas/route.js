// GET /api/cron/bot-entregas — recordatorios automáticos del bot de entregas.
// Corre cada 5 minutos (vercel.json): el aviso de carga lista sale casi al instante. Plantillas fijas de WhatsApp — cero IA, costo cero.
//
// Escalera para cargas LISTAS SIN COORDINAR, cada 60 h reloj, tope 2:
//   1º recordatorio_coordinar  → "tu carga sigue pendiente de coordinar" (simple)
//   2º recordatorio_almacenaje → "podemos almacenarla el tiempo que necesites pero
//      necesitamos el pago; sin pago rige USD 0,5 diarios por kg" — después de este,
//      pasa a GESTIÓN HUMANA (notificación al admin) y no se manda nada más.
//
// AVISO DE RETIRO AUTOMÁTICO: toda op que llega a la oficina (status entregada, sin
// delivery_ready_at, no RI con entrega directa) recibe sola el aviso de "carga lista"
// (mail + plantilla carga_lista) vía /api/notify — ya no hace falta tocar "Avisar".
//
// Los avisos salen a cualquier hora (ni bien la carga está lista). Los recordatorios solo
// en horario comercial (9 a 20 h Argentina).
//
// RI CON ENTREGA DIRECTA (el courier entrega en el domicilio): sin link ni nada que elegir.
// Cuando el tracking marca la entrega, el bot manda el TOTAL EN PESOS (saldo USD × dólar blue
// venta del momento) con la cuenta para transferir — solo en día hábil de 9 a 20 h Argentina.
// Plantillas ri_entregada_pesos / ri_saldo_pendiente (se crean solas en Meta, ver lib/wa.js).
//
// Sin credenciales de Meta todo es no-op. ?dry=1 devuelve qué mandaría sin mandar.

import { fetchDolar } from "../../../../lib/dolar";
import { armarRecordatorioPago, lineasCuenta, PLANTILLAS_RECORDATORIO } from "../../../../lib/recordatorio-pago";
import { sendWaTemplate, waConfigured, waNumber, ensureWaTemplate, WA_TEMPLATE_NAMES, uploadWaMedia, sendWaMediaTemplate } from "../../../../lib/wa";
import { tokenRetiro, nombreCargas } from "../../../../lib/link-retiro";
import { ahorroReempaque, paramsReempaque, recalcularPresupuestoOp, fmtUsd } from "../../../../lib/reempaque-aviso";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const SB_SERVICE = process.env.SUPABASE_SERVICE_ROLE;
const BASE_URL = process.env.PUBLIC_BASE_URL || "https://www.argencargo.com.ar";

// Desde cuándo corre el aviso de "entregada, cubierta con saldo a favor" (las entregas anteriores no se avisan solas).
const SALDO_FAVOR_DESDE = "2026-12-14T20:00:00Z";

export const maxDuration = 60;

const H60 = 60 * 3600 * 1000;
// El aviso de reempaque con ahorro arranca con los reempaques hechos desde el 20/11/2026 (hora AR).
const REEMPAQUE_DESDE = "2026-11-20T03:00:00Z";
const ESCALERA = ["recordatorio_coordinar", "recordatorio_almacenaje"];

async function sb(path, opts = {}) {
  const r = await fetch(`${SB_URL}/rest/v1${path}`, {
    ...opts,
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", ...(opts.headers || {}) },
  });
  const t = await r.text();
  let b = null; try { b = JSON.parse(t); } catch {}
  return { status: r.status, body: b };
}

async function notifyAdmins(title, body) {
  const admins = await sb(`/profiles?role=eq.admin&select=id`);
  const ids = (Array.isArray(admins.body) ? admins.body : []).map((a) => a.id).filter(Boolean);
  await Promise.all(ids.flatMap((id) => [
    sb(`/notifications`, { method: "POST", body: JSON.stringify({ user_id: id, portal: "admin", title, body, link: "/admin" }) }).catch(() => {}),
    fetch(`${BASE_URL}/api/push/send`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.CRON_SECRET}` }, body: JSON.stringify({ user_id: id, portal: "admin", title, body, url: "/admin" }) }).catch(() => {}),
  ]));
}

export async function GET(req) {
  const auth = req.headers.get("authorization") || "";
  const okAuth = [process.env.CRON_SECRET, process.env.BOT_TEST_SECRET].filter(Boolean).some((s) => auth === `Bearer ${s}`);
  if (!okAuth) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!SB_SERVICE) return Response.json({ error: "Server config missing" }, { status: 500 });
  const dry = new URL(req.url).searchParams.get("dry") === "1";
  const now = Date.now();
  // Horario comercial Argentina (UTC-3): 9 a 20 h.
  const horaAr = (new Date(now).getUTCHours() + 24 - 3) % 24;
  // Los AVISOS de carga lista salen siempre (ni bien la carga está para entregar). Los
  // RECORDATORIOS a clientes que no confirmaron, solo en horario comercial.
  const enHorario = horaAr >= 9 && horaAr < 21;

  // ── Avisos de retiro automáticos ──
  const out = { avisos: [], avisos_enviados: 0, recordatorios: [], enviados: 0, wa: waConfigured(), hora_ar: horaAr };
  const r0 = await sb(`/operations?status=eq.entregada&delivery_ready_at=is.null&delivery_completed_at=is.null&ri_entrega_directa=not.is.true&select=id,created_at,client_id,delivery_confirmed_at,operation_code,description,channel,budget_total,delivery_public_token,sent_notifications,office_received_at,ri_entrega_directa,mybox_op_id,clients(first_name,client_code,email,whatsapp,tax_condition)`);
  const cand = Array.isArray(r0.body) ? r0.body : [];
  // Sin NCM en algún producto, el presupuesto está incompleto (derechos 0 %): NO se avisa —
  // el cliente pagaría de menos (AC-0128, 04/09). Se avisa al admin una vez por día.
  const itemsRes = cand.length ? await sb(`/operation_items?operation_id=in.(${cand.map((o) => o.id).join(",")})&select=operation_id,ncm_code,import_duty_rate,statistics_rate`) : { body: [] };
  const itemsAll = Array.isArray(itemsRes.body) ? itemsRes.body : [];
  // NCM cargado pero sin alícuotas (derechos/estadística en null) cuenta como incompleto: el
  // presupuesto sale sin derechos (AC-0145, 08/09: el cliente vio 308,55 y después 364,72).
  const sinNcm = new Set(itemsAll.filter((i) => !String(i.ncm_code || "").trim() || i.import_duty_rate == null || i.statistics_rate == null).map((i) => i.operation_id));
  const conItems = new Set(itemsAll.map((i) => i.operation_id));
  for (const op of cand) {
    const c = op.clients || {};
    if (op.sent_notifications?.silenciada) continue; // op silenciada a mano: nunca se le escribe
    // Recién creada: el panel todavía le está cargando productos y mandando su propio aviso. Si el
    // cron la agarra en ese momento la ve "sin NCM", avisa de más y pisa el registro del aviso.
    if (op.created_at && now - new Date(op.created_at).getTime() < 3 * 60 * 1000) continue;
    // Pasada desde MyBox sin aviso (15/12/2026): no sale sola; se avisa a mano desde la op.
    if (op.sent_notifications?.aviso_manual) continue;
    // La entrega directa por courier es solo del aéreo A (un RI en marítimo se avisa como cualquiera).
    const riDir = op.channel === "aereo_blanco" && op.ri_entrega_directa !== false && (op.ri_entrega_directa === true || c.tax_condition === "responsable_inscripto");
    if (riDir) continue;
    if (!c.email && !waNumber(c.whatsapp)) continue;
    const bloqueo = sinNcm.has(op.id) ? "productos sin NCM o sin alícuotas (presupuesto incompleto)" : String(op.channel || "").includes("blanco") && !conItems.has(op.id) && !op.mybox_op_id ? "sin productos cargados (el presupuesto queda en USD 0)" : !(Number(op.budget_total) > 0) ? "presupuesto en cero" : "";
    if (bloqueo) {
      out.bloqueados = [...(out.bloqueados || []), `${op.operation_code}: ${bloqueo}`];
      const last = op.sent_notifications?.aviso_bloqueado_at ? new Date(op.sent_notifications.aviso_bloqueado_at).getTime() : 0;
      if (!dry && now - last > 24 * 3600 * 1000) {
        await notifyAdmins("⛔ Aviso de carga lista frenado", `${op.operation_code} (${c.first_name || ""} ${c.client_code || ""}): ${bloqueo}. Completá la op y el aviso sale solo.`);
        await sb(`/operations?id=eq.${op.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ sent_notifications: { ...(op.sent_notifications || {}), aviso_bloqueado_at: new Date().toISOString() } }) });
      }
      continue;
    }
    out.avisos.push(`${op.operation_code} → carga_lista`);
    if (dry) continue;
    try {
      const r = await fetch(`${BASE_URL}/api/notify`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.CRON_SECRET}` },
        body: JSON.stringify({ op_id: op.id, trigger: "retiro" }),
      });
      const j = await r.json().catch(() => ({}));
      if (j?.ok || j?.skipped === "already_sent") {
        out.avisos_enviados++;
        // Avisada = delivery_ready_at. /api/notify ya lo setea; acá se cubre "already_sent" (mail
        // mandado antes del fix) para que no quede en "Falta avisar" ni se reintente cada 5 min.
        await sb(`/operations?id=eq.${op.id}&delivery_ready_at=is.null`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ delivery_ready_at: op.sent_notifications?.wa_retiro || op.sent_notifications?.email_retiro || new Date().toISOString() }) });
        continue;
      }
      if (j?.error === "cliente sin email" && waNumber(c.whatsapp) && op.delivery_public_token) {
        // Sin mail: sale solo el WhatsApp y se marca lista igual (mismo efecto que /api/notify).
        const carga = op.description ? `${op.description} (${op.operation_code})` : op.operation_code;
        const tk = (await tokenRetiro({ ...op, client_id: op.client_id }).catch(() => null)) || op.delivery_public_token;
        const w = await sendWaTemplate(c.whatsapp, "carga_lista", [c.first_name || "Hola", carga, `${BASE_URL}/retiro/${tk}`]);
        if (w?.ok) {
          out.avisos_enviados++;
          await sb(`/operations?id=eq.${op.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ delivery_ready_at: new Date().toISOString(), sent_notifications: { ...(op.sent_notifications || {}), wa_retiro: new Date().toISOString() } }) });
          continue;
        }
      }
      console.error("[bot-entregas] aviso falló", op.operation_code, j?.error || r.status);
    } catch (e) { console.error("[bot-entregas] aviso", op.operation_code, e.message); }
  }

  const r1 = await sb(`/operations?delivery_ready_at=not.is.null&delivery_confirmed_at=is.null&delivery_completed_at=is.null&status=not.in.(pendiente,en_deposito_origen,en_preparacion,en_transito)&bot_coord_reminder_count=lt.2&select=id,client_id,operation_code,description,delivery_public_token,delivery_ready_at,bot_coord_reminder_at,bot_coord_reminder_count,sent_notifications,channel,ri_entrega_directa,is_collected,clients(first_name,last_name,client_code,whatsapp,tax_condition)`);

  // Link único (28/10/2026): un cliente con varias cargas sin coordinar recibe UN recordatorio con
  // todas y el link compartido (el de la avisada primero), no uno por carga.
  const porCliente = new Map();
  for (const op of Array.isArray(r1.body) ? r1.body : []) {
    if (op.sent_notifications?.silenciada) continue;
    // Entrega directa por courier (11/11/2026, AC-0337): aunque se haya avisado como retiro antes de
    // marcarla, no hay nada que coordinar — no se le recuerda.
    if (op.channel === "aereo_blanco" && op.ri_entrega_directa !== false && (op.ri_entrega_directa === true || op.clients?.tax_condition === "responsable_inscripto")) continue;
    const k = op.client_id || op.id;
    if (!porCliente.has(k)) porCliente.set(k, []);
    porCliente.get(k).push(op);
  }
  for (const grupo of porCliente.values()) {
    if (!enHorario && !dry) { out.recordatorios_fuera_de_horario = true; break; }
    grupo.sort((a, b) => String(a.delivery_ready_at || "").localeCompare(String(b.delivery_ready_at || "")));
    const op = grupo[0];
    // Se cuenta desde el último contacto del grupo: una carga recién avisada frena el recordatorio.
    const base = Math.max(...grupo.map((o) => new Date(o.bot_coord_reminder_at || o.delivery_ready_at).getTime()));
    if (now - base < H60) continue;
    const num = waNumber(op.clients?.whatsapp);
    const tk = grupo.find((o) => o.delivery_public_token)?.delivery_public_token;
    if (!num || !tk) continue;
    const paso = Math.min(1, Math.max(...grupo.map((o) => o.bot_coord_reminder_count || 0))); // 0 o 1 → plantilla de la escalera
    // Carga ya paga (22/12/2026): el 2º recordatorio le pide el pago y amenaza con el almacenaje; con todo
    // pago no corresponde (se la guardamos sin cargo). Se queda con el primer recordatorio y nada más.
    if (paso === 1 && grupo.every((o) => o.is_collected)) continue;
    const plantilla = ESCALERA[paso];
    out.recordatorios.push(`${grupo.map((o) => o.operation_code).join(" + ")} → ${plantilla}`);
    if (dry) continue;
    // "Mazos de cartas (AC-0121)" — con la descripción el cliente sabe de qué carga hablamos.
    const carga = nombreCargas(grupo);
    const r = await sendWaTemplate(num, plantilla, [
      op.clients?.first_name || "Hola", carga, `${BASE_URL}/retiro/${tk}`,
    ]);
    if (r?.ok) {
      out.enviados++;
      await sb(`/operations?id=in.(${grupo.map((o) => o.id).join(",")})`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ bot_coord_reminder_at: new Date().toISOString(), bot_coord_reminder_count: paso + 1 }) });
      // Tras el 2º y último aviso, la gestión pasa a un humano — el bot no insiste más.
      if (paso === 1) {
        const c = op.clients || {};
        await notifyAdmins("⚠️ Entrega sin respuesta — tomar gestión humana", `${c.first_name || ""} ${c.last_name || ""} (${c.client_code || "?"}) · ${grupo.map((o) => o.operation_code).join(" + ")}: 2 recordatorios sin coordinar ni pagar.`);
      }
    }
  }

  // ── RI con entrega directa: cobro en pesos, sin link ──
  // El courier entregó en el domicilio (el sync de tracking marca delivery_completed_at). No hay
  // nada que coordinar ni elegir: se le manda el total en PESOS (saldo USD × dólar blue venta del
  // momento) con la cuenta para transferir. Solo en día hábil de 9 a 20 h Argentina (pedido
  // 06/09: nada un domingo a la noche). Si ya había recibido el aviso viejo con link
  // (wa_ri_entregada), va como "saldo pendiente" en vez de "ya fue entregada". Una sola vez por
  // op: sent_notifications.wa_ri_cobro (con el monto y el TC usados).
  const arNow = new Date(now - 3 * 3600 * 1000);
  const diaHabil = arNow.getUTCDay() >= 1 && arNow.getUTCDay() <= 5 && arNow.getUTCHours() >= 9 && arNow.getUTCHours() < 20;
  out.ri_cobros = [];
  try {
    const desde = new Date(now - 90 * 86400000).toISOString();
    const r2 = await sb(`/operations?delivery_completed_at=gte.${encodeURIComponent(desde)}&is_collected=eq.false&ri_entrega_directa=not.is.false&select=channel,id,operation_code,description,budget_total,debt_applied_usd,total_anticipos,credit_applied_usd,discount_applied_usd,collected_amount,is_collected,collection_currency,collection_exchange_rate,sent_notifications,ri_entrega_directa,clients(first_name,client_code,whatsapp,tax_condition)`);
    const riOps = (Array.isArray(r2.body) ? r2.body : []).filter((op) => {
      const c = op.clients || {};
      const riDir = op.channel === "aereo_blanco" && (op.ri_entrega_directa === true || c.tax_condition === "responsable_inscripto");
      return riDir && !op.sent_notifications?.wa_ri_cobro && !op.sent_notifications?.silenciada && waNumber(c.whatsapp);
    });
    if (riOps.length) {
      const pagosRes = await sb(`/operation_client_payments?operation_id=in.(${riOps.map((o) => o.id).join(",")})&select=operation_id,amount_usd`);
      const pagosBy = {};
      for (const pg of Array.isArray(pagosRes.body) ? pagosRes.body : []) pagosBy[pg.operation_id] = (pagosBy[pg.operation_id] || 0) + Number(pg.amount_usd || 0);
      // Mismo criterio que el panel de Entregas: los cobros registrados pisan al legacy is_collected.
      const saldoDe = (op) => {
        const pag = pagosBy[op.id] || 0;
        const legacy = !op.is_collected ? 0 : op.collection_currency === "ARS" ? (Number(op.collection_exchange_rate) > 0 ? Number(op.collected_amount || 0) / Number(op.collection_exchange_rate) : 0) : Number(op.collected_amount || 0);
        const collected = pag > 0 ? pag : legacy;
        return Math.round(Math.max(0, Number(op.budget_total || 0) + Number(op.debt_applied_usd || 0) - Number(op.total_anticipos || 0) - collected - Number(op.credit_applied_usd || 0) - Number(op.discount_applied_usd || 0)) * 100) / 100;
      };
      let tc = 0, cuenta = null;
      const estados = {};
      for (const op of riOps) {
        const saldo = saldoDe(op);
        if (saldo <= 0.005) continue;
        const plantilla = op.sent_notifications?.wa_ri_entregada ? "ri_saldo_pendiente" : "ri_entregada_pesos";
        out.ri_cobros.push(`${op.operation_code} → ${plantilla} (USD ${saldo})${diaHabil ? "" : " · espera día hábil 9-20 h"}`);
        if (dry) continue;
        // Las plantillas se dan de alta en Meta apenas hay una op esperando (aunque sea fuera
        // de horario), así la aprobación ya está cuando llega el día hábil. Las dos juntas.
        if (!Object.keys(estados).length) for (const n of ["ri_entregada_pesos", "ri_saldo_pendiente"]) estados[n] = await ensureWaTemplate(n);
        out.ri_plantillas = estados;
        if (!diaHabil) continue;
        const estado = estados[plantilla];
        if (estado && estado !== "APPROVED") { out.ri_plantilla = `${plantilla}: ${estado} en Meta — se reintenta en 5 min`; continue; }
        if (!tc) {
          const d = await fetchDolar({ signal: AbortSignal.timeout(4000) }).then((r) => r.ok ? r.json() : null).catch(() => null);
          tc = Number(d?.venta) > 0 ? Number(d.venta) : 0;
          if (!tc) { out.ri_error = "sin tipo de cambio (DolarAPI) — se reintenta en 5 min"; break; }
          const stg = await sb(`/gi_settings?select=payment_alias,payment_titular&limit=1`);
          cuenta = Array.isArray(stg.body) && stg.body[0] ? stg.body[0] : {};
        }
        const ars = Math.round(saldo * tc);
        // Solo el total en pesos: sin USD ni tipo de cambio (Bautista, 14/10/2026).
        const totalTxt = `$ ${ars.toLocaleString("es-AR")}`;
        const partes = String(cuenta.payment_alias || "").split(/\s*[·|,]\s*/).map((x) => x.trim()).filter(Boolean);
        const lineas = [...partes, cuenta.payment_titular ? `Titular: ${cuenta.payment_titular}` : ""].filter(Boolean);
        while (lineas.length < 3) lineas.push("Argencargo");
        const c = op.clients || {};
        const carga = op.description ? `${op.description} (${op.operation_code})` : op.operation_code;
        const w = await sendWaTemplate(c.whatsapp, plantilla, [c.first_name || "Hola", carga, totalTxt, lineas[0], lineas[1], lineas[2]]);
        if (!w?.ok) { console.error("[bot-entregas] ri_cobro falló", op.operation_code, w?.error); out.ri_error = `${op.operation_code}: ${w?.error || "envío falló"}`; continue; }
        out.ri_enviados = (out.ri_enviados || 0) + 1;
        await sb(`/operations?id=eq.${op.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ sent_notifications: { ...(op.sent_notifications || {}), wa_ri_cobro: new Date().toISOString(), wa_ri_cobro_ars: ars, wa_ri_cobro_tc: tc } }) });
        await sb(`/op_communications`, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ operation_id: op.id, type: "whatsapp", direction: "out", content: `Argy (${plantilla}): total a abonar $ ${ars.toLocaleString("es-AR")} (USD ${saldo} × TC ${tc}) con los datos para transferir.` }) }).catch(() => {});
      }
    }
  } catch (e) { console.error("[bot-entregas] ri_cobro", e.message); out.ri_error = e.message; }

  // ── Entrega directa cubierta con saldo a favor (14/12/2026, pedido de Bautista) ──
  // La carga llegó al domicilio y el saldo a favor cubrió toda la operación: en vez del total a abonar se le
  // avisa que llegó y que no tiene nada para pagar. Solo cuando la cubrió el saldo a favor sin ningún otro
  // cobro, una vez por op (sent_notifications.wa_saldo_favor) y en el mismo horario que el cobro. Corre para
  // las entregas desde que existe el aviso (SALDO_FAVOR_DESDE): las anteriores no se avisan solas.
  try {
    const desdeS = new Date(Math.max(now - 7 * 86400000, Date.parse(SALDO_FAVOR_DESDE))).toISOString();
    const rs = await sb(`/operations?delivery_completed_at=gte.${encodeURIComponent(desdeS)}&credit_applied_usd=gt.0&ri_entrega_directa=not.is.false&status=in.(entregada,operacion_cerrada)&select=channel,id,operation_code,description,budget_total,debt_applied_usd,total_anticipos,credit_applied_usd,discount_applied_usd,sent_notifications,ri_entrega_directa,clients(first_name,whatsapp,tax_condition)`);
    const candS = (Array.isArray(rs.body) ? rs.body : []).filter((op) => {
      const c = op.clients || {}, n = op.sent_notifications || {};
      const riDir = op.channel === "aereo_blanco" && (op.ri_entrega_directa === true || c.tax_condition === "responsable_inscripto");
      return riDir && !n.wa_saldo_favor && !n.wa_ri_cobro && !n.silenciada && waNumber(c.whatsapp);
    });
    if (candS.length) {
      const pr = await sb(`/operation_client_payments?operation_id=in.(${candS.map((o) => o.id).join(",")})&select=operation_id`);
      if (!pr.ok || !Array.isArray(pr.body)) throw new Error("no se pudieron leer los cobros");
      const conCobro = new Set(pr.body.map((x) => x.operation_id));
      let estadoS = null;
      for (const op of candS) {
        if (conCobro.has(op.id)) continue;
        const saldo = Number(op.budget_total || 0) + Number(op.debt_applied_usd || 0) - Number(op.total_anticipos || 0) - Number(op.credit_applied_usd || 0) - Number(op.discount_applied_usd || 0);
        if (saldo > 0.01) continue;
        out.saldo_favor = [...(out.saldo_favor || []), `${op.operation_code}${diaHabil ? "" : " · espera día hábil 9-20 h"}`];
        if (dry) continue;
        // La plantilla se da de alta en Meta apenas hay una op esperando, aunque sea fuera de horario.
        if (estadoS === null) estadoS = (await ensureWaTemplate("ri_entregada_saldo_favor")) || "";
        if (!diaHabil) continue;
        if (estadoS !== "APPROVED") { out.saldo_favor_plantilla = `ri_entregada_saldo_favor: ${estadoS || "sin respuesta"} en Meta — se reintenta en 5 min`; continue; }
        const c = op.clients || {};
        const carga = op.description ? `${op.description} (${op.operation_code})` : op.operation_code;
        const w = await sendWaTemplate(c.whatsapp, "ri_entregada_saldo_favor", [c.first_name || "Hola", carga]);
        if (!w?.ok) { console.error("[bot-entregas] saldo a favor falló", op.operation_code, w?.error); out.saldo_favor_error = `${op.operation_code}: ${w?.error || "envío falló"}`; continue; }
        await sb(`/operations?id=eq.${op.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ sent_notifications: { ...(op.sent_notifications || {}), wa_saldo_favor: new Date().toISOString() } }) });
        await sb(`/op_communications`, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ operation_id: op.id, type: "whatsapp", direction: "out", content: "Argy (ri_entregada_saldo_favor): carga entregada, cubierta con saldo a favor; nada para abonar." }) }).catch(() => {});
      }
    }
  } catch (e) { console.error("[bot-entregas] saldo a favor", e.message); out.saldo_favor_error = e.message; }

  // ── Recordatorio de pago (01/12/2026, pedido de Bautista: "quiero que se lo mande el bot, no yo") ──
  // Operación ya entregada que sigue con saldo: el bot recuerda solo cada 3 días, hasta 3 veces, con el
  // texto que arma lib/recordatorio-pago.js (sin monto si el total en pesos no subió). Cuenta desde el último contacto
  // por plata: el aviso de cobro, el recordatorio anterior o, si no hubo ninguno, la entrega. Mismo horario
  // que el cobro (día hábil de 9 a 20 h). No va a las silenciadas, a las de pago diferido ni a las cerradas
  // (su saldo pasó a la cuenta corriente). El botón "Recordar pago" de Entregas usa el mismo contador.
  const RECORDAR_CADA_MS = 3 * 86400000, RECORDAR_TOPE = 3;
  out.recordatorios_pago = [];
  try {
    const desdeR = new Date(now - 120 * 86400000).toISOString();
    const rr = await sb(`/operations?delivery_completed_at=gte.${encodeURIComponent(desdeR)}&is_collected=eq.false&status=eq.entregada&select=id,operation_code,description,service_type,budget_total,debt_applied_usd,total_anticipos,credit_applied_usd,discount_applied_usd,collected_amount,is_collected,collection_currency,collection_exchange_rate,collection_deferred,delivery_completed_at,sent_notifications,bot_pay_reminder_at,bot_pay_reminder_count,clients(first_name,whatsapp)`);
    const cand = (Array.isArray(rr.body) ? rr.body : []).filter((op) => {
      if (op.service_type === "gestion_integral" || op.collection_deferred || op.sent_notifications?.silenciada) return false;
      if (Number(op.bot_pay_reminder_count || 0) >= RECORDAR_TOPE || !waNumber(op.clients?.whatsapp)) return false;
      const ultimo = Math.max(Date.parse(op.bot_pay_reminder_at || 0) || 0, Date.parse(op.sent_notifications?.wa_ri_cobro || 0) || 0, Date.parse(op.delivery_completed_at) || 0);
      return ultimo > 0 && now - ultimo >= RECORDAR_CADA_MS;
    });
    if (cand.length) {
      const pr = await sb(`/operation_client_payments?operation_id=in.(${cand.map((o) => o.id).join(",")})&select=operation_id,amount_usd`);
      const pagosR = {};
      for (const pg of Array.isArray(pr.body) ? pr.body : []) pagosR[pg.operation_id] = (pagosR[pg.operation_id] || 0) + Number(pg.amount_usd || 0);
      const saldoR = (op) => Math.round(Math.max(0, Number(op.budget_total || 0) + Number(op.debt_applied_usd || 0) - Number(op.total_anticipos || 0) - (pagosR[op.id] || 0) - Number(op.credit_applied_usd || 0) - Number(op.discount_applied_usd || 0)) * 100) / 100;
      let tcR = 0, lineasR = null;
      // Las dos plantillas se dan de alta en Meta apenas hay una operación para recordar (aunque sea fuera
      // de horario): así la aprobación ya está cuando toca mandar.
      const estadosR = {};
      for (const op of cand) {
        const saldo = saldoR(op);
        if (saldo <= 0.005) continue;
        const nro = Number(op.bot_pay_reminder_count || 0) + 1;
        if (!dry && !Object.keys(estadosR).length) for (const n of PLANTILLAS_RECORDATORIO) estadosR[n] = (await ensureWaTemplate(n)) || "sin_estado";
        if (!tcR) {
          const d = await fetchDolar({ signal: AbortSignal.timeout(4000) }).then((r) => r.ok ? r.json() : null).catch(() => null);
          tcR = Number(d?.venta) > 0 ? Number(d.venta) : 0;
          if (!tcR) { out.recordatorio_error = "sin tipo de cambio (DolarAPI) — se reintenta en 5 min"; break; }
          const stg = await sb(`/gi_settings?select=payment_alias,payment_titular&limit=1`);
          lineasR = lineasCuenta(Array.isArray(stg.body) && stg.body[0] ? stg.body[0] : {});
        }
        const rec = armarRecordatorioPago({ op, saldo, tc: tcR, lineas: lineasR });
        out.recordatorios_pago.push(`${op.operation_code} → recordatorio ${nro} de ${RECORDAR_TOPE} · ${rec.conMonto ? `con total $ ${rec.ars.toLocaleString("es-AR")}` : "sin monto (el total de hoy no supera el informado)"} (USD ${saldo})${diaHabil ? "" : " · espera día hábil 9-20 h"}`);
        if (dry || !diaHabil) continue;
        if (estadosR[rec.plantilla] !== "APPROVED") { out.recordatorio_plantilla = `${rec.plantilla}: ${estadosR[rec.plantilla]} en Meta — se reintenta en 5 min`; continue; }
        const w = await sendWaTemplate(op.clients?.whatsapp, rec.plantilla, rec.params);
        if (!w?.ok) { console.error("[bot-entregas] recordatorio de pago falló", op.operation_code, w?.error); out.recordatorio_error = `${op.operation_code}: ${w?.error || "envío falló"}`; continue; }
        out.recordatorios_enviados = (out.recordatorios_enviados || 0) + 1;
        await sb(`/operations?id=eq.${op.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ bot_pay_reminder_at: new Date().toISOString(), bot_pay_reminder_count: nro, ...(rec.conMonto ? { sent_notifications: { ...(op.sent_notifications || {}), wa_pago_ars: rec.ars, wa_pago_tc: tcR } } : {}) }) });
        await sb(`/op_communications`, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ operation_id: op.id, type: "whatsapp", direction: "out", content: rec.conMonto ? `Argy (recordatorio de pago ${nro} de ${RECORDAR_TOPE}): total a abonar $ ${rec.ars.toLocaleString("es-AR")} (USD ${saldo} × TC ${tcR}) con los datos para transferir.` : `Argy (recordatorio de pago ${nro} de ${RECORDAR_TOPE}): sin monto, sigue valiendo el total informado antes.` }) }).catch(() => {});
      }
    }
  } catch (e) { console.error("[bot-entregas] recordatorio de pago", e.message); out.recordatorio_error = e.message; }

  // ── Reempaque con ahorro: se le cuenta al cliente ──
  // (20/11/2026) Cuando un reempaque baja el peso facturable y con eso el flete, el bot le dice
  // cuánto se ahorró y cuántos kilos bajó. Solo si ahorró (mínimo USD 5), una vez por reempaque
  // (repack_requests.wa_notified_at). No sale mientras el presupuesto guardado tenga el flete de
  // antes. Espera 15 min desde que quedó registrado (si se vuelve a
  // leer el archivo del vuelo, los números cambian). Sale a cualquier hora y cualquier día (26/11/2026,
  // Bautista: "que salga todo el tiempo"; antes solo de lunes a sábado de 9 a 20 h).
  out.reempaques = [];
  try {
    const desde = new Date(Math.max(Date.parse(REEMPAQUE_DESDE), now - 30 * 86400000)).toISOString();
    const hasta = new Date(now - 15 * 60000).toISOString();
    const rq = await sb(`/repack_requests?status=eq.done&completed_at=gte.${desde}&select=id,operation_id,original_billable_kg,new_billable_kg,original_packages_snapshot,completed_at,wa_notified_at,budget_synced_at`);
    const hechos = Array.isArray(rq.body) ? rq.body : [];
    const svc = async (p) => { const r = await sb(p); return Array.isArray(r.body) ? r.body : null; };
    // Primero el presupuesto: con un reempaque se recalcula y se guarda siempre, suba o baje
    // (regla de Bautista, 20/11/2026). A cualquier hora y sin esperar; una vez por reempaque (si se
    // vuelve a leer el archivo del vuelo, completed_at cambia y se recalcula de nuevo).
    const sinSync = [...new Set(hechos.filter((r) => !r.budget_synced_at || r.budget_synced_at < r.completed_at).map((r) => r.operation_id))];
    for (const opId of sinSync) {
      if (dry) { out.reempaques.push(`${opId}: recalcularía el presupuesto`); continue; }
      const patch = async (p, body) => { const r = await sb(p, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(body) }); return r.status < 300; };
      const r = await recalcularPresupuestoOp(svc, patch, opId);
      await patch(`/repack_requests?operation_id=eq.${opId}&status=eq.done`, { budget_synced_at: new Date().toISOString() });
      out.reempaques.push(`${r.codigo || opId}: presupuesto ${r.omitido ? `sin tocar (${r.omitido})` : r.igual ? "ya estaba al día" : `${fmtUsd(r.antes)} → ${fmtUsd(r.ahora)}`}`);
      if (!r.omitido && !r.igual) await sb(`/op_communications`, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ operation_id: opId, type: "note", content: `Presupuesto actualizado por el reempaque: ${fmtUsd(r.antes)} → ${fmtUsd(r.ahora)}.` }) }).catch(() => {});
    }
    const porOp = {};
    for (const r of hechos) if (!r.wa_notified_at && r.completed_at <= hasta) (porOp[r.operation_id] = porOp[r.operation_id] || []).push(r);
    let estadoTpl;
    for (const [opId, filas] of Object.entries(porOp)) {
      const marcar = (extra = {}) => sb(`/repack_requests?id=in.(${filas.map((f) => f.id).join(",")})`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ wa_notified_at: new Date().toISOString(), ...extra }) });
      const a = await ahorroReempaque(svc, opId, filas);
      if (a?.pendiente) { out.reempaques.push(`${a.op?.operation_code || opId}: todavía sin productos para calcular`); continue; }
      const motivo = !a ? "no ahorró" : a.ahorroUsd < 5 ? `ahorro chico (USD ${a.ahorroUsd})` : a.op.sent_notifications?.silenciada ? "op silenciada" : ["cancelada", "operacion_cerrada"].includes(a.op.status) ? "op cerrada" : !waNumber(a.client.whatsapp) ? "cliente sin WhatsApp" : "";
      if (motivo) { out.reempaques.push(`${a?.op?.operation_code || opId}: sin aviso (${motivo})`); if (!dry) await marcar(); continue; }
      const params = paramsReempaque(a);
      out.reempaques.push(`${a.op.operation_code} → reempaque_ahorro (${params.slice(2).join(" · ")})${a.presupuestoViejo ? " · frenado: el presupuesto guardado no bajó" : ""}`);
      if (dry) continue;
      if (estadoTpl === undefined) estadoTpl = await ensureWaTemplate("reempaque_ahorro");
      // El presupuesto guardado sigue con el flete de antes: no se le dice al cliente que ahorró
      // algo que todavía se le cobra. Se avisa al admin (una vez por día) y sale solo al actualizarlo.
      if (a.presupuestoViejo) {
        const last = a.op.sent_notifications?.reempaque_presup_at ? new Date(a.op.sent_notifications.reempaque_presup_at).getTime() : 0;
        if (now - last > 24 * 3600 * 1000) {
          await notifyAdmins("📦 Reempaque sin reflejar en el presupuesto", `${a.op.operation_code} (${a.client.first_name || ""} ${a.client.client_code || ""}): el reempaque ahorra ${params[2]} pero el presupuesto guardado sigue con el flete de antes. Actualizá el presupuesto y el aviso al cliente sale solo.`);
          await sb(`/operations?id=eq.${opId}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ sent_notifications: { ...(a.op.sent_notifications || {}), reempaque_presup_at: new Date().toISOString() } }) });
        }
        continue;
      }
      if (estadoTpl && estadoTpl !== "APPROVED") { out.reempaque_plantilla = `reempaque_ahorro: ${estadoTpl} en Meta — se reintenta en 5 min`; continue; }
      const w = await sendWaTemplate(a.client.whatsapp, "reempaque_ahorro", params);
      if (!w?.ok) { console.error("[bot-entregas] reempaque falló", a.op.operation_code, w?.error); out.reempaque_error = `${a.op.operation_code}: ${w?.error || "envío falló"}`; continue; }
      await marcar({ wa_saving_usd: a.ahorroUsd });
      await sb(`/op_communications`, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ operation_id: opId, type: "whatsapp", direction: "out", content: `Argy (reempaque_ahorro): le avisó que el reempaque le ahorró ${params[2]} (${params[5]} menos: de ${params[3]} a ${params[4]}).` }) }).catch(() => {});
    }
  } catch (e) { console.error("[bot-entregas] reempaque", e.message); out.reempaque_error = e.message; }

  // ── Plantillas de Meta: se crean solas y se avisa cuando cambian de estado (1 vez por hora) ──
  if (!dry && waConfigured() && new Date(now).getUTCMinutes() < 5) {
    try {
      const prevRes = await sb(`/wa_template_status?select=name,status`);
      const prev = {}; (Array.isArray(prevRes.body) ? prevRes.body : []).forEach((r) => { prev[r.name] = r.status; });
      const cambios = [];
      for (const name of WA_TEMPLATE_NAMES) {
        const st = await ensureWaTemplate(name);
        if (!st || st === prev[name]) continue;
        cambios.push(`${name}: ${prev[name] ? `${prev[name]} → ` : ""}${st}`);
        await sb(`/wa_template_status`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ name, status: st, updated_at: new Date().toISOString() }) });
      }
      if (cambios.length) await notifyAdmins("📋 Plantillas de WhatsApp", cambios.join("\n"));
      out.wa_templates = cambios;
    } catch (e) { console.error("[bot-entregas] templates", e.message); }
  }

  // ── Cola de comprobantes para reenviar a los internos (SolFin): los que fallaron por la
  // ventana de 24 h salen con la plantilla apenas Meta la aprueba. Hasta 5 por corrida.
  if (!dry && waConfigured()) {
    try {
      const q = await sb(`/wa_forward_queue?sent_at=is.null&attempts=lt.20&order=id.asc&limit=5`);
      const pend = Array.isArray(q.body) ? q.body : [];
      const destinos = String(process.env.WA_COMPROBANTES_TO || "").split(/[,;\s]+/).filter(Boolean);
      if (pend.length && destinos.length) {
        const stRes = await sb(`/wa_template_status?select=name,status`);
        const st = {}; (Array.isArray(stRes.body) ? stRes.body : []).forEach((r) => { st[r.name] = r.status; });
        for (const row of pend) {
          const tpl = row.kind === "document" ? "comprobante_pdf_min" : "comprobante_img_min";
          let status = st[tpl];
          if (status !== "APPROVED") { status = await ensureWaTemplate(tpl); if (status) { st[tpl] = status; await sb(`/wa_template_status`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ name: tpl, status, updated_at: new Date().toISOString() }) }); } }
          if (status !== "APPROVED") { out.cola_comprobantes = `esperando plantilla ${tpl} (${status || "sin estado"})`; break; }
          let err = "";
          try {
            const f = await fetch(row.file_url);
            if (!f.ok) throw new Error(`archivo ${f.status}`);
            const mime = f.headers.get("content-type") || (row.kind === "document" ? "application/pdf" : "image/jpeg");
            const mediaId = await uploadWaMedia(Buffer.from(await f.arrayBuffer()), mime, row.kind === "document" ? "comprobante.pdf" : "comprobante.jpg");
            if (!mediaId) throw new Error("no se pudo subir el archivo a Meta");
            const fallas = [];
            for (const d of destinos) {
              const r = await sendWaMediaTemplate(d, tpl, { kind: row.kind, mediaId }, Array.isArray(row.params) ? row.params : []);
              if (!r?.ok) fallas.push(`${d}: ${r?.error?.message || r?.error || "?"}`);
            }
            if (fallas.length) err = fallas.join(" | ");
          } catch (e) { err = e.message; }
          await sb(`/wa_forward_queue?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(err ? { attempts: Number(row.attempts || 0) + 1, error: err.slice(0, 500) } : { sent_at: new Date().toISOString(), error: null }) });
          out.cola_enviados = [...(out.cola_enviados || []), `${row.id}${err ? ` ✗ ${err.slice(0, 80)}` : " ✓"}`];
        }
      }
    } catch (e) { console.error("[bot-entregas] cola comprobantes", e.message); }
  }

  // ── Antidumping: aviso al admin por cada producto nuevo con NCM bajo medida (ops abiertas) ──
  try {
    const ad = await sb(`/operation_items?antidumping_note=not.is.null&antidumping_alerted_at=is.null&select=id,description,ncm_code,antidumping_note,quantity,unit_price_usd,operations!inner(operation_code,status,clients(client_code,first_name))&operations.status=not.in.(operacion_cerrada,cancelada)&limit=20`);
    const items = Array.isArray(ad.body) ? ad.body : [];
    if (items.length) {
      out.antidumping = items.map((i) => `${i.operations?.operation_code}: ${i.description} (${i.ncm_code})`);
      if (!dry) {
        // La nota trae "producto · medida". Separamos para decir QUE lleva dumping y CUANTO,
        // y mostramos el FOB del item para dimensionar la exposicion.
        const lineas = items.map((i) => {
          const [prod, ...med] = String(i.antidumping_note || "").split(" · ");
          const medida = med.join(" · ") || "monto sin cargar";
          const qty = Number(i.quantity || 1), pu = Number(i.unit_price_usd || 0);
          const fob = (qty * pu).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          return `• ${i.operations?.operation_code} (${i.operations?.clients?.client_code || "?"}) — ${String(i.description || "").slice(0, 60)}\n   NCM ${i.ncm_code} · ${prod}\n   Medida: ${medida}\n   ${qty} u × USD ${pu} = FOB USD ${fob}`;
        });
        const sinCargar = items.filter((i) => !String(i.antidumping_note || "").includes("USD") && !String(i.antidumping_note || "").includes("%")).length;
        const cola = sinCargar
          ? `\n\n⚠ ${sinCargar} de ${items.length} sin monto cargado: cargá el valor de la medida en la tabla antidumping_ncm (columnas medida_tipo/valor/unidad) y la próxima alerta ya lo trae.`
          : "\n\nVerificá que la medida siga vigente antes de presupuestar.";
        await notifyAdmins("⚠️ Antidumping: revisar antes de cotizar", `${lineas.join("\n\n")}${cola}`);
        await sb(`/operation_items?id=in.(${items.map((i) => i.id).join(",")})`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ antidumping_alerted_at: new Date().toISOString() }) });
      }
    }
  } catch (e) { console.error("[bot-entregas] antidumping", e.message); }

  // ── Cola de plantillas sueltas (p.ej. reenviar el link a un cliente con la ventana cerrada) ──
  if (!dry && waConfigured()) {
    try {
      const q = await sb(`/wa_template_queue?sent_at=is.null&attempts=lt.10&order=id.asc&limit=10`);
      for (const row of (Array.isArray(q.body) ? q.body : [])) {
        // Plantilla del sistema que Meta todavía no aprobó: se da de alta y se espera, sin gastar intentos.
        const est = await ensureWaTemplate(row.template);
        if (est && est !== "APPROVED") { out.plantillas_cola = [...(out.plantillas_cola || []), `${row.id} ${row.template} · ${est} en Meta`]; continue; }
        const r = await sendWaTemplate(row.to_phone, row.template, Array.isArray(row.params) ? row.params : []);
        const err = r?.ok ? null : String(r?.error?.message || r?.error || "sin respuesta").slice(0, 500);
        await sb(`/wa_template_queue?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(err ? { attempts: Number(row.attempts || 0) + 1, error: err } : { sent_at: new Date().toISOString(), error: null }) });
        out.plantillas_cola = [...(out.plantillas_cola || []), `${row.id} ${row.template}${err ? ` ✗ ${err.slice(0, 80)}` : " ✓"}`];
      }
    } catch (e) { console.error("[bot-entregas] cola plantillas", e.message); }
  }

  // ── Ops cerradas solas (trigger DB al marcar entregada + cobrada): mandar el mail de cierre
  // como si la hubiera cerrado el admin. Se marca para no reintentar.
  try {
    const ac = await sb(`/operations?auto_closed_at=not.is.null&sent_notifications->>auto_close_notified=is.null&select=id,operation_code,sent_notifications&limit=10`);
    for (const op of (Array.isArray(ac.body) ? ac.body : [])) {
      out.auto_cerradas = [...(out.auto_cerradas || []), op.operation_code];
      if (dry) continue;
      try {
        await fetch(`${BASE_URL}/api/notify`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.CRON_SECRET}` }, body: JSON.stringify({ op_id: op.id, trigger: "cerrada" }) });
      } catch (e) { console.error("[bot-entregas] notify cerrada", op.operation_code, e.message); }
      // Se vuelve a leer: /api/notify acaba de anotar email_cerrada y con la copia de antes se lo pisaba
      // (el mail salía pero la op quedaba como si nunca se hubiera avisado el cierre).
      const fresca = await sb(`/operations?id=eq.${op.id}&select=sent_notifications`);
      const sn = (Array.isArray(fresca.body) && fresca.body[0]?.sent_notifications) || op.sent_notifications || {};
      await sb(`/operations?id=eq.${op.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ sent_notifications: { ...sn, auto_close_notified: new Date().toISOString() } }) });
    }
  } catch (e) { console.error("[bot-entregas] auto-cerradas", e.message); }

  return Response.json(out);
}
