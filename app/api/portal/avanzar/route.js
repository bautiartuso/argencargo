// POST /api/portal/avanzar — el cliente toca «Avanzar» con una cotización suya de la calculadora del
// portal (15/12/2026). Si avanza con Marítimo Carga LCL/FCL la operación nace sola: primera etapa, con
// los productos, los bultos y el presupuesto de la cotización, y queda esperando en CRM → Etiquetado LCL.
// Con las otras vías no hace nada: siguen por WhatsApp como siempre.
//   { quote_id, channel_key } → { ok, operacion }
import { quienLlama } from "../../../../lib/auth-server";
import { CANAL_LCL, crearOpDesdeCotizacion, avisarAdmins } from "../../../../lib/op-desde-cotizacion";

export const dynamic = "force-dynamic";
const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req) {
  const quien = await quienLlama(req);
  if (!quien?.clientId) return Response.json({ error: "No autorizado" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  if (!UUID.test(String(b.quote_id || ""))) return Response.json({ error: "Falta la cotización" }, { status: 400 });
  if (b.channel_key !== CANAL_LCL) return Response.json({ ok: true, operacion: null });

  const k = process.env.SUPABASE_SERVICE_ROLE;
  const h = { apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json" };
  const quote = await fetch(`${SB_URL}/rest/v1/quotes?id=eq.${b.quote_id}&client_id=eq.${quien.clientId}&select=*&limit=1`, { headers: h, cache: "no-store" }).then((r) => r.json()).then((r) => (Array.isArray(r) ? r[0] : null)).catch(() => null);
  if (!quote) return Response.json({ error: "Cotización no encontrada" }, { status: 404 });
  if (quote.expires_at && new Date(quote.expires_at).getTime() < Date.now()) return Response.json({ ok: false, vencida: true });
  const elegida = (Array.isArray(quote.channel_alternatives) ? quote.channel_alternatives : []).find((a) => a.key === CANAL_LCL);
  if (!elegida) return Response.json({ error: "Esa cotización no tiene marítimo de carga" }, { status: 400 });

  // El estado va aparte y nunca pisa «convertida» (es la traba contra el doble toque).
  const guardar = (filtro, cuerpo) => fetch(`${SB_URL}/rest/v1/quotes?id=eq.${quote.id}${filtro}`, { method: "PATCH", headers: h, body: JSON.stringify(cuerpo) }).catch(() => null);
  await guardar("", { client_selected_channel: CANAL_LCL, channel_key: CANAL_LCL, channel_name: elegida.name || quote.channel_name, total_cost: Number(elegida.totalAbonar || quote.total_cost || 0), accepted_at: quote.accepted_at || new Date().toISOString() });
  await guardar("&status=neq.converted", { status: "accepted" });

  let alta;
  try { alta = await crearOpDesdeCotizacion(quote, elegida); }
  catch (e) { console.error("[portal/avanzar] alta de la operación", e?.message); alta = { falta: "operacion" }; }

  // Solo se avisa cuando pasa algo nuevo: si el cliente vuelve a tocar, la operación ya existe.
  if (alta.creada !== false) {
    const quien2 = `${quote.client_name || ""}${quote.client_code && quote.client_code !== "—" ? ` · ${quote.client_code}` : ""}`.trim() || "Un cliente";
    const monto = `USD ${Number(elegida.totalAbonar || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    await avisarAdmins({
      title: alta.op ? `✅ Avanza con marítimo · ${alta.op.operation_code}` : "⚠️ Avanza con marítimo: falta la operación",
      body: alta.op
        ? `${quien2} avanzó desde el portal con ${elegida.name || "Marítimo Carga LCL/FCL"} · ${monto} · se creó ${alta.op.operation_code}${alta.incompleta ? ", revisá productos y bultos" : ""}: falta etiquetar`
        : `${quien2} avanzó desde el portal con ${elegida.name || "Marítimo Carga LCL/FCL"} · ${monto} · no se pudo crear la operación: cargala a mano`,
    }).catch((e) => console.error("[portal/avanzar] aviso", e?.message));
  }
  return Response.json({ ok: true, operacion: alta.op?.operation_code || null });
}
