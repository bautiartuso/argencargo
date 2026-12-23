// GET /api/cron/legajo-mail — cada 15 min (29/10/2026). Ops del aéreo courier que se cerraron y todavía
// no tienen el mail de los papeles: si el cliente ve el legajo completo, se lo manda (lib/legajo-mail);
// si no corresponde, la marca "omitido" para no volver a mirarla. Solo ops cerradas desde el 29/10/2026.
import { esCronValido } from "../../../../lib/auth-server";
import { enviarMailLegajo, marcarMailLegajo } from "../../../../lib/legajo-mail";
import { tgNotify } from "../../../../lib/telegram";
import { sinDecidir, DESDE_DECISION } from "../../../../lib/factura-decision";

export const maxDuration = 120;
const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const DESDE = "2026-10-29T03:00:00Z";

export async function GET(req) {
  if (!esCronValido(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const key = process.env.SUPABASE_SERVICE_ROLE;
  const r = await fetch(`${SB_URL}/rest/v1/operations?status=eq.operacion_cerrada&channel=eq.aereo_blanco&closed_at=gte.${DESDE}&sent_notifications->>email_legajo=is.null&select=id,operation_code,closed_at,channel,service_type,retenida_at,liberada_rg_at,sin_legajo_at,clients(tax_condition)&order=closed_at.asc&limit=40`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store" });
  const todas = await r.json().catch(() => []);
  // Responsable inscripto (23/12/2026): el mail espera a que se decida si se le factura, así la factura
  // de Argencargo viaja con los papeles. Vale para las cerradas desde ese día.
  const lista = Array.isArray(todas) ? todas : [];
  const espera = await sinDecidir(lista.filter((o) => String(o.closed_at || "") >= DESDE_DECISION));
  const ops = lista.filter((o) => !espera.has(o.id)).slice(0, 4);
  const out = [];
  for (const op of ops) {
    const res = await enviarMailLegajo(op.id);
    if (res.ok) {
      await marcarMailLegajo(op.id, new Date().toISOString());
      await tgNotify(`📧 <b>${op.operation_code}</b>: le mandamos los papeles por mail a ${res.para} (${res.papeles.length} adjunto${res.papeles.length !== 1 ? "s" : ""}).`).catch(() => {});
    } else if (res.omitir) await marcarMailLegajo(op.id, "omitido");
    else { await tgNotify(`⚠️ <b>${op.operation_code}</b>: no salió el mail con los papeles (${res.error}).`).catch(() => {}); out.push({ op: op.operation_code, ...res }); break; }
    out.push({ op: op.operation_code, ...(res.ok ? { ok: true } : res) });
  }
  return Response.json({ ok: true, ops: out });
}
