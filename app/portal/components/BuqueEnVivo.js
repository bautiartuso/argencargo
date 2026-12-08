"use client";
// Buque en el mapa (08/12/2026): el cliente ve por dónde viene el buque que trae su carga. Una sola
// vista, sin solapas (pedido de Bautista): el mapa con la línea del recorrido de China a Buenos
// Aires y, pegada al buque, la ventanita en vivo de VesselFinder cuando el contenedor tiene el IMO.
// Abajo, tres datos: de dónde salió, por dónde va y cuándo llega.
// Pensado para el celu: ahí ocupa toda la pantalla. Todo se carga recién al abrir y se descarga al cerrar.
// Sin ruta para dibujar (carga desde Estados Unidos) queda solo el mapa en vivo.
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { urlMapaBuque } from "../../../lib/buque";
import { armarViaje, nombrePuerto, horaPuerto, DESTINO } from "../../../lib/ruta-maritima";
import { useT } from "../../../lib/i18n-portal";

const MapaViaje = dynamic(() => import("./MapaViaje"), { ssr: false, loading: () => null });
const MapaRecorrido = dynamic(() => import("./MapaRecorrido"), { ssr: false, loading: () => null });
const ORO = "#E8D098", MAR = "#0A1730", SUB = "rgba(255,255,255,0.62)", DIA = 86400000;

const Salida = () => <span style={{ width: 13, height: 13, borderRadius: 999, border: `2.5px solid ${ORO}`, background: MAR, boxSizing: "border-box", display: "block" }} />;
const Nave = () => <span style={{ width: 15, height: 15, borderRadius: 999, background: ORO, boxShadow: "0 0 0 5px rgba(232,208,152,0.28), 0 0 14px rgba(232,208,152,0.7)", display: "block" }} />;
const Llegada = () => <span style={{ width: 13, height: 13, borderRadius: 999, background: "#fff", border: `2.5px solid ${ORO}`, boxSizing: "border-box", display: "block" }} />;
const Escala = () => <span style={{ width: 10, height: 10, background: MAR, border: `2px solid ${ORO}`, boxSizing: "border-box", transform: "rotate(45deg)", display: "block" }} />;

// viaje: { puerto, zarpo, eta, transbordo, escalas } o null si no hay ruta para dibujar.
export default function BuqueEnVivo({ nombre, imo, color, viaje, onClose }) {
  const { t, lang } = useT();
  const loc = lang === "zh" ? "zh-CN" : lang === "en" ? "en-US" : lang === "ru" ? "ru-RU" : "es-AR";
  const [celu, setCelu] = useState(() => typeof window !== "undefined" && window.innerWidth < 760);
  const [fijo, setFijo] = useState(false); // el mapa interactivo no pudo: va el dibujo fijo
  const [cargado, setCargado] = useState(false);
  useEffect(() => { const f = () => setCelu(window.innerWidth < 760); f(); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  useEffect(() => {
    const esc = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden"; // que no se mueva la página de atrás
    return () => { window.removeEventListener("keydown", esc); document.body.style.overflow = prev; };
  }, [onClose]);

  const v = useMemo(() => (viaje ? armarViaje(viaje) : null), [viaje]);
  const pasos = useMemo(() => {
    if (!v) return [];
    const dia = (ms, clave) => horaPuerto(ms, clave).toLocaleDateString(loc, { day: "numeric", month: "short", timeZone: "UTC" });
    const eta = new Date(viaje.eta + "T12:00:00");
    const total = Math.max(1, Math.round((eta.getTime() - v.salio) / DIA));
    const x = Math.max(1, Math.min(total, Math.floor((Date.now() - v.salio) / DIA) + 1));
    const donde = v.estado.tipo === "mar" ? t("mar2.mapSailing", { de: nombrePuerto(v.estado.de, lang), a: nombrePuerto(v.estado.a, lang) })
      : v.estado.tipo === "puerto" ? t("mar2.mapInPort", { puerto: nombrePuerto(v.estado.en, lang) })
      : t("mar2.mapEstimated");
    const lista = [
      { k: "salida", ico: <Salida />, titulo: v.conocido ? nombrePuerto(v.origen, lang) : t("origin.china"), sub: t("mar2.mapLeftOn", { fecha: dia(v.salio, v.origen) }) },
      { k: "nave", ico: <Nave />, titulo: t("mar2.dayOf", { x, y: total }), sub: donde, fuerte: true },
      v.escala ? { k: "escala", ico: <Escala />, titulo: t("mar2.tsTitle", { lugar: viaje.transbordo.lugar }), sub: t("mar2.plusDays", { dias: viaje.transbordo.dias }) } : null,
      { k: "llegada", ico: <Llegada />, titulo: nombrePuerto(DESTINO, lang), sub: t("mar2.mapArrivesOn", { fecha: eta.toLocaleDateString(loc, { day: "numeric", month: "short" }) }) },
    ].filter(Boolean);
    // El transbordo va antes o después del buque según ya haya pasado por ahí.
    if (v.escala?.pasada) { const i = lista.findIndex((p) => p.k === "escala"), j = lista.findIndex((p) => p.k === "nave"); [lista[i], lista[j]] = [lista[j], lista[i]]; }
    return lista;
  }, [v, lang]);

  return createPortal(
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(3,8,18,0.84)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: celu ? 0 : 24 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#0F1D33", border: celu ? "none" : `1px solid ${color || "rgba(232,208,152,0.45)"}`, borderRadius: celu ? 0 : 18, width: "100%", maxWidth: celu ? "none" : 1180, height: celu ? "100%" : "min(88vh,780px)", display: "flex", flexDirection: "column", overflow: "hidden", color: "#fff", boxShadow: "0 30px 80px rgba(0,0,0,0.6)" }}>
        <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 12, padding: celu ? "calc(env(safe-area-inset-top, 0px) + 12px) 14px 12px" : "12px 18px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
          <div style={{ flex: 1, minWidth: 0, fontSize: 16.5, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>🚢 {nombre}</div>
          <button type="button" onClick={onClose} aria-label={t("common.close")} style={{ flexShrink: 0, width: 40, height: 40, borderRadius: 12, border: "1px solid rgba(255,255,255,0.18)", background: "rgba(255,255,255,0.06)", color: "#fff", fontSize: 20, lineHeight: 1, cursor: "pointer", fontFamily: "inherit" }}>×</button>
        </div>
        {v ? <>
          <div style={{ position: "relative", flex: 1, minHeight: 0, background: MAR, display: "flex", alignItems: "center" }}>
            {fijo ? <MapaRecorrido viaje={viaje} /> : <MapaViaje v={v} viaje={viaje} imo={imo} nombre={nombre} celu={celu} onFalla={() => setFijo(true)} />}
          </div>
          <div style={celu
            ? { flexShrink: 0, display: "flex", flexDirection: "column", padding: "4px 18px calc(env(safe-area-inset-bottom, 0px) + 10px)", borderTop: "1px solid rgba(255,255,255,0.08)" }
            : { flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 18, padding: "16px 26px 18px", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
            {pasos.map((p, i) => <div key={p.k} style={{ display: "flex", alignItems: "center", gap: celu ? 14 : 12, minWidth: 0, padding: celu ? "10px 0" : 0, borderTop: celu && i ? "1px solid rgba(255,255,255,0.08)" : "none" }}>
              <span style={{ width: 26, height: 26, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>{p.ico}</span>
              <div style={{ minWidth: 0 }}>
                <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: p.fuerte ? ORO : "#fff", lineHeight: 1.25 }}>{p.titulo}</p>
                <p style={{ margin: "2px 0 0", fontSize: 13, color: SUB, lineHeight: 1.3 }}>{p.sub}</p>
              </div>
            </div>)}
          </div>
        </> : imo ? <div style={{ position: "relative", flex: 1, minHeight: 0, background: "#b3d1ea" }}>
          {!cargado && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#0F1A2D", fontSize: 14, fontWeight: 700 }}>{t("mar2.shipMapLoading")}</div>}
          <iframe title={nombre} src={urlMapaBuque(imo)} onLoad={() => setCargado(true)} referrerPolicy="origin" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: "none", display: "block" }} />
        </div> : null}
      </div>
    </div>, document.body);
}
