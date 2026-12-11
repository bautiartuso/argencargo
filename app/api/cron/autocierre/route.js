// GET /api/cron/autocierre — cada hora (vercel.json).
// Cierra las operaciones que ya están entregadas y cobradas completas (22/10/2026). Antes el cierre
// era siempre manual: las de RI con entrega directa (el tracking del courier marca la entrega y el
// cobro se acredita aparte) quedaban para siempre en "lista para retirar" (AC-0240, AC-0256).
// La regla vive en lib/autocierre.js (la misma que usa el reparto al entregar).
// Auth: Bearer CRON_SECRET (Vercel cron).
import { cerrarEntregadas } from "../../../../lib/autocierre";

export const maxDuration = 60;

function autorizado(req) {
  const auth = req.headers.get("authorization") || "";
  return !!process.env.CRON_SECRET && auth === `Bearer ${process.env.CRON_SECRET}`;
}

export async function GET(req) {
  if (!autorizado(req)) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!process.env.SUPABASE_SERVICE_ROLE) return Response.json({ ok: false, error: "Server no configurado" }, { status: 500 });
  return Response.json({ ok: true, ...(await cerrarEntregadas()) });
}
