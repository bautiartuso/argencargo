// GET /api/crm/objetivos?anio=2026 — la comisión del vendedor, mes por mes, con las operaciones que
// la arman (08/12/2026). Toda la cuenta está en lib/objetivos.js y corre acá, con la clave de
// servicio: quien mira la pantalla no lee las tablas de finanzas, recibe el resultado armado (por
// operación: cobrado, costo y ganancia; de los gastos del mes, solo el total).
// Lo ven el admin y el vendedor (empleado con la marca is_vendedor). El empleado común no: no ve
// ganancias ni costos. Al vendedor la cuenta le corre desde su mes de arranque (vendedor_desde):
// los meses anteriores le llegan en cero.
import { usuarioConRol } from "../../../../lib/auth-server";
import { leerBase, armarObjetivos, resumenAnio, aniosCon } from "../../../../lib/objetivos";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const VACIO = { nOps: 0, cobrado: 0, costo: 0, ganancia: 0, gastos: 0, limpio: 0, pct: 0, comision: 0, ops: [] };

export async function GET(req) {
  const u = await usuarioConRol(req);
  if (!u || !(u.role === "admin" || u.esVendedor)) return Response.json({ error: "Sin permiso" }, { status: 403 });
  try {
    const hoy = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    const pedido = new URL(req.url).searchParams.get("anio");
    const base = await leerBase();
    const armado = armarObjetivos(base);
    const desde = u.esVendedor && /^\d{4}-\d{2}/.test(u.vendedorDesde || "") ? u.vendedorDesde.slice(0, 7) : null;
    const anios = aniosCon(armado, hoy).filter((a) => !desde || a >= desde.slice(0, 4));
    const anio = /^\d{4}$/.test(pedido || "") && anios.includes(pedido) ? pedido : hoy.slice(0, 4);
    let meses = resumenAnio(armado, anio, hoy, base.escalones);
    if (desde) meses = meses.map((m) => (m.mes < desde ? { ...m, ...VACIO } : m));
    return Response.json({ hoy, anio, anios: anios.length ? anios : [hoy.slice(0, 4)], escalones: base.escalones, desde, meses });
  } catch (e) {
    return Response.json({ error: "No se pudo armar la cuenta" }, { status: 500 });
  }
}
