// Sesión del panel de MyBox usada en Argencargo (17/12/2026). Reparto junta los envíos de las dos
// empresas, así que también se abre desde el admin de MyBox: la pantalla manda la sesión de MyBox
// como "Bearer mybox:<token>" y acá se valida contra el Auth de MyBox (firma y vencimiento) y contra
// su tabla de usuarios del panel (app_users: admin o empleado). Se guarda 5 minutos.
const MB_URL = "https://yaolukpuufbomokwqahm.supabase.co";
const _cache = new Map();

export const esPaseMyBox = (req) => /^Bearer\s+mybox:/i.test(req.headers.get("authorization") || "");

export async function usuarioMyBox(req, roles = ["admin", "empleado"]) {
  try {
    const m = (req.headers.get("authorization") || "").match(/^Bearer\s+mybox:(.+)$/i);
    const t = m ? m[1].trim() : "";
    const key = process.env.MYBOX_SUPABASE_SERVICE_ROLE;
    if (!key || t.split(".").length !== 3) return null;
    const hit = _cache.get(t);
    if (hit && Date.now() - hit.t < 5 * 60e3) return hit.u && roles.includes(hit.u.role) ? hit.u : null;
    let val = null;
    const r = await fetch(`${MB_URL}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${t}` }, cache: "no-store" }).catch(() => null);
    const u = r && r.ok ? await r.json().catch(() => null) : null;
    const email = String(u?.email || "").toLowerCase();
    if (u?.id && email) {
      const q = await fetch(`${MB_URL}/rest/v1/app_users?select=email,role`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store" }).catch(() => null);
      const lista = q && q.ok ? await q.json().catch(() => []) : [];
      const fila = (Array.isArray(lista) ? lista : []).find((x) => String(x.email || "").toLowerCase() === email);
      if (fila?.role) val = { id: u.id, email, role: fila.role, panel: "mybox" };
    }
    _cache.set(t, { t: Date.now(), u: val });
    if (_cache.size > 200) _cache.delete(_cache.keys().next().value);
    return val && roles.includes(val.role) ? val : null;
  } catch { return null; }
}
