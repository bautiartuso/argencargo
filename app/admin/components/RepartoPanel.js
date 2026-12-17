"use client";
// Reparto (13/11/2026): lado del dueño de la app de los fletes locales (Argencargo + MyBox).
// Rehecho el 11/12/2026: arriba va una solapa por repartidor (punto verde si está en la calle y, al lado
// del nombre, la plata pendiente). "Todos" muestra lo que hay para repartir, quién está en la calle y los
// viajes; al tocar un nombre se abre la pantalla de ese repartidor: valor por km (se cambia tocándolo),
// lo que se le debe, el efectivo que tiene para rendir, su ruta de hoy y sus viajes.
// Retiros (11/12/2026): "+ Retiro" manda al flete a una dirección, en un horario, a buscar cajas y/o a
// dejar plata. No es una operación: aparece en "Para repartir" junto con los envíos y él lo suma a su ruta.
// Asignar (15/12/2026): en "Para repartir" se tildan envíos (en la lista o en el mapa del día) y se le dan
// a un repartidor: desde ahí los ve solo él, ya tildados en su app. Lo que no se asigna lo ven todos.
// Más control (17/12/2026): la pantalla se parte en Reparto (por día: lo que no tiene viaje y los viajes
// abiertos) y Pagos (viajes terminados). Desde acá la oficina da un envío de a uno, sube o baja una parada,
// la pasa a otro repartidor, la marca entregada o no entregada por él y cierra el viaje.
import { useEffect, useState, useCallback, useRef } from "react";
import { toast, confirmDialog } from "../../../lib/ui";
import DatePicker from "../../components/DatePicker";
import { cargarMapa, estiloMapa } from "../../../lib/mapa-reparto";
import "maplibre-gl/dist/maplibre-gl.css";

// Tema (17/12/2026). En el admin de Argencargo, navy y dorado como siempre. Abierta desde el panel de
// MyBox (/reparto-oficina) la misma pantalla se pinta con el sistema de MyBox: sus variables de color
// (claro y oscuro), Barlow Condensed en mayúsculas para solapas, rótulos y botones, botones en píldora y
// lima como color de acción. Las variables las pone esa página. Regla para lo que se agregue: ningún
// color fijo; se usan estas constantes (INK, TENUE, B(), D(), al()…) y cada una sabe los dos temas.
const MB = typeof window !== "undefined" && window.location.pathname.startsWith("/reparto-oficina");
const B = (a) => (MB ? `rgba(var(--ink-rgb),${a})` : `rgba(255,255,255,${a})`); // el color del texto, con transparencia
const D = (a) => (MB ? `rgba(var(--lime-rgb),${a})` : `rgba(232,208,152,${a})`); // el color de acento, con transparencia
const al = (c, hex) => (MB ? `color-mix(in srgb, ${c} ${Math.round(parseInt(hex, 16) / 2.55)}%, transparent)` : `${c}${hex}`); // cualquier color, con transparencia (hex de 2 cifras)
const INK = MB ? "var(--ink)" : "#fff", SOBRE = MB ? "#0b2a12" : "#0F1E3D"; // texto común · texto sobre el acento
const GOLD = MB ? "var(--lime-edge)" : "#B8956A", GOLD_LIGHT = MB ? "var(--lime-ink)" : "#E8D098", LLENO = MB ? "var(--lime)" : "#E8D098", VERDE_MB = MB ? "var(--lime-ink)" : "#8BEA3A", VIOLETA = MB ? "var(--c-violet)" : "#C4B5FD";
const TENUE = MB ? "var(--txt-2)" : "rgba(255,255,255,0.5)", APAGADO = MB ? "var(--txt-3)" : "rgba(255,255,255,0.32)", LINEA = MB ? "1px solid var(--line)" : "1px solid rgba(255,255,255,0.07)";
const AMBAR = MB ? "var(--c-amber)" : "#fbbf24", VERDE = MB ? "var(--c-green)" : "#4ade80", ROJO = MB ? "var(--c-red)" : "#f87171", ROJO_SUAVE = MB ? "var(--danger)" : "#fca5a5", GRIS = MB ? "var(--txt-3)" : "#94a3b8", GRIS_2 = MB ? "var(--txt-3)" : "#9ca3af";
const VERDE_F = MB ? "color-mix(in srgb, var(--c-green) 16%, transparent)" : "rgba(74,222,128,0.16)", ROJO_F = MB ? "color-mix(in srgb, var(--c-red) 16%, transparent)" : "rgba(248,113,113,0.16)";
const CAJA = MB ? { background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 18, boxShadow: "var(--sombra-card)" } : { background: "rgba(0,0,0,0.22)", border: "1px solid rgba(255,255,255,0.08)" };
const POP = MB ? { background: "var(--pop)", border: "1px solid var(--line-strong)", boxShadow: "var(--sombra-pop)" } : { background: "#16264A", border: "1px solid rgba(255,255,255,0.14)", boxShadow: "0 16px 40px rgba(0,0,0,0.55)" };
const MARCA = MB ? { fontFamily: "var(--serif)", textTransform: "uppercase", letterSpacing: "0.09em" } : null; // la letra de marca de MyBox
const CIFRA = MB ? { fontFamily: "var(--serif)", fontWeight: 700, letterSpacing: "0.02em" } : null;
const ROTULITO = MB ? { fontFamily: "var(--serif)", fontSize: 11.5, fontWeight: 600, letterSpacing: "0.12em", color: "var(--txt-3)" } : null;
const LETRA = MB ? { fontFamily: "var(--sans)", textTransform: "none" } : null; // lo que escribió la gente (nombres) queda como lo escribió
// El mapa con los colores de MyBox: avenidas y autopistas en lima sobre gris claro o petróleo.
const MAPA_MB = {
  claro: { fondo: "#EDF0EC", parque: "#CFE9C2", fuera: "#DDE2DC", limite: "#9AA8A4", calle: "#FFFFFF", calleBorde: "#D5DBD5", principal: "#DDF3C2", principalBorde: "#A7D879", autopista: "#9BDD55", autopistaBorde: "#62BD1C", texto: "#0B2430", textoBarrio: "#5E7078", textoCalle: "#4D5F67", halo: "#FFFFFF" },
  oscuro: { fondo: "#0C222B", parque: "#103A33", fuera: "#06161C", limite: "#3A5B68", calle: "#1F3E4A", calleBorde: "#06161C", principal: "#4F6F2E", principalBorde: "#06161C", autopista: "#7FCB3A", autopistaBorde: "#06161C", texto: "#EEF5F2", textoBarrio: "#8FA6AD", textoCalle: "#B4C6CB", halo: "#06161C" },
};
const plata = (n, dec = 0) => Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
const aNumero = (v) => Number(String(v ?? "").replace(/\./g, "").replace(",", ".")) || 0;
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const deIso = (iso) => new Date(`${String(iso).slice(0, 10)}T12:00:00`);
const fecha = (iso) => { if (!iso) return "—"; const d = deIso(iso); return `${DIAS[d.getDay()].slice(0, 3)} ${d.getDate()}/${d.getMonth() + 1}`; };
const hoyAR = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
const diaSiguiente = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); };
const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false }) : "");
const cobroTxt = (cobros) => (cobros || []).map((c) => `${c.moneda === "ARS" ? "$" : "USD"} ${plata(c.monto, c.monto % 1 ? 2 : 0)}${c.metodo === "transferencia" ? " transf." : ""}`).join(" + ");
const MOTIVOS = { no_estaba: "no había nadie", direccion: "dirección mal", rechazo: "no lo quiso recibir", sin_pago: "no tenía el pago", sin_carga: "no tenían la carga lista", otro: "otro motivo" };
const miles = (t) => { const n = String(t ?? "").replace(/\D/g, ""); return n ? Number(n).toLocaleString("es-AR") : ""; };
// "9" → "09:00", "930" → "09:30". Lo que no se entiende queda como está (lo rechaza el servidor).
const arreglarHora = (t) => { const m = String(t || "").trim().match(/^(\d{1,2})(?:[:.h ]?(\d{2}))?$/); if (!m) return String(t || "").trim(); const h = Number(m[1]), mi = Number(m[2] || 0); return h > 23 || mi > 59 ? String(t).trim() : `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`; };
const llevarTxt = (l) => [Number(l?.USD) > 0 ? `USD\u00A0${plata(l.USD, l.USD % 1 ? 2 : 0)}` : "", Number(l?.ARS) > 0 ? `$\u00A0${plata(l.ARS)}` : ""].filter(Boolean).join(" + ");
const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
// "4 envíos · 1 retiro"
const cuenta = (lista) => { const r = lista.filter((e) => e.base === "retiro").length, e = lista.length - r; return [e ? cuantos(e, "envío", "envíos") : "", r ? cuantos(r, "retiro", "retiros") : ""].filter(Boolean).join(" · "); };
const useAncho = () => { const [a, setA] = useState(1440); useEffect(() => { const f = () => setA(window.innerWidth); f(); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []); return a; };
// Un tono por repartidor, en el orden en que se crearon: su círculo en la solapa y el punto en sus viajes.
const TONOS = MB ? ["var(--c-amber)", "var(--c-blue)", "var(--c-green)", "var(--c-orange)", "var(--c-pink)", "var(--c-violet)"] : ["#E8D098", "#7DD3FC", "#86EFAC", "#FDBA74", "#F9A8D4", "#A5B4FC"];
const iniciales = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
const kk = (e) => `${e.base}:${e.id}`;
const inicioFranja = (f) => { const m = String(f || "").match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : 9999; };
const rectaKm = (a, b) => { const G = Math.PI / 180, dLat = (b.lat - a.lat) * G, dLng = (b.lng - a.lng) * G, h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * G) * Math.cos(b.lat * G) * Math.sin(dLng / 2) ** 2; return 6371 * 2 * Math.asin(Math.sqrt(h)); };
// Kilómetros aproximados de un viaje con esas paradas: oficina → cada una (por horario y, dentro del
// horario, siempre la más cercana) → oficina, en línea recta × 1,35. Si falta ubicar alguna, no se estima.
const kmAprox = (lista, oficina) => {
  if (!oficina || oficina.lat == null || !lista.length || lista.some((p) => p.lat == null || p.lng == null)) return 0;
  const quedan = [...lista].sort((a, b) => inicioFranja(a.franja) - inicioFranja(b.franja));
  let aca = oficina, km = 0;
  while (quedan.length) {
    const f = inicioFranja(quedan[0].franja);
    let mejor = 0;
    for (let i = 1; i < quedan.length && inicioFranja(quedan[i].franja) === f; i++) if (rectaKm(aca, quedan[i]) < rectaKm(aca, quedan[mejor])) mejor = i;
    const [p] = quedan.splice(mejor, 1);
    km += rectaKm(aca, p);
    aca = p;
  }
  return Math.round((km + rectaKm(aca, oficina)) * 1.35);
};
const Cara = ({ nombre, tono, lado = 46 }) => <span aria-hidden="true" style={{ width: lado, height: lado, borderRadius: lado / 2, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", background: al(tono, "26"), color: tono, fontSize: Math.round(lado * 0.4), fontWeight: 800, letterSpacing: "-0.02em" }}>{iniciales(nombre)}</span>;

const rotulo = MB ? { margin: 0, fontFamily: "var(--serif)", fontSize: 15, color: "var(--ink)", letterSpacing: "0.08em", textTransform: "uppercase", fontWeight: 700 } : { margin: 0, fontSize: 11.5, color: GOLD_LIGHT, letterSpacing: "0.1em", textTransform: "uppercase", fontWeight: 700 };
const inp = MB ? { width: "100%", height: 42, padding: "0 12px", fontSize: 14, fontWeight: 500, boxSizing: "border-box", border: "1px solid var(--line-strong)", borderRadius: 8, background: "var(--field)", color: "var(--ink)", outline: "none", fontFamily: "inherit" } : { width: "100%", height: 42, padding: "0 12px", fontSize: 14, fontWeight: 600, boxSizing: "border-box", border: `1px solid ${B(0.12)}`, borderRadius: 10, background: "rgba(0,0,0,0.25)", color: INK, outline: "none", fontFamily: "inherit" };
const rot = MB ? { display: "block", fontFamily: "var(--serif)", fontSize: 11.5, fontWeight: 600, color: "var(--txt-2)", marginBottom: 5, letterSpacing: "0.12em", textTransform: "uppercase" } : { display: "block", fontSize: 11, fontWeight: 700, color: TENUE, marginBottom: 5, letterSpacing: "0.03em" };
const btn = (lleno) => (MB
  ? { height: 36, padding: "0 18px", borderRadius: 999, border: `1px solid ${lleno ? "var(--lime-deep)" : "var(--line-strong)"}`, background: lleno ? "linear-gradient(180deg,#a4f35f 0%,var(--lime) 45%,#78d927 100%)" : "var(--btn-2)", color: lleno ? "#0b2a12" : "var(--ink)", boxShadow: lleno ? "inset 0 1px 0 rgba(255, 255, 255, 0.45), 0 6px 16px -8px rgba(104, 196, 28, 0.85)" : "none", ...MARCA, fontSize: 13, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }
  : { height: 36, padding: "0 16px", borderRadius: 9, border: `1px solid ${lleno ? "transparent" : B(0.14)}`, background: lleno ? `linear-gradient(180deg,${GOLD_LIGHT},${GOLD})` : B(0.04), color: lleno ? SOBRE : INK, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" });
const enlace = (color = GOLD_LIGHT) => ({ display: "inline-flex", alignItems: "center", minHeight: 32, background: "none", border: "none", padding: 0, color, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", textDecoration: "none", whiteSpace: "nowrap", ...MARCA });
const chip = (color) => (MB ? { display: "inline-flex", alignItems: "center", height: 22, padding: "0 9px", borderRadius: 999, ...MARCA, fontSize: 11.5, fontWeight: 600, color, background: al(color, "22"), whiteSpace: "nowrap" } : { display: "inline-flex", alignItems: "center", height: 20, padding: "0 7px", borderRadius: 5, fontSize: 10.5, fontWeight: 800, letterSpacing: "0.04em", color, background: al(color, "22"), whiteSpace: "nowrap" });
const mono = (base) => (MB ? { fontSize: 12.5, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: base === "mybox" ? "var(--lime-ink)" : "var(--c-amber)", flexShrink: 0 } : { fontFamily: "'JetBrains Mono',monospace", fontSize: 12, fontWeight: 600, color: base === "mybox" ? VERDE_MB : GOLD_LIGHT, flexShrink: 0 });
const Lapiz = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ opacity: 0.45, flexShrink: 0 }}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>;
const Llave = ({ on, onCambio, texto }) => (
  <button type="button" onClick={() => onCambio(!on)} aria-pressed={on} style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "none", border: "none", padding: 0, color: INK, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
    <span style={{ width: 36, height: 20, borderRadius: 10, background: on ? GOLD : B(0.15), position: "relative", transition: "background 150ms", flexShrink: 0 }}><span style={{ position: "absolute", top: 2, left: on ? 18 : 2, width: 16, height: 16, borderRadius: 8, background: "#fff", transition: "left 150ms" }} /></span>{texto}
  </button>
);

// Mapa del día (15/12/2026): lo que falta repartir y lo que ya anda en la calle, sobre el mapa propio del
// reparto. Cada punto lleva el color de quien lo tiene (blanco = sin dueño) y tocarlo lo elige. Chico
// queda quieto, encuadrado en los puntos; agrandado se mueve y se acerca. Si el navegador no puede
// dibujarlo, no se muestra.
const mapaOscuro = () => (MB ? document.documentElement.getAttribute("data-tema") === "oscuro" : !document.documentElement.classList.contains("ac-claro"));
function MapaDia({ puntos, oficina, alto, onTocar }) {
  const caja = useRef(null), mapa = useRef(null), marcas = useRef([]), limites = useRef([]), encuadrado = useRef("");
  const tocar = useRef(onTocar), vivos = useRef(puntos), esGrande = useRef(false);
  const [grande, setGrande] = useState(false);
  const [falla, setFalla] = useState(false);
  tocar.current = onTocar; vivos.current = puntos; esGrande.current = grande;
  const encuadrar = () => {
    const m = mapa.current, l = limites.current;
    if (!m || !l.length) return;
    if (l.length === 1) { m.jumpTo({ center: l[0], zoom: 12.5 }); return; }
    const xs = l.map((p) => p[0]), ys = l.map((p) => p[1]);
    m.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 36, maxZoom: 14.5, animate: false });
  };
  const mover = (m, si) => { const f = si ? "enable" : "disable"; m.dragPan[f](); m.scrollZoom[f](); m.doubleClickZoom[f](); m.touchZoomRotate[f](); if (si) m.touchZoomRotate.disableRotation(); };
  const firma = JSON.stringify(puntos.map((p) => [p.id, p.lat, p.lng, p.texto, p.color, p.on, p.chico]));
  const lugares = JSON.stringify([oficina?.lat, puntos.map((p) => [p.lat, p.lng])]);
  useEffect(() => {
    let vivo = true;
    cargarMapa().then(({ ml, idx }) => {
      if (!vivo || !caja.current) return;
      if (!mapa.current) {
        const [w, s, e, n] = idx.limites;
        const m = new ml.Map({
          container: caja.current, style: estiloMapa(idx, mapaOscuro(), null, MB ? MAPA_MB[mapaOscuro() ? "oscuro" : "claro"] : null),
          center: [oficina?.lng ?? -58.44, oficina?.lat ?? -34.6], zoom: 10.5, minZoom: 8, maxZoom: 18, maxBounds: [[w - 0.3, s - 0.25], [e + 0.3, n + 0.25]],
          attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, keyboard: false, boxZoom: false, fadeDuration: 0,
        });
        mover(m, esGrande.current);
        mapa.current = m;
      }
      marcas.current.forEach((x) => x.remove());
      marcas.current = [];
      const l = [];
      const poner = (lat, lng, nodo) => { marcas.current.push(new ml.Marker({ element: nodo }).setLngLat([lng, lat]).addTo(mapa.current)); l.push([lng, lat]); };
      if (oficina?.lat != null) {
        const of = document.createElement("div");
        of.className = "ac-noinv";
        of.style.cssText = MB ? "width:24px;height:24px;border-radius:7px;background:var(--strong);border:2px solid var(--on-strong);box-sizing:border-box;display:flex;align-items:center;justify-content:center;color:var(--on-strong);font:700 10px system-ui" : "width:24px;height:24px;border-radius:7px;background:#0F1E3D;border:2px solid #E8D098;box-sizing:border-box;display:flex;align-items:center;justify-content:center;color:#E8D098;font:800 10px system-ui";
        of.textContent = "OF";
        of.title = "Oficina";
        poner(oficina.lat, oficina.lng, of);
      }
      for (const p of vivos.current) {
        const nodo = document.createElement("div");
        nodo.className = "ac-noinv";
        if (p.titulo) nodo.title = p.titulo;
        if (p.chico) nodo.style.cssText = `width:13px;height:13px;border-radius:7px;box-sizing:border-box;background:${p.color};border:2px solid ${MB ? "var(--rp-borde-punto)" : "#0B1220"}`;
        else {
          nodo.style.cssText = MB
            ? `min-width:27px;height:27px;padding:0 5px;box-sizing:border-box;border-radius:14px;background:${p.on ? "var(--lime)" : p.color};border:2.5px solid ${p.on ? "#0b2a12" : "var(--rp-borde-punto)"};box-shadow:0 2px 6px rgba(var(--sh-rgb),.45);display:flex;align-items:center;justify-content:center;color:${p.on || p.libre ? "#0b2a12" : "var(--rp-sobre-tono)"};font:700 10.5px system-ui;cursor:pointer`
            : `min-width:27px;height:27px;padding:0 5px;box-sizing:border-box;border-radius:14px;background:${p.on ? "#E8D098" : p.color};border:2.5px solid ${p.on ? "#fff" : "#0B1220"};box-shadow:0 2px 6px rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;color:#0F1E3D;font:800 10.5px system-ui;cursor:pointer`;
          nodo.textContent = p.texto || "";
          nodo.addEventListener("click", (ev) => { ev.stopPropagation(); tocar.current?.(p.id); });
        }
        poner(p.lat, p.lng, nodo);
      }
      limites.current = l;
      // Solo se vuelve a encuadrar cuando cambian los lugares, no al tildar un punto.
      if (encuadrado.current !== lugares) {
        encuadrado.current = lugares;
        mapa.current.resize();
        encuadrar();
        setTimeout(() => { if (mapa.current) { mapa.current.resize(); encuadrar(); } }, 80);
      }
    }).catch(() => vivo && setFalla(true));
    return () => { vivo = false; };
  }, [firma]);
  useEffect(() => {
    const m = mapa.current;
    if (!m) return;
    mover(m, grande);
    const t = setTimeout(() => { m.resize(); encuadrar(); }, 260);
    return () => clearTimeout(t);
  }, [grande]);
  useEffect(() => () => { marcas.current.forEach((x) => x.remove()); if (mapa.current) { mapa.current.remove(); mapa.current = null; } }, []);
  if (falla) return null;
  const boton = { position: "absolute", zIndex: 5, border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center" };
  return (
    <div className={grande ? "rpa-mapa" : "rpa-mapa rpa-mapa-quieto"} style={{ position: "relative", height: grande ? "64vh" : alto, borderRadius: MB ? 18 : 14, overflow: "hidden", background: MB ? "var(--wash)" : "#18202E", border: MB ? "1px solid var(--line)" : `1px solid ${B(0.08)}`, margin: "12px 0 6px", transition: "height 220ms ease" }}>
      <style dangerouslySetInnerHTML={{ __html: ".rpa-mapa .maplibregl-canvas{outline:none}.rpa-mapa-quieto .maplibregl-canvas-container,.rpa-mapa-quieto .maplibregl-canvas{touch-action:pan-y!important;cursor:default}.rpa-mapa .maplibregl-marker{z-index:2}" }} />
      <div ref={caja} style={{ position: "absolute", inset: 0 }} />
      <button type="button" onClick={() => setGrande((g) => !g)} aria-label={grande ? "Achicar el mapa" : "Agrandar el mapa"} style={{ ...boton, top: 10, right: 10, width: 36, height: 36, ...(MB ? { borderRadius: 999, background: "var(--pop)", color: "var(--ink)", border: "1px solid var(--line-strong)", boxShadow: "var(--sombra-card)" } : { borderRadius: 10, background: "rgba(15,30,61,0.92)", color: "#fff", boxShadow: "0 2px 8px rgba(0,0,0,.4)" }) }}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{grande ? <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" /> : <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />}</svg>
      </button>
      <span title="© OpenStreetMap" style={{ position: "absolute", right: 8, bottom: 8, zIndex: 5, width: 18, height: 18, borderRadius: 9, background: "rgba(17,24,39,.55)", color: "#fff", fontSize: 10.5, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", cursor: "default" }}>i</span>
    </div>
  );
}

// El valor por kilómetro se cambia en el lugar: se toca el número, se escribe y se sale del campo.
function Tarifa({ valor, onGuardar, estilo, etiqueta = "Pesos por kilómetro" }) {
  const [txt, setTxt] = useState(null);
  const ref = useRef(null), cancelado = useRef(false);
  const editando = txt != null;
  useEffect(() => { if (editando) { ref.current?.focus(); ref.current?.select(); } }, [editando]);
  const cerrar = () => { const t = txt; setTxt(null); if (cancelado.current) { cancelado.current = false; return; } if (t != null && t.trim() !== "" && aNumero(t) !== Number(valor || 0)) onGuardar(t); };
  if (!editando) return (
    <button type="button" onClick={() => setTxt(plata(valor, Number(valor) % 1 ? 2 : 0))} aria-label={`Cambiar: ${etiqueta}`} style={{ ...estilo, display: "inline-flex", alignItems: "center", gap: 8, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit" }}>$ {plata(valor, Number(valor) % 1 ? 2 : 0)}<Lapiz /></button>
  );
  return (
    <span style={{ ...estilo, display: "inline-flex", alignItems: "baseline", gap: 6 }}>$
      <input ref={ref} value={txt} inputMode="decimal" aria-label={etiqueta} onChange={(e) => setTxt(e.target.value.replace(/[^\d.,]/g, ""))} onBlur={cerrar}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } else if (e.key === "Escape") { e.preventDefault(); cancelado.current = true; e.currentTarget.blur(); } }}
        style={{ width: `${Math.max(4, txt.length + 1)}ch`, font: "inherit", color: INK, background: "transparent", border: "none", borderBottom: `2px solid ${GOLD}`, borderRadius: 0, outline: "none", padding: 0, margin: 0 }} />
    </span>
  );
}

function FormRepartidor({ inicial, onGuardar, onCancelar, onBorrar, onLinkNuevo, guardando }) {
  const [f, setF] = useState(() => ({ nombre: "", telefono: "", tarifa_km_ars: "", cuenta_vuelta: true, activo: true, prueba: false, ...(inicial || {}), ...(inicial ? { tarifa_km_ars: String(inicial.tarifa_km_ars ?? "").replace(".", ",") } : {}) }));
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <div data-enter-scope style={{ padding: 16, borderRadius: 14, ...CAJA, margin: "0 0 22px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 12, marginBottom: 16 }}>
        <label><span style={rot}>Nombre</span><input style={inp} value={f.nombre} onChange={set("nombre")} autoFocus /></label>
        <label><span style={rot}>WhatsApp</span><input style={inp} value={f.telefono || ""} onChange={set("telefono")} inputMode="tel" /></label>
        <label><span style={rot}>Pesos por km</span><input style={inp} value={f.tarifa_km_ars} onChange={(e) => setF((p) => ({ ...p, tarifa_km_ars: e.target.value.replace(/[^\d.,]/g, "") }))} inputMode="decimal" /></label>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "12px 22px", marginBottom: 16 }}>
        <Llave on={f.cuenta_vuelta} onCambio={(v) => setF((p) => ({ ...p, cuenta_vuelta: v }))} texto="Se le paga la vuelta a la oficina" />
        <Llave on={f.prueba} onCambio={(v) => setF((p) => ({ ...p, prueba: v }))} texto="De prueba" />
        {inicial && <Llave on={f.activo} onCambio={(v) => setF((p) => ({ ...p, activo: v }))} texto="Activo" />}
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button style={btn(true)} disabled={guardando} onClick={() => onGuardar(f)}>{guardando ? "Guardando…" : "Guardar"}</button>
        <button style={btn(false)} onClick={onCancelar}>Cancelar</button>
        {onLinkNuevo && <button style={{ ...enlace(TENUE), marginLeft: "auto" }} disabled={guardando} onClick={onLinkNuevo}>Anular su link y darle otro</button>}
        {onBorrar && <button style={{ ...enlace(ROJO), marginLeft: onLinkNuevo ? 12 : "auto" }} disabled={guardando} onClick={onBorrar}>Borrar repartidor</button>}
      </div>
    </div>
  );
}

// Retiro: ir a una dirección, en un horario, a buscar cajas y/o a dejar plata.
function FormRetiro({ inicial, onGuardar, onCancelar, onBorrar, guardando, Fecha = DatePicker }) {
  const [f, setF] = useState(() => {
    const r = inicial || {}, [desde = "", hasta = ""] = String(r.franja || "").split(" a ");
    return { nombre: r.nombre || "", direccion: r.direccion || "", localidad: r.localidad || "", telefono: r.telefono || "", dia: r.dia ? String(r.dia).slice(0, 10) : hoyAR(), desde, hasta, bultos: r.bultos ? String(r.bultos) : "", llevar_usd: miles(Math.round(Number(r.llevar_usd || 0)) || ""), llevar_ars: miles(Math.round(Number(r.llevar_ars || 0)) || ""), notas: r.notas || "" };
  });
  const set = (k, limpiar) => (e) => { const v = e.target.value; setF((p) => ({ ...p, [k]: limpiar ? limpiar(v) : v })); };
  const hora = (k) => ({ value: f[k], onChange: set(k, (v) => v.replace(/[^\d:.]/g, "").slice(0, 5)), onBlur: () => setF((p) => ({ ...p, [k]: arreglarHora(p[k]) })), inputMode: "numeric", placeholder: k === "desde" ? "10:00" : "13:00" });
  return (
    <div data-enter-scope style={{ padding: 16, borderRadius: 14, ...CAJA, margin: "0 0 22px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12, marginBottom: 12 }}>
        <label><span style={rot}>Dónde retira</span><input style={inp} value={f.nombre} onChange={set("nombre")} autoFocus /></label>
        <label><span style={rot}>Dirección</span><input style={inp} value={f.direccion} onChange={set("direccion")} /></label>
        <label><span style={rot}>Localidad</span><input style={inp} value={f.localidad} onChange={set("localidad")} /></label>
        <label><span style={rot}>Teléfono</span><input style={inp} value={f.telefono} onChange={set("telefono")} inputMode="tel" /></label>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 12 }}>
        <div style={{ flex: "1 1 150px", minWidth: 150 }}><span style={rot}>Día</span><Fecha value={f.dia} onChange={(v) => setF((p) => ({ ...p, dia: v }))} /></div>
        <label style={{ flex: "1 1 92px", minWidth: 0 }}><span style={rot}>Desde</span><input style={inp} {...hora("desde")} /></label>
        <label style={{ flex: "1 1 92px", minWidth: 0 }}><span style={rot}>Hasta</span><input style={inp} {...hora("hasta")} /></label>
        <label style={{ flex: "1 1 92px", minWidth: 0 }}><span style={rot}>Cajas</span><input style={inp} value={f.bultos} onChange={set("bultos", (v) => v.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" /></label>
        <label style={{ flex: "1 1 120px", minWidth: 0 }}><span style={rot}>Deja en USD</span><input style={inp} value={f.llevar_usd} onChange={set("llevar_usd", miles)} inputMode="numeric" /></label>
        <label style={{ flex: "1 1 120px", minWidth: 0 }}><span style={rot}>Deja en pesos</span><input style={inp} value={f.llevar_ars} onChange={set("llevar_ars", miles)} inputMode="numeric" /></label>
      </div>
      <label style={{ display: "block", marginBottom: 16 }}><span style={rot}>Nota para el flete</span><input style={inp} value={f.notas} onChange={set("notas")} /></label>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button style={btn(true)} disabled={guardando} onClick={() => onGuardar({ ...f, desde: arreglarHora(f.desde), hasta: arreglarHora(f.hasta) })}>{guardando ? "Guardando…" : "Guardar"}</button>
        <button style={btn(false)} onClick={onCancelar}>Cancelar</button>
        {onBorrar && <button style={{ ...enlace(ROJO), marginLeft: "auto" }} disabled={guardando} onClick={onBorrar}>Borrar retiro</button>}
      </div>
    </div>
  );
}

// Menú que se abre debajo de un botón (no hay controles nativos). El botón y el menú van dentro de un
// envoltorio con data-rpa-menu: tocar afuera de eso, o Escape, lo cierra.
function Menu({ abierto, onCerrar, children, ancho = 220 }) {
  useEffect(() => {
    if (!abierto) return;
    const afuera = (e) => { if (!e.target.closest?.("[data-rpa-menu]")) onCerrar(); };
    const tecla = (e) => { if (e.key === "Escape") onCerrar(); };
    window.addEventListener("pointerdown", afuera);
    window.addEventListener("keydown", tecla);
    return () => { window.removeEventListener("pointerdown", afuera); window.removeEventListener("keydown", tecla); };
  }, [abierto, onCerrar]);
  if (!abierto) return null;
  return <div role="menu" style={{ position: "absolute", top: "calc(100% + 6px)", right: 0, zIndex: 40, width: ancho, padding: 6, borderRadius: 12, ...POP, textAlign: "left" }}>{children}</div>;
}
const Punta = ({ arriba }) => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={arriba ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></svg>;

export default function RepartoPanel({ token, Fecha = DatePicker }) {
  const ancho = useAncho(), celu = ancho < 760, dosCol = ancho >= 1340, filaAncha = ancho >= 1240;
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null); // "nuevo" | id del repartidor | "retiro" | "retiro:<id>"
  const [abierto, setAbierto] = useState(null); // viaje desplegado
  const [km, setKm] = useState({}); // viaje_id → texto en edición
  const [guardando, setGuardando] = useState(false);
  const [pagando, setPagando] = useState(null); // viaje al que se le está eligiendo cómo se pagó
  const [soloSinPagar, setSoloSinPagar] = useState(false);
  const [sel, setSel] = useState(null); // solapa abierta: null = el reparto del día · "pagos" · id del repartidor
  const [eleg, setEleg] = useState(() => new Set()); // envíos tildados para armarle el viaje a un repartidor ("base:id")
  const [diaSel, setDiaSel] = useState(null); // día que se está mirando (null = el primero con algo)
  const [menu, setMenu] = useState(null); // menú abierto: "dar:<envío>" | "mas:<parada>"
  const [res, setRes] = useState(null); // parada que la oficina está resolviendo: { id, modo, usd, ars, cajas, dejo, motivo, nota }
  const [sobre, setSobre] = useState(null); // tablero: columna (o parada, "p:<id>") sobre la que se está arrastrando
  const reintento = useRef(false), arrastra = useRef(null);
  const cerrarMenu = useCallback(() => setMenu(null), []);

  const pedir = useCallback(async (cuerpo) => {
    const r = await fetch("/api/reparto/admin", { method: cuerpo ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, ...(cuerpo ? { "Content-Type": "application/json" } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined, cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "No se pudo");
    if (j.repartidores) setD(j);
    return j;
  }, [token]);
  useEffect(() => { pedir().catch((e) => setError(e.message)); }, [pedir]);
  // Si había direcciones sin ubicar, el servidor las busca después de responder: se vuelve a pedir una vez.
  useEffect(() => { if (!d?.falta_ubicar || reintento.current) return; reintento.current = true; setTimeout(() => pedir().catch(() => {}), 6000); }, [d, pedir]);
  const hacer = async (cuerpo, ok) => { setGuardando(true); try { const j = await pedir(cuerpo); if (j.aviso) toast(j.aviso, "warn"); else if (ok) toast(ok); return true; } catch (e) { toast(e.message, "error"); return false; } finally { setGuardando(false); } };

  if (error) return <div style={{ color: ROJO_SUAVE, fontSize: 14, padding: "8px 0" }}>{error}</div>;
  if (!d) return <div style={{ color: TENUE, fontSize: 14, padding: "8px 0" }}>Cargando…</div>;

  const reps = d.repartidores, porId = Object.fromEntries(reps.map((r) => [r.id, r]));
  const tonoDe = Object.fromEntries(reps.map((r, i) => [r.id, TONOS[i % TONOS.length]]));
  const tono = (id) => tonoDe[id] || GRIS;
  const link = (r) => `${window.location.origin.replace("argenmaq.vercel.app", "www.argencargo.com.ar")}/reparto/${r.token}`;
  const enCalle = d.viajes.filter((v) => v.estado === "abierto");
  const terminados = d.viajes.filter((v) => v.estado === "terminado");
  const sinPagar = terminados.filter((v) => !v.pagado_at);
  const rendirDe = (v) => { const t = { USD: 0, ARS: 0 }; for (const p of v.paradas) if (!p.rendido_at) for (const c of p.cobros || []) if (c.metodo === "efectivo") t[c.moneda === "ARS" ? "ARS" : "USD"] += Number(c.monto || 0); return t; };
  const rendirTxt = (t) => [t.USD > 0 ? `USD ${plata(t.USD, t.USD % 1 ? 2 : 0)}` : "", t.ARS > 0 ? `$ ${plata(t.ARS)}` : ""].filter(Boolean).join(" + ");
  // Lo que cada uno tiene pendiente: efectivo sin rendir y viajes sin pagar.
  const saldo = (r) => {
    const suyos = d.viajes.filter((v) => v.repartidor_id === r.id);
    const t = { USD: 0, ARS: 0 };
    for (const v of suyos) { const x = rendirDe(v); t.USD += x.USD; t.ARS += x.ARS; }
    const impagos = suyos.filter((v) => v.estado === "terminado" && !v.pagado_at);
    return { rendir: rendirTxt(t), debe: impagos.reduce((a, v) => a + v.pago_final, 0), impagos: impagos.length, ultimo: suyos.filter((v) => v.estado === "terminado").map((v) => String(v.fecha || "")).sort().pop() || "" };
  };

  // Los días con algo para repartir. Lo atrasado cuenta como de hoy; un viaje abierto de un día que ya pasó, también.
  const hoy = hoyAR(), maniana = diaSiguiente(hoy);
  const diaEnvio = (e) => { const k = e.dia ? String(e.dia).slice(0, 10) : ""; return !k ? "sin" : k < hoy ? hoy : k; };
  const diaViaje = (v) => { const f = String(v.fecha || "").slice(0, 10); return f > hoy ? f : hoy; };
  const cuentaDia = {};
  for (const e of d.sin_cargar) cuentaDia[diaEnvio(e)] = (cuentaDia[diaEnvio(e)] || 0) + 1;
  for (const v of enCalle) cuentaDia[diaViaje(v)] = (cuentaDia[diaViaje(v)] || 0) + v.paradas.filter((p) => p.estado === "cargado").length;
  const dias = [hoy, ...Object.keys(cuentaDia).filter((k) => k !== hoy && k !== "sin").sort(), ...("sin" in cuentaDia ? ["sin"] : [])];
  const dia = dias.includes(diaSel) ? diaSel : hoy in cuentaDia ? hoy : dias.find((k) => k in cuentaDia) || hoy;
  const nombreDia = (k) => (k === "sin" ? "Sin día" : k === hoy ? "Hoy" : k === maniana ? "Mañana" : fecha(k));

  const apretado = celu || dosCol; // filas en dos renglones: el celu, o una de las dos columnas de la compu
  const numero = { fontSize: celu ? 19 : 27, fontWeight: 800, letterSpacing: "-0.02em", color: INK, fontVariantNumeric: "tabular-nums", lineHeight: 1.1, ...(MB ? { ...CIFRA, fontSize: celu ? 23 : 32 } : null) };
  // Un número del repartidor con su rótulo: en la compu una celda (número arriba, rótulo abajo); en el celu, una fila.
  const dato = (titulo, contenido, extra, primero) => celu
    ? <div style={{ borderTop: LINEA, paddingBottom: extra ? 12 : 0 }}><div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 46 }}><span style={{ fontSize: 12.5, fontWeight: 600, color: TENUE, flexShrink: 0 }}>{titulo}</span><span style={{ textAlign: "right", whiteSpace: "nowrap" }}>{contenido}</span></div>{extra}</div>
    : <div style={{ flex: "1 1 0", minWidth: 0, padding: primero ? "16px 24px 17px 0" : "16px 24px 17px", borderLeft: primero ? "none" : LINEA }}><div style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 36 }}>{contenido}{extra ? <span style={{ marginLeft: "auto", flexShrink: 0 }}>{extra}</span> : null}</div><div style={{ marginTop: 5, fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: TENUE, ...ROTULITO }}>{titulo}</div></div>;
  // Una tira de números grandes con su rótulo abajo, separados por una línea fina.
  const cifras = (lista) => (
    <div style={{ display: "flex", flexWrap: celu ? "wrap" : "nowrap", borderBottom: LINEA }}>
      {lista.map((c, i) => (
        <div key={c.t} style={{ flex: celu ? "1 1 45%" : "1 1 0", minWidth: 0, padding: celu ? "12px 0 13px" : i === 0 ? "18px 24px 18px 0" : "18px 24px", borderLeft: celu || i === 0 ? "none" : LINEA }}>
          <div style={{ ...numero, fontSize: MB ? (celu ? 27 : 38) : celu ? 22 : 30, color: c.color || INK, whiteSpace: "nowrap" }}>{c.n}</div>
          <div style={{ marginTop: 6, fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: TENUE, ...ROTULITO }}>{c.t}</div>
        </div>
      ))}
    </div>
  );

  // ── Una fila: un envío o un retiro, esté o no en un viaje ──
  const dirTxt = (x) => [[x.calle, x.localidad].filter(Boolean).join(", "), x.zona].filter(Boolean).join(" · ");
  const cargaTxt = (x) => (x.base === "retiro" ? (x.bultos ? cuantos(x.bultos, "caja", "cajas") : "") : [x.bultos ? cuantos(x.bultos, "bulto", "bultos") : "", x.kg ? `${plata(x.kg, x.kg % 1 ? 1 : 0)} kg` : ""].filter(Boolean).join(" · "));
  const usdTxt = (n) => `USD ${plata(n, Number(n) % 1 ? 2 : 0)}`;
  const renglon = ({ k, x, marca, cuando, cuandoColor, derecha, acciones, panel, angosto, arrastre, encima }) => {
    const codigo = x.base === "retiro" ? <span style={chip(VIOLETA)}>RETIRO</span> : <span style={mono(x.base)}>{x.codigo}</span>;
    const dir = dirTxt(x), carga = cargaTxt(x);
    const corte = { display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
    return (
      <div key={k} {...(arrastre || {})} style={{ borderTop: encima ? `2px solid ${GOLD_LIGHT}` : `1px solid ${B(0.06)}`, marginTop: encima ? -1 : 0, cursor: arrastre?.draggable ? "grab" : "default" }}>
        {angosto ? (
          <div style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "11px 0" }}>
            <span style={{ width: 28, flexShrink: 0, display: "flex", justifyContent: "center" }}>{marca}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 9px", fontSize: 13, fontVariantNumeric: "tabular-nums" }}><span style={{ fontWeight: 700, color: cuandoColor || INK }}>{cuando}</span>{codigo}</div>
              <div style={{ ...corte, marginTop: 3, fontSize: 14, fontWeight: 700, color: INK }}>{x.cliente}</div>
              <div style={{ marginTop: 2, fontSize: 12.5, lineHeight: 1.45, color: TENUE, fontVariantNumeric: "tabular-nums" }}>{[dir, carga].filter(Boolean).join(" · ")}</div>
              {derecha ? <div style={{ marginTop: 4, fontSize: 13, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{derecha}</div> : null}
            </div>
            {acciones ? <span style={{ display: "flex", gap: 6, flexShrink: 0, alignItems: "center" }}>{acciones}</span> : null}
          </div>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 14, minHeight: 58, padding: "6px 0" }}>
            <span style={{ width: 30, flexShrink: 0, display: "flex", justifyContent: "center" }}>{marca}</span>
            <span style={{ width: 112, flexShrink: 0, fontSize: 13.5, fontWeight: 700, color: cuandoColor || INK, fontVariantNumeric: "tabular-nums", lineHeight: 1.3 }}>{cuando}</span>
            <span style={{ width: 84, flexShrink: 0 }}>{codigo}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ ...corte, fontSize: 14.5, fontWeight: 700, color: INK }}>{x.cliente}</span>
              <span style={{ ...corte, marginTop: 2, fontSize: 12.5, color: TENUE }}>{dir}</span>
            </span>
            <span style={{ width: 132, flexShrink: 0, textAlign: "right", fontSize: 12.5, color: TENUE, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{carga}</span>
            <span style={{ width: 172, flexShrink: 0, textAlign: "right", fontSize: 13.5, fontWeight: 700, fontVariantNumeric: "tabular-nums", lineHeight: 1.35 }}>{derecha}</span>
            <span style={{ width: 204, flexShrink: 0, display: "flex", gap: 6, justifyContent: "flex-end", alignItems: "center" }}>{acciones}</span>
          </div>
        )}
        {panel}
      </div>
    );
  };
  const chico = (lleno) => ({ ...btn(lleno), height: celu ? 38 : 32, padding: MB ? "0 14px" : "0 12px", display: "inline-flex", alignItems: "center", gap: 6 });
  const cuadrado = { width: celu ? 38 : 30, height: celu ? 38 : 32, padding: 0, flexShrink: 0, borderRadius: 9, border: `1px solid ${B(0.12)}`, background: B(0.03), color: INK, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontFamily: "inherit", ...(MB ? { width: celu ? 38 : 32, borderRadius: 999, border: "1px solid var(--line-strong)", background: "var(--btn-2)" } : null) };
  const pastilla = (on) => ({ height: 34, padding: "0 13px", borderRadius: 17, border: `1px solid ${on ? D(0.6) : B(0.12)}`, background: on ? D(0.14) : "transparent", color: on ? INK : B(0.7), fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" });
  const opcion = (k, contenido, alTocar, color = INK) => <button key={k} type="button" role="menuitem" disabled={guardando} onClick={() => { setMenu(null); alTocar(); }} style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", minHeight: celu ? 42 : 36, padding: "0 10px", border: "none", borderRadius: 8, background: "none", color, fontSize: 13.5, fontWeight: 600, textAlign: "left", cursor: "pointer", fontFamily: "inherit" }}>{contenido}</button>;
  const tituloMenu = (t) => <div style={{ padding: "8px 10px 4px", fontSize: 10.5, fontWeight: 800, letterSpacing: "0.09em", textTransform: "uppercase", color: APAGADO, ...ROTULITO }}>{t}</div>;
  const raya = <div aria-hidden="true" style={{ height: 1, margin: "5px 4px", background: B(0.08) }} />;
  // En la compu las filas se arrastran: de una columna a otra, o dentro del viaje para cambiar el orden.
  const arrastrable = (dato) => (!celu ? { draggable: true, onDragStart: (ev) => { arrastra.current = dato; try { ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", "reparto"); } catch {} }, onDragEnd: () => { arrastra.current = null; setSobre(null); } } : null);

  // Parada de un retiro: cuántas cajas trajo y qué pasó con la plata que llevaba para dejar.
  const retiroTxt = (p) => {
    const plataTxt = p.pagos?.length ? `dejó ${cobroTxt(p.pagos)}` : p.cobros?.length ? `vuelve con ${cobroTxt(p.cobros)}` : "";
    return [p.estado === "no_entregado" ? MOTIVOS[p.motivo] || "no retiró" : p.cajas ? `retiró ${cuantos(p.cajas, "caja", "cajas")}` : "retirado", plataTxt].filter(Boolean).join(" · ");
  };
  // Lo que se cobra (o se cobró) en la puerta.
  const cobroDe = (x, p) => {
    const esRet = x.base === "retiro";
    if (!p || p.estado === "cargado") {
      if (esRet) { const l = llevarTxt(x.llevar); return l ? <span style={{ color: VIOLETA }}>deja {l}</span> : null; }
      return x.pagado || !(Number(x.saldo) > 0) ? <span style={{ color: TENUE, fontWeight: 600 }}>ya paga</span> : <span style={{ color: AMBAR }}>cobra {usdTxt(x.saldo)}</span>;
    }
    if (esRet) return <span style={{ color: p.estado === "no_entregado" ? ROJO_SUAVE : p.pagos?.length || p.cobros?.length ? VIOLETA : TENUE }}>{retiroTxt(p)}</span>;
    if (p.estado === "no_entregado") return <span style={{ color: ROJO_SUAVE }}>{MOTIVOS[p.motivo] || "no entregado"}</span>;
    return <>
      <span style={{ color: p.cobros?.length ? AMBAR : TENUE, fontWeight: p.cobros?.length ? 700 : 600 }}>{p.cobros?.length ? `cobró ${cobroTxt(p.cobros)}${p.anotado?.ok && !p.anotado.a_mano ? " ✓" : ""}` : x.pagado ? "ya paga" : "sin cobrar"}</span>
      {p.anotado?.ok && p.anotado.exceso > 0 ? <span style={{ color: p.anotado.a_favor ? APAGADO : ROJO_SUAVE, fontWeight: 500 }}> · {usdTxt(p.anotado.exceso)} {p.anotado.a_favor ? "a favor" : "de más, sin acreditar"}</span> : null}
    </>;
  };

  // ── Repartidores ──
  const elegido = sel && sel !== "pagos" ? porId[sel] || null : null;
  const activos = reps.filter((r) => r.activo && !r.prueba);
  const info = (r) => { const s = saldo(r), v = enCalle.find((x) => x.repartidor_id === r.id); return { s, v, hechas: v ? v.paradas.filter((p) => p.estado !== "cargado").length : 0 }; };
  const estadoTxt = ({ s, v, hechas }) => (v ? (hechas ? `En la calle · ${hechas} de ${v.paradas.length}` : `Viaje armado · ${cuantos(v.paradas.length, "parada", "paradas")}`) : s.ultimo ? `Último viaje · ${fecha(s.ultimo)}` : "Todavía sin viajes");
  const waLink = (r) => `https://wa.me/${String(r.telefono).replace(/\D/g, "")}?text=${encodeURIComponent(`Hola ${r.nombre}! Este es tu link del reparto: ${link(r)}`)}`;
  const formDe = (r) => <FormRepartidor key={r.id} inicial={r} guardando={guardando} onCancelar={() => setForm(null)} onGuardar={async (f) => { if (await hacer({ accion: "repartidor", id: r.id, ...f }, "Guardado")) setForm(null); }}
    onLinkNuevo={async () => { if (await confirmDialog(`¿Anular el link de ${r.nombre} y darle otro? El que tiene ahora deja de funcionar.`, { title: "Link nuevo", confirmText: "Darle otro" })) hacer({ accion: "link", id: r.id }, "Link nuevo: copiáselo de nuevo"); }}
    onBorrar={async () => { if (await confirmDialog(`¿Borrar a ${r.nombre}? Su link deja de funcionar.`, { title: "Borrar repartidor", confirmText: "Borrar" })) { if (await hacer({ accion: "borrar_repartidor", id: r.id }, "Repartidor borrado")) setForm(null); } }} />;
  const links = (r) => { const alto = celu ? 40 : 32; return (<>
    <button style={{ ...enlace(), minHeight: alto }} onClick={() => { navigator.clipboard?.writeText(link(r)); toast("Link copiado"); }}>Copiar link</button>
    {r.telefono && <a style={{ ...enlace(), minHeight: alto }} href={waLink(r)} target="_blank" rel="noreferrer">{celu ? "Link por WhatsApp" : "Mandarle el link por WhatsApp"}</a>}
    <button style={{ ...enlace(), minHeight: alto }} onClick={() => setForm(r.id)}>Editar</button>
  </>); };
  const chips = (r) => <>{r.prueba && <span style={chip(AMBAR)}>PRUEBA</span>}{!r.activo && <span style={chip(GRIS)}>INACTIVO</span>}</>;
  const borrarViaje = (v) => <button style={{ ...enlace(TENUE), minHeight: 24 }} onClick={async () => { if (await confirmDialog("¿Borrar este viaje? Los envíos vuelven a quedar sin viaje.", { title: "Borrar viaje", confirmText: "Borrar" })) hacer({ accion: "borrar_viaje", viaje_id: v.id }, "Viaje borrado"); }}>Borrar viaje</button>;
  const cuentaChica = { marginLeft: 12, color: TENUE, letterSpacing: 0, textTransform: "none", fontSize: 12.5, fontWeight: 600, fontVariantNumeric: "tabular-nums", ...LETRA };
  const globito = (n, color = GOLD_LIGHT, enMarcada) => <span style={{ minWidth: 20, height: 20, padding: "0 6px", boxSizing: "border-box", borderRadius: 10, display: "inline-flex", alignItems: "center", justifyContent: "center", background: al(color, "26"), color, fontSize: 11.5, fontWeight: 800, fontVariantNumeric: "tabular-nums", ...(MB ? { ...LETRA, letterSpacing: 0, fontWeight: 700, ...(enMarcada ? { background: "var(--tab-n)", color: "var(--tab-n-ink)" } : null) } : null) }}>{n}</span>;

  const marcada = sel === "pagos" ? "pagos" : elegido ? sel : null;
  const solapa = (id, contenido, apagada) => { const on = marcada === id; return <button key={id || "reparto"} type="button" aria-pressed={on} onClick={() => { setSel(id); setForm(null); setMenu(null); setRes(null); }} style={MB ? { display: "inline-flex", alignItems: "center", gap: 9, flexShrink: 0, height: 40, padding: id && id !== "pagos" ? "0 16px 0 6px" : "0 20px", borderRadius: 999, border: "none", background: on ? (id && id !== "pagos" ? "var(--seg-on)" : "var(--tab-on)") : celu ? B(0.06) : "transparent", color: on ? (id && id !== "pagos" ? "var(--ink)" : "var(--tab-on-ink)") : "var(--txt-2)", boxShadow: on ? (id && id !== "pagos" ? "0 1px 3px rgba(var(--sh-rgb),0.28)" : "0 6px 16px -10px rgba(var(--sh-rgb),0.9)") : "none", ...MARCA, fontSize: 14, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", opacity: apagada ? 0.6 : 1 } : { display: "inline-flex", alignItems: "center", gap: 9, flexShrink: 0, height: 42, padding: id && id !== "pagos" ? "0 16px 0 7px" : "0 18px", borderRadius: 21, border: `1px solid ${on ? D(0.55) : B(0.1)}`, background: on ? D(0.12) : "transparent", color: on ? INK : B(0.75), fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap", opacity: apagada ? 0.6 : 1 }}>{contenido}</button>; };
  // En MyBox las solapas van agrupadas en una pastilla, como las del resto de su panel.
  const grupo = (hijos) => (MB && !celu ? <span style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 2, padding: 4, borderRadius: 24, background: B(0.06) }}>{hijos}</span> : hijos);
  const solapas = (
    <div style={{ display: "flex", flexDirection: celu ? "column-reverse" : "row", alignItems: celu ? "stretch" : "center", gap: celu ? 6 : 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: celu ? 8 : 10, flex: 1, minWidth: 0, flexWrap: celu ? "nowrap" : "wrap", overflowX: celu ? "auto" : "visible", margin: celu ? "0 -18px" : 0, padding: celu ? "2px 18px" : 0, scrollbarWidth: "none" }}>
        {grupo(<>{solapa(null, "Reparto")}{solapa("pagos", <>Pagos{sinPagar.length ? globito(sinPagar.length, undefined, marcada === "pagos") : null}</>)}</>)}
        {reps.length > 0 && !(MB && !celu) && <span aria-hidden="true" style={{ width: 1, height: 22, flexShrink: 0, margin: "0 4px", background: B(0.12) }} />}
        {reps.length > 0 && grupo(reps.map((r) => { const { s, v } = info(r); return solapa(r.id, <>
          <Cara nombre={r.nombre} tono={tonoDe[r.id]} lado={28} />{r.nombre}
          {v ? <span aria-label="En la calle" style={{ width: 8, height: 8, borderRadius: 4, background: VERDE }} /> : null}
          {s.debe > 0 ? <span style={{ fontSize: 12.5, color: GOLD_LIGHT, fontVariantNumeric: "tabular-nums" }}>$ {plata(s.debe)}</span> : null}
          {s.rendir ? <span style={{ fontSize: 12.5, color: AMBAR, fontVariantNumeric: "tabular-nums" }}>{s.rendir}</span> : null}
        </>, !r.activo); }))}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: celu ? 18 : 22, minHeight: celu ? 36 : 32, flexShrink: 0 }}>
        {!d.mybox && <span style={chip(ROJO)}>MyBox sin conectar</span>}
        {celu && form !== "retiro" && <button style={enlace()} onClick={() => { setSel(null); setForm("retiro"); }}>+ Retiro</button>}
        {form !== "nuevo" && <button style={enlace()} onClick={() => { setSel(null); setForm("nuevo"); }}>+ Repartidor</button>}
        <button style={enlace(TENUE)} onClick={() => pedir().catch((e) => toast(e.message, "error"))}>Actualizar</button>
      </div>
    </div>
  );

  // ── Resolver una parada desde la oficina: el repartidor entregó (o no pudo) y no lo marcó en la app ──
  const abrirRes = (p, m) => { setMenu(null); setRes({ id: p.id, modo: m, usd: "", ars: "", cajas: p.datos?.bultos ? String(p.datos.bultos) : "", dejo: null, motivo: "no_estaba", nota: "" }); };
  const panelRes = (p, r, angosto) => {
    const esRet = p.base === "retiro", debe = !esRet && !p.datos?.pagado ? Number(p.datos?.saldo || 0) : 0, lleva = esRet ? llevarTxt(p.datos?.llevar) : "";
    const set = (k, limpiar) => (e) => { const val = e.target.value; setRes((s) => ({ ...s, [k]: limpiar ? limpiar(val) : val })); };
    const monto = (t) => t.replace(/[^\d.,]/g, "");
    const cobros = [{ monto: aNumero(res.usd), moneda: "USD" }, { monto: aNumero(res.ars), moneda: "ARS" }].filter((c) => c.monto > 0);
    const caja = { margin: `0 0 12px ${angosto ? 0 : 44}px`, padding: "14px 16px", borderRadius: 12, ...CAJA };
    const nota = <label style={{ flex: "1 1 200px", minWidth: 0 }}><span style={rot}>Nota</span><input style={inp} value={res.nota} onChange={set("nota")} /></label>;
    const cancelar = <button type="button" style={{ ...btn(false), height: 42 }} onClick={() => setRes(null)}>Cancelar</button>;
    if (res.modo === "no") return (
      <div data-enter-scope style={caja}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>{Object.entries(MOTIVOS).map(([k, t]) => <button key={k} type="button" aria-pressed={res.motivo === k} onClick={() => setRes((s) => ({ ...s, motivo: k }))} style={pastilla(res.motivo === k)}>{t}</button>)}</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "12px 14px", alignItems: "flex-end" }}>
          {nota}
          <button type="button" style={{ ...btn(true), height: 42 }} disabled={guardando} onClick={async () => { if (await hacer({ accion: "no_entregado", parada_id: p.id, motivo: res.motivo, nota: res.nota }, esRet ? "Quedó sin retirar: vuelve a Sin viaje" : "Quedó sin entregar: vuelve a Sin viaje")) setRes(null); }}>{esRet ? "No se retiró" : "No se entregó"}</button>
          {cancelar}
        </div>
      </div>
    );
    return (
      <div data-enter-scope style={{ ...caja, display: "flex", flexWrap: "wrap", gap: "12px 14px", alignItems: "flex-end" }}>
        {esRet ? <>
          <label style={{ width: 96 }}><span style={rot}>Cajas</span><input style={inp} inputMode="numeric" value={res.cajas} onChange={set("cajas", (t) => t.replace(/\D/g, "").slice(0, 4))} autoFocus /></label>
          {lleva ? <div><span style={rot}>Llevaba {lleva}</span><div style={{ display: "flex", gap: 8, height: 42, alignItems: "center" }}><button type="button" aria-pressed={res.dejo === true} onClick={() => setRes((s) => ({ ...s, dejo: true }))} style={pastilla(res.dejo === true)}>Los dejó</button><button type="button" aria-pressed={res.dejo === false} onClick={() => setRes((s) => ({ ...s, dejo: false }))} style={pastilla(res.dejo === false)}>No los dejó</button></div></div> : null}
        </> : debe > 0 ? <>
          <label style={{ width: 140 }}><span style={rot}>Cobró en dólares</span><input style={inp} inputMode="decimal" value={res.usd} onChange={set("usd", monto)} autoFocus /></label>
          <label style={{ width: 140 }}><span style={rot}>Cobró en pesos</span><input style={inp} inputMode="decimal" value={res.ars} onChange={set("ars", monto)} /></label>
          {!cobros.length && <button type="button" style={{ ...pastilla(false), height: 42, borderRadius: 10 }} onClick={() => setRes((s) => ({ ...s, usd: plata(debe, debe % 1 ? 2 : 0) }))}>Cobró los {usdTxt(debe)}</button>}
        </> : null}
        {nota}
        <button type="button" style={{ ...btn(true), height: 42 }} disabled={guardando || (esRet && !!lleva && res.dejo == null)} onClick={async () => { if (await hacer({ accion: "entregar", parada_id: p.id, cobros, nota: res.nota, cajas: res.cajas, dejo: res.dejo }, esRet ? "Retiro hecho" : `Entregado${r ? ` por ${r.nombre}` : ""}`)) setRes(null); }}>{esRet ? "Marcar retirado" : cobros.length ? `Entregado · cobró ${cobroTxt(cobros)}` : debe > 0 ? "Entregado · sin cobrar" : "Marcar entregado"}</button>
        {cancelar}
      </div>
    );
  };

  // Una parada de un viaje. Mientras falta: subir, bajar, marcarla, pasarla a otro o sacarla.
  const filaParada = (p, v, angosto, n) => {
    const x = { ...(p.datos || {}), base: p.base, codigo: p.operation_code }, r = porId[v.repartidor_id], t = tono(v.repartidor_id), esRet = p.base === "retiro";
    const falta = p.estado === "cargado" && v.estado === "abierto";
    const faltan = v.paradas.filter((q) => q.estado === "cargado"), i = faltan.findIndex((q) => q.id === p.id), id = `mas:${p.id}`;
    const otros = activos.filter((o) => o.id !== v.repartidor_id);
    const mover = (hacia) => hacer({ accion: "mover", parada_id: p.id, hacia });
    const bola = (fondo, color, txt) => <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: 12, display: "inline-flex", alignItems: "center", justifyContent: "center", background: fondo, color, fontSize: 12, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{txt}</span>;
    const sinAnotar = !esRet && p.cobros?.length > 0 && p.anotado && !p.anotado.ok;
    const acciones = falta ? <>
      {!angosto && <button type="button" aria-label="Subir en la ruta" disabled={guardando || i <= 0} onClick={() => mover("arriba")} style={{ ...cuadrado, opacity: i <= 0 ? 0.3 : 1 }}><Punta arriba /></button>}
      {!angosto && <button type="button" aria-label="Bajar en la ruta" disabled={guardando || i >= faltan.length - 1} onClick={() => mover("abajo")} style={{ ...cuadrado, opacity: i >= faltan.length - 1 ? 0.3 : 1 }}><Punta /></button>}
      {!angosto && <button type="button" disabled={guardando} onClick={() => abrirRes(p, "entregar")} style={chico(true)}>{esRet ? "Retirado" : "Entregado"}</button>}
      <span data-rpa-menu style={{ position: "relative", display: "inline-flex" }}>
        <button type="button" aria-label={`Más acciones: ${x.codigo || x.cliente || "parada"}`} aria-haspopup="menu" aria-expanded={menu === id} disabled={guardando} onClick={() => setMenu(menu === id ? null : id)} style={{ ...cuadrado, fontSize: 18, fontWeight: 800, letterSpacing: "0.05em", lineHeight: 1 }}>⋯</button>
        <Menu abierto={menu === id} onCerrar={cerrarMenu}>
          {angosto && opcion("ok", esRet ? "Marcar retirado" : "Marcar entregado", () => abrirRes(p, "entregar"), GOLD_LIGHT)}
          {opcion("no", esRet ? "No se pudo retirar" : "No se pudo entregar", () => abrirRes(p, "no"))}
          {angosto && i > 0 && opcion("su", "Subir en la ruta", () => mover("arriba"))}
          {angosto && i < faltan.length - 1 && opcion("ba", "Bajar en la ruta", () => mover("abajo"))}
          {otros.length > 0 && !r?.prueba && <>{raya}{tituloMenu("Pasar a")}{otros.map((o) => opcion(o.id, <><Cara nombre={o.nombre} tono={tonoDe[o.id]} lado={22} />{o.nombre}</>, () => hacer({ accion: "pasar", parada_id: p.id, repartidor_id: o.id }, `Pasó al viaje de ${o.nombre}`)))}</>}
          {raya}
          {opcion("sa", "Sacar del viaje", () => hacer({ accion: "sacar", parada_id: p.id }, "Volvió a Sin viaje"), ROJO_SUAVE)}
        </Menu>
      </span>
    </> : p.foto_path ? <button type="button" onClick={async () => { try { const j = await pedir({ accion: "foto", parada_id: p.id }); window.open(j.url, "_blank", "noopener"); } catch (e) { toast(e.message, "error"); } }} style={{ ...enlace(), fontSize: 12.5, minHeight: 24 }}>Foto</button> : null;
    return renglon({
      k: p.id, x, angosto, acciones,
      marca: falta ? bola(al(t, "2b"), t, n) : p.estado === "entregado" ? bola(VERDE_F, VERDE, "✓") : p.estado === "no_entregado" ? bola(ROJO_F, ROJO, "✕") : bola(B(0.08), APAGADO, n),
      cuando: p.estado === "cargado" ? x.franja || "sin horario" : p.resuelto_at ? hora(p.resuelto_at) : "—",
      cuandoColor: p.estado === "cargado" ? (x.franja ? INK : APAGADO) : TENUE,
      derecha: cobroDe(x, p),
      arrastre: falta && !celu ? {
        ...(r?.prueba ? {} : arrastrable({ p, de: v.repartidor_id, viaje: v.id })),
        onDragOver: (ev) => { const a = arrastra.current; if (a?.p && a.viaje === v.id && a.p.id !== p.id) { ev.preventDefault(); ev.stopPropagation(); if (sobre !== `p:${p.id}`) setSobre(`p:${p.id}`); } },
        onDrop: (ev) => { const a = arrastra.current; if (a?.p && a.viaje === v.id && a.p.id !== p.id) { ev.preventDefault(); ev.stopPropagation(); arrastra.current = null; setSobre(null); if (!guardando) hacer({ accion: "mover", parada_id: a.p.id, antes_de: p.id }, "Ruta reordenada"); } },
      } : null,
      encima: sobre === `p:${p.id}`,
      panel: res?.id === p.id && falta ? panelRes(p, r, angosto) : sinAnotar ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", alignItems: "center", margin: `-2px 0 10px ${angosto ? 38 : 44}px` }}>
          <span style={chip(ROJO)} title={p.anotado.motivo}>SIN ANOTAR</span>
          <button disabled={guardando} onClick={() => hacer({ accion: "anotar", parada_id: p.id }, "Cobro anotado en la operación")} style={{ ...enlace(), fontSize: 12.5, minHeight: 24 }}>Reintentar</button>
          <button disabled={guardando} onClick={() => hacer({ accion: "anotar", parada_id: p.id, a_mano: true }, "Listo")} style={{ ...enlace(), fontSize: 12.5, minHeight: 24 }}>Ya lo cargué</button>
        </div>
      ) : null,
    });
  };

  // "2 de 5 · 34 km · para el mié 16/12": cómo va un viaje abierto, lo que mide su ruta y, si no es de hoy, para cuándo.
  const avanceTxt = (v, hechas) => [`${hechas} de ${v.paradas.length}`, v.km_ruta ? `${plata(v.km_ruta, v.km_ruta % 1 ? 1 : 0)} km` : "", v.fecha && String(v.fecha).slice(0, 10) > hoy ? `para el ${fecha(v.fecha)}` : ""].filter(Boolean).join(" · ");
  // Un viaje abierto: de quién es, cómo va y sus paradas en el orden de la ruta.
  const bloqueViaje = (v, angosto, sinNombre) => {
    const r = porId[v.repartidor_id], hechas = v.paradas.filter((p) => p.estado !== "cargado").length, listo = hechas === v.paradas.length;
    return (
      <div key={v.id}>
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "2px 12px", minHeight: 44 }}>
          {!sinNombre && <button type="button" onClick={() => { if (r) { setSel(r.id); setForm(null); } }} style={{ ...enlace(INK), gap: 10, fontSize: 16, fontWeight: 800, letterSpacing: "-0.01em", ...LETRA }}><Cara nombre={r?.nombre} tono={tono(v.repartidor_id)} lado={28} />{r?.nombre || "—"}</button>}
          <span style={{ fontSize: 13, fontWeight: 600, color: hechas ? VERDE : TENUE, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{avanceTxt(v, hechas)}</span>
          <span style={{ marginLeft: "auto", display: "flex", gap: 18, alignItems: "center" }}>
            {listo && <button type="button" style={{ ...btn(true), height: 32, padding: "0 13px" }} disabled={guardando} onClick={() => hacer({ accion: "terminar", viaje_id: v.id }, "Viaje cerrado: quedó en Pagos")}>Cerrar viaje</button>}
            {(r?.prueba || hechas === 0) && borrarViaje(v)}
          </span>
        </div>
        <div aria-hidden="true" style={{ height: 3, borderRadius: 2, background: B(0.08), overflow: "hidden", margin: "2px 0 4px" }}><div style={{ width: `${v.paradas.length ? (hechas / v.paradas.length) * 100 : 0}%`, height: "100%", background: tono(v.repartidor_id), transition: "width 200ms" }} /></div>
        {v.paradas.map((p, i) => filaParada(p, v, angosto, i + 1))}
      </div>
    );
  };

  // La pantalla de un repartidor.
  const pantallaDe = (r) => {
    if (form === r.id) return <div style={{ marginTop: celu ? 18 : 26 }}>{formDe(r)}</div>;
    const i = info(r), { s, v } = i;
    const entrego = s.rendir ? <button style={{ ...btn(true), height: celu ? 42 : 32, padding: "0 12px", width: celu ? "100%" : "auto", fontSize: celu ? 13.5 : 12.5 }} disabled={guardando} onClick={async () => { if (await confirmDialog(`¿${r.nombre} te entregó ${s.rendir}?`, { title: "Rendición", confirmText: "Me lo entregó" })) hacer({ accion: "rendido", repartidor_id: r.id }, "Rendición anotada"); }}>Me lo entregó</button> : null;
    const suRuta = (
      <>
        <div style={{ display: "flex", alignItems: "center", minHeight: 32 }}><h3 style={rotulo}>Viaje armado</h3></div>
        {v ? bloqueViaje(v, apretado, true) : <div style={{ color: TENUE, fontSize: 13.5, padding: "12px 0 14px" }}>No tiene viaje armado.</div>}
      </>
    );
    return (
      <div style={{ marginTop: celu ? 22 : 30, opacity: r.activo ? 1 : 0.75 }}>
        <div style={{ display: "flex", alignItems: "center", gap: celu ? 14 : 18 }}>
          <Cara nombre={r.nombre} tono={tonoDe[r.id]} lado={celu ? 48 : 60} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}><h2 style={{ margin: 0, fontSize: celu ? 24 : 30, fontWeight: 800, letterSpacing: "-0.025em", color: INK, lineHeight: 1.1 }}>{r.nombre}</h2>{chips(r)}</div>
            <div style={{ marginTop: 5, fontSize: celu ? 12.5 : 13.5, fontWeight: 600, color: v ? VERDE : TENUE, fontVariantNumeric: "tabular-nums" }}>{estadoTxt(i)}</div>
          </div>
          {!celu && <div style={{ display: "flex", gap: 26 }}>{links(r)}</div>}
        </div>
        <div style={{ display: "flex", flexDirection: celu ? "column" : "row", borderTop: celu ? "none" : LINEA, borderBottom: LINEA, marginTop: celu ? 16 : 22 }}>
          {dato(`Por km${r.cuenta_vuelta ? "" : " · sin la vuelta"}`, <Tarifa valor={r.tarifa_km_ars} estilo={numero} onGuardar={(t) => hacer({ accion: "tarifa", id: r.id, tarifa_km_ars: t }, "Valor por km guardado")} />, null, true)}
          {dato(`Se le debe${s.impagos ? ` · ${cuantos(s.impagos, "viaje", "viajes")}` : ""}`, <span style={{ ...numero, color: s.debe > 0 ? GOLD_LIGHT : APAGADO }}>$ {plata(s.debe)}</span>)}
          {dato("Tiene para rendir", <span style={{ ...numero, ...(s.rendir.length > 12 ? { fontSize: celu ? 16 : 21 } : {}), color: s.rendir ? AMBAR : APAGADO }}>{s.rendir || "—"}</span>, entrego)}
        </div>
        {celu && <div style={{ display: "flex", gap: "0 22px", flexWrap: "wrap", borderBottom: LINEA, padding: "2px 0" }}>{links(r)}</div>}
        {dosCol ? (
          <div style={{ display: "flex", alignItems: "flex-start", marginTop: 30 }}>
            <div style={{ flex: "1 1 0", minWidth: 0, paddingRight: 36 }}>{suRuta}</div>
            <div style={{ flex: "1.12 1 0", minWidth: 0, paddingLeft: 36, borderLeft: LINEA }}>{losViajes(r.id)}</div>
          </div>
        ) : (
          <>
            <div style={{ marginTop: celu ? 22 : 30 }}>{suRuta}</div>
            <div style={{ borderTop: LINEA, marginTop: 10, paddingTop: celu ? 20 : 26 }}>{losViajes(r.id)}</div>
          </>
        )}
      </div>
    );
  };

  const filtro = (activo, texto, onClick) => <button type="button" onClick={onClick} aria-pressed={activo} style={{ ...enlace(activo ? INK : TENUE), minHeight: 28, fontSize: 12.5, borderBottom: `2px solid ${activo ? GOLD : "transparent"}`, borderRadius: 0 }}>{texto}</button>;

  // ── El reparto del día: lo que no tiene viaje y los viajes abiertos ──
  const sinViaje = d.sin_cargar.filter((e) => diaEnvio(e) === dia).sort((a, b) => String(a.dia || "").localeCompare(String(b.dia || "")) || inicioFranja(a.franja) - inicioFranja(b.franja));
  const viajesDia = enCalle.filter((v) => diaViaje(v) === dia);
  const cargadasDia = viajesDia.flatMap((v) => v.paradas.filter((p) => p.estado === "cargado"));
  const hechasDia = [...viajesDia, ...terminados.filter((v) => String(v.fecha || "").slice(0, 10) === dia)].flatMap((v) => v.paradas.filter((p) => p.estado === "entregado")).length;
  const cobrarDia = [...sinViaje.filter((e) => e.base !== "retiro" && !e.pagado).map((e) => e.saldo), ...cargadasDia.filter((p) => p.base !== "retiro" && !p.datos?.pagado).map((p) => p.datos?.saldo)].reduce((a, n) => a + Number(n || 0), 0);
  const elegidos = d.sin_cargar.filter((e) => eleg.has(kk(e)));
  const tildar = (e) => setEleg((s0) => { const n = new Set(s0); if (n.has(kk(e))) n.delete(kk(e)); else n.add(kk(e)); return n; });
  const tildarVarios = (lista) => setEleg((s0) => { const n = new Set(s0), todos = lista.every((e) => n.has(kk(e))); for (const e of lista) { if (todos) n.delete(kk(e)); else n.add(kk(e)); } return n; });
  const asignar = async (lista, r) => {
    const yaTiene = enCalle.some((v) => v.repartidor_id === r.id);
    if (await hacer({ accion: "asignar", items: lista.map((e) => ({ base: e.base, id: e.id })), repartidor_id: r.id }, yaTiene ? `${cuenta(lista)} al viaje de ${r.nombre}` : `Viaje armado para ${r.nombre} · ${cuenta(lista)}`)) setEleg(new Set());
  };
  const soltar = (col) => {
    const a = arrastra.current;
    arrastra.current = null;
    setSobre(null);
    if (!a || guardando) return;
    if (a.e && col !== "sin" && porId[col]) asignar([a.e], porId[col]);
    else if (a.p && col === "sin") hacer({ accion: "sacar", parada_id: a.p.id }, "Volvió a Sin viaje");
    else if (a.p && col !== "sin" && col !== a.de) hacer({ accion: "pasar", parada_id: a.p.id, repartidor_id: col }, `Pasó al viaje de ${porId[col]?.nombre || ""}`);
    else if (a.p && col === a.de) hacer({ accion: "mover", parada_id: a.p.id, al_final: true }, "Ruta reordenada");
  };
  const casilla = (on, alTocar, etiqueta) => (
    <button type="button" role="checkbox" aria-checked={on} aria-label={etiqueta} onClick={(ev) => { ev.stopPropagation(); alTocar(); }} style={{ width: 28, height: 28, flexShrink: 0, padding: 0, border: "none", background: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
      <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: 6, boxSizing: "border-box", border: `1.5px solid ${on ? LLENO : B(0.3)}`, background: on ? LLENO : "transparent", color: SOBRE, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 900, lineHeight: 1 }}>{on ? "✓" : ""}</span>
    </button>
  );
  // Un envío o un retiro que todavía no está en ningún viaje: se tilda (para dar varios juntos) o se da de a uno.
  const filaPend = (e, angosto) => {
    const esRet = e.base === "retiro", id = `dar:${kk(e)}`;
    if (esRet && form === `retiro:${e.id}` && e.retiro) return (
      <div key={kk(e)} style={{ paddingTop: 12 }}>
        <FormRetiro Fecha={Fecha} inicial={e.retiro} guardando={guardando} onCancelar={() => setForm(null)} onGuardar={async (f) => { if (await hacer({ accion: "retiro", id: e.id, ...f }, "Guardado")) setForm(null); }}
          onBorrar={async () => { if (await confirmDialog(`¿Borrar el retiro en ${e.cliente}?`, { title: "Borrar retiro", confirmText: "Borrar" })) { if (await hacer({ accion: "borrar_retiro", id: e.id }, "Retiro borrado")) setForm(null); } }} />
      </div>
    );
    const viejo = e.dia && String(e.dia).slice(0, 10) < hoy;
    return renglon({
      k: kk(e), x: e, angosto,
      marca: casilla(eleg.has(kk(e)), () => tildar(e), `Elegir ${e.codigo || e.cliente}`),
      cuando: <>{viejo ? <span style={{ display: "block", color: ROJO_SUAVE, fontSize: 12 }}>era del {fecha(e.dia)}</span> : null}{e.franja || "sin horario"}</>,
      cuandoColor: e.franja ? INK : APAGADO,
      derecha: cobroDe(e),
      arrastre: arrastrable({ e }),
      acciones: (
        <span data-rpa-menu style={{ position: "relative", display: "inline-flex" }}>
          <button type="button" aria-haspopup="menu" aria-expanded={menu === id} disabled={guardando} onClick={() => setMenu(menu === id ? null : id)} style={chico(false)}>Dar a<Punta /></button>
          <Menu abierto={menu === id} onCerrar={cerrarMenu}>
            {activos.map((r) => opcion(r.id, <><Cara nombre={r.nombre} tono={tonoDe[r.id]} lado={22} />{r.nombre}{enCalle.some((v) => v.repartidor_id === r.id) ? <span style={{ marginLeft: "auto", fontSize: 11.5, fontWeight: 600, color: APAGADO }}>suma al viaje</span> : null}</>, () => asignar([e], r)))}
            {activos.length === 0 && <div style={{ padding: "8px 10px", fontSize: 12.5, color: TENUE }}>No hay repartidores activos.</div>}
            {esRet && e.retiro ? <>{raya}{opcion("ed", "Editar el retiro", () => setForm(`retiro:${e.id}`))}</> : null}
          </Menu>
        </span>
      ),
    });
  };
  const kmElegidos = kmAprox(elegidos, d.oficina);
  const barra = elegidos.length > 0 && (
    <div style={{ display: "flex", alignItems: "center", gap: celu ? 8 : 10, flexWrap: celu ? "nowrap" : "wrap", overflowX: celu ? "auto" : "visible", scrollbarWidth: "none", margin: "8px 0 10px", padding: "9px 12px", borderRadius: 12, background: D(0.09), border: `1px solid ${D(0.3)}` }}>
      <span style={{ fontSize: 13, fontWeight: 800, color: INK, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{cuenta(elegidos)}{kmElegidos ? <span style={{ color: TENUE, fontWeight: 600 }}> · ≈ {kmElegidos} km</span> : null}</span>
      <span style={{ fontSize: 12.5, fontWeight: 600, color: TENUE, flexShrink: 0, whiteSpace: "nowrap" }}>armar viaje para</span>
      {activos.map((r) => (
        <button key={r.id} type="button" disabled={guardando} onClick={() => asignar(elegidos, r)} style={{ display: "inline-flex", alignItems: "center", gap: 7, flexShrink: 0, height: 34, padding: "0 13px 0 5px", borderRadius: 17, border: `1px solid ${al(tonoDe[r.id], "66")}`, background: al(tonoDe[r.id], "1f"), color: INK, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" }}><Cara nombre={r.nombre} tono={tonoDe[r.id]} lado={24} />{r.nombre}</button>
      ))}
      {activos.length === 0 && <span style={{ fontSize: 12.5, color: TENUE, whiteSpace: "nowrap" }}>No hay repartidores activos.</span>}
      <button type="button" aria-label="Soltar lo elegido" onClick={() => setEleg(new Set())} style={{ ...enlace(TENUE), flexShrink: 0, marginLeft: "auto", padding: "0 4px", fontSize: 15 }}>✕</button>
    </div>
  );
  // El mapa del día: cada parada de un viaje con su número y el color del repartidor; lo que no tiene viaje, en blanco (se puede tildar).
  const puntosMapa = [
    ...viajesDia.flatMap((v) => v.paradas.map((p, i) => ({ p, i })).filter(({ p }) => p.estado === "cargado").map(({ p, i }) => ({ id: `calle:${p.id}`, lat: p.lat, lng: p.lng, color: tono(v.repartidor_id), texto: String(i + 1), titulo: [porId[v.repartidor_id]?.nombre, p.operation_code || "Retiro", p.datos?.cliente, p.datos?.franja].filter(Boolean).join(" · ") }))),
    ...sinViaje.map((e) => ({ id: kk(e), lat: e.lat, lng: e.lng, on: eleg.has(kk(e)), libre: true, color: "#fff", texto: eleg.has(kk(e)) ? "✓" : e.base === "retiro" ? "R" : "", titulo: [e.codigo || "Retiro", e.cliente, e.franja].filter(Boolean).join(" · ") })),
  ].filter((p) => p.lat != null && p.lng != null);
  const mapa = (alto) => puntosMapa.length > 0 && <MapaDia puntos={puntosMapa} oficina={d.oficina} alto={alto} onTocar={(id) => { const e = d.sin_cargar.find((x) => kk(x) === id); if (e) tildar(e); }} />;

  const tiraDias = (
    <div style={{ display: "flex", alignItems: "flex-end", gap: celu ? 20 : 30, borderBottom: LINEA, marginTop: celu ? 18 : 26, overflowX: celu ? "auto" : "visible", scrollbarWidth: "none" }}>
      {dias.map((k) => { const on = k === dia; return (
        <button key={k} type="button" aria-pressed={on} onClick={() => { setDiaSel(k); setEleg(new Set()); setMenu(null); setRes(null); }} style={{ ...enlace(on ? INK : TENUE), gap: 8, flexShrink: 0, minHeight: 40, marginBottom: -1, padding: "0 0 9px", borderRadius: 0, borderBottom: `2px solid ${on ? GOLD : "transparent"}`, fontSize: celu ? 15 : 16, fontWeight: 800, letterSpacing: "-0.01em", ...(MB ? { fontWeight: 700, letterSpacing: "0.08em" } : null) }}>
          {nombreDia(k)}{k === hoy || k === maniana ? <span style={{ fontSize: 12.5, fontWeight: 600, color: on ? TENUE : APAGADO, ...(MB ? { ...LETRA, letterSpacing: 0 } : null) }}>{fecha(k)}</span> : null}{cuentaDia[k] ? globito(cuentaDia[k], on ? GOLD_LIGHT : GRIS_2) : null}
        </button>
      ); })}
      {!celu && <span style={{ marginLeft: "auto", flexShrink: 0, paddingBottom: 7 }}>{form !== "retiro" && <button type="button" style={{ ...btn(true), height: 32, padding: "0 13px" }} onClick={() => setForm("retiro")}>+ Retiro</button>}</span>}
    </div>
  );
  const cifrasDia = cifras([
    { n: sinViaje.length + cargadasDia.length, t: "Faltan" },
    { n: sinViaje.length, t: "Sin viaje", color: sinViaje.length ? AMBAR : APAGADO },
    { n: hechasDia, t: "Entregadas", color: hechasDia ? VERDE : APAGADO },
    { n: cobrarDia > 0 ? usdTxt(cobrarDia) : "—", t: "A cobrar", color: cobrarDia > 0 ? INK : APAGADO },
  ]);
  const tituloSinViaje = (
    <div style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 36 }}>
      {sinViaje.length > 1 && casilla(sinViaje.every((e) => eleg.has(kk(e))), () => tildarVarios(sinViaje), "Elegir todo lo que no tiene viaje")}
      <h3 style={rotulo}>Sin viaje{sinViaje.length > 0 && <span style={cuentaChica}>{cuenta(sinViaje)}</span>}</h3>
    </div>
  );
  const nada = sinViaje.length === 0 && viajesDia.length === 0;
  const listaSinViaje = (angosto) => (nada ? <div style={{ color: TENUE, fontSize: 14, padding: "22px 0" }}>No hay nada para repartir.</div> : (
    <div>
      {tituloSinViaje}
      {barra}
      {sinViaje.length === 0 ? <div style={{ color: TENUE, fontSize: 13.5, padding: "6px 0 10px" }}>Todo está en un viaje.</div> : sinViaje.map((e) => filaPend(e, angosto))}
    </div>
  ));
  // Tablero: una columna por repartidor; las filas se arrastran de una a otra.
  const columna = (id, cabeza, cuerpo, color) => (
    <div key={id} onDragOver={(ev) => { if (arrastra.current) { ev.preventDefault(); if (sobre !== id) setSobre(id); } }} onDrop={(ev) => { ev.preventDefault(); soltar(id); }} style={{ flex: "1 1 240px", minWidth: 0, minHeight: 150, borderTop: `2px solid ${color}`, paddingTop: 8, borderRadius: 2, background: sobre === id ? D(0.07) : "transparent", transition: "background 120ms" }}>
      {cabeza}
      {cuerpo}
    </div>
  );
  const conViaje = viajesDia.map((v) => porId[v.repartidor_id]).filter(Boolean);
  const libres = activos.filter((r) => !conViaje.includes(r));
  const tablero = (
    <>
      {barra}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "stretch", gap: "28px 26px", marginTop: 22 }}>
        {columna("sin", tituloSinViaje, sinViaje.length === 0 ? <div style={{ color: APAGADO, fontSize: 13, padding: "8px 0" }}>Nada sin viaje.</div> : sinViaje.map((e) => filaPend(e, true)), B(0.28))}
        {viajesDia.map((v) => columna(v.repartidor_id, null, bloqueViaje(v, true), tono(v.repartidor_id)))}
        {libres.length > 0 && (
          <div style={{ flex: "0 0 168px", borderTop: `2px solid ${B(0.1)}`, paddingTop: 8 }}>
            <div style={{ display: "flex", alignItems: "center", minHeight: 36 }}><h3 style={{ ...rotulo, color: TENUE }}>Libres</h3></div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {libres.map((r) => (
                <button key={r.id} type="button" onClick={() => { setSel(r.id); setForm(null); }} onDragOver={(ev) => { if (arrastra.current) { ev.preventDefault(); if (sobre !== r.id) setSobre(r.id); } }} onDrop={(ev) => { ev.preventDefault(); soltar(r.id); }}
                  style={{ display: "flex", alignItems: "center", gap: 9, height: 44, padding: "0 12px 0 8px", borderRadius: 12, border: `1px dashed ${sobre === r.id ? tonoDe[r.id] : B(0.16)}`, background: sobre === r.id ? al(tonoDe[r.id], "26") : "transparent", color: INK, fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", textAlign: "left", transition: "background 120ms, border-color 120ms" }}>
                  <Cara nombre={r.nombre} tono={tonoDe[r.id]} lado={26} /><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.nombre}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {mapa(260)}
    </>
  );
  const reparto = (
    <>
      {tiraDias}
      {form === "retiro" && <div style={{ marginTop: 16 }}><FormRetiro Fecha={Fecha} guardando={guardando} onCancelar={() => setForm(null)} onGuardar={async (f) => { if (await hacer({ accion: "retiro", ...f }, "Retiro cargado")) setForm(null); }} /></div>}
      {cifrasDia}
      {!celu ? tablero : (
        <>
          {mapa(210)}
          <div style={{ marginTop: 16 }}>{listaSinViaje(true)}</div>
          {viajesDia.map((v) => <div key={v.id} style={{ marginTop: 28 }}>{bloqueViaje(v, true)}</div>)}
        </>
      )}
    </>
  );

  // ── Pagos: los viajes terminados, lo que se le debe a cada uno y el efectivo que falta rendir ──
  const losViajes = (repId) => {
    const base = repId ? terminados.filter((v) => v.repartidor_id === repId) : terminados, sp = base.filter((v) => !v.pagado_at), viajes = soloSinPagar ? sp : base;
    const angosto = repId ? apretado : !filaAncha;
    return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", minHeight: 32 }}>
        <h3 style={rotulo}>Viajes</h3>
        {base.length > 0 && <div style={{ display: "flex", gap: 20 }}>{filtro(!soloSinPagar, "Todos", () => setSoloSinPagar(false))}{filtro(soloSinPagar, `Sin pagar${sp.length ? ` · ${sp.length}` : ""}`, () => setSoloSinPagar(true))}</div>}
      </div>
      {viajes.length === 0 && <div style={{ color: TENUE, fontSize: 13.5, padding: "12px 0 14px" }}>{base.length === 0 ? "Todavía no hay viajes terminados." : "No hay viajes sin pagar."}</div>}
      <div style={{ marginTop: viajes.length ? 8 : 0 }}>
        {viajes.map((v, i) => {
          const r = porId[v.repartidor_id], rendir = rendirTxt(rendirDe(v)), entregas = v.paradas.filter((p) => p.estado === "entregado" && p.base !== "retiro").length, retirados = v.paradas.filter((p) => p.estado === "entregado" && p.base === "retiro").length, on = abierto === v.id;
          const cobroAlgo = v.paradas.some((p) => (p.cobros || []).some((c) => c.metodo === "efectivo"));
          const trozos = [entregas || !retirados ? cuantos(entregas, "entrega", "entregas") : "", retirados ? cuantos(retirados, "retiro", "retiros") : "", `${plata(v.km_final, 1)} km${v.km_manual != null ? " (corregido)" : ""}${v.pago_manual_ars != null ? "" : ` × $ ${plata(v.tarifa_km_ars)}`}`, v.pago_manual_ars != null ? "monto a mano" : ""].filter(Boolean);
          const accion = v.pagado_at
            ? <button style={{ ...enlace(TENUE), justifyContent: "flex-end" }} disabled={guardando} onClick={async () => { if (await confirmDialog("¿Marcar este viaje como no pagado? Se saca el flete local que se había anotado en las operaciones.", { title: "Deshacer pago", confirmText: "Deshacer" })) hacer({ accion: "pagado", viaje_id: v.id, si: false }, "Marcado sin pagar"); }}>✓ Pagado{v.pago_metodo === "transferencia" ? " · transf." : ""}</button>
            : pagando === v.id
              ? <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                  <button style={btn(true)} disabled={guardando} onClick={async () => { if (await hacer({ accion: "pagado", viaje_id: v.id, si: true, metodo: "efectivo" }, "Viaje pagado y anotado en las operaciones")) setPagando(null); }}>Efectivo</button>
                  <button style={btn(true)} disabled={guardando} onClick={async () => { if (await hacer({ accion: "pagado", viaje_id: v.id, si: true, metodo: "transferencia" }, "Viaje pagado y anotado en las operaciones")) setPagando(null); }}>Transferencia</button>
                  <button style={{ ...enlace(TENUE), padding: "0 6px" }} disabled={guardando} onClick={() => setPagando(null)} aria-label="Cancelar">✕</button>
                </span>
              : <button style={btn(true)} disabled={guardando} onClick={() => setPagando(v.id)}>Pagar</button>;
          return (
            <div key={v.id} style={{ borderTop: i === 0 ? "none" : `1px solid ${B(0.05)}`, padding: "12px 0" }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: celu ? "8px 12px" : "8px 18px" }}>
                <button onClick={() => setAbierto(on ? null : v.id)} aria-expanded={on} style={{ flex: celu ? "1 1 100%" : "1 1 250px", minWidth: 0, display: "flex", alignItems: "baseline", gap: celu ? 10 : 14, textAlign: "left", background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", color: INK }}>
                  <span style={{ width: celu ? "auto" : 98, flexShrink: 0, fontSize: 14.5, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}><span aria-hidden="true" style={{ display: "inline-block", width: 10, marginRight: 8, textAlign: "center", color: APAGADO, transform: on ? "rotate(90deg)" : "none", transition: "transform 150ms" }}>›</span>{fecha(v.fecha)}</span>
                  <span style={{ minWidth: 0, fontSize: 13, color: TENUE, fontVariantNumeric: "tabular-nums", lineHeight: 1.5 }}>
                    {!repId && <><span style={{ whiteSpace: "nowrap" }}><span aria-hidden="true" style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, marginRight: 7, background: tonoDe[v.repartidor_id] || APAGADO }} /><span style={{ color: INK, fontWeight: 700, fontSize: 14 }}>{r?.nombre || "—"}</span>{r?.prueba ? <span style={{ ...chip(AMBAR), marginLeft: 8 }}>PRUEBA</span> : null} ·</span>{" "}</>}
                    {trozos.map((t, n) => <span key={t}><span style={{ whiteSpace: "nowrap" }}>{t}{n < trozos.length - 1 || rendir ? " ·" : ""}</span>{" "}</span>)}
                    {rendir ? <span style={{ whiteSpace: "nowrap", color: AMBAR, fontWeight: 700 }}>rendir {rendir}</span> : null}
                  </span>
                </button>
                <div style={{ flex: celu ? 1 : "0 0 auto", minWidth: celu ? 0 : 104, textAlign: celu ? "left" : "right", paddingLeft: celu ? 14 : 0, fontSize: 17, fontWeight: 800, letterSpacing: "-0.01em", color: v.pagado_at ? TENUE : INK, fontVariantNumeric: "tabular-nums" }}>{v.pagado_at ? <>$ {plata(v.pago_final)}</> : <Tarifa valor={v.pago_final} etiqueta="Monto del viaje" estilo={{ font: "inherit", color: INK, letterSpacing: "inherit" }} onGuardar={(t) => hacer({ accion: "monto", viaje_id: v.id, monto: t }, "Monto del viaje guardado")} />}</div>
                <div style={{ display: "flex", justifyContent: "flex-end", minWidth: celu ? 0 : 124 }}>{accion}</div>
              </div>
              {on && (
                <div style={{ margin: "12px 0 6px", paddingLeft: celu ? 12 : 16, borderLeft: `2px solid ${D(0.22)}` }}>
                  {v.paradas.map((p, n) => filaParada(p, v, angosto, n + 1))}
                  <div data-enter-scope style={{ display: "flex", flexWrap: "wrap", gap: "10px 20px", alignItems: "flex-end", marginTop: 14 }}>
                    <label style={{ width: 130 }}><span style={rot}>Km del viaje</span><input style={{ ...inp, height: 36 }} inputMode="decimal" value={km[v.id] ?? String(v.km_final).replace(".", ",")} onChange={(e) => setKm((p) => ({ ...p, [v.id]: e.target.value.replace(/[^\d.,]/g, "") }))} /></label>
                    <button style={btn(false)} disabled={guardando || km[v.id] == null} onClick={async () => { if (await hacer({ accion: "km", viaje_id: v.id, km: km[v.id] }, "Kilómetros corregidos")) setKm((p) => { const n = { ...p }; delete n[v.id]; return n; }); }}>Guardar km</button>
                    {v.km_manual != null && <button style={{ ...enlace(), minHeight: 36 }} disabled={guardando} onClick={() => hacer({ accion: "km", viaje_id: v.id, km: "" }, `Volvió a ${plata(v.km, 1)} km`)}>Usar los {plata(v.km, 1)} km medidos</button>}
                    {v.pago_manual_ars != null && !v.pagado_at && <button style={{ ...enlace(), minHeight: 36 }} disabled={guardando} onClick={() => hacer({ accion: "monto", viaje_id: v.id, monto: "" }, "Volvió al cálculo por km")}>Calcular por km</button>}
                    {cobroAlgo && (rendir
                      ? <button style={btn(true)} disabled={guardando} onClick={() => hacer({ accion: "rendido", viaje_id: v.id, si: true }, "Efectivo rendido")}>Rindió el efectivo</button>
                      : <button style={{ ...enlace(TENUE), minHeight: 36 }} disabled={guardando} onClick={() => hacer({ accion: "rendido", viaje_id: v.id, si: false }, "Marcado sin rendir")}>✓ Rendido</button>)}
                    {r?.prueba && <button style={{ ...enlace(ROJO), minHeight: 36 }} disabled={guardando} onClick={() => hacer({ accion: "borrar_viaje", viaje_id: v.id }, "Viaje borrado")}>Borrar</button>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
    );
  };
  const rendirTodo = { USD: 0, ARS: 0 };
  for (const v of d.viajes) { const x = rendirDe(v); rendirTodo.USD += x.USD; rendirTodo.ARS += x.ARS; }
  const debeTodo = sinPagar.reduce((a, v) => a + v.pago_final, 0);
  const pagos = (
    <div style={{ marginTop: celu ? 10 : 14 }}>
      {cifras([
        { n: `$ ${plata(debeTodo)}`, t: `Sin pagar${sinPagar.length ? ` · ${cuantos(sinPagar.length, "viaje", "viajes")}` : ""}`, color: debeTodo > 0 ? GOLD_LIGHT : APAGADO },
        { n: rendirTxt(rendirTodo) || "—", t: "Efectivo sin rendir", color: rendirTxt(rendirTodo) ? AMBAR : APAGADO },
        { n: terminados.length, t: "Viajes en 60 días" },
      ])}
      <div style={{ marginTop: celu ? 20 : 26 }}>{losViajes()}</div>
    </div>
  );

  return (
    <div>
      {solapas}
      {form === "nuevo" && <div style={{ marginTop: 16 }}><FormRepartidor guardando={guardando} onCancelar={() => setForm(null)} onGuardar={async (f) => { if (await hacer({ accion: "repartidor", ...f }, "Repartidor creado")) setForm(null); }} /></div>}
      {reps.length === 0 && form !== "nuevo" && <div style={{ color: TENUE, fontSize: 14, padding: "14px 0 0" }}>Todavía no hay repartidores.</div>}
      <div key={marcada || "reparto"}>{elegido ? pantallaDe(elegido) : sel === "pagos" ? pagos : reparto}</div>
    </div>
  );
}
