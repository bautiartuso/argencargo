// Direcciones de depósito (16/12/2026) — CRM → Herramientas → Direcciones.
// El texto que el vendedor le pasa al cliente para que su proveedor mande la mercadería (depósito de
// China, de Estados Unidos, etc.). Las carga y las corrige solo el dueño; el equipo las lee y las copia.
// En el texto, {CODIGO} y {NOMBRE} se reemplazan en pantalla por los del cliente elegido.
//   GET                                   → { direcciones: [{ id, titulo, texto }], editable }
//   POST { accion:"guardar", id?, titulo, texto }   (solo el dueño)
//   POST { accion:"borrar", id }                    (solo el dueño)
import { usuarioConRol } from "../../../../lib/auth-server";
import { leer, escribir } from "../../../../lib/crm-vendedor";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f-]{36}$/i;
const MIN = { Prefer: "return=minimal" };

export async function GET(req) {
  const u = await usuarioConRol(req, ["admin", "empleado"]);
  if (!u) return Response.json({ error: "Sin permiso" }, { status: 403 });
  const filas = await leer("/crm_direcciones?select=id,titulo,texto&order=orden.asc,titulo.asc");
  return Response.json({ direcciones: filas, editable: u.role === "admin" });
}

export async function POST(req) {
  const u = await usuarioConRol(req, ["admin"]);
  if (!u) return Response.json({ error: "Sin permiso" }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const id = UUID.test(String(b.id || "")) ? b.id : null;
  if (b.accion === "borrar") {
    if (!id) return Response.json({ error: "Falta la dirección" }, { status: 400 });
    const r = await escribir(`/crm_direcciones?id=eq.${id}`, { method: "DELETE", headers: MIN });
    return r.ok ? Response.json({ ok: true }) : Response.json({ error: "No se pudo borrar" }, { status: 500 });
  }
  if (b.accion === "guardar") {
    const titulo = String(b.titulo || "").replace(/\s+/g, " ").trim().slice(0, 80);
    const texto = String(b.texto || "").replace(/\r/g, "").trim().slice(0, 4000);
    if (!titulo) return Response.json({ error: "Falta el nombre" }, { status: 400 });
    if (!texto) return Response.json({ error: "Falta la dirección" }, { status: 400 });
    const fila = { titulo, texto, updated_at: new Date().toISOString(), updated_by: u.id };
    let r;
    if (id) r = await escribir(`/crm_direcciones?id=eq.${id}`, { method: "PATCH", headers: MIN, body: JSON.stringify(fila) });
    else {
      const ult = (await leer("/crm_direcciones?select=orden&order=orden.desc&limit=1"))[0];
      r = await escribir("/crm_direcciones", { method: "POST", headers: MIN, body: JSON.stringify({ ...fila, orden: Number(ult?.orden || 0) + 1 }) });
    }
    return r.ok ? Response.json({ ok: true }) : Response.json({ error: "No se pudo guardar" }, { status: 500 });
  }
  return Response.json({ error: "Acción desconocida" }, { status: 400 });
}
