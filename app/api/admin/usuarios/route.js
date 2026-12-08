// /api/admin/usuarios — Ajustes → Usuarios del admin de Argencargo (08/12/2026).
// La gente del equipo y su rol: administrador, empleado o vendedor (empleado con is_vendedor: maneja el
// CRM y no entra al admin). Todo lo hace solo el admin: listar, cambiar el rol, cambiar mail o
// contraseña, crear una cuenta y quitar el acceso. Nunca se toca otra cuenta admin.
import { usuarioConRol } from "../../../../lib/auth-server";
export const dynamic = "force-dynamic";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const svc = (path, init = {}) => {
  const k = process.env.SUPABASE_SERVICE_ROLE;
  return fetch(`${SB_URL}${path}`, { ...init, cache: "no-store", headers: { apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json", ...(init.headers || {}) } });
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const mal = (error, status = 400) => Response.json({ error }, { status });
const CAMPOS = "id,email,role,is_vendedor,is_gi_partner,created_at";

export async function GET(req) {
  try {
    if (!process.env.SUPABASE_SERVICE_ROLE) return mal("server no configurado", 500);
    if (!(await usuarioConRol(req, ["admin"]))) return mal("No autorizado", 401);
    const r = await svc(`/rest/v1/profiles?select=${CAMPOS}&or=(role.eq.admin,role.eq.empleado,is_gi_partner.eq.true)&order=created_at.asc`);
    const rows = await r.json();
    return Response.json({ usuarios: Array.isArray(rows) ? rows : [] });
  } catch (e) { return mal(e.message, 500); }
}

export async function POST(req) {
  try {
    if (!process.env.SUPABASE_SERVICE_ROLE) return mal("server no configurado", 500);
    const yo = await usuarioConRol(req, ["admin"]);
    if (!yo) return mal("No autorizado", 401);
    const b = await req.json();
    const accion = String(b.accion || "");
    const rolOk = (r) => ["empleado", "vendedor"].includes(r);

    if (accion === "nuevo") {
      const email = String(b.email || "").trim().toLowerCase();
      const password = String(b.password || "");
      if (!MAIL.test(email)) return mal("El mail no es válido");
      if (password.length < 8) return mal("La contraseña tiene que tener al menos 8 caracteres");
      if (!rolOk(b.rol)) return mal("Rol inválido");
      const ya = await (await svc(`/rest/v1/profiles?select=id&email=eq.${encodeURIComponent(email)}&limit=1`)).json();
      if (Array.isArray(ya) && ya.length) return mal("Ya hay una cuenta con ese mail");
      const r = await svc("/auth/v1/admin/users", { method: "POST", body: JSON.stringify({ email, password, email_confirm: true }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.id) return mal(/already|registered|exists/i.test(d.msg || d.message || "") ? "Ya hay una cuenta con ese mail" : d.msg || d.message || "No se pudo crear la cuenta");
      // El perfil lo crea el trigger de alta (handle_new_user) como cliente; acá pasa a ser del equipo.
      const p = await svc(`/rest/v1/profiles?id=eq.${d.id}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ role: "empleado", is_vendedor: b.rol === "vendedor", email }) });
      const filas = await p.json().catch(() => []);
      if (!p.ok || !Array.isArray(filas) || !filas.length) {
        await svc(`/auth/v1/admin/users/${d.id}`, { method: "DELETE" });
        return mal("No se pudo crear la cuenta");
      }
      return Response.json({ ok: true });
    }

    const id = String(b.id || "");
    if (!UUID.test(id)) return mal("Falta el usuario");
    const pr = await (await svc(`/rest/v1/profiles?id=eq.${id}&select=id,role,is_gi_partner`)).json();
    const prof = Array.isArray(pr) ? pr[0] : null;
    if (!prof) return mal("Usuario no encontrado");
    if (prof.role === "admin" && prof.id !== yo.id) return mal("No se puede modificar otra cuenta admin", 403);

    if (accion === "rol") {
      if (prof.role !== "empleado") return mal("A esa cuenta no se le puede cambiar el rol");
      if (!rolOk(b.rol)) return mal("Rol inválido");
      const r = await svc(`/rest/v1/profiles?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ is_vendedor: b.rol === "vendedor" }) });
      if (!r.ok) return mal("No se pudo cambiar el rol");
      return Response.json({ ok: true });
    }

    if (accion === "quitar") {
      if (prof.role !== "empleado") return mal("A esa cuenta no se le puede quitar el acceso");
      const r = await svc(`/rest/v1/profiles?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ role: "cliente", is_vendedor: false, vendedor_desde: null, argenmaq_role: null }) });
      if (!r.ok) return mal("No se pudo quitar el acceso");
      // No hace falta cerrarle la sesión: todos los permisos leen el rol del perfil en cada consulta.
      return Response.json({ ok: true });
    }

    if (accion === "datos") {
      if (!(["admin", "empleado"].includes(prof.role) || prof.is_gi_partner === true)) return mal("Ese usuario no es del equipo");
      const cambios = {};
      if (b.password) { if (String(b.password).length < 8) return mal("La contraseña tiene que tener al menos 8 caracteres"); cambios.password = String(b.password); }
      if (b.email) { const email = String(b.email).trim().toLowerCase(); if (!MAIL.test(email)) return mal("El mail no es válido"); cambios.email = email; cambios.email_confirm = true; }
      if (!Object.keys(cambios).length) return mal("Nada para cambiar");
      const r = await svc(`/auth/v1/admin/users/${id}`, { method: "PUT", body: JSON.stringify(cambios) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return mal(d.msg || d.message || d.error_description || "No se pudo actualizar");
      if (cambios.email) await svc(`/rest/v1/profiles?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ email: cambios.email }) });
      return Response.json({ ok: true });
    }

    return mal("Acción inválida");
  } catch (e) { return mal(e.message, 500); }
}
