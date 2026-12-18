"use client";
// Panel CRM (30/10/2026). Sección aparte del admin, como GI: entran admin y empleados. Regla del
// reparto: lo que sirve para conseguir y mantener clientes vive acá; lo que mueve la carga y la plata
// queda en el admin. Secciones:
// Desde el 08/12/2026 es el panel del vendedor: lo primero es vender.
//   Comercial    → Seguimiento (la cola del día) · Chats (el número comercial en coexistencia: sigue
//                  en el celu, acá se espeja) · Contactos · Campañas (Meta Ads: qué anuncio trae importadores)
//   Herramientas → Calculadora · Cotizaciones (abren esa página del admin en otra pestaña)
//   Marketing    → Content Studio · Historias de reseña · Blog (mudados del admin, código tal cual)
//   Ajustes      → Conexiones (WhatsApp, Meta Ads, Claude)
// Sesión y piezas de UI: las mismas de GI (app/gi/_base.js). Los paneles mudados usan app/crm/_compat.js.
import { useState, useEffect, useCallback } from "react";
import { ToastStack, DialogHost } from "../../lib/ui";
import { C, BG, LOGO, GOLD_GRADIENT, dq, arr, ac, sesionInicial, saveSession, clearSession, usarSesionPropia, guardarPerfilSesion, ensureFresh, useMovil, Btn, Campo, inp } from "../gi/_base";
import { setRolCrm } from "./_compat";
import Chats from "./_chats";
import Contactos from "./_contactos";
import Operaciones from "./_operaciones";
import Deposito from "./_deposito";
import Direcciones from "./_direcciones";
import MiCuenta from "./_cuenta";
import Mails from "./_mails";
import Conexiones from "./_conexiones";
import { SeguimientoPanel } from "./_seguimiento";
import { ObjetivosPanel } from "./_objetivos";
import { RespuestasPanel } from "./_respuestas";
import Etiquetas from "./_etiquetas";

const CSS = `@keyframes giShimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
*{-webkit-tap-highlight-color:transparent}
.crm-scroll::-webkit-scrollbar{width:6px}.crm-scroll::-webkit-scrollbar-thumb{background:rgba(255,255,255,0.1);border-radius:3px}`;

export default function CrmPage() {
  const [sesion, setSesion] = useState(null);
  const [perfil, setPerfil] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [err, setErr] = useState("");
  const validar = async (s) => {
    const p = await dq("profiles", { token: s.access_token, filters: `?id=eq.${s.user.id}&select=*` });
    const prof = arr(p)[0];
    if (!prof) return { error: "No se pudo cargar tu perfil." };
    if (!["admin", "empleado"].includes(prof.role)) return { error: "Tu cuenta no tiene acceso al CRM." };
    setRolCrm(prof.role);
    guardarPerfilSesion(prof);
    return { prof };
  };
  useEffect(() => { (async () => {
    const s = sesionInicial();
    if (s?.access_token && s.user?.id) { const r = await validar(s); if (r.prof) { setSesion(s); setPerfil(r.prof); } else { clearSession(); usarSesionPropia(); } }
    setCargando(false);
  })(); }, []);
  // El token vence a la hora. dq lo renueva solo, pero las rutas /api (Content Studio, Blog…) mandan el que
  // tiene la pantalla y a la hora respondían "Sin autorización" (05/11/2026): acá se mantiene al día.
  useEffect(() => {
    if (!sesion?.access_token) return;
    let vivo = true;
    const alDia = async () => { const t = await ensureFresh(sesion.access_token).catch(() => null); if (vivo && t && t !== sesion.access_token) setSesion((s) => (s ? { ...s, access_token: t } : s)); };
    const id = setInterval(alDia, 60e3);
    document.addEventListener("visibilitychange", alDia); window.addEventListener("focus", alDia);
    return () => { vivo = false; clearInterval(id); document.removeEventListener("visibilitychange", alDia); window.removeEventListener("focus", alDia); };
  }, [sesion?.access_token]);
  if (cargando) return <div style={{ minHeight: "100vh", background: C.bg, display: "flex", alignItems: "center", justifyContent: "center", color: C.mute, fontFamily: "'Inter','Segoe UI',sans-serif" }}>Cargando…</div>;
  if (!sesion) return <Login err0={err} onLogin={async (s) => { usarSesionPropia(); saveSession(s); const r = await validar(s); if (!r.prof) { clearSession(); setErr(r.error); return r.error; } setSesion(s); setPerfil(r.prof); return null; }} />;
  return <><style>{CSS}</style><Shell sesion={sesion} perfil={perfil} onLogout={() => { clearSession(); setSesion(null); setPerfil(null); }} /><ToastStack /><DialogHost /></>;
}

function Login({ onLogin, err0 }) {
  const [email, setEmail] = useState(""); const [pass, setPass] = useState(""); const [err, setErr] = useState(err0 || ""); const [lo, setLo] = useState(false);
  const enviar = async (e) => {
    e?.preventDefault?.(); if (!email || !pass) return;
    setLo(true); setErr("");
    const r = await ac("token?grant_type=password", { email: email.trim(), password: pass });
    if (!r?.access_token) { setErr("Email o contraseña incorrectos"); setLo(false); return; }
    const e2 = await onLogin({ access_token: r.access_token, refresh_token: r.refresh_token, user: r.user });
    if (e2) setErr(e2);
    setLo(false);
  };
  return <div style={{ minHeight: "100vh", background: `radial-gradient(900px 500px at 80% -10%, rgba(201,164,106,0.12), transparent 60%), ${C.bg}`, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, fontFamily: "'Inter','Segoe UI',sans-serif" }}>
    <form onSubmit={enviar} style={{ width: "100%", maxWidth: 380, background: C.panel, border: `1px solid ${C.line}`, borderRadius: 18, padding: "28px 22px", color: C.txt, position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, background: GOLD_GRADIENT }} />
      <div style={{ textAlign: "center", marginBottom: 20 }}>
        <img src={LOGO} alt="Argencargo" style={{ height: 40, width: "auto" }} />
        <p style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.22em", color: C.goldHi, textTransform: "uppercase", margin: "10px 0 0" }}>CRM</p>
      </div>
      {err && <div style={{ padding: "10px 12px", background: "rgba(248,113,113,0.1)", border: "1px solid rgba(248,113,113,0.3)", borderRadius: 10, fontSize: 12.5, color: C.red, marginBottom: 12 }}>{err}</div>}
      <Campo label="Email"><input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} style={inp} /></Campo>
      <Campo label="Contraseña"><input type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} style={inp} /></Campo>
      <Btn type="submit" v="gold" full disabled={lo} style={{ marginTop: 6, padding: "12px 16px" }}>{lo ? "Ingresando…" : "Ingresar"}</Btn>
    </form>
  </div>;
}

// ────────────────────────────────────────────
// SHELL
// ────────────────────────────────────────────
const ICON = {
  chats: ["M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"],
  contactos: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M9 7a4 4 0 1 0 0 .01", "M22 21v-2a4 4 0 0 0-3-3.87", "M16 3.13a4 4 0 0 1 0 7.75"],
  seguimiento: ["M8 2v4", "M16 2v4", "M3 10h18", "M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M9 16l2 2 4-4"],
  operaciones: ["M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z", "M3.3 7L12 12l8.7-5", "M12 22V12"],
  campanas: ["M3 11l18-5v12L3 14v-3z", "M11.6 16.8a3 3 0 1 1-5.8-1.6"],
  mails: ["M3 6h18v12H3z", "M3 7l9 6 9-6"],
  studio: ["M4 4h16v12H4z", "M8 20h8", "M12 16v4", "M8 8l3 3 2-2 3 3"],
  historias: ["M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8-4.3-4.1 5.9-.9z"],
  blog: ["M4 4h16v16H4z", "M8 8h8", "M8 12h8", "M8 16h5"],
  conexiones: ["M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71", "M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"],
  calculadora: ["M9 2h6", "M3 6h18", "M9 12h.01", "M15 12h.01", "M9 16h.01", "M15 16h.01", "M5 6v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6"],
  cotizaciones: ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M8 13h8", "M8 17h5"],
  etiquetas: ["M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z", "M7 7h.01"],
  objetivos: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z", "M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"],
  respuestas: ["M12 8V4H8", "M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z", "M2 14h2", "M20 14h2", "M15 13v2", "M9 13v2"],
  deposito: ["M3 21V9l9-6 9 6v12", "M8 21v-7h8v7", "M8 17h8"],
  reclamos: ["M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z", "M21 21l-4.3-4.3", "M11 8v3.5", "M11 14.5h.01"],
  direcciones: ["M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z", "M12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"],
  cuenta: ["M3 6h18v12H3z", "M3 10h18", "M7 15h4"],
  pagos: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M2 12h20", "M12 2a15 15 0 0 1 0 20", "M12 2a15 15 0 0 0 0 20"],
  fuera: ["M7 17L17 7", "M9 7h8v8"],
  salir: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "M16 17l5-5-5-5", "M21 12H9"],
};
const Ico = ({ k, c, s = 18 }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{(ICON[k] || []).map((d, i) => <path key={i} d={d} />)}</svg>;
// Menú lateral angosto (23/11/2026): deja más ancho para el chat. Chats ocupa toda la pantalla, sin márgenes.
const ANCHO_MENU = 172;
const PAGINAS = ["chats", "contactos", "seguimiento", "operaciones", "deposito", "reclamos", "pagos", "direcciones", "cuenta", "campanas", "calculadora", "cotizaciones", "etiquetas", "respuestas", "objetivos", "studio", "historias", "blog", "conexiones"];

// Pantalla del panel mostrada dentro del CRM: ocupa todo el alto y tiene su propio scroll.
function Marco({ src, titulo, movil }) {
  return <iframe key={src} src={src} title={titulo} style={{ display: "block", width: "100%", height: movil ? "calc(100dvh - 58px)" : "100vh", border: 0, background: "#0A1628" }} />;
}

function Shell({ sesion, perfil, onLogout }) {
  const token = sesion.access_token;
  // Ver como el vendedor (08/12/2026): solo para el admin y solo en esta pestaña. Cambia lo que muestra
  // el CRM, no la cuenta: el servidor lo sigue viendo como admin.
  const [comoVendedor, setComoVendedor] = useState(() => { try { return perfil.role === "admin" && sessionStorage.getItem("crm_ver_como") === "vendedor"; } catch { return false; } });
  const rol = perfil.role === "admin" && !comoVendedor ? "admin" : "empleado";
  const admin = rol === "admin";
  // Vendedor: empleado con la marca is_vendedor. Ve Objetivos (su comisión); el empleado común no.
  const vendedor = comoVendedor || (perfil.role === "empleado" && !!perfil.is_vendedor);
  const movil = useMovil();
  // La página inicial: ?p= (vuelta del OAuth de LinkedIn a Content Studio), si no la última abierta.
  const [nav, setNav] = useState(() => {
    // ?p=calculadora#cotizar=<ficha> arma la cotización con ese chat; ?p=cotizaciones&cotizacion=<id> abre esa.
    try {
      const q = new URLSearchParams(window.location.search); const p = q.get("p");
      if (p && PAGINAS.includes(p)) {
        const m = /[#&]cotizar=([0-9a-f-]{36})/i.exec(window.location.hash || ""); const ct = q.get("cotizacion");
        if (p === "calculadora" || p === "cotizaciones") { try { window.history.replaceState(null, "", "/crm"); } catch {} }
        const chat = q.get("chat"); if (p === "chats" && /^[0-9a-f-]{36}$/i.test(chat || "")) { try { window.history.replaceState(null, "", "/crm"); } catch {} return { p, id: chat }; }
        return { p, ...(p === "calculadora" && m ? { cotizar: m[1] } : {}), ...(p === "cotizaciones" && /^[0-9a-f-]{36}$/i.test(ct || "") ? { cotizacion: ct } : {}) };
      }
    } catch {}
    try { return JSON.parse(sessionStorage.getItem("crm_nav") || "null") || { p: "seguimiento" }; } catch { return { p: "seguimiento" }; }
  });
  const [menu, setMenu] = useState(false);
  const [sinLeer, setSinLeer] = useState(0);
  const [verPerfil, setVerPerfil] = useState(false);
  const [misLineas, setMisLineas] = useState(null);
  useEffect(() => {
    if (!verPerfil || misLineas !== null) return;
    fetch("/api/crm/conectar", { cache: "no-store" }).then((r) => r.json()).then((r) => setMisLineas((Array.isArray(r?.numeros) ? r.numeros : []).filter((n) => perfil.role !== "admin" || !n.vendedor_id || n.vendedor_id === perfil.id))).catch(() => setMisLineas([]));
  }, [verPerfil, misLineas, perfil.role, perfil.id]);
  // Preguntas del vendedor que esperan respuesta (globo rojo en Chatbot, solo para el admin).
  const [sinResponder, setSinResponder] = useState(0);
  useEffect(() => { if (perfil.role !== "admin") return; dq("crm_respuestas", { token, filters: "?select=id&estado=eq.pendiente" }).then((r) => setSinResponder(Array.isArray(r) ? r.length : 0)); }, [token, perfil.role]);
  // Operaciones LCL/FCL que esperan sus etiquetas de caja (globo rojo en Etiquetado LCL).
  const [porEtiquetar, setPorEtiquetar] = useState(0);
  // Campañas y Marketing ya no están acá: quien venía parado ahí vuelve al Seguimiento.
  useEffect(() => { if (["campanas", "studio", "historias", "blog"].includes(nav.p)) setNav({ p: "seguimiento" }); }, [nav.p]);
  useEffect(() => {
    const ver = () => fetch("/api/crm/etiquetado?cuenta=1", { cache: "no-store" }).then((r) => r.json()).then((r) => { if (typeof r?.pendientes === "number") setPorEtiquetar(r.pendientes); }).catch(() => {});
    ver(); const t = setInterval(ver, 5 * 60 * 1000); return () => clearInterval(t);
  }, [token]);
  const ir = useCallback((p, extra = {}) => { const n = { p, ...extra }; setNav(n); setMenu(false); try { sessionStorage.setItem("crm_nav", JSON.stringify({ p })); } catch {} window.scrollTo(0, 0); }, []);
  const verComo = (v) => { try { if (v) sessionStorage.setItem("crm_ver_como", "vendedor"); else sessionStorage.removeItem("crm_ver_como"); } catch {} setComoVendedor(v); if (v && ["conexiones", "historias"].includes(nav.p)) ir("seguimiento"); };
  const ctx = { token, rol, admin, vendedor, perfil, ir, movil, setSinLeer };

  const SECCIONES = [
    { s: "Comercial", items: [{ k: "seguimiento", l: "Seguimiento" }, { k: "chats", l: "Chats", badge: sinLeer }, { k: "contactos", l: "Contactos" }, { k: "cotizaciones", l: "Cotizaciones" }, admin || vendedor ? { k: "mails", l: "Mails" } : null].filter(Boolean) },
    // Operativa (16/12/2026): el vendedor lleva a sus clientes de punta a punta, sin entrar al admin.
    { s: "Operativa", items: [{ k: "operaciones", l: "Operaciones" }, { k: "deposito", l: "Depósito China" }, { k: "pagos", l: "Pagos internac." }] },
    { s: "Herramientas", items: [{ k: "calculadora", l: "Calculadora" }, { k: "direcciones", l: "Direcciones" }, { k: "etiquetas", l: "Etiquetado LCL", badge: porEtiquetar }, { k: "respuestas", l: "Chatbot", badge: admin ? sinResponder : 0 }] },
    // Objetivos muestra ganancias y costos: lo ven el admin y el vendedor, no el empleado común.
    admin || vendedor ? { s: "Mis números", items: [{ k: "objetivos", l: "Objetivos" }, { k: "cuenta", l: "Mi cuenta" }] } : null,
    // Campañas y Marketing se mudaron al admin (16/12/2026): el CRM quedó para vender.
    admin ? { s: "Ajustes", items: [{ k: "conexiones", l: "Conexiones" }] } : null,
  ].filter(Boolean);

  let cuerpo;
  if (nav.p === "contactos") cuerpo = <Contactos ctx={ctx} />;
  else if (nav.p === "seguimiento") cuerpo = <SeguimientoPanel token={token} ir={ir} perfil={perfil} />;
  // Calculadora y Cotizaciones: las mismas pantallas del panel, mostradas acá adentro (sin salir del CRM).
  else if (nav.p === "calculadora") cuerpo = <Marco movil={movil} titulo="Calculadora" src={`/admin?embed=calc${nav.cotizar ? `#cotizar=${nav.cotizar}` : ""}`} />;
  else if (nav.p === "cotizaciones") cuerpo = <Marco movil={movil} titulo="Cotizaciones" src={`/admin?embed=quotes${nav.cotizacion ? `&cotizacion=${nav.cotizacion}` : ""}`} />;
  else if (nav.p === "etiquetas") cuerpo = <Etiquetas ctx={ctx} onPendientes={setPorEtiquetar} />;
  else if (nav.p === "operaciones") cuerpo = <Operaciones ctx={ctx} />;
  else if (nav.p === "deposito" || nav.p === "reclamos") cuerpo = <Deposito ctx={ctx} />;
  else if (nav.p === "direcciones") cuerpo = <Direcciones />;
  else if (nav.p === "cuenta" && (admin || vendedor)) cuerpo = <MiCuenta />;
  else if (nav.p === "pagos") cuerpo = <Marco movil={movil} titulo="Pagos internacionales" src="/admin?embed=agp" />;
  else if (nav.p === "mails" && (admin || vendedor)) cuerpo = <Mails ctx={ctx} />;
  else if (nav.p === "objetivos" && (admin || vendedor)) cuerpo = <ObjetivosPanel ir={ir} />;
  else if (nav.p === "respuestas") cuerpo = <RespuestasPanel token={token} admin={admin} onPendientes={setSinResponder} />;
  else if (nav.p === "conexiones" && admin) cuerpo = <Conexiones />;
  else cuerpo = <Chats ctx={ctx} inicial={nav.id || null} borrador={nav.borrador || ""} />;

  const iniciales = (perfil.email || "AC").slice(0, 2).toUpperCase();
  const rolNombre = perfil.role === "admin" ? "Administrador" : perfil.is_vendedor ? "Vendedor" : "Empleado";
  const nombrePila = (perfil.nombre || "").trim().split(" ")[0] || rolNombre;
  // Perfil: se abre tocando el nombre. Trae el número de WhatsApp de la persona recién al abrirlo.
  const filaPerfil = { display: "flex", justifyContent: "space-between", gap: 14, padding: "9px 0", borderTop: "1px solid rgba(255,255,255,0.07)", fontSize: 13 };
  const botonPerfil = { display: "block", width: "100%", boxSizing: "border-box", textAlign: "center", padding: "9px 10px", marginTop: 8, fontSize: 12.5, fontWeight: 650, background: "transparent", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 9, color: "rgba(255,255,255,0.8)", cursor: "pointer", fontFamily: "inherit", textDecoration: "none" };
  const tarjetaPerfil = verPerfil && <>
    <div onClick={() => setVerPerfil(false)} style={{ position: "fixed", inset: 0, zIndex: 60 }} />
    <div style={{ position: "fixed", left: 10, bottom: 60, width: 268, maxWidth: "calc(100vw - 20px)", boxSizing: "border-box", zIndex: 61, padding: "18px 18px 16px", borderRadius: 14, background: "#0F1E36", border: "1px solid rgba(255,255,255,0.12)", boxShadow: "0 22px 60px rgba(0,0,0,0.55)", color: "#fff" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <span style={{ width: 44, height: 44, flexShrink: 0, borderRadius: "50%", background: "linear-gradient(135deg, rgba(184,149,106,0.28), rgba(184,149,106,0.08))", border: "1px solid rgba(184,149,106,0.3)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 15, color: C.goldHi }}>{iniciales}</span>
        <div style={{ minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 15, fontWeight: 700, lineHeight: 1.25 }}>{perfil.nombre || rolNombre}</p>
          <p style={{ margin: "3px 0 0", fontSize: 10.5, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: C.goldHi }}>{rolNombre}</p>
        </div>
      </div>
      <div style={filaPerfil}><span style={{ color: "rgba(255,255,255,0.5)" }}>Mail</span><b style={{ fontWeight: 600, minWidth: 0, overflowWrap: "anywhere", textAlign: "right" }}>{perfil.email}</b></div>
      <div style={filaPerfil}><span style={{ color: "rgba(255,255,255,0.5)" }}>WhatsApp</span><b style={{ fontWeight: 600, textAlign: "right" }}>{misLineas === null ? "…" : misLineas.length ? misLineas.map((n) => <span key={n.phone_number_id} style={{ display: "block" }}>{n.display_phone || n.phone_number_id}{n.status && n.status !== "conectado" ? ` · ${n.status}` : ""}</span>) : "Sin número conectado"}</b></div>
      {perfil.role === "admin" && <button type="button" onClick={() => { setVerPerfil(false); verComo(!comoVendedor); }} style={{ ...botonPerfil, marginTop: 14, ...(comoVendedor ? { borderColor: "rgba(184,149,106,0.45)", color: C.goldHi } : {}) }}>{comoVendedor ? "Volver a mi vista" : "Ver como vendedor"}</button>}
      {!vendedor && <a href="/admin" style={{ ...botonPerfil, ...(perfil.role === "admin" ? {} : { marginTop: 14 }) }}>Ir al admin</a>}
    </div>
  </>;
  const barra = <>
    <div style={{ padding: "18px 16px 14px", borderBottom: "1px solid rgba(255,255,255,0.06)", display: "flex", flexDirection: "column", alignItems: "center", gap: 10, position: "relative" }}>
      <img src={LOGO} alt="Argencargo" style={{ width: "100%", height: "auto", maxHeight: 40, objectFit: "contain" }} />
      <span style={{ fontSize: 9.5, fontWeight: 900, padding: "3px 10px", borderRadius: 5, background: GOLD_GRADIENT, color: "#0A1628", letterSpacing: "0.18em" }}>CRM</span>
      {movil && <button onClick={() => setMenu(false)} aria-label="Cerrar menú" style={{ position: "absolute", right: 12, top: 12, background: "none", border: "none", color: C.sub, fontSize: 20, cursor: "pointer" }}>✕</button>}
    </div>
    <nav style={{ flex: 1, padding: "6px 8px 12px", overflowY: "auto" }}>
      {SECCIONES.map((sec) => <div key={sec.s} style={{ marginTop: 16 }}>
        <p style={{ fontSize: 10, fontWeight: 700, color: "rgba(255,255,255,0.32)", margin: "0 0 6px", padding: "0 10px", textTransform: "uppercase", letterSpacing: "0.14em" }}>{sec.s}</p>
        {sec.items.map((it) => { const on = nav.p === it.k; return <button key={it.k} onClick={() => (it.href ? window.open(it.href, "_blank", "noopener") : ir(it.k))} style={{ width: "100%", display: "flex", alignItems: "center", gap: 9, padding: "8px 10px", marginBottom: 1, borderRadius: 8, border: "none", cursor: "pointer", fontSize: 13, fontWeight: on ? 700 : 500, background: on ? "linear-gradient(90deg, rgba(184,149,106,0.12), rgba(184,149,106,0.02))" : "transparent", color: on ? "#fff" : "rgba(255,255,255,0.55)", fontFamily: "inherit", textAlign: "left", position: "relative" }}>
          {on && <span style={{ position: "absolute", left: -8, top: 7, bottom: 7, width: 3, borderRadius: "0 3px 3px 0", background: GOLD_GRADIENT }} />}
          <Ico k={it.k} c={on ? C.goldHi : "rgba(255,255,255,0.45)"} s={17} />
          <span style={{ flex: 1 }}>{it.l}</span>
          {it.badge > 0 && <span style={{ fontSize: 10, fontWeight: 800, padding: "1px 7px", borderRadius: 999, background: "#ef4444", color: "#fff" }}>{it.badge}</span>}
          {it.href && <Ico k="fuera" c="rgba(255,255,255,0.28)" s={13} />}
        </button>; })}
      </div>)}
    </nav>
    <div style={{ padding: "9px 8px", borderTop: "1px solid rgba(255,255,255,0.06)", display: "flex", alignItems: "center", gap: 4 }}>
      <button type="button" onClick={() => setVerPerfil((x) => !x)} aria-label="Mi perfil" style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 9, padding: "5px 6px", background: verPerfil ? "rgba(255,255,255,0.06)" : "transparent", border: "none", borderRadius: 9, cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}>
        <span style={{ width: 30, height: 30, flexShrink: 0, borderRadius: "50%", background: "linear-gradient(135deg, rgba(184,149,106,0.22), rgba(184,149,106,0.08))", border: "1px solid rgba(184,149,106,0.25)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 11, color: C.goldHi }}>{iniciales}</span>
        <span style={{ fontSize: 13, fontWeight: 650, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nombrePila}</span>
      </button>
      <button type="button" onClick={onLogout} aria-label="Cerrar sesión" title="Cerrar sesión" style={{ width: 34, height: 34, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "transparent", border: "none", borderRadius: 9, cursor: "pointer" }}><Ico k="salir" c="rgba(255,255,255,0.5)" s={17} /></button>
    </div>
  </>;

  const chat = nav.p === "chats";
  const ancho = chat || nav.p === "calculadora" || nav.p === "cotizaciones" || nav.p === "pagos";
  return <div style={{ minHeight: "100vh", background: BG, color: C.txt, fontFamily: "'Inter','Segoe UI',sans-serif" }}>
    <style>{`html,body{background:#0A1628 !important;overflow-x:hidden}`}</style>
    {!movil && <aside style={{ position: "fixed", left: 0, top: 0, bottom: 0, width: ANCHO_MENU, background: chat ? "#0a1524" : "rgba(0,0,0,0.35)", backdropFilter: "blur(12px)", borderRight: "1px solid rgba(255,255,255,0.06)", display: "flex", flexDirection: "column", zIndex: 5 }}>{barra}</aside>}
    {movil && <header style={{ position: "sticky", top: 0, zIndex: 5, display: "flex", alignItems: "center", justifyContent: "space-between", height: 58, padding: "0 16px", background: "rgba(10,22,40,0.95)", backdropFilter: "blur(12px)", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
      <button onClick={() => setMenu(true)} aria-label="Abrir menú" style={{ background: "transparent", border: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.85)", padding: "8px 10px", borderRadius: 8, cursor: "pointer", display: "inline-flex", position: "relative" }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
        {sinLeer > 0 && nav.p !== "chats" && <span style={{ position: "absolute", top: -5, right: -5, minWidth: 16, height: 16, borderRadius: 999, background: "#ef4444", color: "#fff", fontSize: 9.5, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 4px" }}>{sinLeer}</span>}
      </button>
      <img src={LOGO} alt="Argencargo" style={{ height: 30, objectFit: "contain" }} />
      <span style={{ fontSize: 8.5, fontWeight: 900, padding: "3px 7px", borderRadius: 4, background: GOLD_GRADIENT, color: "#0A1628", letterSpacing: "0.14em" }}>CRM</span>
    </header>}
    {movil && menu && <>
      <div onClick={() => setMenu(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 40 }} />
      <aside style={{ position: "fixed", left: 0, top: 0, bottom: 0, width: 270, background: "#0b1729", borderRight: "1px solid rgba(255,255,255,0.08)", display: "flex", flexDirection: "column", zIndex: 41 }}>{barra}</aside>
    </>}
    {tarjetaPerfil}
    <main style={{ marginLeft: movil ? 0 : ANCHO_MENU, padding: ancho ? 0 : movil ? "16px 14px 40px" : "26px 30px 48px" }}>
      <div style={{ maxWidth: ancho ? "none" : 1240, margin: "0 auto" }}>{cuerpo}</div>
    </main>
  </div>;
}
