// /api/finanzas/mybox — filas de MyBox para el panel único de Finanzas de Argencargo (14/12/2026).
// MyBox sigue cargando sus movimientos desde su propio admin: acá solo se LEEN, con la service_role
// de MyBox (la misma variable del puente de la CC financiera), y se devuelven nada más que las
// columnas que usa la cuenta (lib/mybox-finanzas). Solo admin.
import { usuarioConRol } from "../../../../lib/auth-server";

const MB_URL = "https://yaolukpuufbomokwqahm.supabase.co";
const MB_SERVICE = process.env.MYBOX_SUPABASE_SERVICE_ROLE;

export const dynamic = "force-dynamic";

// Supabase corta en 1.000 filas por pedido: se pide de a 1.000 hasta traer todas.
async function todas(tabla, select) {
  const filas = [];
  for (let desde = 0; ; desde += 1000) {
    const r = await fetch(`${MB_URL}/rest/v1/${tabla}?select=${select}&order=id.asc`, {
      headers: { apikey: MB_SERVICE, Authorization: `Bearer ${MB_SERVICE}`, "Range-Unit": "items", Range: `${desde}-${desde + 999}` },
      cache: "no-store",
    });
    if (!r.ok) throw new Error(`No se pudo leer ${tabla} de MyBox`);
    const parte = await r.json();
    if (!Array.isArray(parte)) throw new Error(`No se pudo leer ${tabla} de MyBox`);
    filas.push(...parte);
    if (parte.length < 1000) break;
  }
  return filas;
}

export async function GET(request) {
  const u = await usuarioConRol(request, ["admin"]);
  if (!u) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!MB_SERVICE) return Response.json({ error: "Falta la clave de MyBox" }, { status: 500 });
  try {
    const [entries, packages, cargas, operations, clients] = await Promise.all([
      todas("finance_entries", "id,date,type,description,amount,category,operation_id,is_transfer"),
      todas("packages", "carga_id,operation_id,ingreso_usd,cost_flete_usd,cost_local_usd,peso_prorrateado,cbm"),
      todas("cargas", "id,fecha,tipo,origin,proveedor"),
      todas("operations", "id,operation_code,client_id,paid_at,delivered_at,created_at,delivery_cost_usd,delivery_confirmed_at,credit_applied_usd,debt_applied_usd,debt_registered_usd,extra_charge_usd,discount_applied_usd"),
      todas("clients", "id,first_name,last_name"),
    ]);
    return Response.json({ entries, packages, cargas, operations, clients });
  } catch (e) {
    return Response.json({ error: String(e?.message || e) }, { status: 502 });
  }
}
