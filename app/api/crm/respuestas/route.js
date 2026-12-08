// POST /api/crm/respuestas { pregunta } — el vendedor deja una pregunta que no encontró en Respuestas
// (08/12/2026). Queda pendiente en crm_respuestas y le llega un aviso al dueño por Telegram; cuando
// la contesta desde Respuestas → Sin responder, pasa a publicada y queda para siempre.
import { usuarioConRol } from "../../../../lib/auth-server";
import { tgNotify } from "../../../../lib/telegram";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function POST(req) {
  const u = await usuarioConRol(req);
  if (!u) return Response.json({ error: "Sin permiso" }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const pregunta = String(b.pregunta || "").replace(/\s+/g, " ").trim().slice(0, 400);
  if (pregunta.length < 6) return Response.json({ error: "Escribí la pregunta completa" }, { status: 400 });
  const k = process.env.SUPABASE_SERVICE_ROLE;
  const r = await fetch(`${SB_URL}/rest/v1/crm_respuestas`, {
    method: "POST", cache: "no-store",
    headers: { apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ pregunta, estado: "pendiente", preguntada_por: u.id, preguntada_at: new Date().toISOString() }),
  });
  const fila = (await r.json().catch(() => null))?.[0];
  if (!r.ok || !fila) return Response.json({ error: "No se pudo guardar" }, { status: 500 });
  await tgNotify(`❓ <b>Pregunta desde el CRM</b>\n${esc(pregunta)}\n\nSe contesta en CRM → Respuestas → Sin responder.`).catch(() => null);
  return Response.json({ ok: true, fila });
}
