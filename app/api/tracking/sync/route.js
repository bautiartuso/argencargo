// Orquestador: llamado por cron cada 6h.
// Itera ops activas con tracking internacional + carrier y sincroniza eventos.
// Protegido con CRON_SECRET para evitar abuso.

import { SB_URL, SB_SERVICE, upsertEvent, updateSyncStatus, normalizeEvent } from "../_helpers";
import { tgNotify } from "../../../../lib/telegram";
import { payloadVerificado } from "../../../../lib/auth-server";
import {
  getFedexTracking, fedexConfigured,
  getDhlTracking, dhlConfigured,
  getUpsTracking, upsConfigured
} from "../../../../lib/tracking/carriers";

// Hasta 300 s de ejecución: con DHL en serie (1 req/s) y decenas de ops activas, 60 s no alcanzaban y
// el cron se cortaba antes de llegar a los vuelos nuevos (los más viejos se procesaban primero).
export const maxDuration = 300;
// Presupuesto de tiempo propio: si se agota, lo que falta queda para la próxima corrida (cada hora).
const TIME_BUDGET_MS = 240000;
// Cadencia (05/11/2026, Bautista: FL-0148 entregado y una hora sin marcarse). El cron corre cada 10 min:
//  · minuto 00  → "completo": FedEx y UPS todas; DHL según el plan de abajo.
//  · el resto   → "medio" / "rapido": FedEx y UPS todas; DHL nada.
// DHL va con cuentagotas porque su API gratuita tiene un cupo diario que se reinicia a las 00 UTC.
// El 18/11/2026 se agotó al mediodía (12 guías cada hora + las de Argentina cada media hora = 255
// consultas en 15 horas) y DHL contestó 429 a todo el resto del día. Ahora el ritmo se calcula solo
// para no pasar de CUPO_DHL por día: las guías que ya están en Argentina van primero (cada hora si
// entran) y las que siguen en viaje cada 3, 4, 6, 8, 12 o 24 horas según cuántas haya.
const EN_ARGENTINA = ["arribo_argentina", "en_aduana"];
const CUPO_DHL = 200;
function planDhl(nAr, nViaje) {
  const cadaAr = [1, 2, 3, 4, 6].find(k => nAr * 24 / k <= CUPO_DHL * 0.75) || 6;
  const resto = Math.max(0, CUPO_DHL - nAr * 24 / cadaAr);
  const cadaViaje = [3, 4, 6, 8, 12, 24].find(k => nViaje * 24 / k <= resto) || 24;
  return { cadaAr, cadaViaje };
}
const modoDeCorrida = () => { const m = new Date().getUTCMinutes(); return m < 5 ? "completo" : (m >= 25 && m < 35) ? "medio" : "rapido"; };

// Solo ops que todavía viajan. Las "entregada" ya no tienen nada que sincronizar.
const ACTIVE_STATUSES = ["en_transito", "arribo_argentina", "en_aduana"];

// Retenida por Aduana (26/10/2026): FedEx lo informa como "Documentación disponible para agente
// externo a FedEx" (excluida del régimen courier; en el historial, todas las ops con ese evento
// quedaron retenidas). Se busca "agente externo" a secas: al guardar el evento se le sacan las
// menciones al courier y queda cortado en "...agente externo a". Desde ahí la op y su vuelo quedan marcados, se avisa al cliente y el
// tracking deja de seguirse: lo que pase después lo maneja Bautista a mano.
// DHL (21/12/2026) lo informa como "Se ha notificado al agente para que organice la autorización"
// ("Broker notified to arrange for clearance"): entre 210 ops por DHL esa línea salió una sola vez y fue
// en la retenida. "Envío en espera del siguiente proceso" y "En espera del pago…" NO son retención.
const RETENCION_RE = /agente externo|notificado al agente para que organice|broker notified to arrange|retenid[oa] (?:en|por) (?:la )?aduana|excluid[oa] del r[eé]gimen courier/i;
const esEventoRetencion = (ev) => RETENCION_RE.test(`${ev?.description || ""} ${ev?.title || ""} ${ev?.courier_text || ""}`);
const sbHeaders = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", Prefer: "return=minimal" };

async function marcarRetenida(op, ev) {
  const when = ev?.occurred_at || new Date().toISOString();
  // La op: queda en "en_aduana" (ahí está) con la marca de retenida.
  await fetch(`${SB_URL}/rest/v1/operations?id=eq.${op.id}&retenida_at=is.null`, { method: "PATCH", headers: sbHeaders, body: JSON.stringify({ retenida_at: when }) });
  // Evento interno para el cliente (lo ve en su portal).
  await upsertEvent(normalizeEvent({
    operation_id: op.id, source: "internal", external_id: `retenida-${op.id}`, status_code: "retenida",
    title: "Carga retenida por Aduana", location: "Ezeiza, AR", occurred_at: when,
    description: "La Aduana retuvo la carga y la excluyó del régimen courier. Nos estamos comunicando con vos para informarte los pasos a seguir.",
  }));
  // El vuelo (si no se marcó recibido todavía).
  let vuelo = null;
  try {
    const r = await fetch(`${SB_URL}/rest/v1/flight_operations?operation_id=eq.${op.id}&select=flights(id,flight_code,status,retenido_at)`, { headers: sbHeaders });
    for (const fo of ((await r.json()) || [])) {
      const fl = fo.flights; if (!fl) continue; vuelo = vuelo || fl;
      if (fl.status !== "recibido" && !fl.retenido_at) await fetch(`${SB_URL}/rest/v1/flights?id=eq.${fl.id}`, { method: "PATCH", headers: sbHeaders, body: JSON.stringify({ retenido_at: when }) });
    }
  } catch (e) { console.error("[sync] retenida vuelo", e.message); }
  const mail = await triggerMail(op.id, "retenida");
  try { await tgNotify(`🛑 <b>${op.operation_code}</b> retenida por Aduana${vuelo ? ` · ${vuelo.flight_code}` : ""} · ${op.international_carrier || ""} ${op.international_tracking || ""}\n${mail?.ok ? "Se le avisó al cliente por mail." : mail?.skipped ? `Mail: ${mail.skipped}` : "No se pudo mandar el mail al cliente."}\nEl tracking deja de seguirse; hay que marcar el vuelo recibido a mano cuando llegue.`); } catch {}
  return { retenida: true, mail };
}

// Internal secret for server-to-server calls to /api/notify.
const CRON_SECRET = process.env.CRON_SECRET || "";
// Explicit www. para evitar 307 redirect que strippea Authorization.
const BASE_URL = process.env.PUBLIC_BASE_URL || "https://www.argencargo.com.ar";

// Dispara /api/notify con bypass de CRON_SECRET (el endpoint lo acepta además del JWT admin).
async function triggerMail(op_id, trigger) {
  if (!CRON_SECRET) return { skipped: "no CRON_SECRET" };
  try {
    const r = await fetch(`${BASE_URL}/api/notify`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${CRON_SECRET}` },
      body: JSON.stringify({ op_id, trigger })
    });
    return await r.json();
  } catch (e) { return { error: e.message }; }
}

// Retenidas sin aviso (p. ej. marcadas por el SQL de backfill, no por el tracking): se les manda el mail
// en la próxima corrida. Dedup por sent_notifications.email_retenida (lo escribe /api/notify).
async function avisarRetenidasPendientes() {
  const desde = new Date(Date.now() - 14 * 86400000).toISOString();
  const r = await fetch(`${SB_URL}/rest/v1/operations?retenida_at=gte.${desde}&sent_notifications->>email_retenida=is.null&or=(sent_notifications->>silenciada.is.null)&select=id,operation_code,international_carrier,international_tracking`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
  const ops = await r.json().catch(() => null);
  if (!Array.isArray(ops)) return [];
  const out = [];
  for (const op of ops) {
    const mail = await triggerMail(op.id, "retenida");
    out.push({ op: op.operation_code, mail });
    if (mail?.ok) { try { await tgNotify(`🛑 <b>${op.operation_code}</b> retenida por Aduana · ${op.international_carrier || ""} ${op.international_tracking || ""}\nSe le avisó al cliente por mail.`); } catch {} }
  }
  return out;
}

async function fetchActiveOps(operationId, conRetencion = true) {
  // Las retenidas se siguen igual (04/11/2026): muchas veces el courier las libera por régimen general y
  // las entrega con el mismo tracking. Si la columna retenida_at no existe (falta el SQL), se reintenta sin pedirla.
  const sel = `id,operation_code,international_tracking,international_carrier,status,created_at${conRetencion ? ",retenida_at,sent_notifications" : ""}`;
  let url;
  if (operationId) {
    url = `${SB_URL}/rest/v1/operations?select=${sel}&id=eq.${operationId}`;
  } else {
    const statuses = ACTIVE_STATUSES.map(s => `"${s}"`).join(",");
    // Más nuevas primero: lo que está viajando ahora se sincroniza siempre, aunque el tiempo no alcance para todo.
    url = `${SB_URL}/rest/v1/operations?select=${sel}&status=in.(${statuses})&international_tracking=not.is.null&international_carrier=not.is.null&order=created_at.desc`;
  }
  const r = await fetch(url, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
  const d = await r.json();
  if (conRetencion && !Array.isArray(d) && String(d?.code) === "42703") return fetchActiveOps(operationId, false);
  return d;
}

function carrierRoute(carrier) {
  const c = (carrier || "").toLowerCase();
  if (c.includes("dhl")) return "dhl";
  if (c.includes("fedex")) return "fedex";
  if (c.includes("ups")) return "ups";
  return null;
}

function isCarrierConfigured(route) {
  if (route === "fedex") return fedexConfigured();
  if (route === "dhl") return dhlConfigured();
  if (route === "ups") return upsConfigured();
  return false;
}

async function callCarrier(route, trackingNumber) {
  if (route === "fedex") return getFedexTracking(trackingNumber);
  if (route === "dhl") return getDhlTracking(trackingNumber);
  if (route === "ups") return getUpsTracking(trackingNumber);
  return { error: `carrier desconocido: ${route}` };
}

// Procesa una sola op dada la respuesta del carrier ya consultada (puede ser compartida
// con otras ops si tienen el mismo tracking). Antes hacíamos una llamada al carrier por op
// y dos ops con el mismo tracking generaban rate-limit/fallas silenciosas.
async function applyEventsToOp(op, route, d) {
  if (d.error) {
    await updateSyncStatus(op.id, route, 0, d.error);
    return { op: op.operation_code, error: d.error };
  }

  let inserted = 0;
  let skippedOld = 0;
  const errors = [];
  // Cutoff: 1 día antes de la creación de la op. Cualquier evento más viejo es de un
  // tracking number reusado por DHL/FedEx (envío anterior de otra carga).
  const opCreatedAt = op.created_at ? new Date(op.created_at).getTime() : 0;
  const cutoffMs = opCreatedAt ? opCreatedAt - 24 * 60 * 60 * 1000 : 0;
  for (const ev of d.events || []) {
    if (cutoffMs && ev.occurred_at) {
      const evTs = new Date(ev.occurred_at).getTime();
      if (evTs && evTs < cutoffMs) { skippedOld++; continue; }
    }
    const { ok, error } = await upsertEvent(normalizeEvent({
      operation_id: op.id,
      source: route,
      carrier: op.international_carrier,
      ...ev
    }));
    if (ok) inserted++;
    else if (error && errors.length < 3) errors.push(error);
  }
  if (skippedOld > 0) console.log(`[sync] ${op.operation_code}: skipped ${skippedOld} eventos pre-creación (tracking reusado)`);

  // Retenida por Aduana: se marca una sola vez; el seguimiento sigue (puede liberarse por régimen general).
  let retencion = null;
  // Retención levantada a mano (22/12/2026: la carga volvió al régimen courier): sent_notifications.retencion_levantada
  // guarda cuándo. El evento viejo del courier sigue en el tracking y no tiene que volver a marcarla;
  // solo cuenta una retención posterior a esa fecha.
  const levantadaMs = op.sent_notifications?.retencion_levantada ? new Date(op.sent_notifications.retencion_levantada).getTime() : 0;
  const evRet = (d.events || []).find((ev) => esEventoRetencion(ev) && !(cutoffMs && ev.occurred_at && new Date(ev.occurred_at).getTime() < cutoffMs) && !(levantadaMs && !(ev.occurred_at && new Date(ev.occurred_at).getTime() > levantadaMs)));
  if (evRet && !op.retenida_at && op.retenida_at !== undefined) {
    try { retencion = await marcarRetenida(op, evRet); } catch (e) { console.error("[sync] retencion", e.message); }
  }

  // Actualizar carrier_pickup_at en el vuelo asociado (si hay): primer evento del carrier
  // posterior al dispatch del vuelo. Sirve para medir demora del agente en entregar al carrier.
  if (inserted > 0) {
    try {
      // Buscar vuelos asociados a esta op
      const foRes = await fetch(`${SB_URL}/rest/v1/flight_operations?operation_id=eq.${op.id}&select=flight_id,flights(id,dispatched_at,carrier_pickup_at,international_carrier)`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
      const fos = await foRes.json();
      for (const fo of (Array.isArray(fos) ? fos : [])) {
        const fl = fo.flights;
        // Solo update si no hay pickup_at todavía, el vuelo tiene dispatched_at, y el carrier es auto-sync (DHL/FedEx/UPS).
        if (!fl || fl.carrier_pickup_at || !fl.dispatched_at) continue;
        const carrierLow = (fl.international_carrier || "").toLowerCase();
        // UPS la maneja manualmente el admin (per pedido del usuario); solo auto DHL/FedEx
        if (!["dhl", "fedex"].includes(carrierLow)) continue;
        // Buscar primer evento REAL del carrier para esta op posterior al dispatched_at.
        // Filtramos:
        //  - source != internal (los "Estado actualizado a en_transito" son auto y se generan 1s después del dispatch)
        //  - title != "SD" (Shipment Data — solo recepción de tracking info, no pickup real)
        // Buscamos solo eventos posteriores a dispatched_at + 5 min (un pickup físico real
        // nunca ocurre tan rápido — si hay algo en <5 min es ruido/sintético).
        const minPickupTs = new Date(new Date(fl.dispatched_at).getTime() + 5 * 60 * 1000).toISOString();
        const evRes = await fetch(`${SB_URL}/rest/v1/tracking_events?operation_id=eq.${op.id}&occurred_at=gte.${encodeURIComponent(minPickupTs)}&source=neq.internal&title=neq.SD&or=(status_code.is.null,status_code.not.in.(unknown,pre-transit,OC,MP))&order=occurred_at.asc&limit=1&select=occurred_at,source,title`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
        const evs = await evRes.json();
        const first = Array.isArray(evs) && evs[0];
        if (first) {
          await fetch(`${SB_URL}/rest/v1/flights?id=eq.${fl.id}`, {
            method: "PATCH",
            headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", Prefer: "return=minimal" },
            body: JSON.stringify({ carrier_pickup_at: first.occurred_at, carrier_pickup_source: `auto_${carrierLow}` })
          });
        }
      }
    } catch (e) { console.error("[sync] carrier_pickup_at update failed", e.message); }
  }

  // ETA / fecha entrega real → operations.eta (y status si ya llegó al courier)
  // operations.eta es tipo DATE, así que truncamos el timestamp a YYYY-MM-DD.
  const patch = {};
  if (d.eta) {
    const m = String(d.eta).match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) patch.eta = m[1];
  }
  // Si el carrier ya ENTREGO, la fecha real manda sobre la estimada: los paquetes llegan
  // antes o despues de la ETA inicial y la op tiene que reflejar lo que paso de verdad.
  if (d.actualDelivery) {
    const m = String(d.actualDelivery).match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) patch.eta = m[1];
  }

  // El courier marcó ENTREGADO → queda en el vuelo (carrier_delivered_at) para que las pelotitas del
  // panel pasen a verde. El estado "recibido" lo pone el admin a mano (pedido 11/09/2026).
  if (d.actualDelivery) {
    try {
      const m3 = String(d.actualDelivery).match(/^(\d{4}-\d{2}-\d{2})/);
      const when = m3 ? `${m3[1]}T12:00:00Z` : new Date().toISOString();
      const foR = await fetch(`${SB_URL}/rest/v1/flight_operations?operation_id=eq.${op.id}&select=flights(id,status,carrier_delivered_at)`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
      for (const fo of ((await foR.json()) || [])) {
        const fl = fo.flights;
        if (!fl || fl.status === "recibido" || fl.carrier_delivered_at) continue;
        await fetch(`${SB_URL}/rest/v1/flights?id=eq.${fl.id}`, { method: "PATCH", headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify({ carrier_delivered_at: when }) });
      }
    } catch (e) { console.error("[sync] carrier_delivered_at", e.message); }
  }

  // RI con entrega directa: el courier (DHL/FedEx/UPS) entrega en el domicilio del cliente,
  // asi que al detectar la entrega real la op queda ENTREGADA en el sistema (pasa directo a
  // "A cobrar" del panel — no hay nada que coordinar). El mensaje al cliente (total en PESOS
  // con la cuenta para transferir, sin link) lo manda el cron bot-entregas en día hábil de
  // 9 a 20 h — antes salía de acá con el link, a cualquier hora (cambio 06/09).
  if (d.actualDelivery) {
    try {
      const rFull = await fetch(`${SB_URL}/rest/v1/operations?id=eq.${op.id}&select=id,operation_code,description,channel,delivery_public_token,delivery_completed_at,ri_entrega_directa,sent_notifications,clients(first_name,tax_condition,whatsapp)`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
      const full = (await rFull.json())?.[0];
      const esRiDirecta = full && full.channel === "aereo_blanco" && full.ri_entrega_directa !== false && (full.ri_entrega_directa === true || full.clients?.tax_condition === "responsable_inscripto");
      if (esRiDirecta) {
        const upd = {};
        if (!full.delivery_completed_at) {
          const m2 = String(d.actualDelivery).match(/^(\d{4}-\d{2}-\d{2})/);
          upd.delivery_completed_at = m2 ? `${m2[1]}T12:00:00Z` : new Date().toISOString();
        }
        if (Object.keys(upd).length) {
          await fetch(`${SB_URL}/rest/v1/operations?id=eq.${op.id}`, {
            method: "PATCH",
            headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", Prefer: "return=minimal" },
            body: JSON.stringify(upd),
          });
        }
      }
    } catch (e) { console.error("[sync] ri_entrega_directa hook failed", e.message); }
  }

  // Las transiciones de status (en_transito → arribo_argentina → en_aduana → entregada)
  // se manejan en DB vía la función SQL auto_update_op_statuses(), que dispara /api/cron/estados-ops
  // cada 15 min. Esa lógica se basa en la ubicación de los tracking_events (detecta
  // "tocó Argentina") en vez de depender de status codes específicos del carrier.
  // Acá sólo disparamos la función si insertamos eventos nuevos, para no esperar al cron.
  let dbTransitionRan = false;
  if (inserted > 0) {
    try {
      await fetch(`${SB_URL}/rest/v1/rpc/auto_update_op_statuses`, {
        method: "POST",
        headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" }
      });
      dbTransitionRan = true;
    } catch (e) { /* noop - el cron lo hará en 15 min */ }
  }

  let patchResult = null;
  if (Object.keys(patch).length) {
    const r = await fetch(`${SB_URL}/rest/v1/operations?id=eq.${op.id}`, {
      method: "PATCH",
      headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify(patch)
    });
    patchResult = { status: r.status, ok: r.ok };
    if (!r.ok) {
      const txt = await r.text();
      patchResult.error = txt.slice(0, 200);
      console.error(`PATCH eta failed for ${op.operation_code}:`, r.status, txt.slice(0, 300));
    } else {
      console.log(`PATCH eta OK for ${op.operation_code}: eta=${patch.eta}`);
    }
  }

  // Si la función DB cambió el status, disparar mail correspondiente (dedup por sent_notifications).
  if (dbTransitionRan) {
    try {
      const rOp = await fetch(`${SB_URL}/rest/v1/operations?id=eq.${op.id}&select=status`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
      const curOp = (await rOp.json())?.[0];
      if (curOp && curOp.status !== op.status && curOp.status === "arribo_argentina") {
        await triggerMail(op.id, "arribo");
      }
    } catch {}
  }

  // Notification #5: notify client about new tracking events
  if (inserted > 0) {
    try {
      const opRes = await fetch(`${SB_URL}/rest/v1/operations?id=eq.${op.id}&select=client_id`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
      const opData = await opRes.json();
      const clientId = Array.isArray(opData) && opData[0] ? opData[0].client_id : null;
      if (clientId) {
        const clRes = await fetch(`${SB_URL}/rest/v1/clients?id=eq.${clientId}&select=auth_user_id`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
        const clData = await clRes.json();
        const authUid = Array.isArray(clData) && clData[0] ? clData[0].auth_user_id : null;
        if (authUid) {
          await fetch(`${SB_URL}/rest/v1/notifications`, {
            method: "POST",
            headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", Prefer: "return=minimal" },
            body: JSON.stringify({ user_id: authUid, portal: "cliente", title: "Actualización de tracking", body: `Operación ${op.operation_code}: ${inserted} nuevos eventos`, link: `?op=${op.operation_code}` })
          });
        }
      }
    } catch (e) { console.error("notif error", e); }
  }

  await updateSyncStatus(op.id, route, inserted, errors[0] || null);
  return { op: op.operation_code, inserted, carrier: route, eta_from_carrier: d.eta || null, eta_patch: patch.eta || null, eta_patch_result: patchResult, retencion: retencion || undefined, errors: errors.length ? errors : undefined };
}

// Wrapper para casos individuales (botón manual): llama al carrier y aplica.
async function syncOne(op) {
  const route = carrierRoute(op.international_carrier);
  if (!route) return { op: op.operation_code, skipped: "carrier desconocido" };
  if (!isCarrierConfigured(route)) {
    await updateSyncStatus(op.id, route, 0, `${route.toUpperCase()} API no configurada`);
    return { op: op.operation_code, skipped: `${route} no configurada` };
  }
  const d = await callCarrier(route, op.international_tracking);
  return await applyEventsToOp(op, route, d);
}

async function runSync(req) {
  const auth = req.headers.get("authorization") || "";
  const expected = process.env.CRON_SECRET || "";
  let authorized = !!expected && auth === `Bearer ${expected}`;
  if (!authorized && auth.startsWith("Bearer ")) {
    // Verificar que es un JWT de admin válido
    const jwt = auth.slice(7);
    try {
      const v = await fetch(`${SB_URL}/rest/v1/profiles?select=role&id=eq.${(await payloadVerificado(jwt)).sub}`, {
        headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` }
      });
      const p = await v.json();
      if (Array.isArray(p) && ["admin", "empleado"].includes(p[0]?.role)) authorized = true;
    } catch {}
  }
  if (!authorized) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!SB_SERVICE) return Response.json({ error: "SUPABASE_SERVICE_ROLE no configurado" }, { status: 500 });

  const startedAt = Date.now();
  const operationId = new URL(req.url).searchParams.get("operation_id");
  const modo = operationId ? "uno" : modoDeCorrida();
  let avisosRetenidas = [];
  if (modo === "completo") { try { avisosRetenidas = await avisarRetenidasPendientes(); } catch (e) { console.error("[sync] avisos retenidas", e.message); } }
  const ops = await fetchActiveOps(operationId);
  if (!Array.isArray(ops)) return Response.json({ error: "failed to fetch ops", detail: ops }, { status: 500 });

  // Agrupar por (carrier_route, tracking_number) para no hacer dos llamadas al carrier
  // por el mismo waybill cuando 2+ ops comparten tracking (consolidaciones).
  const groups = new Map();
  for (const op of ops) {
    const route = carrierRoute(op.international_carrier);
    const tracking = (op.international_tracking || "").trim();
    if (!route || !tracking) continue;
    const key = `${route}::${tracking}`;
    if (!groups.has(key)) groups.set(key, { route, tracking, ops: [] });
    groups.get(key).ops.push(op);
  }

  // Procesar un grupo: una llamada al carrier + apply a todas las ops del grupo.
  const processGroup = async (g) => {
    if (!isCarrierConfigured(g.route)) {
      await Promise.all(g.ops.map(o => updateSyncStatus(o.id, g.route, 0, `${g.route.toUpperCase()} API no configurada`)));
      return g.ops.map(o => ({ op: o.operation_code, skipped: `${g.route} no configurada` }));
    }
    const d = await callCarrier(g.route, g.tracking);
    return await Promise.all(g.ops.map(o => applyEventsToOp(o, g.route, d)));
  };

  // Separar por carrier:
  //  - DHL tier gratuito: 1 req/segundo. Serializamos con throttle de 1100ms entre llamadas.
  //  - FedEx / UPS: rate-limits más permisivos, paralelo OK.
  const dhlGroups = [];
  const otherGroups = [];
  for (const g of groups.values()) {
    if (g.route === "dhl") dhlGroups.push(g);
    else otherGroups.push(g);
  }
  // Corridas intermedias: DHL solo lo que está en Argentina (minuto 30) o nada (el resto). Ver cadencia arriba.
  let dhlOmitidos = 0;
  let dhlPlan = null;
  if (modo === "rapido" || modo === "medio") { dhlOmitidos = dhlGroups.length; dhlGroups.length = 0; }
  else if (modo === "completo") {
    // Por llegar (17/12/2026, FL-0256): DHL ya mandó el aviso previo de aduana, que sale cuando la carga
    // vuela el último tramo. Esas guías se miran con el ritmo de las que están en Argentina, para que
    // el arribo no tarde hasta 3 horas (o más) en aparecer.
    let porLlegar = new Set();
    try {
      const desde = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
      const rPl = await fetch(`${SB_URL}/rest/v1/tracking_events?source=eq.dhl&occurred_at=gte.${encodeURIComponent(desde)}&courier_text=ilike.*iniciando%20el%20proceso%20de%20aduana*&select=operation_id&limit=200`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
      const filasPl = await rPl.json();
      if (Array.isArray(filasPl)) porLlegar = new Set(filasPl.map(x => x.operation_id));
    } catch (e) { console.error("[sync] por llegar", e?.message); }
    const enAr = dhlGroups.filter(g => g.ops.some(o => EN_ARGENTINA.includes(o.status) || porLlegar.has(o.id)));
    const enViaje = dhlGroups.filter(g => !enAr.includes(g));
    dhlPlan = planDhl(enAr.length, enViaje.length);
    const hora = new Date().getUTCHours();
    const tocan = [...(hora % dhlPlan.cadaAr === 0 ? enAr : []), ...(hora % dhlPlan.cadaViaje === 0 ? enViaje : [])];
    dhlOmitidos = dhlGroups.length - tocan.length;
    dhlGroups.length = 0; dhlGroups.push(...tocan);
  }

  // Carriers permisivos en paralelo
  const otherSettled = await Promise.allSettled(otherGroups.map(processGroup));

  // DHL en serie con throttle (~1100ms entre llamadas para quedar por debajo del límite).
  const DHL_THROTTLE_MS = 1100;
  const dhlResults = [];
  // Orden: primero lo que ya está en Argentina (es lo que más cambia); después, la op más nueva.
  const enArg = (g) => g.ops.some(o => EN_ARGENTINA.includes(o.status)) ? 1 : 0;
  dhlGroups.sort((a, b) => (enArg(b) - enArg(a)) || (Math.max(...b.ops.map(o => new Date(o.created_at).getTime())) - Math.max(...a.ops.map(o => new Date(o.created_at).getTime()))));
  for (let i = 0; i < dhlGroups.length; i++) {
    if (Date.now() - startedAt > TIME_BUDGET_MS) {
      console.log(`[sync] presupuesto de tiempo agotado: quedan ${dhlGroups.length - i} grupos DHL para la próxima corrida`);
      for (let j = i; j < dhlGroups.length; j++) dhlResults.push({ status: "fulfilled", value: dhlGroups[j].ops.map(o => ({ op: o.operation_code, skipped: "sin tiempo, próxima corrida" })) });
      break;
    }
    if (i > 0) await new Promise(r => setTimeout(r, DHL_THROTTLE_MS));
    try {
      const res = await processGroup(dhlGroups[i]);
      dhlResults.push({ status: "fulfilled", value: res });
    } catch (e) {
      dhlResults.push({ status: "rejected", reason: e });
      // Cupo agotado: insistir con el resto no trae nada y solo suma rechazos.
      if (/\b429\b/.test(String(e?.message || e))) {
        for (let j = i + 1; j < dhlGroups.length; j++) dhlResults.push({ status: "fulfilled", value: dhlGroups[j].ops.map(o => ({ op: o.operation_code, skipped: "cupo de DHL agotado" })) });
        break;
      }
    }
  }

  const allSettled = [...otherSettled, ...dhlResults];
  const allGroupList = [...otherGroups, ...dhlGroups];
  const grouped = allSettled.flatMap((s, i) => {
    if (s.status === "fulfilled") return s.value;
    const g = allGroupList[i];
    return g.ops.map(o => ({ op: o.operation_code, error: String(s.reason?.message || s.reason) }));
  });

  // Ops descartadas en el agrupamiento (sin tracking o carrier desconocido) → sync individual.
  const groupedOpIds = new Set();
  for (const g of groups.values()) for (const o of g.ops) groupedOpIds.add(o.id);
  const orphans = ops.filter(o => !groupedOpIds.has(o.id));
  const orphanSettled = await Promise.allSettled(orphans.map(o => syncOne(o)));
  const orphanRes = orphanSettled.map((s, i) => s.status === "fulfilled" ? s.value : { op: orphans[i].operation_code, error: String(s.reason?.message || s.reason) });

  const results = [...grouped, ...orphanRes];
  // Marca de corrida exitosa (el cron de salud avisa por Telegram si pasa mucho tiempo sin una).
  try { await fetch(`${SB_URL}/rest/v1/cs_settings?on_conflict=key`, { method: "POST", headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key: "tracking_sync_last_ok", value: { at: new Date().toISOString(), synced: results.length }, updated_at: new Date().toISOString() }) }); } catch {}
  return Response.json({ modo, synced: results.length, groups: groups.size, dhl_omitidos: dhlOmitidos, dhl_plan: dhlPlan, avisos_retenidas: avisosRetenidas, results });
}

// GET y POST → mismo comportamiento. Vercel Cron usa GET por defecto.
export async function GET(req) { return runSync(req); }
export async function POST(req) { return runSync(req); }
