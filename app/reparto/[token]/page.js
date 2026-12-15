"use client";
// App de los repartidores (13/11/2026) — pensada solo para el teléfono.
// Tres pantallas: Cargar (lo que hay para repartir, por zona), Ruta (paradas en orden, con mapa, hora
// estimada y cobro) y Plata (lo que tiene para rendir y lo que se le debe por kilómetro).
// Retiros (11/12/2026): paradas con base "retiro" que no son un envío: ir a buscar cajas y/o dejar la
// plata que le dio la oficina. Se ven en violeta, no se cobra nada y se confirman con "Retirado".
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { comprimirImagen } from "../../../lib/img";
import { cargarMapa, estiloMapa } from "../../../lib/mapa-reparto";
import "maplibre-gl/dist/maplibre-gl.css";

// Los colores salen de variables de tema (claro / oscuro), definidas en <Pantalla>.
const TINTA = "var(--tinta)", GRIS = "var(--gris)", LINEA = "var(--linea)", FONDO = "var(--fondo)", CARTA = "var(--carta)", VERDE = "#16A34A", AMBAR = "var(--ambar)", ROJO = "var(--rojo)";
const FUERTE = "var(--fuerte)", SOBRE = "var(--sobre)", APAGADO = "var(--apagado)"; // botón oscuro (claro en modo oscuro) y su texto
const OK = { background: "var(--ok-f)", color: "var(--ok-t)" }, AVISO = { background: "var(--av-f)", color: "var(--av-t)" }, MAL = { background: "var(--mal-f)", color: "var(--mal-t)" };
const ZONAS = { CABA: "#2563EB", Norte: "#0D9488", Oeste: "#D97706", Sur: "#DB2777" };
const colorZona = (z) => ZONAS[z] || "#6B7280";
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MOTIVOS = [["no_estaba", "No había nadie"], ["direccion", "La dirección está mal"], ["rechazo", "No lo quiso recibir"], ["sin_pago", "No tenía el pago"], ["otro", "Otro motivo"]];
const MOTIVOS_RETIRO = [["no_estaba", "No había nadie"], ["direccion", "La dirección está mal"], ["sin_carga", "No tenían la carga lista"], ["otro", "Otro motivo"]];
const motivoTxt = (k) => ([...MOTIVOS, ...MOTIVOS_RETIRO].find((m) => m[0] === k) || [0, "otro motivo"])[1].toLowerCase();
const RETIRO = { background: "var(--ret-f)", color: "var(--ret-t)" };

const plata = (n, dec = 0) => Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
const usd = (n) => `USD ${plata(n, Number(n) % 1 ? 2 : 0)}`;
const hhmm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(Math.round(min) % 60).padStart(2, "0")}`;
const franjaCorta = (f) => String(f || "").replace(/:00/g, "").replace(/\b0(\d)/g, "$1");
const inicioFranja = (f) => { const m = String(f || "").match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const finFranja = (f) => { const m = String(f || "").match(/a\s*(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const soloNumeros = (t) => String(t || "").replace(/\D/g, "");
const diaTxt = (iso, hoy) => {
  if (!iso) return "Sin día";
  const d = new Date(`${iso}T12:00:00`), h = new Date(`${hoy}T12:00:00`), dif = Math.round((d - h) / 86400000);
  const f = `${DIAS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`;
  return dif === 0 ? `Hoy · ${f}` : dif === 1 ? `Mañana · ${f}` : dif < 0 ? `Atrasado · ${f}` : f.charAt(0).toUpperCase() + f.slice(1);
};
// "USD 500 + $ 20.000": la plata de un retiro (la que tiene que dejar, la que dejó o con la que vuelve).
// Cada importe con espacio duro, para que el renglón no corte "USD" de su número.
const montos = (lista) => (lista || []).filter((c) => Number(c.monto) > 0).map((c) => (c.moneda === "ARS" ? `$ ${plata(c.monto)}` : usd(c.monto)).replace(/ /g, "\u00A0")).join(" + ");
const llevarTxt = (l) => montos([{ monto: l?.USD, moneda: "USD" }, { monto: l?.ARS, moneda: "ARS" }]);
const cajasTxt = (n) => `${n} ${Number(n) === 1 ? "caja" : "cajas"}`;
const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
// "3 envíos · 1 retiro"
const cuenta = (lista) => { const r = lista.filter((e) => e.base === "retiro").length, e = lista.length - r; return [e || !r ? cuantos(e, "envío", "envíos") : "", r ? cuantos(r, "retiro", "retiros") : ""].filter(Boolean).join(" · "); };
const metodoTxt = (m) => (m === "transferencia" ? "transferencia" : m === "crypto" || m === "cripto" ? "cripto" : m === "efectivo" ? "efectivo" : "");

// Metros en línea recta entre dos puntos { lat, lng }.
const recta = (a, b) => { const g = Math.PI / 180, x = (b.lat - a.lat) * g, y = (b.lng - a.lng) * g, h = Math.sin(x / 2) ** 2 + Math.cos(a.lat * g) * Math.cos(b.lat * g) * Math.sin(y / 2) ** 2; return 6371000 * 2 * Math.asin(Math.sqrt(h)); };
const ubicada = (p) => !!p && p.lat != null && p.lng != null;

// Clave pública de las notificaciones (la misma del resto del sistema).
const CLAVE_PUSH = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
const claveBinaria = (b64) => { const t = (b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"); return Uint8Array.from(atob(t), (c) => c.charCodeAt(0)); };

// ── Íconos (trazo) ──
const Ic = ({ d, s = 20, w = 2 }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{[].concat(d).map((p, i) => <path key={i} d={p} />)}</svg>;
const I = {
  caja: ["M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z", "M3.3 7L12 12l8.7-5", "M12 22V12"],
  ruta: ["M9 20l-5.5-3V4L9 7m0 13l6-3m-6 3V7m6 10l5.5 3V7L15 4m0 13V4M9 7l6-3"],
  plata: ["M12 2v20", "M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"],
  mapa: ["M12 21s7-5.7 7-11.5A7 7 0 0 0 5 9.500C5 15.3 12 21 12 21z", "M12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"],
  waze: ["M20 10.5a7.5 7.5 0 0 0-15 0c0 1.6-.6 2.6-2 3 .8 1.6 2.3 2.5 4 2.5h6a7 7 0 0 0 7-5.5z", "M8.500 20.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3z", "M15 20.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3z", "M10 9v.01", "M15 9v.01", "M10 12c1.200 1.300 3.800 1.300 5 0"],
  tel: ["M22 16.900v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.600-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.700c.100 1 .400 1.900.7 2.800a2 2 0 0 1-.500 2.100L8.1 9.900a16 16 0 0 0 6 6l1.300-1.300a2 2 0 0 1 2.100-.400c.900.3 1.800.6 2.800.700a2 2 0 0 1 1.7 2z"],
  chat: ["M21 11.500a8.4 8.4 0 0 1-.900 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.800-.900L3 21l1.900-5.700a8.4 8.4 0 0 1-.900-3.8 8.5 8.5 0 0 1 4.700-7.6 8.4 8.4 0 0 1 3.800-.900h.500a8.5 8.5 0 0 1 8 8z"],
  ok: ["M20 6L9 17l-5-5"],
  arriba: ["M18 15l-6-6-6 6"],
  abajo: ["M6 9l6 6 6-6"],
  x: ["M18 6L6 18", "M6 6l12 12"],
  mas: ["M12 5v14", "M5 12h14"],
  orden: ["M3 6h13", "M3 12h9", "M3 18h5", "M17 10v10", "M21 16l-4 4-4-4"],
  reloj: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 6v6l4 2"],
  camara: ["M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z", "M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"],
  sol: ["M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z", "M12 1v2", "M12 21v2", "M4.2 4.2l1.4 1.4", "M18.4 18.4l1.4 1.4", "M1 12h2", "M21 12h2", "M4.2 19.8l1.4-1.4", "M18.4 5.6l1.4-1.4"],
  luna: ["M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"],
  enviar: ["M22 2L11 13", "M22 2l-7 20-4-9-9-4 20-7z"],
  ampliar: ["M15 3h6v6", "M9 21H3v-6", "M21 3l-7 7", "M3 21l7-7"],
  achicar: ["M4 14h6v6", "M20 10h-6V4", "M14 10l7-7", "M3 21l7-7"],
  agarre: ["M4 9h16", "M4 15h16"],
  campana: ["M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9", "M13.7 21a2 2 0 0 1-3.4 0"],
  cuentas: ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M8 13h8", "M8 17h5"],
};

// ── Mapa anterior (Leaflet + mosaicos de OpenStreetMap): queda solo de respaldo, para el teléfono
//    que no pueda dibujar el mapa propio. ──
let leafletListo = null;
function cargarLeaflet() {
  if (typeof window === "undefined") return Promise.reject();
  if (window.L) return Promise.resolve(window.L);
  if (leafletListo) return leafletListo;
  leafletListo = new Promise((ok, mal) => {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.appendChild(css);
    const js = document.createElement("script");
    js.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    js.onload = () => ok(window.L); js.onerror = () => { leafletListo = null; mal(); };
    document.head.appendChild(js);
  });
  return leafletListo;
}

// puntos: [{ id, lat, lng, texto, color, apagado }]  ·  linea: [[lat,lng]…]  ·  oficina: {lat,lng}
// Hay un solo mapa para Cargar y Ruta: al cambiar de solapa se le cambian los puntos, no se arma de nuevo
// (armarlo de cero volvía a bajar el fondo cada vez). `oculto` lo esconde sin desarmarlo.
function MapaViejo({ puntos, linea, oficina, alto = 220, onTocar, oculto }) {
  const caja = useRef(null), mapa = useRef(null), capa = useRef(null), teselas = useRef(null), limites = useRef([]);
  const tocar = useRef(onTocar);
  tocar.current = onTocar;
  const [falla, setFalla] = useState(false);
  const [grande, setGrande] = useState(false);
  const [credito, setCredito] = useState(false);
  const encuadrar = () => {
    const m = mapa.current, l = limites.current;
    if (!m) return;
    if (l.length > 1) m.fitBounds(l, { padding: [34, 34], maxZoom: 15, animate: false });
    else if (l.length === 1) m.setView(l[0], 13, { animate: false });
  };
  const firma = JSON.stringify([puntos.map((p) => [p.id, p.lat, p.lng, p.texto, p.color, p.apagado]), linea?.length, linea?.[1], linea?.[(linea?.length || 0) >> 1], oficina?.lat]);
  useEffect(() => {
    if (oculto) return;
    let vivo = true;
    cargarLeaflet().then((L) => {
      if (!vivo || !caja.current) return;
      if (!mapa.current) {
        // Chico, el mapa queda quieto (arrastrar encima baja la pantalla). Agrandado se mueve y se acerca con los dedos.
        mapa.current = L.map(caja.current, { zoomControl: false, attributionControl: false, dragging: false, touchZoom: false, doubleClickZoom: false, scrollWheelZoom: false, boxZoom: false, keyboard: false, zoomSnap: 0.25 }).setView([oficina?.lat ?? -34.6, oficina?.lng ?? -58.44], 11);
        teselas.current = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(mapa.current);
        capa.current = L.layerGroup().addTo(mapa.current);
      }
      capa.current.clearLayers();
      const l = [];
      if (linea?.length > 1) L.polyline(linea, { color: "#2563EB", weight: 5, opacity: 0.85 }).addTo(capa.current);
      if (oficina?.lat != null) {
        L.marker([oficina.lat, oficina.lng], { icon: L.divIcon({ className: "", html: `<div style="width:26px;height:26px;border-radius:8px;background:#111827;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;color:#fff;font:800 11px system-ui">OF</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }) }).addTo(capa.current);
        l.push([oficina.lat, oficina.lng]);
      }
      for (const p of puntos) {
        if (p.lat == null || p.lng == null) continue;
        const m = L.marker([p.lat, p.lng], { icon: L.divIcon({ className: "", html: `<div style="min-width:30px;height:30px;padding:0 6px;box-sizing:border-box;border-radius:15px;background:${p.apagado ? "#9CA3AF" : p.color};border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;color:#fff;font:800 13px system-ui">${p.texto}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(capa.current);
        m.on("click", () => tocar.current?.(p.id));
        l.push([p.lat, p.lng]);
      }
      limites.current = l;
      mapa.current.invalidateSize({ animate: false });
      encuadrar();
      setTimeout(() => mapa.current && mapa.current.invalidateSize(), 60);
    }).catch(() => vivo && setFalla(true));
    return () => { vivo = false; };
  }, [firma, oculto]);
  useEffect(() => {
    const m = mapa.current;
    if (!m) return;
    const f = grande ? "enable" : "disable";
    m.dragging[f](); m.doubleClickZoom[f](); m.scrollWheelZoom[f]();
    if (m.touchZoom) m.touchZoom[f]();
    const t = setTimeout(() => { m.invalidateSize(); encuadrar(); }, 260);
    return () => clearTimeout(t);
  }, [grande]);
  useEffect(() => () => { if (mapa.current) { mapa.current.remove(); mapa.current = null; } }, []);
  if (falla) return null;
  return (
    <div style={{ display: oculto ? "none" : "block", position: "relative", height: grande ? "72dvh" : alto, borderRadius: 16, overflow: "hidden", background: LINEA, border: `1px solid ${LINEA}`, zIndex: 0, transition: "height 220ms ease" }}>
      <div ref={caja} style={{ position: "absolute", inset: 0 }} />
      <button onClick={() => setGrande((g) => !g)} aria-label={grande ? "Achicar el mapa" : "Agrandar el mapa"} className="rp-tocar" style={{ position: "absolute", top: 10, right: 10, zIndex: 1100, width: 42, height: 42, borderRadius: 12, border: "none", background: CARTA, color: TINTA, boxShadow: "0 2px 8px rgba(0,0,0,.3)", display: "flex", alignItems: "center", justifyContent: "center" }}><Ic d={grande ? I.achicar : I.ampliar} s={19} /></button>
      <button onClick={() => setCredito((c) => !c)} aria-label="Créditos del mapa" className="rp-tocar" style={{ position: "absolute", right: 8, bottom: 8, zIndex: 1100, width: 20, height: 20, borderRadius: 10, border: "none", padding: 0, background: "rgba(17,24,39,.4)", color: "#fff", fontSize: 11, fontWeight: 800, fontFamily: "inherit" }}>i</button>
      {credito && <div style={{ position: "absolute", right: 34, bottom: 8, zIndex: 1100, padding: "3px 8px", borderRadius: 8, background: "rgba(17,24,39,.8)", color: "#fff", fontSize: 11, fontWeight: 600 }}>© OpenStreetMap</div>}
    </div>
  );
}

// ── Mapa propio (lib/mapa-reparto): solo la zona de reparto, estilo tipo Waze ──
// Mismos datos que el anterior. Chico queda quieto (arrastrar encima baja la pantalla); agrandado se
// mueve y se acerca con los dedos. Si no se puede dibujar, avisa con onFalla.
const marcaOficina = `<div style="width:26px;height:26px;border-radius:8px;background:#111827;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;color:#fff;font:800 11px system-ui">OF</div>`;
const marcaParada = (p) => `<div style="min-width:30px;height:30px;padding:0 6px;box-sizing:border-box;border-radius:15px;background:${p.apagado ? "#9CA3AF" : p.color};border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;color:#fff;font:800 13px system-ui;cursor:pointer">${p.texto}</div>`;
function MapaPropio({ puntos, linea, oficina, alto = 220, onTocar, oculto, onFalla }) {
  const caja = useRef(null), mapa = useRef(null), indice = useRef(null), marcas = useRef([]), limites = useRef([]), ruta = useRef(null);
  const tocar = useRef(onTocar), falla = useRef(onFalla);
  tocar.current = onTocar; falla.current = onFalla;
  const [grande, setGrande] = useState(false);
  const [credito, setCredito] = useState(false);
  const esGrande = useRef(false);
  esGrande.current = grande;
  const encuadrar = () => {
    const m = mapa.current, l = limites.current;
    if (!m || !l.length) return;
    if (l.length === 1) { m.jumpTo({ center: l[0], zoom: 13 }); return; }
    const xs = l.map((p) => p[0]), ys = l.map((p) => p[1]);
    m.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 38, maxZoom: 15, animate: false });
  };
  const mover = (m, si) => {
    const f = si ? "enable" : "disable";
    m.dragPan[f](); m.scrollZoom[f](); m.doubleClickZoom[f](); m.touchZoomRotate[f]();
    if (si) m.touchZoomRotate.disableRotation();
  };
  const firma = JSON.stringify([puntos.map((p) => [p.id, p.lat, p.lng, p.texto, p.color, p.apagado]), linea?.length, linea?.[1], linea?.[(linea?.length || 0) >> 1], oficina?.lat]);
  useEffect(() => {
    if (oculto) return;
    let vivo = true;
    cargarMapa().then(({ ml, idx }) => {
      if (!vivo || !caja.current) return;
      indice.current = idx;
      ruta.current = linea?.length > 1 ? { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: linea.map(([la, lo]) => [lo, la]) } } : null;
      if (!mapa.current) {
        const [w, s, e, n] = idx.limites;
        const m = new ml.Map({
          container: caja.current, style: estiloMapa(idx, document.documentElement.getAttribute("data-rp-tema") === "oscuro", ruta.current),
          center: [oficina?.lng ?? -58.44, oficina?.lat ?? -34.6], zoom: 10.5, minZoom: 8, maxZoom: 18,
          maxBounds: [[w - 0.3, s - 0.25], [e + 0.3, n + 0.25]],
          attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, keyboard: false, boxZoom: false, fadeDuration: 0,
        });
        mover(m, esGrande.current);
        mapa.current = m;
      } else {
        const m = mapa.current, dato = ruta.current || { type: "FeatureCollection", features: [] };
        if (m.getSource("ruta")) m.getSource("ruta").setData(dato);
        else m.once("load", () => m.getSource("ruta")?.setData(ruta.current || { type: "FeatureCollection", features: [] }));
      }
      marcas.current.forEach((x) => x.remove());
      marcas.current = [];
      const l = [];
      const poner = (lat, lng, html, alTocar) => {
        const molde = document.createElement("div");
        molde.innerHTML = html;
        const nodo = molde.firstChild;
        if (alTocar) nodo.addEventListener("click", (ev) => { ev.stopPropagation(); alTocar(); });
        marcas.current.push(new ml.Marker({ element: nodo }).setLngLat([lng, lat]).addTo(mapa.current));
        l.push([lng, lat]);
      };
      if (oficina?.lat != null) poner(oficina.lat, oficina.lng, marcaOficina);
      for (const p of puntos) if (p.lat != null && p.lng != null) poner(p.lat, p.lng, marcaParada(p), () => tocar.current?.(p.id));
      limites.current = l;
      mapa.current.resize();
      encuadrar();
      setTimeout(() => { if (mapa.current) { mapa.current.resize(); encuadrar(); } }, 60);
    }).catch(() => vivo && falla.current?.());
    return () => { vivo = false; };
  }, [firma, oculto]);
  useEffect(() => {
    const m = mapa.current;
    if (!m) return;
    mover(m, grande);
    const t = setTimeout(() => { m.resize(); encuadrar(); }, 260);
    return () => clearTimeout(t);
  }, [grande]);
  // Claro / oscuro: el mapa se vuelve a pintar con los colores del tema.
  useEffect(() => {
    const ob = new MutationObserver(() => { if (mapa.current && indice.current) mapa.current.setStyle(estiloMapa(indice.current, document.documentElement.getAttribute("data-rp-tema") === "oscuro", ruta.current)); });
    ob.observe(document.documentElement, { attributes: true, attributeFilter: ["data-rp-tema"] });
    return () => ob.disconnect();
  }, []);
  useEffect(() => () => { marcas.current.forEach((x) => x.remove()); if (mapa.current) { mapa.current.remove(); mapa.current = null; } }, []);
  return (
    <div className={grande ? "rp-mapa" : "rp-mapa rp-mapa-quieto"} style={{ display: oculto ? "none" : "block", position: "relative", height: grande ? "72dvh" : alto, borderRadius: 16, overflow: "hidden", background: LINEA, border: `1px solid ${LINEA}`, zIndex: 0, transition: "height 220ms ease" }}>
      <div ref={caja} style={{ position: "absolute", inset: 0 }} />
      <button onClick={() => setGrande((g) => !g)} aria-label={grande ? "Achicar el mapa" : "Agrandar el mapa"} className="rp-tocar" style={{ position: "absolute", top: 10, right: 10, zIndex: 5, width: 42, height: 42, borderRadius: 12, border: "none", background: CARTA, color: TINTA, boxShadow: "0 2px 8px rgba(0,0,0,.3)", display: "flex", alignItems: "center", justifyContent: "center" }}><Ic d={grande ? I.achicar : I.ampliar} s={19} /></button>
      <button onClick={() => setCredito((c) => !c)} aria-label="Créditos del mapa" className="rp-tocar" style={{ position: "absolute", right: 8, bottom: 8, zIndex: 5, width: 20, height: 20, borderRadius: 10, border: "none", padding: 0, background: "rgba(17,24,39,.4)", color: "#fff", fontSize: 11, fontWeight: 800, fontFamily: "inherit" }}>i</button>
      {credito && <div style={{ position: "absolute", right: 34, bottom: 8, zIndex: 5, padding: "3px 8px", borderRadius: 8, background: "rgba(17,24,39,.8)", color: "#fff", fontSize: 11, fontWeight: 600 }}>© OpenStreetMap</div>}
    </div>
  );
}
function Mapa(props) {
  const [viejo, setViejo] = useState(false);
  return viejo ? <MapaViejo {...props} /> : <MapaPropio {...props} onFalla={() => setViejo(true)} />;
}

// ── Piezas ──
const Marca = ({ base, codigo }) => base === "retiro" ? (
  <span style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: "0.04em", padding: "2px 5px", borderRadius: 5, ...RETIRO, whiteSpace: "nowrap" }}>RETIRO</span>
) : (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11.5, fontWeight: 700, color: GRIS, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
    <span style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: "0.04em", padding: "2px 5px", borderRadius: 5, background: base === "mybox" ? "#0F3D4C" : "#0F1E3D", color: base === "mybox" ? "#8BEA3A" : "#E8D098" }}>{base === "mybox" ? "MYBOX" : "ARGENCARGO"}</span>
    {codigo}
  </span>
);

// El repartidor solo cobra efectivo: si ya está pago o el cliente transfiere, no le cobra nada.
const noCobra = (d) => !!d.pagado || ["transferencia", "crypto", "cripto"].includes(d.metodo);
function Cobro({ d, grande }) {
  const medida = grande ? { display: "flex", width: "100%", boxSizing: "border-box", justifyContent: "center", height: 50, borderRadius: 14, fontSize: 19 } : {};
  if (noCobra(d)) return <span className="rp-pill" style={{ ...OK, ...medida }}><Ic d={I.ok} s={grande ? 19 : 14} w={3} />No cobrar nada</span>;
  return <span className="rp-pill" style={{ ...MAL, ...medida }}>Cobrar {usd(d.saldo)}</span>;
}
const miles = (t) => { const n = String(t).replace(/\D/g, ""); return n ? Number(n).toLocaleString("es-AR") : ""; };

function Hoja({ titulo, onCerrar, children }) {
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = o; }; }, []);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(17,24,39,0.55)", display: "flex", alignItems: "flex-end" }} onClick={onCerrar}>
      <div className="rp-hoja" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxHeight: "92dvh", overflowY: "auto", background: CARTA, borderRadius: "22px 22px 0 0", padding: "10px 18px calc(20px + env(safe-area-inset-bottom))", boxSizing: "border-box" }}>
        <div style={{ width: 40, height: 5, borderRadius: 3, background: "var(--linea2)", margin: "0 auto 12px" }} />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: TINTA, lineHeight: 1.2 }}>{titulo}</h2>
          <button onClick={onCerrar} aria-label="Cerrar" className="rp-tocar" style={{ width: 40, height: 40, borderRadius: 20, border: "none", background: FONDO, color: GRIS, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Ic d={I.x} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

// Foto de comprobante (de la entrega o del retiro): se achica en el teléfono antes de mandarla.
function useFoto(texto) {
  const [foto, setFoto] = useState(null); // { vista, base64 }
  const [leyendo, setLeyendo] = useState(false);
  const archivo = useRef(null);
  const elegir = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setLeyendo(true);
    try {
      const chica = await comprimirImagen(f, { maxLado: 1280, calidad: 0.72 });
      const url = await new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = mal; r.readAsDataURL(chica); });
      setFoto({ vista: url, base64: url.slice(url.indexOf(",") + 1) });
    } catch { setFoto(null); }
    setLeyendo(false);
  };
  const campo = (
    <>
      <input ref={archivo} type="file" accept="image/*" capture="environment" onChange={elegir} style={{ display: "none" }} tabIndex={-1} aria-hidden="true" />
      {foto ? (
        <div style={{ position: "relative", marginBottom: 12, borderRadius: 14, overflow: "hidden", border: `1.5px solid ${LINEA}` }}>
          <img src={foto.vista} alt={texto} style={{ display: "block", width: "100%", maxHeight: 190, objectFit: "cover" }} />
          <button onClick={() => archivo.current?.click()} className="rp-tocar" style={{ position: "absolute", right: 10, bottom: 10, height: 40, padding: "0 14px", borderRadius: 12, border: "none", background: "rgba(17,24,39,.8)", color: "#fff", fontSize: 14, fontWeight: 700, fontFamily: "inherit" }}>Sacar otra</button>
        </div>
      ) : (
        <button onClick={() => archivo.current?.click()} disabled={leyendo} className="rp-tocar" style={{ width: "100%", height: 54, marginBottom: 12, borderRadius: 14, border: `1.5px dashed var(--linea2)`, background: "transparent", color: TINTA, fontSize: 16, fontWeight: 700, fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}><Ic d={I.camara} s={20} />{leyendo ? "Preparando la foto…" : texto}</button>
      )}
    </>
  );
  return { foto, leyendo, campo };
}
const campoNota = (nota, setNota) => <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Nota para la oficina" aria-label="Nota para la oficina" style={{ width: "100%", height: 48, padding: "0 14px", fontSize: 16, border: `1.5px solid ${LINEA}`, borderRadius: 12, outline: "none", background: "var(--campo)", color: TINTA, fontFamily: "inherit", boxSizing: "border-box", marginBottom: 14 }} />;

// ── Hoja "Retirado" ──
// Un retiro no se cobra: se anota cuántas cajas se trajo y, si la oficina le dio plata para dejar ahí,
// si la dejó o no (la que no dejó la tiene que devolver: entra en lo que tiene para rendir).
function HojaRetirar({ parada, onCerrar, onGuardar, ocupado }) {
  const d = parada.datos, lleva = llevarTxt(d.llevar);
  const [cajas, setCajas] = useState(d.bultos ? String(d.bultos) : "");
  const [dejo, setDejo] = useState(null); // true | false · null = todavía no eligió
  const [nota, setNota] = useState("");
  const { foto, leyendo, campo: campoFoto } = useFoto("Foto del retiro");
  const puede = !lleva || dejo != null;
  const opcion = (valor, texto) => <button onClick={() => setDejo(valor)} aria-pressed={dejo === valor} className="rp-tocar" style={{ flex: 1, height: 54, borderRadius: 14, border: `1.5px solid ${dejo === valor ? FUERTE : LINEA}`, background: dejo === valor ? FUERTE : CARTA, color: dejo === valor ? SOBRE : TINTA, fontSize: 16, fontWeight: 800, fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>{dejo === valor && <Ic d={I.ok} s={18} w={3} />}{texto}</button>;
  return (
    <Hoja titulo={`Retiro en ${d.cliente}`} onCerrar={onCerrar}>
      <label style={{ display: "flex", alignItems: "center", gap: 12, height: 62, padding: "0 16px", marginBottom: 14, border: `1.5px solid ${LINEA}`, borderRadius: 14, background: "var(--campo)" }}>
        <span style={{ flex: 1, fontSize: 15, fontWeight: 700, color: GRIS }}>Cajas que retiraste</span>
        <input value={cajas} onChange={(e) => setCajas(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" placeholder="0" aria-label="Cajas que retiraste" style={{ width: 90, height: 56, fontSize: 24, fontWeight: 800, border: "none", outline: "none", background: "transparent", color: TINTA, fontFamily: "inherit", fontVariantNumeric: "tabular-nums", textAlign: "right" }} />
      </label>
      {lleva && (
        <>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, marginBottom: 10 }}>
            <span style={{ fontSize: 14, color: GRIS, fontWeight: 700 }}>Plata para dejar</span>
            <span style={{ fontSize: 24, fontWeight: 800, color: TINTA, fontVariantNumeric: "tabular-nums", textAlign: "right" }}>{lleva}</span>
          </div>
          <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>{opcion(true, "La dejé")}{opcion(false, "No la dejé")}</div>
        </>
      )}
      {campoFoto}
      {campoNota(nota, setNota)}
      <button disabled={!puede || ocupado || leyendo} onClick={() => onGuardar({ cajas: Number(cajas) || 0, ...(lleva ? { dejo } : {}), nota, foto: foto?.base64 || null })} className="rp-tocar" style={{ width: "100%", height: 58, borderRadius: 16, border: "none", background: puede ? VERDE : APAGADO, color: "#fff", fontSize: 18, fontWeight: 800, fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}><Ic d={I.ok} w={3} />{ocupado ? "Guardando…" : "Confirmar retiro"}</button>
    </Hoja>
  );
}

// ── Hoja "Entregado" ──
// El repartidor solo cobra efectivo: carga cuánto recibió en dólares y/o en pesos, o marca que no cobró
// nada. Si el cliente paga por transferencia no hay nada que cobrarle (arranca en "No cobré nada").
// La foto de la entrega queda como comprobante.
function HojaEntregar({ parada, onCerrar, onGuardar, ocupado }) {
  const d = parada.datos;
  const sinCobro = noCobra(d);
  const [usdTxt, setUsdTxt] = useState("");
  const [arsTxt, setArsTxt] = useState("");
  const [nada, setNada] = useState(false);
  const [nota, setNota] = useState("");
  const { foto, leyendo, campo: campoFoto } = useFoto("Foto de la entrega");
  const num = (t) => Number(String(t).replace(/\./g, "").replace(",", ".")) || 0;
  const nUsd = num(usdTxt), nArs = num(arsTxt);
  const cobros = sinCobro || nada ? [] : [nUsd > 0 && { monto: nUsd, moneda: "USD", metodo: "efectivo" }, nArs > 0 && { monto: nArs, moneda: "ARS", metodo: "efectivo" }].filter(Boolean);
  const puede = sinCobro || nada || cobros.length > 0;
  const deMas = !sinCobro && !nada && nUsd > Number(d.saldo || 0) + Math.max(20, Number(d.saldo || 0) * 0.2);
  const campo = (rotulo, signo, valor, set) => (
    <label style={{ display: "flex", alignItems: "center", gap: 12, height: 62, padding: "0 16px", marginBottom: 10, border: `1.5px solid ${LINEA}`, borderRadius: 14, background: "var(--campo)" }}>
      <span style={{ width: 70, flexShrink: 0, fontSize: 15, fontWeight: 700, color: GRIS }}>{rotulo}</span>
      <span style={{ fontSize: 20, fontWeight: 800, color: GRIS }}>{signo}</span>
      <input value={valor} onChange={(e) => { set(miles(e.target.value)); setNada(false); }} inputMode="numeric" placeholder="0" aria-label={`Cobrado en ${rotulo.toLowerCase()}`} style={{ flex: 1, minWidth: 0, height: 56, fontSize: 24, fontWeight: 800, border: "none", outline: "none", background: "transparent", color: TINTA, fontFamily: "inherit", fontVariantNumeric: "tabular-nums", textAlign: "right" }} />
    </label>
  );
  return (
    <Hoja titulo={`Entregar a ${d.cliente}`} onCerrar={onCerrar}>
      {sinCobro ? (
        <div style={{ padding: "14px 16px", borderRadius: 14, ...OK, fontSize: 16, fontWeight: 700, marginBottom: 14 }}>{d.pagado ? "Ya está pago. No hay que cobrar nada." : "Paga por transferencia. No hay que cobrar nada."}</div>
      ) : (
        <>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 12 }}>
            <span style={{ fontSize: 14, color: GRIS, fontWeight: 700 }}>Debe</span>
            <span style={{ fontSize: 26, fontWeight: 800, color: TINTA, fontVariantNumeric: "tabular-nums" }}>{usd(d.saldo)}</span>
          </div>
          <div style={{ fontSize: 13, fontWeight: 800, color: GRIS, margin: "0 2px 8px" }}>¿Cuánto pagó?</div>
          <div style={{ opacity: nada ? 0.45 : 1 }}>
            {campo("Dólares", "USD", usdTxt, setUsdTxt)}
            {campo("Pesos", "$", arsTxt, setArsTxt)}
          </div>
          <button onClick={() => setNada((v) => !v)} aria-pressed={nada} className="rp-tocar" style={{ width: "100%", height: 52, marginBottom: 14, borderRadius: 14, border: `1.5px solid ${nada ? FUERTE : LINEA}`, background: nada ? FUERTE : CARTA, color: nada ? SOBRE : TINTA, fontSize: 16, fontWeight: 800, fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>{nada && <Ic d={I.ok} s={18} w={3} />}No cobré nada</button>
        </>
      )}
      {deMas && <div role="alert" style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 12, ...MAL, fontSize: 14.5, fontWeight: 700 }}>Es más de lo que debe. Revisá el monto antes de confirmar.</div>}
      {campoFoto}
      {campoNota(nota, setNota)}
      <button disabled={!puede || ocupado || leyendo} onClick={() => onGuardar({ cobros, nota, foto: foto?.base64 || null })} className="rp-tocar" style={{ width: "100%", height: 58, borderRadius: 16, border: "none", background: puede ? VERDE : APAGADO, color: "#fff", fontSize: 18, fontWeight: 800, fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}><Ic d={I.ok} w={3} />{ocupado ? "Guardando…" : "Confirmar entrega"}</button>
    </Hoja>
  );
}

// ── Hoja "No pude entregar" ──
function HojaNoPude({ parada, onCerrar, onGuardar, onQuitar, ocupado }) {
  const [motivo, setMotivo] = useState("");
  const [nota, setNota] = useState("");
  const ret = parada.base === "retiro";
  return (
    <Hoja titulo={ret ? `No pude retirar en ${parada.datos.cliente}` : `No pude entregar a ${parada.datos.cliente}`} onCerrar={onCerrar}>
      <div style={{ display: "grid", gap: 8, marginBottom: 12 }}>
        {(ret ? MOTIVOS_RETIRO : MOTIVOS).map(([k, l]) => <button key={k} onClick={() => setMotivo(k)} className="rp-tocar" style={{ height: 52, padding: "0 16px", textAlign: "left", borderRadius: 14, border: `1.5px solid ${motivo === k ? FUERTE : LINEA}`, background: motivo === k ? FUERTE : CARTA, color: motivo === k ? SOBRE : TINTA, fontSize: 16, fontWeight: 700, fontFamily: "inherit" }}>{l}</button>)}
      </div>
      <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Nota para la oficina" aria-label="Nota para la oficina" style={{ width: "100%", height: 48, padding: "0 14px", fontSize: 16, border: `1.5px solid ${LINEA}`, borderRadius: 12, outline: "none", background: "var(--campo)", color: TINTA, fontFamily: "inherit", boxSizing: "border-box", marginBottom: 14 }} />
      <button disabled={!motivo || ocupado} onClick={() => onGuardar({ motivo, nota })} className="rp-tocar" style={{ width: "100%", height: 56, borderRadius: 16, border: "none", background: motivo ? FUERTE : APAGADO, color: motivo ? SOBRE : "#fff", fontSize: 17, fontWeight: 800, fontFamily: "inherit", marginBottom: 10 }}>{ocupado ? "Guardando…" : "Guardar"}</button>
      <button disabled={ocupado} onClick={onQuitar} className="rp-tocar" style={{ width: "100%", height: 48, borderRadius: 14, border: "none", background: "transparent", color: GRIS, fontSize: 15, fontWeight: 700, fontFamily: "inherit" }}>{ret ? "Sacarlo de mi ruta" : "No lo cargué: sacarlo de mi ruta"}</button>
    </Hoja>
  );
}

// Lista de paradas que faltan. La próxima está desplegada; las demás se abren al tocarlas. Para cambiar
// el orden se arrastra desde las dos rayitas de la derecha: la parada sigue al dedo y las demás le hacen
// lugar. Mientras dura el arrastre la lista no se reacomoda por dentro (solo se corre a la vista) y el
// gesto se escucha en toda la pantalla: así termina siempre, se suelte donde se suelte. Antes se
// escuchaba en las rayitas y, si se soltaba fuera de ellas, la lista quedaba agarrada y nada se abría.
function Paradas({ faltan, llegadas, hoy, quien, ocupado, fijo, onEntregar, onNoPude, onReordenar }) {
  const [abierta, setAbierta] = useState(null);
  const [arrastre, setArrastre] = useState(null); // { id, desde, hasta, dy, paso }
  const filas = useRef({});
  const gesto = useRef(null);
  const vigente = useRef(onReordenar);
  vigente.current = onReordenar;
  const elegida = abierta && faltan.some((p) => p.id === abierta) ? abierta : faltan[0]?.id;
  const idAbierta = arrastre && arrastre.id === elegida ? null : elegida; // la que se arrastra viaja cerrada

  const terminar = useCallback((aplicar) => {
    const g = gesto.current;
    if (!g) return;
    gesto.current = null;
    g.soltar();
    setArrastre(null);
    if (!aplicar || g.hasta === g.desde) return;
    const ids = [...g.ids];
    ids.splice(g.hasta, 0, ...ids.splice(g.desde, 1));
    setAbierta(null);
    vigente.current(ids);
  }, []);
  useEffect(() => () => { if (gesto.current) { gesto.current.soltar(); gesto.current = null; } }, []);
  // Si la lista cambia sola a mitad del arrastre (la oficina sacó una parada), se suelta sin mover nada.
  const idsAhora = faltan.map((p) => p.id).join();
  useEffect(() => { if (gesto.current && gesto.current.ids.join() !== idsAhora) terminar(false); }, [idsAhora, terminar]);

  const empezar = (e, id) => {
    if (fijo || gesto.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    const ids = faltan.map((p) => p.id), desde = ids.indexOf(id);
    if (desde < 0) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    const mover = (ev) => {
      const g = gesto.current;
      if (!g || ev.pointerId !== g.puntero) return;
      if (!g.medidas) {
        // Se mide en el primer movimiento: para entonces la parada agarrada ya se cerró.
        g.medidas = g.ids.map((x) => { const r = filas.current[x]?.getBoundingClientRect(); return r ? { arriba: r.top + window.scrollY, alto: r.height } : null; });
        if (g.medidas.some((m) => !m)) return terminar(false);
      }
      const y = ev.clientY + window.scrollY, propia = g.medidas[g.desde], ultima = g.medidas[g.medidas.length - 1];
      let hasta = g.desde;
      g.medidas.forEach((m, k) => {
        const medio = m.arriba + m.alto / 2;
        if (k < g.desde && y < medio) hasta = Math.min(hasta, k);
        if (k > g.desde && y > medio) hasta = Math.max(hasta, k);
      });
      g.hasta = hasta;
      const dy = Math.max(g.medidas[0].arriba - propia.arriba, Math.min(ultima.arriba + ultima.alto - propia.arriba - propia.alto, y - g.y0));
      setArrastre({ id, desde: g.desde, hasta, dy, paso: propia.alto + 10 });
      if (ev.clientY < 110) window.scrollBy(0, -14); else if (ev.clientY > window.innerHeight - 160) window.scrollBy(0, 14);
    };
    const subir = (ev) => { if (ev.pointerId === gesto.current?.puntero) terminar(true); };
    const cancelar = (ev) => { if (ev.type === "blur" || ev.pointerId === gesto.current?.puntero) terminar(false); };
    const escuchar = (f) => { window[f]("pointermove", mover); window[f]("pointerup", subir); window[f]("pointercancel", cancelar); window[f]("blur", cancelar); };
    escuchar("addEventListener");
    gesto.current = { id, ids, desde, hasta: desde, y0: e.clientY + window.scrollY, puntero: e.pointerId, medidas: null, soltar: () => escuchar("removeEventListener") };
    setArrastre({ id, desde, hasta: desde, dy: 0, paso: 0 });
  };

  return faltan.map((p, i) => {
    const x = p.datos, eta = llegadas[p.id], fin = finFranja(x.franja), tarde = fin != null && eta > fin, abierto = idAbierta === p.id;
    // Durante el arrastre: la agarrada sigue al dedo y las que quedan en el medio se corren un lugar.
    const a = arrastre, mia = a?.id === p.id;
    const corre = !a || mia ? 0 : a.desde < a.hasta && i > a.desde && i <= a.hasta ? -1 : a.hasta < a.desde && i >= a.hasta && i < a.desde ? 1 : 0;
    const lugar = mia ? a.hasta : i + corre;
    const tel = soloNumeros(x.telefono);
    const destino = encodeURIComponent([x.calle, x.localidad, "Buenos Aires"].filter(Boolean).join(", "));
    // Waze: al punto del mapa si la parada está ubicada (arranca a navegar directo); si no, busca la dirección.
    const waze = p.lat != null && p.lng != null ? `https://waze.com/ul?ll=${p.lat}%2C${p.lng}&navigate=yes` : `https://waze.com/ul?q=${destino}&navigate=yes`;
    const desde = Math.round((eta || 0) / 5) * 5;
    const ret = p.base === "retiro", lleva = ret ? llevarTxt(x.llevar) : "";
    const aviso = ret ? `¡Hola! Soy ${quien}.\n\nEstoy yendo a retirar la carga. Llego entre las ${hhmm(desde)} y las ${hhmm(desde + 20)}.`
      : `¡Hola ${String(x.cliente || "").split(" ")[0]}! Soy ${quien}, de ${p.base === "mybox" ? "MyBox" : "Argencargo"}.\n\nEstoy yendo a tu domicilio con tu carga. Llego entre las ${hhmm(desde)} y las ${hhmm(desde + 20)}.`;
    return (
      <article key={p.id} id={`parada-${p.id}`} ref={(el) => { filas.current[p.id] = el; }} style={{ background: CARTA, borderRadius: 18, marginBottom: 10, boxShadow: mia ? "0 10px 28px rgba(0,0,0,.28)" : "var(--sombra)", border: `2px solid ${abierto || mia ? TINTA : "transparent"}`, position: "relative", zIndex: mia ? 5 : "auto", transform: mia ? `translateY(${a.dy}px)` : corre ? `translateY(${corre * a.paso}px)` : undefined, transition: a && !mia ? "transform 160ms ease" : undefined }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "12px 8px 12px 14px" }}>
          <button onClick={() => setAbierta(abierto ? null : p.id)} aria-expanded={abierto} className="rp-tocar" style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12, background: "none", border: "none", padding: 0, textAlign: "left", fontFamily: "inherit", color: TINTA }}>
            <span style={{ width: 40, height: 40, borderRadius: 20, background: colorZona(x.zona), color: "#fff", fontSize: 18, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{lugar + 1}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 19, fontWeight: 800, color: tarde ? ROJO : TINTA, fontVariantNumeric: "tabular-nums", lineHeight: 1.15 }}>≈ {hhmm(eta)}</span>
                <span style={{ fontSize: 13, fontWeight: 700, color: tarde ? ROJO : GRIS, whiteSpace: "nowrap" }}>{x.franja ? `de ${franjaCorta(x.franja)} hs` : "sin horario"}{x.dia && x.dia !== hoy ? ` · ${diaTxt(x.dia, hoy).split(" · ")[0].toLowerCase()}` : ""}</span>
              </span>
              <span style={{ display: "block", fontSize: abierto ? 19 : 15.5, fontWeight: 800, lineHeight: 1.2, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: abierto ? "normal" : "nowrap" }}>{x.cliente}</span>
              {!abierto && <span style={{ display: "block", fontSize: 13.5, fontWeight: 600, color: GRIS, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.calle}{x.localidad ? ` · ${x.localidad}` : ""}</span>}
              {!abierto && !ret && !noCobra(x) && <span style={{ display: "inline-block", marginTop: 5, fontSize: 13.5, fontWeight: 800, color: "var(--mal-t)", background: "var(--mal-f)", padding: "3px 9px", borderRadius: 8, fontVariantNumeric: "tabular-nums" }}>Cobrar {usd(x.saldo)}</span>}
              {!abierto && ret && <span style={{ display: "inline-block", marginTop: 5, fontSize: 13.5, fontWeight: 800, ...RETIRO, padding: "3px 9px", borderRadius: 8, fontVariantNumeric: "tabular-nums" }}>Retiro{lleva ? ` · dejar ${lleva}` : ""}</span>}
            </span>
            {!abierto && !ret && noCobra(x) && <span style={{ width: 28, height: 28, borderRadius: 14, ...OK, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Ic d={I.ok} s={15} w={3} /></span>}
          </button>
          {faltan.length > 1 && <span role="button" tabIndex={-1} aria-label="Arrastrar para cambiar el orden" onPointerDown={(e) => empezar(e, p.id)} style={{ width: 44, height: 48, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", color: GRIS, touchAction: "none", cursor: mia ? "grabbing" : "grab", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" }}><Ic d={I.agarre} s={24} w={2.4} /></span>}
        </div>
        {abierto && (
          <div style={{ padding: "2px 16px 16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
              <div style={{ fontSize: 17, fontWeight: 700, color: TINTA, lineHeight: 1.3 }}>{x.calle}{x.piso ? <span style={{ color: GRIS, fontWeight: 600 }}> · {x.piso}</span> : null}</div>
              <Marca base={p.base} codigo={p.codigo} />
            </div>
            <div style={{ fontSize: 14.5, color: GRIS, fontWeight: 600, marginTop: 2 }}>{[x.localidad, x.cp ? `CP ${x.cp}` : "", ret ? (x.bultos ? `retirar ${cajasTxt(x.bultos)}` : "") : `${x.bultos} ${x.bultos === 1 ? "bulto" : "bultos"}`, x.kg ? `${plata(x.kg, x.kg % 1 ? 1 : 0)} kg` : ""].filter(Boolean).join(" · ")}{p.lat == null ? " · sin ubicar en el mapa" : ""}</div>
            {x.notas && <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 12, background: FONDO, fontSize: 15, fontWeight: 600, color: TINTA, lineHeight: 1.35 }}>{x.notas}</div>}
            {ret
              ? <div style={{ margin: "12px 0" }}><span className="rp-pill" style={{ ...RETIRO, display: "flex", width: "100%", boxSizing: "border-box", justifyContent: "center", height: 50, borderRadius: 14, fontSize: 19 }}>{lleva ? `Dejar ${lleva}` : x.bultos ? `Retirar ${cajasTxt(x.bultos)}` : "Retirar la carga"}</span></div>
              : <div style={{ margin: "12px 0" }}><Cobro d={x} grande /></div>}
            {!noCobra(x) && x.llega_con && <div style={{ marginBottom: 12, fontSize: 14, fontWeight: 700, color: AMBAR }}>Paga con {x.llega_con.moneda === "ARS" ? "$" : "USD"} {plata(x.llega_con.monto)}: llevá cambio</div>}
            {p.cambio && <div style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 12, ...MAL, fontSize: 14.5, fontWeight: 700 }}>{ret ? "La oficina canceló este retiro. Consultá antes de ir." : "La oficina cambió este envío. Consultá antes de entregarlo."}</div>}
            <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
              <a href={waze} target="_blank" rel="noreferrer" className="rp-tocar rp-link"><Ic d={I.waze} s={21} /><span>Waze</span></a>
              <a href={`https://www.google.com/maps/dir/?api=1&destination=${destino}`} target="_blank" rel="noreferrer" className="rp-tocar rp-link"><Ic d={I.mapa} s={21} /><span>Google Maps</span></a>
              {tel && <a href={`tel:+${tel}`} className="rp-tocar rp-link"><Ic d={I.tel} s={21} /><span>Llamar</span></a>}
              {tel && <a href={`https://wa.me/${tel}?text=${encodeURIComponent(aviso)}`} target="_blank" rel="noreferrer" className="rp-tocar rp-link"><Ic d={I.enviar} s={21} /><span>Avisar que voy</span></a>}
            </div>
            <button disabled={ocupado} onClick={() => onEntregar(p)} className="rp-tocar" style={{ width: "100%", height: 56, borderRadius: 15, border: "none", background: VERDE, color: "#fff", fontSize: 18, fontWeight: 800, fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}><Ic d={I.ok} w={3} />{ret ? "Retirado" : "Entregado"}</button>
            <button disabled={ocupado} onClick={() => onNoPude(p)} className="rp-tocar" style={{ width: "100%", height: 46, marginTop: 6, borderRadius: 14, border: "none", background: "transparent", color: GRIS, fontSize: 15, fontWeight: 700, fontFamily: "inherit" }}>{ret ? "No pude retirar" : "No pude entregar"}</button>
          </div>
        )}
      </article>
    );
  });
}

export default function Reparto({ params }) {
  const { token } = params;
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("cargar");
  const [sel, setSel] = useState(() => new Set());
  const [zona, setZona] = useState(null);
  const [hoja, setHoja] = useState(null); // { tipo: "entregar" | "nopude" | "cierre", parada | cierre }
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");
  const [reloj, setReloj] = useState(() => Date.now());
  const primera = useRef(true);
  const yaTildados = useRef(new Set()); // lo que la oficina le dio y ya se le tildó solo una vez
  const cola = useRef({ enviando: false, proximo: null }); // cambios de orden: de a uno, el último gana
  const [ordenando, setOrdenando] = useState(false);
  // Claro u oscuro: lo elige el repartidor y queda guardado en su teléfono (si nunca eligió, sigue al sistema).
  const [tema, setTema] = useState("claro");
  useEffect(() => {
    let t = null;
    try { t = localStorage.getItem("reparto-tema"); } catch {}
    if (t !== "claro" && t !== "oscuro") t = window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "oscuro" : "claro";
    setTema(t);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.rpTema = tema;
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", tema === "oscuro" ? "#0B1220" : "#F3F4F6");
  }, [tema]);
  // Avisos al teléfono: a las 9 si hay envíos para el día, y cuando se suma uno para hoy.
  const [avisos, setAvisos] = useState(null); // null = este teléfono no puede · "no" · "si"
  useEffect(() => {
    if (!CLAVE_PUSH || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
    navigator.serviceWorker.register("/sw-reparto.js").then((reg) => reg.pushManager.getSubscription()).then((sub) => setAvisos(sub && Notification.permission === "granted" ? "si" : "no")).catch(() => {});
  }, []);
  const activarAvisos = async () => {
    if (avisos === "si") return avisar("Los avisos ya están activados");
    try {
      if ((await Notification.requestPermission()) !== "granted") return avisar("Permití las notificaciones desde los ajustes del teléfono");
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveBinaria(CLAVE_PUSH) }));
      const r = await fetch(`/api/reparto/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "push", subscription: sub.toJSON() }) });
      if (!r.ok) throw new Error();
      setAvisos("si");
      avisar("Avisos activados");
    } catch { avisar("No se pudieron activar los avisos"); }
  };
  const cambiarTema = () => setTema((t) => { const n = t === "oscuro" ? "claro" : "oscuro"; try { localStorage.setItem("reparto-tema", n); } catch {} return n; });

  const traer = useCallback(async () => {
    try {
      const r = await fetch(`/api/reparto/${token}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setError(j.error === "link_invalido" ? "Este link ya no sirve. Pedile uno nuevo a la oficina." : "No se pudo cargar"); return; }
      if (cola.current.enviando) return; // hay un cambio de orden en camino: su respuesta trae lo último
      setError(""); setD(j);
      // Lo que la oficina le dio para hoy (o quedó de antes) aparece ya tildado: con un toque arma la ruta.
      // Se tilda una sola vez: si lo destilda a mano, no vuelve a marcarse.
      const suyos = (j.pendientes || []).filter((e) => e.asignado && (!e.dia || e.dia <= j.hoy)).map((e) => `${e.base}:${e.id}`).filter((k) => !yaTildados.current.has(k));
      if (suyos.length) { suyos.forEach((k) => yaTildados.current.add(k)); setSel((s0) => new Set([...s0, ...suyos])); }
      if (primera.current) { primera.current = false; if (j.viaje?.paradas?.length) setTab("ruta"); }
    } catch { if (!d) setError("Sin conexión. Probá de nuevo."); }
  }, [token]);

  useEffect(() => {
    traer();
    const t = setInterval(() => { setReloj(Date.now()); if (document.visibilityState === "visible") traer(); }, 60000);
    const alVolver = () => { if (document.visibilityState === "visible") traer(); };
    document.addEventListener("visibilitychange", alVolver);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", alVolver); };
  }, [traer]);

  const avisar = (t) => { setAviso(t); setTimeout(() => setAviso(""), 3200); };
  const accion = async (cuerpo) => {
    setOcupado(true);
    try {
      const r = await fetch(`/api/reparto/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
      const j = await r.json();
      if (!r.ok) { avisar(j.error || "No se pudo"); return null; }
      setD(j);
      if (j.aviso) avisar(j.aviso);
      return j;
    } catch { avisar("Sin conexión"); return null; } finally { setOcupado(false); }
  };

  // Cambiar el orden a mano. La pantalla se acomoda en el momento (lista, números del mapa, horarios
  // estimados en línea recta) y el recorrido exacto por calles llega con la respuesta del servidor.
  // Los cambios se mandan de a uno: si se arrastra otra vez antes de la respuesta, se manda después y
  // solo se muestra la última (dos a la vez podían dejar el orden mezclado).
  const reordenar = (ids) => {
    setD((x) => {
      const v = x?.viaje;
      if (!v) return x;
      const hechasV = v.paradas.filter((p) => p.estado !== "cargado").sort((a, b) => String(a.resuelto_at).localeCompare(String(b.resuelto_at)));
      const nuevas = ids.map((id) => v.paradas.find((p) => p.id === id && p.estado === "cargado")).filter(Boolean);
      if (nuevas.length !== v.paradas.length - hechasV.length) return x;
      const llegada = {};
      let desde = [...hechasV].reverse().find(ubicada) || x.oficina;
      for (const p of nuevas) {
        if (!ubicada(p)) continue;
        if (ubicada(desde)) { const m = Math.round(recta(desde, p) * 1.35); llegada[p.id] = { m, s: Math.round(m / (22000 / 3600)) }; }
        desde = p;
      }
      const dibujo = [x.oficina, ...hechasV, ...nuevas].filter(ubicada).map((p) => [p.lat, p.lng]);
      return { ...x, viaje: { ...v, paradas: [...hechasV, ...nuevas], ruta: { ...(v.ruta || {}), llegada, dibujo } } };
    });
    cola.current.proximo = ids;
    if (!cola.current.enviando) despacharOrden();
  };
  const despacharOrden = async () => {
    const c = cola.current;
    c.enviando = true; setOrdenando(true);
    let ultimo = null, falla = "";
    while (c.proximo) {
      const ids = c.proximo;
      c.proximo = null;
      try {
        const r = await fetch(`/api/reparto/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "reordenar", ids }) });
        const j = await r.json();
        if (r.ok) ultimo = j; else { ultimo = null; falla = j.error || "No se pudo cambiar el orden"; c.proximo = null; }
      } catch { ultimo = null; falla = "Sin conexión: el orden no se guardó"; c.proximo = null; }
    }
    c.enviando = false; setOrdenando(false);
    if (ultimo) setD(ultimo); else { avisar(falla); traer(); }
  };

  const paradas = d?.viaje?.paradas || [];
  const faltan = paradas.filter((p) => p.estado === "cargado");
  const hechas = paradas.filter((p) => p.estado !== "cargado");

  // Hora estimada de llegada a cada parada que falta: sale ahora, suma el viaje de cada tramo y unos
  // minutos por entrega; si llega antes de que abra la franja del cliente, espera.
  const llegadas = useMemo(() => {
    const ahora = new Date(reloj);
    let t = ahora.getHours() * 60 + ahora.getMinutes();
    const m = {};
    for (const p of faltan) {
      const tr = d?.viaje?.ruta?.llegada?.[p.id];
      t += tr ? tr.s / 60 : 15;
      const ini = inicioFranja(p.datos.franja);
      if (ini != null && t < ini) t = ini;
      m[p.id] = t;
      t += 8;
    }
    return m;
  }, [d, reloj]);

  if (error && !d) return <Pantalla><div style={{ padding: "30vh 28px 0", textAlign: "center", fontSize: 17, fontWeight: 700, color: TINTA, lineHeight: 1.4 }}>{error}<div><button onClick={traer} className="rp-tocar" style={{ marginTop: 18, height: 50, padding: "0 26px", borderRadius: 14, border: "none", background: FUERTE, color: SOBRE, fontSize: 16, fontWeight: 800, fontFamily: "inherit" }}>Reintentar</button></div></div></Pantalla>;
  if (!d) return <Pantalla><div style={{ padding: "22px 16px" }}>{[0, 1, 2, 3].map((i) => <div key={i} className="rp-late" style={{ height: i ? 92 : 200, borderRadius: 16, background: LINEA, marginBottom: 12 }} />)}</div></Pantalla>;

  const pend = d.pendientes || [];
  const zonasHay = [...new Set(pend.map((e) => e.zona || "Sin ubicar"))];
  const pendVista = zona ? pend.filter((e) => (e.zona || "Sin ubicar") === zona) : pend;
  const porDia = {};
  for (const e of pendVista) (porDia[e.dia || ""] = porDia[e.dia || ""] || []).push(e);
  const dias = Object.keys(porDia).sort((a, b) => (a || "9999").localeCompare(b || "9999"));
  const clave = (e) => `${e.base}:${e.id}`;
  const tildar = (e) => setSel((s) => { const n = new Set(s); n.has(clave(e)) ? n.delete(clave(e)) : n.add(clave(e)); return n; });
  const elegidos = pend.filter((e) => sel.has(clave(e)));

  const cargar = async () => {
    const j = await accion({ accion: "cargar", items: elegidos.map((e) => ({ base: e.base, id: e.id })) });
    if (j) { setSel(new Set()); setTab("ruta"); window.scrollTo(0, 0); }
  };
  const kmRuta = (d.viaje?.ruta?.metros || 0) / 1000;
  const ultimaLlegada = faltan.length ? llegadas[faltan[faltan.length - 1].id] : null;
  const irAParada = (id) => { const el = document.getElementById(`parada-${id}`); if (el) el.scrollIntoView({ behavior: "smooth", block: "center" }); };
  // El mapa es uno solo para Cargar y Ruta: cada solapa le pasa sus puntos.
  const mapa = tab === "cargar" && pend.length ? { puntos: pendVista.map((e) => ({ id: clave(e), lat: e.lat, lng: e.lng, texto: sel.has(clave(e)) ? "✓" : e.base === "retiro" ? "R" : "", color: colorZona(e.zona) })), onTocar: (id) => { const e = pend.find((x) => clave(x) === id); if (e) tildar(e); } }
    : tab === "ruta" && paradas.length ? { linea: d.viaje.ruta?.dibujo, puntos: paradas.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, texto: p.estado === "cargado" ? String(faltan.indexOf(p) + 1) : p.estado === "entregado" ? "✓" : "✕", color: colorZona(p.datos.zona), apagado: p.estado !== "cargado" })), onTocar: irAParada }
    : null;

  return (
    <Pantalla>
      <header style={{ padding: "calc(14px + env(safe-area-inset-top)) 18px 10px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: GRIS }}>{diaTxt(d.hoy, d.hoy).replace("Hoy · ", "")}</div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: TINTA, letterSpacing: "-0.02em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Hola, {d.repartidor.nombre}</h1>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
          {d.repartidor.prueba && <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.06em", padding: "5px 9px", borderRadius: 8, ...AVISO }}>PRUEBA</span>}
          {avisos && <button onClick={activarAvisos} aria-label={avisos === "si" ? "Avisos activados" : "Activar avisos"} className="rp-tocar" style={{ width: 44, height: 44, borderRadius: 22, border: `1.5px solid ${avisos === "si" ? VERDE : LINEA}`, background: CARTA, color: avisos === "si" ? VERDE : TINTA, display: "flex", alignItems: "center", justifyContent: "center" }}><Ic d={I.campana} s={20} /></button>}
          <button onClick={cambiarTema} aria-label={tema === "oscuro" ? "Pasar a modo claro" : "Pasar a modo oscuro"} className="rp-tocar" style={{ width: 44, height: 44, borderRadius: 22, border: `1.5px solid ${LINEA}`, background: CARTA, color: TINTA, display: "flex", alignItems: "center", justifyContent: "center" }}><Ic d={tema === "oscuro" ? I.sol : I.luna} s={20} /></button>
        </div>
      </header>

      <main style={{ padding: "4px 14px calc(150px + env(safe-area-inset-bottom))" }}>
        <Mapa oculto={!mapa} oficina={d.oficina} linea={mapa?.linea} puntos={mapa?.puntos || []} onTocar={mapa?.onTocar} />
        {tab === "cargar" && (
          <>
            {pend.length === 0 ? (
              <Vacio titulo="No hay envíos para cargar" sub="Cuando un cliente coordine un envío a domicilio aparece acá." />
            ) : (
              <>
                {zonasHay.length > 1 && (
                  <div style={{ display: "flex", gap: 8, overflowX: "auto", padding: "12px 2px 2px", margin: "0 -2px" }} className="rp-sinbarra">
                    <button onClick={() => setZona(null)} className="rp-tocar rp-chip" style={{ background: !zona ? FUERTE : CARTA, color: !zona ? SOBRE : TINTA, borderColor: !zona ? FUERTE : LINEA }}>Todas {pend.length}</button>
                    {zonasHay.map((z) => <button key={z} onClick={() => setZona(zona === z ? null : z)} className="rp-tocar rp-chip" style={{ background: zona === z ? colorZona(z) : CARTA, color: zona === z ? "#fff" : TINTA, borderColor: zona === z ? colorZona(z) : LINEA }}><span style={{ width: 9, height: 9, borderRadius: 5, background: zona === z ? "#fff" : colorZona(z), display: "inline-block" }} />{z} {pend.filter((e) => (e.zona || "Sin ubicar") === z).length}</button>)}
                  </div>
                )}
                {dias.map((dia) => (
                  <section key={dia || "sin"}>
                    <h3 style={{ margin: "20px 4px 10px", fontSize: 16, fontWeight: 800, color: dia && dia < d.hoy ? ROJO : TINTA, display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}><span>{diaTxt(dia, d.hoy)}</span><span style={{ fontSize: 13, fontWeight: 700, color: GRIS }}>{cuenta(porDia[dia])}</span></h3>
                    {porDia[dia].sort((a, b) => (b.asignado ? 1 : 0) - (a.asignado ? 1 : 0) || (inicioFranja(a.franja) ?? 9999) - (inicioFranja(b.franja) ?? 9999)).map((e) => {
                      const on = sel.has(clave(e));
                      return (
                        <button key={clave(e)} onClick={() => tildar(e)} aria-pressed={on} className="rp-tocar" style={{ width: "100%", textAlign: "left", display: "flex", gap: 12, alignItems: "flex-start", padding: 14, marginBottom: 10, borderRadius: 16, border: `2px solid ${on ? VERDE : "transparent"}`, background: CARTA, boxShadow: "var(--sombra)", fontFamily: "inherit", color: TINTA }}>
                          <span style={{ width: 30, height: 30, borderRadius: 15, flexShrink: 0, marginTop: 2, border: `2px solid ${on ? VERDE : "var(--linea2)"}`, background: on ? VERDE : CARTA, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>{on && <Ic d={I.ok} s={17} w={3.2} />}</span>
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "6px 8px", alignItems: "center", marginBottom: 8 }}>
                              <span className="rp-hora"><Ic d={I.reloj} s={16} w={2.4} />{e.franja ? `${franjaCorta(e.franja)} hs` : "Sin horario"}</span>
                              {e.base === "retiro" ? (llevarTxt(e.llevar) ? <span className="rp-pill" style={RETIRO}>Llevar {llevarTxt(e.llevar)}</span> : null) : <Cobro d={e} />}
                            </span>
                            <span style={{ display: "block", fontSize: 16.5, fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.cliente}</span>
                            <span style={{ display: "block", fontSize: 14.5, color: "var(--tinta2)", margin: "3px 0 8px", lineHeight: 1.35 }}>{e.calle}{e.localidad ? ` · ${e.localidad}` : ""}</span>
                            <span style={{ display: "flex", flexWrap: "wrap", gap: "6px 10px", alignItems: "center" }}>
                              {e.asignado && <span style={{ display: "inline-flex", alignItems: "center", height: 22, padding: "0 9px", borderRadius: 11, fontSize: 12, fontWeight: 800, background: FUERTE, color: SOBRE }}>Para vos</span>}
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, fontWeight: 700, color: colorZona(e.zona) }}><span style={{ width: 9, height: 9, borderRadius: 5, background: colorZona(e.zona) }} />{e.zona || "Sin ubicar"}</span>
                              <span style={{ fontSize: 12.5, fontWeight: 600, color: GRIS }}>{e.base === "retiro" ? (e.bultos ? `Retirar ${cajasTxt(e.bultos)}` : "Retirar la carga") : <>{e.bultos} {e.bultos === 1 ? "bulto" : "bultos"}{e.kg ? ` · ${plata(e.kg, e.kg % 1 ? 1 : 0)} kg` : ""}</>}</span>
                              <Marca base={e.base} codigo={e.codigo} />
                            </span>
                            {e.intento && <span style={{ display: "block", marginTop: 8, fontSize: 13, fontWeight: 700, color: AMBAR }}>Ya se intentó: {e.intento.motivo}</span>}
                          </span>
                        </button>
                      );
                    })}
                  </section>
                ))}
              </>
            )}
          </>
        )}

        {tab === "ruta" && (
          <>
            {paradas.length === 0 ? (
              <Vacio titulo="Todavía no cargaste nada" sub="Marcá lo que subiste al auto y te armo la ruta." boton="Ver qué hay para cargar" onBoton={() => setTab("cargar")} />
            ) : (
              <>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, margin: "12px 4px 12px" }}>
                  <div style={{ fontSize: 14.5, fontWeight: 700, color: TINTA, fontVariantNumeric: "tabular-nums" }}>
                    {faltan.length ? `${faltan.length} ${faltan.length === 1 ? "parada" : "paradas"}` : paradas.some((p) => p.base === "retiro") ? "Todo hecho" : "Todo entregado"}{kmRuta > 0 ? ` · ${plata(kmRuta, 1)} km` : ""}{ultimaLlegada != null ? ` · terminás ≈ ${hhmm(ultimaLlegada)}` : ""}
                  </div>
                  {faltan.length > 1 && <button disabled={ocupado || ordenando} onClick={() => accion({ accion: "ordenar" })} className="rp-tocar rp-chip" style={{ background: CARTA, color: TINTA, borderColor: LINEA }}><Ic d={I.orden} s={15} />Ordenar</button>}
                </div>

                <Paradas faltan={faltan} llegadas={llegadas} hoy={d.hoy} quien={d.repartidor.nombre} ocupado={ocupado || ordenando} fijo={ocupado} onEntregar={(p) => setHoja({ tipo: "entregar", parada: p })} onNoPude={(p) => setHoja({ tipo: "nopude", parada: p })} onReordenar={reordenar} />

                {faltan.length === 0 && (
                  <button disabled={ocupado} onClick={async () => { const j = await accion({ accion: "terminar" }); if (j?.cierre) { setHoja({ tipo: "cierre", cierre: j.cierre }); setTab("plata"); } }} className="rp-tocar" style={{ width: "100%", height: 60, borderRadius: 16, border: "none", background: FUERTE, color: SOBRE, fontSize: 18, fontWeight: 800, fontFamily: "inherit", marginBottom: 14 }}>{ocupado ? "Cerrando…" : "Terminar viaje"}</button>
                )}

                {hechas.length > 0 && <h3 style={{ margin: "18px 4px 8px", fontSize: 13, fontWeight: 800, color: GRIS }}>Hechas</h3>}
                {hechas.map((p) => (
                  <div key={p.id} id={`parada-${p.id}`} style={{ display: "flex", gap: 12, alignItems: "center", background: CARTA, borderRadius: 14, padding: "12px 14px", marginBottom: 8, opacity: 0.85 }}>
                    <span style={{ width: 30, height: 30, borderRadius: 15, flexShrink: 0, ...(p.estado === "entregado" ? OK : MAL), display: "flex", alignItems: "center", justifyContent: "center" }}><Ic d={p.estado === "entregado" ? I.ok : I.x} s={16} w={3} /></span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 15, fontWeight: 700, color: TINTA, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.datos.cliente}</div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: GRIS }}>{p.base === "retiro"
                        ? [p.estado === "entregado" ? `Retiraste${p.cajas ? ` ${cajasTxt(p.cajas)}` : ""}` : `No retirado: ${motivoTxt(p.motivo)}`, p.pagos?.length ? `dejaste ${montos(p.pagos)}` : p.cobros?.length ? `volvés con ${montos(p.cobros)}` : ""].filter(Boolean).join(" · ")
                        : p.estado === "entregado" ? (p.cobros?.length ? `Cobraste ${p.cobros.map((c) => `${c.moneda === "ARS" ? "$" : "USD"} ${plata(c.monto, c.monto % 1 ? 2 : 0)}`).join(" + ")}` : p.datos.pagado ? "Ya estaba pago" : "Sin cobrar") : `No entregado: ${motivoTxt(p.motivo)}`}</div>
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 700, color: GRIS, fontVariantNumeric: "tabular-nums" }}>{p.resuelto_at ? new Date(p.resuelto_at).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false }) : ""}</span>
                  </div>
                ))}
              </>
            )}
          </>
        )}

        {tab === "plata" && (
          <>
            <div style={{ background: FUERTE, color: SOBRE, borderRadius: 18, padding: 18, marginBottom: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 700, opacity: 0.7 }}>Efectivo para rendir en la oficina</div>
              {d.plata.rendir.USD > 0 || d.plata.rendir.ARS > 0 ? (
                <div style={{ display: "flex", gap: 22, marginTop: 8, flexWrap: "wrap" }}>
                  {d.plata.rendir.USD > 0 && <div style={{ fontSize: 30, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{usd(d.plata.rendir.USD)}</div>}
                  {d.plata.rendir.ARS > 0 && <div style={{ fontSize: 30, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>$ {plata(d.plata.rendir.ARS)}</div>}
                </div>
              ) : <div style={{ fontSize: 22, fontWeight: 800, marginTop: 8 }}>Nada pendiente</div>}
            </div>
            {(() => {
              const debe = d.plata.viajes.filter((v) => !v.pagado).reduce((a, v) => a + v.pago, 0);
              return (
                <div style={{ background: CARTA, borderRadius: 18, padding: 18, marginBottom: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: GRIS }}>Te deben por viajes</div>
                    <div style={{ fontSize: 26, fontWeight: 800, color: TINTA, fontVariantNumeric: "tabular-nums" }}>$ {plata(debe)}</div>
                  </div>
                  {d.repartidor.tarifa_km_ars > 0 && <div style={{ textAlign: "right", fontSize: 13, fontWeight: 700, color: GRIS }}>$ {plata(d.repartidor.tarifa_km_ars)}<br />por km</div>}
                </div>
              );
            })()}
            {d.plata.viajes.length > 0 && <h3 style={{ margin: "18px 4px 8px", fontSize: 13, fontWeight: 800, color: GRIS }}>Viajes</h3>}
            {d.plata.viajes.map((v) => (
              <div key={v.id} style={{ display: "flex", alignItems: "center", gap: 12, background: CARTA, borderRadius: 14, padding: "13px 14px", marginBottom: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15.5, fontWeight: 800, color: TINTA }}>{diaTxt(v.fecha, d.hoy).replace(/^(Hoy|Atrasado) · /, "").replace(/^./, (c) => c.toUpperCase())}</div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: GRIS, fontVariantNumeric: "tabular-nums" }}>{[v.entregas || !v.retiros ? cuantos(v.entregas, "entrega", "entregas") : "", v.retiros ? cuantos(v.retiros, "retiro", "retiros") : ""].filter(Boolean).join(" · ")} · {plata(v.km, 1)} km</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 16, fontWeight: 800, color: TINTA, fontVariantNumeric: "tabular-nums" }}>$ {plata(v.pago)}</div>
                  <div style={{ fontSize: 12, fontWeight: 800, color: v.pagado ? VERDE : AMBAR }}>{v.pagado ? "Pagado" : "Pendiente"}</div>
                </div>
              </div>
            ))}
          </>
        )}
      </main>

      {tab === "cargar" && elegidos.length > 0 && (
        <div style={{ position: "fixed", left: 0, right: 0, bottom: "calc(74px + env(safe-area-inset-bottom))", padding: "0 14px", zIndex: 500 }}>
          <button disabled={ocupado} onClick={cargar} className="rp-tocar" style={{ width: "100%", height: 58, borderRadius: 16, border: "none", background: VERDE, color: "#fff", fontSize: 18, fontWeight: 800, fontFamily: "inherit", boxShadow: "0 8px 24px rgba(22,163,74,.4)" }}>{ocupado ? "Armando la ruta…" : elegidos.every((e) => e.base === "retiro") ? `Sumar ${cuantos(elegidos.length, "retiro", "retiros")} a mi ruta` : `Cargué ${cuenta(elegidos).replace(" · ", " + ")}`}</button>
        </div>
      )}

      <nav style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 600, background: "var(--barra)", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)", borderTop: `1px solid ${LINEA}`, display: "grid", gridTemplateColumns: "1fr 1fr 1fr", padding: "6px 8px calc(6px + env(safe-area-inset-bottom))" }}>
        {[["cargar", "Cargar", I.caja, pend.length], ["ruta", "Ruta", I.ruta, faltan.length], ["plata", "Cuentas", I.cuentas, 0]].map(([k, l, ic, n]) => (
          <button key={k} onClick={() => { setTab(k); window.scrollTo(0, 0); }} aria-current={tab === k ? "page" : undefined} className="rp-tocar" style={{ height: 56, border: "none", background: "transparent", color: tab === k ? TINTA : "#9CA3AF", fontFamily: "inherit", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, position: "relative" }}>
            <span style={{ position: "relative" }}><Ic d={ic} s={24} w={tab === k ? 2.4 : 2} />{n > 0 && <span style={{ position: "absolute", top: -6, right: -13, minWidth: 18, height: 18, padding: "0 5px", boxSizing: "border-box", borderRadius: 9, background: k === "ruta" ? VERDE : FUERTE, color: k === "ruta" ? "#fff" : SOBRE, fontSize: 11, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{n}</span>}</span>
            <span style={{ fontSize: 12, fontWeight: tab === k ? 800 : 600 }}>{l}</span>
          </button>
        ))}
      </nav>

      {hoja?.tipo === "entregar" && hoja.parada.base === "retiro" && <HojaRetirar parada={hoja.parada} ocupado={ocupado} onCerrar={() => setHoja(null)} onGuardar={async (x) => { const j = await accion({ accion: "entregar", parada_id: hoja.parada.id, ...x }); if (j) { setHoja(null); avisar("Retiro guardado"); } }} />}
      {hoja?.tipo === "entregar" && hoja.parada.base !== "retiro" && <HojaEntregar parada={hoja.parada} ocupado={ocupado} onCerrar={() => setHoja(null)} onGuardar={async (x) => { const j = await accion({ accion: "entregar", parada_id: hoja.parada.id, ...x }); if (j) { setHoja(null); avisar("Entrega guardada"); } }} />}
      {hoja?.tipo === "nopude" && <HojaNoPude parada={hoja.parada} ocupado={ocupado} onCerrar={() => setHoja(null)} onGuardar={async (x) => { const j = await accion({ accion: "no_entregado", parada_id: hoja.parada.id, ...x }); if (j) setHoja(null); }} onQuitar={async () => { const j = await accion({ accion: "quitar", parada_id: hoja.parada.id }); if (j) setHoja(null); }} />}
      {hoja?.tipo === "cierre" && (
        <Hoja titulo="Viaje terminado" onCerrar={() => setHoja(null)}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
            <div style={{ background: FONDO, borderRadius: 14, padding: 16 }}><div style={{ fontSize: 13, fontWeight: 700, color: GRIS }}>Recorrido</div><div style={{ fontSize: 26, fontWeight: 800, color: TINTA, fontVariantNumeric: "tabular-nums" }}>{plata(hoja.cierre.km, 1)} km</div></div>
            <div style={{ background: FONDO, borderRadius: 14, padding: 16 }}><div style={{ fontSize: 13, fontWeight: 700, color: GRIS }}>Te corresponde</div><div style={{ fontSize: 26, fontWeight: 800, color: TINTA, fontVariantNumeric: "tabular-nums" }}>$ {plata(hoja.cierre.pago)}</div></div>
          </div>
          <button onClick={() => setHoja(null)} className="rp-tocar" style={{ width: "100%", height: 56, borderRadius: 16, border: "none", background: FUERTE, color: SOBRE, fontSize: 17, fontWeight: 800, fontFamily: "inherit" }}>Listo</button>
        </Hoja>
      )}

      {aviso && <div role="status" style={{ position: "fixed", left: 16, right: 16, top: "calc(14px + env(safe-area-inset-top))", zIndex: 1100, padding: "14px 16px", borderRadius: 14, background: FUERTE, color: SOBRE, fontSize: 15, fontWeight: 700, textAlign: "center", boxShadow: "0 10px 30px rgba(0,0,0,.3)" }}>{aviso}</div>}
    </Pantalla>
  );
}

function Vacio({ titulo, sub, boton, onBoton }) {
  return (
    <div style={{ textAlign: "center", padding: "18vh 24px 0" }}>
      <div style={{ width: 64, height: 64, borderRadius: 20, background: CARTA, color: "#9CA3AF", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px" }}><Ic d={I.caja} s={30} /></div>
      <div style={{ fontSize: 19, fontWeight: 800, color: TINTA }}>{titulo}</div>
      <div style={{ fontSize: 15, fontWeight: 600, color: GRIS, marginTop: 6, lineHeight: 1.4 }}>{sub}</div>
      {boton && <button onClick={onBoton} className="rp-tocar" style={{ marginTop: 20, height: 52, padding: "0 24px", borderRadius: 14, border: "none", background: FUERTE, color: SOBRE, fontSize: 16, fontWeight: 800, fontFamily: "inherit" }}>{boton}</button>}
    </div>
  );
}

function Pantalla({ children }) {
  return (
    <div style={{ minHeight: "100dvh", background: FONDO, fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif", color: TINTA, maxWidth: 560, margin: "0 auto", WebkitTapHighlightColor: "transparent" }}>
      {/* Con dangerouslySetInnerHTML: las comillas del CSS se escapan distinto en el servidor y rompen la hidratación. */}
      <style dangerouslySetInnerHTML={{ __html: `
        html{--tinta:#111827;--tinta2:#374151;--gris:#6B7280;--linea:#E5E7EB;--linea2:#D1D5DB;--fondo:#F3F4F6;--carta:#FFFFFF;--campo:#FFFFFF;--fuerte:#111827;--sobre:#FFFFFF;--apagado:#D1D5DB;--ambar:#B45309;--rojo:#DC2626;--barra:rgba(255,255,255,.96);--ok-f:#DCFCE7;--ok-t:#166534;--av-f:#FEF3C7;--av-t:#92400E;--mal-f:#FEE2E2;--mal-t:#991B1B;--ret-f:#EDE9FE;--ret-t:#5B21B6;--sombra:0 1px 2px rgba(17,24,39,.06);color-scheme:light}
        html[data-rp-tema="oscuro"]{--tinta:#F9FAFB;--tinta2:#D1D5DB;--gris:#9CA3AF;--linea:#2B3648;--linea2:#4B5563;--fondo:#0B1220;--carta:#172033;--campo:#0F1727;--fuerte:#F9FAFB;--sobre:#111827;--apagado:#374151;--ambar:#FBBF24;--rojo:#F87171;--barra:rgba(15,23,39,.95);--ok-f:rgba(34,197,94,.18);--ok-t:#86EFAC;--av-f:rgba(251,191,36,.16);--av-t:#FCD34D;--mal-f:rgba(248,113,113,.18);--mal-t:#FCA5A5;--ret-f:rgba(167,139,250,.2);--ret-t:#C4B5FD;--sombra:0 0 0 1px rgba(255,255,255,.04);color-scheme:dark}
        .leaflet-tile-pane{filter:saturate(.45) contrast(1.06) brightness(1.02)}
        html[data-rp-tema="oscuro"] .leaflet-tile-pane{filter:grayscale(1) invert(1) contrast(.82) brightness(1.15)}
        html,body{background:${FONDO}}
        .leaflet-container{touch-action:pan-y}
        .rp-mapa .maplibregl-canvas{outline:none}
        .rp-mapa-quieto .maplibregl-canvas-container,.rp-mapa-quieto .maplibregl-canvas{touch-action:pan-y!important;cursor:default}
        .rp-mapa .maplibregl-marker{z-index:2}

        input::placeholder{color:var(--gris);opacity:.8}
        .rp-tocar{cursor:pointer;transition:transform 90ms ease,opacity 120ms ease;-webkit-user-select:none;user-select:none;touch-action:manipulation}
        .rp-tocar:active{transform:scale(0.97)}
        .rp-tocar:disabled{cursor:default}
        .rp-tocar:focus-visible{outline:3px solid #2563EB;outline-offset:2px}
        .rp-pill{display:inline-flex;align-items:center;gap:5px;height:30px;padding:0 11px;border-radius:15px;font-size:14px;font-weight:800;white-space:nowrap;font-variant-numeric:tabular-nums}
        .rp-chip{display:inline-flex;align-items:center;gap:6px;height:38px;padding:0 14px;border-radius:19px;border:1.5px solid;font-size:14px;font-weight:700;font-family:inherit;white-space:nowrap;flex-shrink:0}
        .rp-link{flex:1 1 0;min-width:0;height:66px;border-radius:14px;background:${FONDO};color:${TINTA};font-size:13px;font-weight:700;line-height:1.1;text-align:center;text-decoration:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px}
        .rp-flecha{width:42px;height:42px;border-radius:12px;border:1.5px solid ${LINEA};background:${CARTA};color:${TINTA};display:flex;align-items:center;justify-content:center}
        .rp-hora{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px;border-radius:10px;background:${FONDO};color:${TINTA};font-size:16px;font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap}
        .rp-sinbarra{scrollbar-width:none}.rp-sinbarra::-webkit-scrollbar{display:none}
        .rp-hoja{animation:rp-sube 220ms cubic-bezier(.2,.8,.2,1)}
        @keyframes rp-sube{from{transform:translateY(48px)}to{transform:none}}
        .rp-late{animation:rp-late 1.2s ease-in-out infinite alternate}
        @keyframes rp-late{from{opacity:.55}to{opacity:1}}
        .leaflet-container{font-family:inherit}
        @media (prefers-reduced-motion:reduce){.rp-hoja,.rp-late{animation:none}.rp-tocar{transition:none}}
      ` }} />
      {children}
    </div>
  );
}
