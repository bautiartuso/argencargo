// GET /api/crm/margenes — para que el Seguimiento muestre lo que está "en juego" como ganancia
// estimada y no como total de la cotización (08/12/2026): margen por servicio de los últimos seis
// meses y ganancia promedio por importación de cada cliente. Lo ven el admin y el vendedor; el
// empleado común no (no ve ganancias) y sigue viendo el total.
import { usuarioConRol } from "../../../../lib/auth-server";
import { margenesGuardados } from "../../../../lib/objetivos";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req) {
  const u = await usuarioConRol(req);
  if (!u || !(u.role === "admin" || u.esVendedor)) return Response.json({ error: "Sin permiso" }, { status: 403 });
  try {
    const hoy = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    return Response.json(await margenesGuardados(hoy));
  } catch (e) {
    return Response.json({ error: "No se pudo armar" }, { status: 500 });
  }
}
