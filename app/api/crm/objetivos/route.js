// GET /api/crm/objetivos?anio=2026 — la comisión del vendedor, mes por mes, con las operaciones que
// la arman (08/12/2026). Toda la cuenta está en lib/objetivos.js y corre acá, con la clave de
// servicio: quien mira la pantalla no lee las tablas de finanzas, recibe el resultado armado (por
// operación: cobrado, costo y ganancia; de los gastos del mes, solo el total).
// Lo ven el admin y el vendedor. El empleado no: no ve ganancias ni costos.
import { usuarioConRol } from "../../../../lib/auth-server";
import { leerBase, armarObjetivos, resumenAnio, aniosCon } from "../../../../lib/objetivos";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req) {
  const u = await usuarioConRol(req, ["admin", "vendedor"]);
  if (!u) return Response.json({ error: "Sin permiso" }, { status: 403 });
  try {
    const hoy = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    const pedido = new URL(req.url).searchParams.get("anio");
    const base = await leerBase();
    const armado = armarObjetivos(base);
    const anios = aniosCon(armado, hoy);
    const anio = /^\d{4}$/.test(pedido || "") && anios.includes(pedido) ? pedido : hoy.slice(0, 4);
    return Response.json({ hoy, anio, anios, escalones: base.escalones, meses: resumenAnio(armado, anio, hoy, base.escalones) });
  } catch (e) {
    return Response.json({ error: "No se pudo armar la cuenta" }, { status: 500 });
  }
}
