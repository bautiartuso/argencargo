// GET  /api/presupuesto/[token] → cotización del admin para que el cliente la vea sin login
// POST /api/presupuesto/[token] → el cliente acepta una de las alternativas
//
// Es el equivalente de /api/cotizacion (cotizaciones GI) pero para las cotizaciones que arma el
// admin. La diferencia central: acá el cliente compara VARIOS servicios (aéreo, marítimo LCL/FCL,
// marítimo integral) y elige uno, en vez de recibir un PDF con una sola alternativa.
//
// Si elige Marítimo Carga LCL/FCL, la operación nace sola (15/12/2026): primera etapa, con los
// productos, los bultos y el presupuesto de la cotización, y queda esperando en CRM → Etiquetado LCL.
// Si la ficha del cliente todavía no tiene cuenta del portal, el mismo link le deja crearla (./cuenta).
import { CANAL_LCL, crearOpDesdeCotizacion, cuentaDeCotizacion, datosQueFaltan } from "../../../../lib/op-desde-cotizacion";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const SB = process.env.SUPABASE_SERVICE_ROLE;
const BASE_URL = process.env.PUBLIC_BASE_URL || "https://www.argencargo.com.ar";

export const dynamic = "force-dynamic";

const sbFetch = async (path, init = {}) => {
  const r = await fetch(`${SB_URL}/rest/v1${path}`, {
    ...init,
    cache: "no-store",
    headers: { apikey: SB, Authorization: `Bearer ${SB}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const txt = await r.text();
  let parsed = null; try { parsed = JSON.parse(txt); } catch {}
  return { status: r.status, body: parsed };
};

// Deja pasar solo las alternativas que el admin eligió mostrar. Si no eligió ninguna en particular,
// se muestran todas las cotizadas.
function alternativasVisibles(quote) {
  const alts = Array.isArray(quote.channel_alternatives) ? quote.channel_alternatives : [];
  const visibles = Array.isArray(quote.visible_channels) ? quote.visible_channels : null;
  if (!visibles || visibles.length === 0) return alts;
  return alts.filter((a) => visibles.includes(a.key));
}

async function cargar(token) {
  const qRes = await sbFetch(`/quotes?public_token=eq.${encodeURIComponent(token)}&select=*&limit=1`);
  if (qRes.status >= 400 || !Array.isArray(qRes.body) || qRes.body.length === 0) return null;
  return qRes.body[0];
}

export async function GET(_req, { params }) {
  if (!SB) return Response.json({ error: "Server config missing" }, { status: 500 });
  const { token } = await params;
  if (!token) return Response.json({ error: "Token requerido" }, { status: 400 });

  const quote = await cargar(token);
  if (!quote) return Response.json({ error: "Cotización no encontrada" }, { status: 404 });

  const vencida = quote.expires_at ? new Date(quote.expires_at).getTime() < Date.now() : false;
  const { operacion, cuenta } = await cuentaDeCotizacion(quote);
  // Si la cotización no trae cliente, qué pedirle a la persona antes de abrir la operación (solo LCL/FCL).
  const pide = !quote.accepted_at && (quote.channel_alternatives || []).some((a) => a?.key === CANAL_LCL) ? await datosQueFaltan(quote).catch(() => null) : null;

  return Response.json({
    ok: true,
    vencida,
    aceptada: !!quote.accepted_at,
    operacion,
    cuenta,
    pide,
    quote: {
      id: quote.id,
      numero: quote.quote_number ? `AGC-${String(quote.quote_number).padStart(5, "0")}` : null,
      client_name: quote.client_name,
      client_code: quote.client_code,
      origin: quote.origin,
      products: quote.products || [],
      packages: quote.packages || [],
      total_fob: Number(quote.total_fob || 0),
      total_weight: Number(quote.total_weight || 0),
      total_cbm: Number(quote.total_cbm || 0),
      notes: quote.notes || null,
      created_at: quote.created_at,
      expires_at: quote.expires_at,
      accepted_at: quote.accepted_at,
      selected: quote.client_selected_channel || null,
      alternativas: alternativasVisibles(quote),
    },
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req, { params }) {
  if (!SB) return Response.json({ error: "Server config missing" }, { status: 500 });
  const { token } = await params;
  const body = await req.json().catch(() => ({}));
  const { channel_key } = body;
  if (!channel_key) return Response.json({ error: "Elegí una opción" }, { status: 400 });

  const quote = await cargar(token);
  if (!quote) return Response.json({ error: "Cotización no encontrada" }, { status: 404 });
  if (quote.expires_at && new Date(quote.expires_at).getTime() < Date.now()) {
    return Response.json({ error: "Esta cotización venció. Pedinos una nueva." }, { status: 410 });
  }
  // El canal elegido tiene que ser uno de los que se le mostraron: si no, se podria aceptar por API
  // una alternativa que el admin decidio no ofrecer.
  const visibles = alternativasVisibles(quote);
  const elegida = visibles.find((a) => a.key === channel_key);
  if (!elegida) return Response.json({ error: "Esa opción no está disponible en esta cotización" }, { status: 400 });

  // Chequeamos el resultado: sin esto un rechazo de la base (paso con el check de status) se
  // traga la aceptacion entera y el cliente igual ve la pantalla de confirmado.
  // El estado va aparte y nunca pisa «convertida»: ese valor es la traba que evita crear dos
  // operaciones si el cliente toca dos veces.
  const upd = await sbFetch(`/quotes?id=eq.${quote.id}`, {
    method: "PATCH",
    body: JSON.stringify({ client_selected_channel: channel_key, accepted_at: quote.accepted_at || new Date().toISOString() }),
  });
  const est = upd.status >= 400 ? upd : await sbFetch(`/quotes?id=eq.${quote.id}&status=neq.converted`, { method: "PATCH", body: JSON.stringify({ status: "accepted" }) });
  if (upd.status >= 400 || est.status >= 400) {
    console.error("[POST presupuesto] no se pudo guardar la aceptacion", upd.status, upd.body, est.status, est.body);
    return Response.json({ error: "No pudimos registrar tu elección. Escribinos por WhatsApp y lo resolvemos." }, { status: 500 });
  }

  // Marítimo Carga LCL/FCL: la operación se crea acá. Si algo falla, la aceptación queda igual y el
  // aviso al admin dice qué faltó.
  let alta = null;
  if (channel_key === CANAL_LCL) {
    // Lo que escribió la persona en el link cuando la cotización no traía cliente (nombre y WhatsApp).
    const datos = { nombre: String(body.nombre || "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80), whatsapp: `${/^\s*\+/.test(String(body.whatsapp || "")) ? "+" : ""}${String(body.whatsapp || "").replace(/\D/g, "").slice(0, 15)}` };
    try { alta = await crearOpDesdeCotizacion(quote, elegida, datos); }
    catch (e) { console.error("[POST presupuesto] alta de la operación", e?.message); alta = { falta: "operacion" }; }
  }

  // Avisar al admin: sin esto la aceptacion queda esperando a que alguien entre a mirar.
  try {
    const admins = await sbFetch(`/profiles?role=eq.admin&select=id`);
    const ids = (Array.isArray(admins.body) ? admins.body : []).map((a) => a.id).filter(Boolean);
    const fichaNueva = alta?.cliente?.nuevo ? `${alta.cliente.first_name || ""} ${alta.cliente.last_name && alta.cliente.last_name !== "—" ? alta.cliente.last_name : ""}`.trim() : "";
    const quien = `${quote.client_name || fichaNueva || ""}${quote.client_code ? ` · ${quote.client_code}` : ""}`.trim() || "Un cliente";
    const title = alta?.op ? `✅ Cotización aceptada · ${alta.op.operation_code}` : "✅ Cotización aceptada";
    const monto = `USD ${Number(elegida.totalAbonar || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const sigue = !alta ? ""
      : alta.op ? (alta.creada === false ? ` · ya tenía la operación ${alta.op.operation_code}` : ` · se creó ${alta.op.operation_code}${alta.cliente?.client_code ? ` (${alta.cliente.nuevo ? "cliente nuevo " : ""}${alta.cliente.client_code})` : ""}${alta.incompleta ? ", revisá productos y bultos" : ""}: falta etiquetar`)
      : alta.falta === "cliente" ? " · no se creó la operación: la cotización no tiene cliente" : " · no se pudo crear la operación: cargala a mano";
    const msg = `${quien} eligió ${elegida.name || channel_key} · ${monto}${sigue}`;
    for (const id of ids) {
      await sbFetch(`/notifications`, {
        method: "POST",
        body: JSON.stringify({ user_id: id, portal: "admin", title, body: msg, link: "/admin" }),
      }).catch(() => {});
      fetch(`${BASE_URL}/api/push/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.CRON_SECRET}` },
        body: JSON.stringify({ user_id: id, portal: "admin", title, body: msg, url: "/admin" }),
      }).catch(() => {});
    }
  } catch (e) { console.error("[POST presupuesto] aviso admin", e.message); }

  // Con la operación creada, la página le ofrece crear su cuenta si la ficha todavía no tiene.
  const cuenta = alta?.op ? (await cuentaDeCotizacion({ operation_id: alta.op.id }).catch(() => ({}))).cuenta || null : null;
  return Response.json({ ok: true, elegida, operacion: alta?.op?.operation_code || null, cuenta });
}
