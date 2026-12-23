// GET /api/facturas/decision?ops=<id>,<id> → { pendientes: [ids] }
// De esas operaciones, cuáles son del aéreo courier de un responsable inscripto y todavía no tienen
// decidido si se facturan (lib/factura-decision). Lo usa Arribadas (admin y empleado) para no cerrarlas
// al entregarlas y para listarlas en "¿Se factura?".
import { usuarioConRol } from "../../../../lib/auth-server";
import { sinDecidir } from "../../../../lib/factura-decision";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";

export async function GET(req) {
  if (!(await usuarioConRol(req))) return Response.json({ error: "unauthorized" }, { status: 401 });
  const ids = [...new Set(String(new URL(req.url).searchParams.get("ops") || "").split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x)))].slice(0, 150);
  if (!ids.length) return Response.json({ pendientes: [] });
  const key = process.env.SUPABASE_SERVICE_ROLE;
  const r = await fetch(`${SB_URL}/rest/v1/operations?id=in.(${ids.join(",")})&select=id,channel,service_type,retenida_at,liberada_rg_at,sin_legajo_at,clients(tax_condition)`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store" });
  const ops = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(ops)) return Response.json({ error: "No se pudo leer" }, { status: 500 });
  return Response.json({ pendientes: [...(await sinDecidir(ops))] }, { headers: { "Cache-Control": "no-store" } });
}
