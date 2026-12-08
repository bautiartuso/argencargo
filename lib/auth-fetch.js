// Sesión en las llamadas a /api (28/10/2026): las pantallas llamaban a varias rutas del servidor
// sin mandar la sesión, y esas rutas quedaban abiertas a cualquiera. Este parche agrega el token
// del panel (leído del localStorage de cada panel) a todo fetch a /api que no traiga uno, así las
// rutas pueden exigir sesión sin tocar cada llamada.
// refrescar (29/10/2026): si el token guardado ya venció, se renueva antes de llamar (el portal pasa su
// ensureFreshToken); sin eso las rutas respondían "no_auth" pasada la hora (lector de facturas).
const vencido = (t) => { try { return JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp * 1000 < Date.now() + 60000; } catch { return false; } };
export function instalarAuthFetch(claves, { refrescar = null } = {}) {
  if (typeof window === "undefined" || window.__acAuthFetch) return;
  const orig = window.fetch.bind(window);
  // Con varias sesiones guardadas (admin + GI/CRM) gana la que está vigente (16/11/2026): antes se
  // mandaba siempre la primera, y con la del admin vencida el CRM recibía "No autorizado" aunque su
  // propia sesión estuviera al día (Conexiones mostraba todas las claves como faltantes).
  // 08/12/2026: el CRM y la calculadora que muestra embebida usan SOLO la sesión del CRM, aunque el
  // parche lo haya instalado otro módulo con otras claves: la página lo fija en window.__acSesClaves.
  const lista = () => { try { const o = window.__acSesClaves; const l = typeof o === "function" ? o() : o; if (Array.isArray(l) && l.length) return l; } catch {} return claves; };
  const leer = () => {
    let primero = null;
    for (const k of lista()) {
      try {
        const d = JSON.parse(localStorage.getItem(k) || "null");
        const t = d?.token || d?.access_token;
        if (!t) continue;
        if (!vencido(t)) return t;
        if (!primero) primero = t;
      } catch {}
    }
    return primero;
  };
  window.fetch = (input, init = {}) => {
    try {
      const url = typeof input === "string" ? input : input?.url || "";
      const propio = url.startsWith("/api/") || url.startsWith(`${location.origin}/api/`);
      if (propio) {
        const h = new Headers(init.headers || (typeof input !== "string" ? input.headers : undefined) || {});
        // Token propio pero vencido (11/11/2026): las pantallas que mandan su Authorization con el token con el
        // que se abrió el panel fallaban pasada la hora (el agente cargaba las tarifas y no se guardaban).
        // Se cambia por el de la sesión guardada si está vigente, o se renueva.
        const propioTok = (h.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1] || null;
        if (propioTok && vencido(propioTok)) {
          const guardado = leer();
          if (guardado && !vencido(guardado)) { h.set("Authorization", `Bearer ${guardado}`); init = { ...init, headers: h }; }
          else if (refrescar) {
            const base = init;
            return Promise.resolve(refrescar(guardado || propioTok)).catch(() => null).then((nt) => { if (nt) h.set("Authorization", `Bearer ${nt}`); return orig(input, { ...base, headers: h }); });
          }
        }
        if (!h.has("authorization")) {
          const tok = leer();
          if (tok && refrescar && vencido(tok)) {
            const base = init;
            return Promise.resolve(refrescar(tok)).catch(() => tok).then((nt) => { h.set("Authorization", `Bearer ${nt || tok}`); return orig(input, { ...base, headers: h }); });
          }
          if (tok) { h.set("Authorization", `Bearer ${tok}`); init = { ...init, headers: h }; }
        }
      }
    } catch {}
    return orig(input, init);
  };
  window.__acAuthFetch = true;
}
