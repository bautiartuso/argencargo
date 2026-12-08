"use client";
// Buque en el mapa (08/12/2026): el cliente ve por dónde viene el buque que trae su carga. Dos vistas:
//   Recorrido → mapa propio con la ruta del viaje de China a Buenos Aires (MapaRecorrido). Sirve para
//               cualquier contenedor que ya zarpó, tenga o no cargado el buque.
//   En vivo   → mapa de VesselFinder con la posición real, solo si el contenedor tiene el IMO.
// Pensado para el celu: ahí ocupa toda la pantalla. Todo se carga recién al abrir y se descarga al
// cerrar; el mapa en vivo (que es de un tercero) recién cuando se toca su solapa.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { urlMapaBuque } from "../../../lib/buque";
import { useT } from "../../../lib/i18n-portal";

const MapaRecorrido = dynamic(() => import("./MapaRecorrido"), { ssr: false, loading: () => null });
const ORO = "#E8D098";

// viaje: { puerto, zarpo, eta, transbordo, textoDia } o null si no hay ruta para dibujar.
export default function BuqueEnVivo({ nombre, imo, color, viaje, onClose }) {
  const { t } = useT();
  const [celu, setCelu] = useState(false);
  const [vista, setVista] = useState(viaje ? "recorrido" : "vivo");
  const [vivoPedido, setVivoPedido] = useState(!viaje);
  const [cargado, setCargado] = useState(false);
  useEffect(() => { const f = () => setCelu(window.innerWidth < 760); f(); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  useEffect(() => {
    const esc = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden"; // que no se mueva la página de atrás
    return () => { window.removeEventListener("keydown", esc); document.body.style.overflow = prev; };
  }, [onClose]);
  const ir = (v) => { setVista(v); if (v === "vivo") setVivoPedido(true); };

  const solapas = viaje && imo ? <div style={{ display: "flex", padding: 3, borderRadius: 12, background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.12)", flexShrink: 0, width: celu ? "100%" : "auto", boxSizing: "border-box" }}>
    {[["recorrido", t("mar2.mapTabRoute")], ["vivo", t("mar2.mapTabLive")]].map(([k, l]) => <button key={k} type="button" onClick={() => ir(k)} style={{ flex: celu ? 1 : "none", minHeight: celu ? 40 : 34, padding: "0 18px", borderRadius: 9, border: "none", background: vista === k ? ORO : "transparent", color: vista === k ? "#0F1A2D" : "rgba(255,255,255,0.78)", fontSize: 14, fontWeight: 800, fontFamily: "inherit", cursor: "pointer", whiteSpace: "nowrap" }}>{l}</button>)}
  </div> : null;

  // En la compu la ventana toma el ancho justo para que el mapa del recorrido entre entero.
  const anchoMax = viaje ? "min(1180px, calc((min(88vh, 780px) - 172px) * 2.114))" : 1180;

  return createPortal(
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(3,8,18,0.84)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: celu ? 0 : 24 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#0F1D33", border: celu ? "none" : `1px solid ${color || "rgba(232,208,152,0.45)"}`, borderRadius: celu ? 0 : 18, width: "100%", maxWidth: celu ? "none" : anchoMax, height: celu ? "100%" : "min(88vh,780px)", display: "flex", flexDirection: "column", overflow: "hidden", color: "#fff", boxShadow: "0 30px 80px rgba(0,0,0,0.6)" }}>
        <div style={{ flexShrink: 0, borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: celu ? "calc(env(safe-area-inset-top, 0px) + 12px) 14px 12px" : "12px 18px" }}>
            <div style={{ flex: 1, minWidth: 0, fontSize: 16.5, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>🚢 {nombre}</div>
            {!celu && solapas}
            <button type="button" onClick={onClose} aria-label={t("common.close")} style={{ flexShrink: 0, width: 40, height: 40, borderRadius: 12, border: "1px solid rgba(255,255,255,0.18)", background: "rgba(255,255,255,0.06)", color: "#fff", fontSize: 20, lineHeight: 1, cursor: "pointer", fontFamily: "inherit" }}>×</button>
          </div>
          {celu && solapas && <div style={{ padding: "0 14px 12px" }}>{solapas}</div>}
        </div>
        {viaje && <div style={{ display: vista === "recorrido" ? "block" : "none", flex: 1, minHeight: 0, overflowY: "auto" }}>
          <MapaRecorrido viaje={viaje} celu={celu} />
        </div>}
        {imo && vivoPedido && <div style={{ display: vista === "vivo" ? "block" : "none", position: "relative", flex: 1, minHeight: 0, background: "#b3d1ea" }}>
          {!cargado && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#0F1A2D", fontSize: 14, fontWeight: 700 }}>{t("mar2.shipMapLoading")}</div>}
          <iframe title={nombre} src={urlMapaBuque(imo)} onLoad={() => setCargado(true)} referrerPolicy="origin" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: "none", display: "block" }} />
        </div>}
      </div>
    </div>, document.body);
}
