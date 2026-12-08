"use client";
// Mapa del viaje (08/12/2026): el recorrido del buque sobre un mapa de verdad, con los colores del
// portal. Se ven los países y, al acercar, las provincias y las ciudades. Pedido de Bautista: una
// sola vista (sin solapas) con la línea del recorrido y, donde está el buque, la ventanita "en vivo"
// con el mapa de VesselFinder (posición real del barco).
//
// Mapa: MapLibre + mosaicos gratuitos de OpenFreeMap (sin clave ni cupo). Todo se baja recién al
// abrir la ventana y se suelta al cerrarla, así el portal no carga nada de esto mientras tanto.
// Si el navegador no puede dibujarlo (sin WebGL) o los mosaicos no responden, avisa con onFalla y
// la ventana muestra el dibujo fijo (MapaRecorrido).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "maplibre-gl/dist/maplibre-gl.css";
import { urlMapaBuque } from "../../../lib/buque";
import { nombrePuerto, horaPuerto } from "../../../lib/ruta-maritima";
import { useT } from "../../../lib/i18n-portal";

const ORO = "#E8D098", MAR = "#0A1730", TIERRA = "#1C2F50";
const MOSAICOS = "https://tiles.openfreemap.org";
// Ventanita en vivo: lo justo para que entren la ficha del buque de VesselFinder y el barco debajo.
const ANCHO_LENTE = (celu) => (celu ? 296 : 400), ALTO_LENTE = (celu) => (celu ? 214 : 280);
const linea = (pts) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pts } });

const estilo = (lang, datos) => {
  const nombre = ["coalesce", ["get", `name:${lang}`], ["get", "name:latin"], ["get", "name"]];
  const halo = { "text-halo-color": "rgba(8,18,38,0.9)", "text-halo-width": 1.3 };
  const redondo = { "line-cap": "round", "line-join": "round" };
  return {
    version: 8,
    glyphs: `${MOSAICOS}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      base: { type: "vector", url: `${MOSAICOS}/planet` },
      falta: { type: "geojson", data: datos.falta },
      hecho: { type: "geojson", data: datos.hecho },
      paradas: { type: "geojson", data: datos.paradas },
    },
    layers: [
      { id: "tierra", type: "background", paint: { "background-color": TIERRA } },
      { id: "agua", type: "fill", source: "base", "source-layer": "water", paint: { "fill-color": MAR, "fill-outline-color": "rgba(255,255,255,0.16)" } },
      { id: "provincias", type: "line", source: "base", "source-layer": "boundary", minzoom: 3,
        filter: ["all", ["==", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]],
        paint: { "line-color": "rgba(255,255,255,0.2)", "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.5, 8, 1.1], "line-dasharray": [3, 2] } },
      { id: "paises", type: "line", source: "base", "source-layer": "boundary",
        filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]], layout: { "line-join": "round" },
        paint: { "line-color": "rgba(255,255,255,0.42)", "line-width": ["interpolate", ["linear"], ["zoom"], 0, 0.6, 4, 1, 8, 1.8] } },
      { id: "ciudades-chicas", type: "symbol", source: "base", "source-layer": "place", minzoom: 6.5,
        filter: ["all", ["in", ["get", "class"], ["literal", ["city", "town"]]], [">", ["coalesce", ["get", "rank"], 99], 6]],
        layout: { "text-field": nombre, "text-font": ["Noto Sans Regular"], "text-size": 11, "text-max-width": 8, "symbol-sort-key": ["coalesce", ["get", "rank"], 99] },
        paint: { "text-color": "rgba(255,255,255,0.5)", ...halo } },
      { id: "ciudades", type: "symbol", source: "base", "source-layer": "place", minzoom: 4.2,
        filter: ["all", ["==", ["get", "class"], "city"], ["<=", ["coalesce", ["get", "rank"], 99], 6]],
        layout: { "text-field": nombre, "text-font": ["Noto Sans Regular"], "text-size": ["interpolate", ["linear"], ["zoom"], 4, 10.5, 8, 13.5], "text-max-width": 8, "symbol-sort-key": ["coalesce", ["get", "rank"], 99] },
        paint: { "text-color": "rgba(255,255,255,0.66)", ...halo } },
      { id: "provincias-n", type: "symbol", source: "base", "source-layer": "place", minzoom: 3.6, maxzoom: 8,
        filter: ["in", ["get", "class"], ["literal", ["state", "province"]]],
        layout: { "text-field": nombre, "text-font": ["Noto Sans Regular"], "text-transform": "uppercase", "text-letter-spacing": 0.1, "text-size": ["interpolate", ["linear"], ["zoom"], 3.6, 9.5, 7, 12.5], "text-max-width": 7, "symbol-sort-key": ["coalesce", ["get", "rank"], 99] },
        paint: { "text-color": "rgba(255,255,255,0.4)", ...halo } },
      { id: "paises-n", type: "symbol", source: "base", "source-layer": "place", maxzoom: 7,
        filter: ["==", ["get", "class"], "country"],
        layout: { "text-field": nombre, "text-font": ["Noto Sans Bold"], "text-transform": "uppercase", "text-letter-spacing": 0.14, "text-size": ["interpolate", ["linear"], ["zoom"], 1, 9.5, 4, 13, 7, 17], "text-max-width": 7, "symbol-sort-key": ["coalesce", ["get", "rank"], 99] },
        paint: { "text-color": "rgba(255,255,255,0.58)", ...halo } },
      // El viaje: lo que falta (punteado), lo navegado (dorado) y las paradas.
      { id: "falta", type: "line", source: "falta", layout: redondo, paint: { "line-color": "rgba(232,208,152,0.85)", "line-width": 2.6, "line-dasharray": [0.001, 2.3] } },
      { id: "hecho-brillo", type: "line", source: "hecho", layout: redondo, paint: { "line-color": ORO, "line-width": 11, "line-opacity": 0.18, "line-blur": 4 } },
      { id: "hecho", type: "line", source: "hecho", layout: redondo, paint: { "line-color": ORO, "line-width": 3.2 } },
      { id: "paradas", type: "circle", source: "paradas", paint: {
        "circle-radius": ["match", ["get", "tipo"], "escala", 4.2, 6.5],
        "circle-color": ["case", ["==", ["get", "tipo"], "destino"], "#ffffff", ["==", ["get", "tipo"], "origen"], MAR, ["get", "pasada"], ORO, MAR],
        "circle-stroke-color": ORO, "circle-stroke-width": ["match", ["get", "tipo"], "escala", 1.8, 2.6] } },
      { id: "paradas-n", type: "symbol", source: "paradas", filter: ["!=", ["get", "tipo"], "origen"], layout: {
        "text-field": ["case", ["has", "detalle"], ["format", ["get", "nombre"], {}, "\n", {}, ["get", "detalle"], { "font-scale": 0.82, "text-color": "rgba(255,255,255,0.72)" }], ["format", ["get", "nombre"], {}]],
        "text-font": ["Noto Sans Bold"], "text-size": ["match", ["get", "tipo"], "escala", 12, 13.5], "text-line-height": 1.25, "text-max-width": 7.5,
        "text-variable-anchor": ["top", "bottom", "left", "right"], "text-radial-offset": 0.8, "text-justify": "auto", "text-padding": 3,
        "symbol-sort-key": ["match", ["get", "tipo"], "escala", 2, 1] },
        paint: { "text-color": "#ffffff", "text-halo-color": "rgba(5,12,26,0.94)", "text-halo-width": 1.8 } },
      // El puerto de salida queda contra el borde derecho: su nombre va hacia la izquierda, sobre tierra.
      { id: "origen-n", type: "symbol", source: "paradas", filter: ["==", ["get", "tipo"], "origen"], layout: {
        "text-field": ["get", "nombre"], "text-font": ["Noto Sans Bold"], "text-size": 13.5, "text-max-width": 7.5,
        "text-variable-anchor": ["right", "top", "bottom", "left"], "text-radial-offset": 0.8, "text-justify": "auto", "text-padding": 3 },
        paint: { "text-color": "#ffffff", "text-halo-color": "rgba(5,12,26,0.94)", "text-halo-width": 1.8 } },
    ],
  };
};

// v: lo que devuelve armarViaje · viaje: { transbordo } · imo: con IMO se ofrece la ventanita en vivo
export default function MapaViaje({ v, viaje, imo, nombre, celu, onFalla }) {
  const { t, lang } = useT();
  const caja = useRef(null), mapa = useRef(null), lib = useRef(null);
  const [listo, setListo] = useState(false);
  const [vivo, setVivo] = useState(!!imo); // la ventanita en vivo abre sola
  const [lente, setLente] = useState(null); // nodo donde se dibuja la ventanita
  const [cargado, setCargado] = useState(false);
  const loc = lang === "zh" ? "zh-CN" : lang === "en" ? "en-US" : lang === "ru" ? "ru-RU" : "es-AR";

  const lons = v.pts.map((p) => p[0]), lats = v.pts.map((p) => p[1]);
  const marco = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
  const margen = celu ? { top: 46, bottom: 46, left: 54, right: 30 } : { top: 64, bottom: 56, left: 70, right: 70 };

  useEffect(() => {
    let sigue = true, map = null;
    (async () => {
      const gl = (() => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; } })();
      if (!gl) { onFalla?.(); return; }
      let ml;
      try { const m = await import("maplibre-gl"); ml = m.default?.Map ? m.default : m; } catch { onFalla?.(); return; }
      if (!sigue || !caja.current) return;
      const dia = (ms, clave) => horaPuerto(ms, clave).toLocaleDateString(loc, { day: "numeric", month: "short", timeZone: "UTC" });
      const n = v.paradas.length;
      const paradas = v.paradas.map((p, k) => ({
        type: "Feature", geometry: { type: "Point", coordinates: p.c },
        properties: {
          tipo: k === 0 ? "origen" : k === n - 1 ? "destino" : "escala", pasada: !!p.pasada,
          nombre: k === 0 && !v.conocido ? t("origin.china") : nombrePuerto(p.clave, lang),
          ...(k > 0 && k < n - 1 && p.llega ? { detalle: dia(p.llega, p.clave) } : {}),
        },
      }));
      if (v.escala) paradas.push({ type: "Feature", geometry: { type: "Point", coordinates: v.escala.c }, properties: { tipo: "escala", pasada: !!v.escala.pasada, nombre: t("mar2.tsTitle", { lugar: viaje?.transbordo?.lugar || "Brasil" }) } });
      try {
        map = new ml.Map({
          container: caja.current,
          style: estilo(lang, { falta: linea(v.falta), hecho: linea(v.hecho), paradas: { type: "FeatureCollection", features: paradas } }),
          bounds: marco, fitBoundsOptions: { padding: margen },
          minZoom: -0.3, maxZoom: 8.5, dragRotate: false, pitchWithRotate: false, touchPitch: false,
          attributionControl: { compact: true }, fadeDuration: 150,
        });
      } catch { onFalla?.(); return; }
      map.touchZoomRotate.disableRotation();
      // Si los mosaicos no llegan nunca, el mapa queda sin continentes: mejor el dibujo fijo.
      let llegoBase = false;
      map.on("data", (e) => { if (e.sourceId === "base" && (e.tile || e.isSourceLoaded)) llegoBase = true; });
      map.on("error", (e) => { if (!llegoBase && (e?.sourceId === "base" || e?.source?.id === "base")) onFalla?.(); });

      const el = document.createElement("button");
      el.type = "button"; el.className = "mv-nave"; el.setAttribute("aria-label", nombre || "");
      el.innerHTML = '<span class="mv-nave-halo"></span><span class="mv-nave-punto"></span>';
      if (imo) el.addEventListener("click", (ev) => { ev.stopPropagation(); setVivo((x) => !x); });
      else el.style.cursor = "default";
      new ml.Marker({ element: el }).setLngLat(v.nave).addTo(map);

      lib.current = ml; mapa.current = map; setListo(true);
    })();
    return () => { sigue = false; mapa.current = null; try { map?.remove(); } catch {} };
  }, []);

  // Ventanita en vivo: un globo pegado al buque con el mapa de VesselFinder adentro.
  useEffect(() => {
    const map = mapa.current, ml = lib.current;
    if (!listo || !map || !ml || !imo || !vivo) return;
    const nodo = document.createElement("div");
    // Con el tamaño puesto de entrada: el mapa elige hacia qué lado abrirla sabiendo cuánto ocupa.
    nodo.style.width = `${ANCHO_LENTE(celu)}px`; nodo.style.height = `${ALTO_LENTE(celu) + 43}px`;
    // Sin lado fijo: el mapa lo acomoda solo para que entre entero, aunque el buque esté contra un borde.
    const pop = new ml.Popup({ closeButton: false, closeOnClick: false, offset: 20, maxWidth: "none", className: "mv-lente", focusAfterOpen: false })
      .setLngLat(v.nave).setDOMContent(nodo).addTo(map);
    setCargado(false); setLente(nodo);
    // Si igual queda cortada contra un borde (buque pegado al costado en el celu), se corre el mapa lo justo.
    const cuadro = requestAnimationFrame(() => {
      const p = pop.getElement()?.getBoundingClientRect(), c = caja.current?.getBoundingClientRect();
      if (!p || !c) return;
      const aire = 10;
      const dx = p.left < c.left + aire ? p.left - c.left - aire : p.right > c.right - aire ? p.right - c.right + aire : 0;
      const dy = p.top < c.top + aire ? p.top - c.top - aire : p.bottom > c.bottom - aire ? p.bottom - c.bottom + aire : 0;
      if (dx || dy) map.panBy([dx, dy], { duration: 320 });
    });
    return () => { cancelAnimationFrame(cuadro); setLente(null); pop.remove(); };
  }, [listo, vivo, imo]);

  const acercar = (d) => { const m = mapa.current; if (m) m.easeTo({ zoom: m.getZoom() + d, duration: 280 }); };
  const todo = () => { const m = mapa.current; if (m) m.fitBounds(marco, { padding: margen, duration: 600 }); };
  const boton = { width: 40, height: 40, borderRadius: 12, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(12,24,46,0.86)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontFamily: "inherit", padding: 0, backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)" };
  const ico = (d) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;

  return <div className="mv" style={{ position: "absolute", inset: 0, background: MAR }}>
    <style>{`
      .mv .maplibregl-map{font-family:inherit}
      .mv-nave{width:34px;height:34px;padding:0;border:none;background:none;cursor:pointer}
      .mv-nave-punto{position:absolute;left:50%;top:50%;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:999px;background:${ORO};border:2px solid ${MAR};box-sizing:border-box;box-shadow:0 0 0 5px rgba(232,208,152,.28),0 0 16px rgba(232,208,152,.85)}
      .mv-nave-halo{position:absolute;left:50%;top:50%;width:52px;height:52px;margin:-26px 0 0 -26px;border-radius:999px;background:${ORO};pointer-events:none;animation:mvLate 2.6s ease-out infinite}
      @keyframes mvLate{0%{transform:scale(.4);opacity:.5}70%{transform:scale(1.15);opacity:0}100%{transform:scale(1.15);opacity:0}}
      @media (prefers-reduced-motion:reduce){.mv-nave-halo{animation:none;opacity:.22}}
      .mv-lente .maplibregl-popup-content{padding:0;background:#0F1D33;border:1.5px solid rgba(232,208,152,.75);border-radius:14px;overflow:hidden;box-shadow:0 18px 44px rgba(0,0,0,.6)}
      .mv-lente[class*="anchor-bottom"] .maplibregl-popup-tip{border-top-color:rgba(232,208,152,.85)}
      .mv-lente[class*="anchor-top"] .maplibregl-popup-tip{border-bottom-color:rgba(232,208,152,.85)}
      .mv-lente.maplibregl-popup-anchor-left .maplibregl-popup-tip{border-right-color:rgba(232,208,152,.85)}
      .mv-lente.maplibregl-popup-anchor-right .maplibregl-popup-tip{border-left-color:rgba(232,208,152,.85)}
      .mv .maplibregl-ctrl-attrib{background:rgba(12,24,46,.8);color:rgba(255,255,255,.72);font-size:10.5px}
      .mv .maplibregl-ctrl-attrib a{color:rgba(255,255,255,.85)}
      .mv .maplibregl-ctrl-attrib.maplibregl-compact{border-radius:12px}
      .mv .maplibregl-ctrl-attrib-button{filter:invert(1);background-color:transparent}
    `}</style>
    <div ref={caja} style={{ position: "absolute", inset: 0 }} />
    {listo && <div style={{ position: "absolute", bottom: 40, right: 12, display: "flex", flexDirection: "column", gap: 8, zIndex: 3 }}>
      <button type="button" onClick={() => acercar(1)} aria-label={t("mar2.mapZoomIn")} style={boton}>{ico(<path d="M12 5v14M5 12h14" />)}</button>
      <button type="button" onClick={() => acercar(-1)} aria-label={t("mar2.mapZoomOut")} style={boton}>{ico(<path d="M5 12h14" />)}</button>
      <button type="button" onClick={todo} aria-label={t("mar2.mapWhole")} style={boton}>{ico(<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />)}</button>
    </div>}
    {listo && imo && <button type="button" onClick={() => setVivo((x) => !x)} aria-pressed={vivo} style={{ position: "absolute", top: 12, left: 12, zIndex: 3, minHeight: 40, padding: "0 14px 0 12px", borderRadius: 999, border: `1px solid ${vivo ? ORO : "rgba(255,255,255,0.2)"}`, background: vivo ? "rgba(232,208,152,0.16)" : "rgba(12,24,46,0.86)", color: vivo ? ORO : "#fff", fontSize: 13.5, fontWeight: 800, fontFamily: "inherit", cursor: "pointer", display: "flex", alignItems: "center", gap: 8, backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)" }}>
      <span style={{ width: 8, height: 8, borderRadius: 999, background: ORO, boxShadow: "0 0 0 3px rgba(232,208,152,0.25)", display: "block" }} />{t("mar2.mapLive")}
    </button>}
    {lente && createPortal(<div style={{ width: ANCHO_LENTE(celu), color: "#fff" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, height: 43, boxSizing: "border-box", padding: "0 6px 0 12px" }}>
        <span style={{ width: 8, height: 8, borderRadius: 999, background: ORO, boxShadow: "0 0 0 3px rgba(232,208,152,0.25)", display: "block", flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0, fontSize: 11.5, fontWeight: 800, letterSpacing: "0.1em", textTransform: "uppercase", color: ORO, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t("mar2.mapLive")}{nombre ? ` · ${nombre}` : ""}</span>
        <button type="button" onClick={() => setVivo(false)} aria-label={t("common.close")} style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 9, border: "1px solid rgba(255,255,255,0.18)", background: "rgba(255,255,255,0.06)", color: "#fff", fontSize: 17, lineHeight: 1, cursor: "pointer", fontFamily: "inherit", padding: 0 }}>×</button>
      </div>
      <div style={{ position: "relative", height: ALTO_LENTE(celu), background: "#b3d1ea" }}>
        {!cargado && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#0F1A2D", fontSize: 13, fontWeight: 700 }}>{t("mar2.shipMapLoading")}</div>}
        <iframe title={nombre || t("mar2.mapLive")} src={urlMapaBuque(imo, 6)} onLoad={() => setCargado(true)} referrerPolicy="origin" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: "none", display: "block" }} />
      </div>
    </div>, lente)}
  </div>;
}
