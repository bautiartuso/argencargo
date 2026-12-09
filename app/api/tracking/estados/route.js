// Recalcula los estados de las operaciones en el momento (09/12/2026).
// Los movimientos de UPS se pegan a mano desde el admin y el estado (en tránsito → arribo → aduana →
// entregada) lo decide la función SQL auto_update_op_statuses(), que corre sola cada 15 minutos
// (/api/cron/estados-ops). Al pegar, el admin llama acá para no esperar esa corrida.
import { usuarioConRol } from "../../../../lib/auth-server";
const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
export const dynamic = "force-dynamic";

export async function POST(req) {
  if (!(await usuarioConRol(req))) return Response.json({ error: "unauthorized" }, { status: 401 });
  const key = process.env.SUPABASE_SERVICE_ROLE;
  const r = await fetch(`${SB_URL}/rest/v1/rpc/auto_update_op_statuses`, { method: "POST", cache: "no-store", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: "{}" });
  return Response.json({ ok: r.ok }, { status: r.ok ? 200 : 500 });
}
