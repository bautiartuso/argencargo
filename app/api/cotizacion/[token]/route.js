// GET  /api/cotizacion/[token] → cotización GI para el cliente (con sesión iniciada)
// POST /api/cotizacion/[token] → { action: "accept", channel, delivery_zone } | { action: "reject", reason }
//
// Desde 13/10/2026 el link NO es público: hay que iniciar sesión con la cuenta del cliente de la
// cotización (o ser admin/empleado/socio asignado, que la ven sin poder aceptar). Así queda
// registrado quién aceptó o rechazó. Tampoco viajan costos internos: ni costo unitario del
// proveedor, ni costos reales, ni honorarios. A cada producto se le manda solo su "peso" (parte
// del FOB total) para prorratear el precio final.
import { DELIVERY_CFG_KEYS, matchLocality, computeDeliveryCostUsd, kgEquivalente } from "../../../../lib/delivery";
import { clienteDe } from "../../../../lib/gi-prospecto";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const SB = process.env.SUPABASE_SERVICE_ROLE;
const SB_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5oZnNsdml4aGxiaXlmbWVkbWJyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU4MzM5NjEsImV4cCI6MjA5MTQwOTk2MX0.5TDSTpaPBHDGc2ML5u-UT3ct8_a4rwy6SSEQkbJy3cY";

const sbFetch = async (path, init = {}) => {
  const r = await fetch(`${SB_URL}/rest/v1${path}`, {
    ...init,
    headers: { apikey: SB, Authorization: `Bearer ${SB}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const txt = await r.text();
  let parsed = null; try { parsed = JSON.parse(txt); } catch {}
  return { status: r.status, body: parsed };
};

// La oficina es la de Argencargo (ya no se configura aparte en GI).
const OFICINA = { office_address: "Quesada 2678", office_locality: "Núñez, CABA", office_hours: "Lunes a viernes de 10 a 18 h", office_phone: "+54 9 11 2508-8580" };

const CHANNEL_KEYS = {
  aereo_blanco: "cost_aereo_int_total_usd",
  maritimo_negro: "cost_maritimo_lcl_total_usd",
  maritimo_blanco: "cost_maritimo_int_total_usd",
};

// Un servicio oculto (hidden_channels) no le llega al cliente: ni el precio ni la opción de elegirlo.
// Si ya lo había elegido antes de que se oculte, se respeta.
const oculto = (quote, canal) => Array.isArray(quote.hidden_channels) && quote.hidden_channels.includes(canal) && quote.selected_channel !== canal;
const precioVisible = (quote, canal) => (oculto(quote, canal) ? null : quote[CHANNEL_KEYS[canal]]);

const cargarCotizacion = async (token) => {
  const q = await sbFetch(`/gi_quotes?public_token=eq.${encodeURIComponent(token)}&select=*,gi_quote_requests(request_code,client_id,assigned_partner_id,prospect_first_name,prospect_last_name,prospect_whatsapp,clients(id,auth_user_id,first_name,last_name,email,city,province,postal_code,gi_partner_id)),gi_quote_products(*),gi_quote_packages(*)`);
  return Array.isArray(q.body) && q.body[0] ? q.body[0] : null;
};

// Quién está mirando: "cliente" (dueño de la cotización), "staff" (admin/empleado/socio asignado),
// o null (otra cuenta).
const quienMira = async (req, quote) => {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!tok) return { user: null, rol: null };
  const user = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_ANON, Authorization: `Bearer ${tok}` } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!user?.id) return { user: null, rol: null };
  const cl = clienteDe(quote.gi_quote_requests) || {};
  if (cl.auth_user_id && cl.auth_user_id === user.id) return { user, rol: "cliente" };
  const p = await sbFetch(`/profiles?id=eq.${user.id}&select=role,is_gi_partner&limit=1`);
  const prof = Array.isArray(p.body) ? p.body[0] : null;
  if (["admin", "empleado"].includes(prof?.role)) return { user, rol: "staff" };
  if (prof?.is_gi_partner) return { user, rol: "staff" }; // socios con control total (20/10/2026)
  return { user, rol: null };
};

const cargaDe = (prods, pkgs) => {
  let kg = 0, cbm = 0;
  if (Array.isArray(pkgs) && pkgs.length) {
    for (const k of pkgs) { const n = Number(k.pkg_count || 0); kg += Number(k.weight_kg || 0) * n; cbm += (Number(k.length_cm || 0) * Number(k.width_cm || 0) * Number(k.height_cm || 0)) / 1e6 * n; }
    return { kg, cbm };
  }
  for (const p of prods) {
    const n = Number(p.pkg_count || 0);
    kg += Number(p.pkg_weight_kg || 0) * n;
    cbm += (Number(p.pkg_length_cm || 0) * Number(p.pkg_width_cm || 0) * Number(p.pkg_height_cm || 0)) / 1e6 * n;
  }
  return { kg, cbm };
};

// Envío a domicilio con las MISMAS tarifas que Argencargo (lib/delivery.js): Capital fijo, el resto
// por km, y recargo por volumen. Si la ficha del cliente tiene localidad conocida, se ofrece esa; si no, CABA y "a coordinar".
const opcionesEntrega = async (cliente, kg) => {
  const [cfgR, locR] = await Promise.all([
    sbFetch(`/calc_config?key=in.(${DELIVERY_CFG_KEYS})&select=key,value`),
    sbFetch(`/delivery_localities?active=eq.true&select=name,keywords,km_from_origin,peaje_ars&order=sort_order.asc`),
  ]);
  const cfg = {};
  (Array.isArray(cfgR.body) ? cfgR.body : []).forEach((r) => { cfg[r.key] = Number(r.value); });
  const city = cliente?.city && cliente.city !== "—" ? cliente.city : "";
  const prov = cliente?.province && cliente.province !== "—" ? cliente.province : "";
  const match = matchLocality(city, prov, Array.isArray(locR.body) ? locR.body : [], cliente?.postal_code);
  return {
    domicilio: match ? { zona: match.name, costo: computeDeliveryCostUsd(match, cfg, kg) } : null,
    caba: computeDeliveryCostUsd({ name: "CABA", isCaba: true, km_from_origin: 0 }, cfg, kg),
  };
};

const vencida = (q) => q.expires_at && new Date(q.expires_at) < new Date() && !["accepted", "converted", "rejected"].includes(q.status);

// Hasta que se corra migrations/2026_10_13_gi_cotizacion_login.sql las columnas nuevas no existen:
// si el PATCH falla por eso, se reintenta sin ellas.
const NUEVAS = ["responded_by", "rejected_at", "reject_reason"];
const patchQuote = async (filtro, data) => {
  const ops = { method: "PATCH", headers: { Prefer: "return=representation" } };
  let r = await sbFetch(`/gi_quotes?${filtro}`, { ...ops, body: JSON.stringify(data) });
  if (r.status >= 400 && NUEVAS.some((c) => JSON.stringify(r.body || "").includes(c))) {
    const limpio = Object.fromEntries(Object.entries(data).filter(([k]) => !NUEVAS.includes(k)));
    r = await sbFetch(`/gi_quotes?${filtro}`, { ...ops, body: JSON.stringify(limpio) });
  }
  return r;
};

const registrar = (quote, type, meta) => sbFetch(`/gi_quote_communications`, {
  method: "POST",
  body: JSON.stringify({ quote_id: quote.id, request_id: quote.request_id, type, meta }),
}).catch(() => {});

export async function GET(req, { params }) {
  if (!SB) return Response.json({ error: "Server config missing" }, { status: 500 });
  const { token } = await params;
  const quote = token ? await cargarCotizacion(token) : null;
  if (!quote) return Response.json({ error: "Cotización no encontrada" }, { status: 404 });
  const cl = clienteDe(quote.gi_quote_requests) || {};

  // Pedido sin ficha (06/11/2026, Bautista): el interesado entra directo con el link, sin crear cuenta.
  // La cuenta se le pide recién cuando ya es cliente (la ficha existe).
  const sinCuenta = !quote.gi_quote_requests?.client_id && !!cl.prospecto;
  let { user, rol } = await quienMira(req, quote);
  if (sinCuenta && (!user || !rol)) { user = null; rol = "cliente"; }
  if (!user && !sinCuenta) {
    // Sin sesión: solo lo mínimo para armar la pantalla de ingreso.
    return Response.json({
      login: true,
      nombre: cl.first_name || "",
      codigo: quote.gi_quote_requests?.request_code || "",
      tiene_cuenta: !!cl.auth_user_id,
    }, { status: 401 });
  }
  if (!rol) {
    return Response.json({ otra_cuenta: true, nombre: cl.first_name || "", email: user.email || "" }, { status: 403 });
  }

  const settingsRes = await sbFetch(`/gi_settings?select=terms_and_conditions&limit=1`);

  // Vista del cliente: se registra como máximo una vez cada 30 min.
  if (rol === "cliente" && !["accepted", "converted", "rejected"].includes(quote.status)) {
    try {
      const recent = await sbFetch(`/gi_quote_communications?quote_id=eq.${quote.id}&type=eq.link_viewed&select=created_at&order=created_at.desc&limit=1`);
      const last = Array.isArray(recent.body) && recent.body[0] ? new Date(recent.body[0].created_at) : null;
      if (!last || (Date.now() - last.getTime()) / 60000 > 30) {
        await registrar(quote, "link_viewed", { user_id: user?.id || null, email: user?.email || null, sin_cuenta: sinCuenta || undefined, ua: req.headers.get("user-agent") || null });
      }
    } catch {}
  }

  const prods = (quote.gi_quote_products || []).slice().sort((a, b) => (a.display_order || 0) - (b.display_order || 0));
  const fobTotal = prods.reduce((s, p) => s + Number(p.unit_cost_usd || 0) * Number(p.quantity || 0), 0);
  const { kg, cbm } = cargaDe(prods, quote.gi_quote_packages);
  const productos = prods.map((p) => {
    const fob = Number(p.unit_cost_usd || 0) * Number(p.quantity || 0);
    return {
      id: p.id, description: p.description, quantity: p.quantity, photo_url: p.photo_url, photo_urls: Array.isArray(p.photo_urls) && p.photo_urls.length ? p.photo_urls : (p.photo_url ? [p.photo_url] : []),
      lead_time_days: p.lead_time_days, origin: p.origin, display_order: p.display_order,
      peso: fobTotal > 0 ? fob / fobTotal : 1 / Math.max(prods.length, 1),
    };
  });

  return Response.json({
    rol,
    sin_cuenta: sinCuenta,
    vencida: vencida(quote),
    quote: {
      id: quote.id, status: quote.status, expires_at: quote.expires_at, sent_at: quote.sent_at, created_at: quote.created_at,
      payment_plan: quote.payment_plan, delivery_zone: quote.delivery_zone,
      selected_channel: quote.selected_channel, selected_delivery_zone: quote.selected_delivery_zone,
      selected_delivery_cost_usd: quote.selected_delivery_cost_usd, accepted_at: quote.accepted_at,
      cost_aereo_int_total_usd: precioVisible(quote, "aereo_blanco"),
      cost_maritimo_lcl_total_usd: precioVisible(quote, "maritimo_negro"),
      cost_maritimo_int_total_usd: precioVisible(quote, "maritimo_blanco"),
      request_code: quote.gi_quote_requests?.request_code || "",
      client: { first_name: cl.first_name, last_name: cl.last_name, city: cl.city, province: cl.province },
    },
    productos,
    carga: { kg, cbm },
    entrega: await opcionesEntrega(cl, kgEquivalente(kg, cbm)),
    settings: { ...OFICINA, terms_and_conditions: (Array.isArray(settingsRes.body) && settingsRes.body[0]?.terms_and_conditions) || "" },
  });
}

export async function POST(req, { params }) {
  if (!SB) return Response.json({ error: "Server config missing" }, { status: 500 });
  const { token } = await params;
  let body = null; try { body = await req.json(); } catch {}
  const quote = token ? await cargarCotizacion(token) : null;
  if (!quote) return Response.json({ error: "Cotización no encontrada" }, { status: 404 });

  const sinCuenta = !quote.gi_quote_requests?.client_id && !!(clienteDe(quote.gi_quote_requests) || {}).prospecto;
  let { user, rol } = await quienMira(req, quote);
  if (sinCuenta && (!user || !rol)) { user = null; rol = "cliente"; }
  if (!user && !sinCuenta) return Response.json({ error: "Iniciá sesión para responder la cotización" }, { status: 401 });
  if (rol !== "cliente") return Response.json({ error: "Solo el cliente puede responder la cotización" }, { status: 403 });
  if (["accepted", "converted"].includes(quote.status)) return Response.json({ error: "Esta cotización ya fue aceptada", already: true }, { status: 409 });
  if (quote.status === "rejected") return Response.json({ error: "Esta cotización ya fue rechazada" }, { status: 409 });
  if (vencida(quote)) return Response.json({ error: "La cotización está vencida. Pedinos una actualizada." }, { status: 410 });

  const quien = { user_id: user?.id || null, email: user?.email || null, ...(sinCuenta ? { sin_cuenta: true } : {}) };

  if (body?.action === "reject") {
    const reason = String(body.reason || "").trim().slice(0, 500) || null;
    const r = await patchQuote(`id=eq.${quote.id}`, { status: "rejected", rejected_at: new Date().toISOString(), reject_reason: reason, responded_by: user?.id || null });
    if (r.status >= 400) return Response.json({ error: "No se pudo registrar la respuesta" }, { status: 500 });
    await sbFetch(`/gi_quote_requests?id=eq.${quote.request_id}`, { method: "PATCH", body: JSON.stringify({ status: "rejected" }) });
    await registrar(quote, "rejected", { ...quien, reason });
    return Response.json({ ok: true, rejected: true });
  }

  if (!body?.channel || !CHANNEL_KEYS[body.channel]) return Response.json({ error: "Elegí un servicio" }, { status: 400 });
  const channelTotal = Number(precioVisible(quote, body.channel) || 0);
  if (!(channelTotal > 0)) return Response.json({ error: "Ese servicio no está disponible en esta cotización" }, { status: 400 });
  const zone = String(body.delivery_zone || "oficina");

  let deliveryCost = 0;
  if (!["oficina", "coordinar", "interior_coordinar"].includes(zone)) {
    const cg = cargaDe(quote.gi_quote_products || [], quote.gi_quote_packages);
    const ent = await opcionesEntrega(quote.gi_quote_requests?.clients, kgEquivalente(cg.kg, cg.cbm));
    if (zone === "CABA") deliveryCost = ent.caba;
    else if (ent.domicilio && zone === ent.domicilio.zona) deliveryCost = ent.domicilio.costo;
    else return Response.json({ error: "Zona de entrega inválida" }, { status: 400 });
  }
  const finalTotal = channelTotal + deliveryCost;

  // Se acepta con un PATCH condicionado al estado: si se toca dos veces, el segundo no hace nada.
  const r = await patchQuote(`id=eq.${quote.id}&status=in.(draft,sent)`, {
    status: "accepted", selected_channel: body.channel, selected_delivery_zone: zone,
    selected_delivery_cost_usd: deliveryCost, accepted_at: new Date().toISOString(), responded_by: user?.id || null,
  });
  if (r.status >= 400) return Response.json({ error: "No se pudo registrar la aceptación" }, { status: 500 });
  if (!Array.isArray(r.body) || !r.body.length) return Response.json({ error: "Esta cotización ya fue respondida", already: true }, { status: 409 });
  await sbFetch(`/gi_quote_requests?id=eq.${quote.request_id}`, { method: "PATCH", body: JSON.stringify({ status: "accepted" }) });
  await registrar(quote, "accepted", { ...quien, channel: body.channel, delivery_zone: zone, total: finalTotal });

  // Aviso al admin (campana + push), sin bloquear la respuesta.
  try {
    const admins = await sbFetch(`/profiles?role=eq.admin&select=id`);
    const cl = clienteDe(quote.gi_quote_requests) || {};
    const title = `✅ Cotización ${quote.gi_quote_requests?.request_code || ""} aceptada`;
    const bodyTxt = `${`${cl.first_name || ""} ${cl.last_name || ""}`.trim()} · USD ${finalTotal.toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;
    for (const a of (Array.isArray(admins.body) ? admins.body : [])) {
      await sbFetch(`/notifications`, { method: "POST", body: JSON.stringify({ user_id: a.id, portal: "admin", title, body: bodyTxt, link: "/gi" }) });
    }
  } catch {}

  return Response.json({ ok: true, total: finalTotal, channel: body.channel, delivery_zone: zone });
}
