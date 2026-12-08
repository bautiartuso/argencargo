"use client";
// Buque en el mapa (08/12/2026): el cliente ve dónde está el buque que trae su carga, con el mapa
// en vivo de VesselFinder. Pensado para el celu: ahí ocupa toda la pantalla. El mapa se carga recién
// al abrirlo y se descarga al cerrarlo.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { urlMapaBuque } from "../../../lib/buque";

export default function BuqueEnVivo({ nombre, imo, color, textoCargando, textoCerrar, onClose }) {
  const [celu, setCelu] = useState(false);
  const [cargado, setCargado] = useState(false);
  useEffect(() => { const f = () => setCelu(window.innerWidth < 760); f(); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  useEffect(() => {
    const esc = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden"; // que no se mueva la página de atrás
    return () => { window.removeEventListener("keydown", esc); document.body.style.overflow = prev; };
  }, [onClose]);

  return createPortal(
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(3,8,18,0.84)", zIndex: 3000, display: "flex", alignItems: "center", justifyContent: "center", padding: celu ? 0 : 24 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#0F1D33", border: celu ? "none" : `1px solid ${color || "rgba(232,208,152,0.45)"}`, borderRadius: celu ? 0 : 18, width: "100%", maxWidth: 1180, height: celu ? "100%" : "min(88vh,780px)", display: "flex", flexDirection: "column", overflow: "hidden", color: "#fff", boxShadow: "0 30px 80px rgba(0,0,0,0.6)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: celu ? "calc(env(safe-area-inset-top, 0px) + 12px) 14px 12px" : "14px 18px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
          <div style={{ minWidth: 0, fontSize: 16.5, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>🚢 {nombre}</div>
          <button type="button" onClick={onClose} aria-label={textoCerrar} style={{ flexShrink: 0, width: 40, height: 40, borderRadius: 12, border: "1px solid rgba(255,255,255,0.18)", background: "rgba(255,255,255,0.06)", color: "#fff", fontSize: 20, lineHeight: 1, cursor: "pointer", fontFamily: "inherit" }}>×</button>
        </div>
        <div style={{ position: "relative", flex: 1, minHeight: 0, background: "#b3d1ea" }}>
          {!cargado && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#0F1A2D", fontSize: 14, fontWeight: 700 }}>{textoCargando}</div>}
          <iframe title={nombre} src={urlMapaBuque(imo)} onLoad={() => setCargado(true)} referrerPolicy="origin" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: "none", display: "block" }} />
        </div>
      </div>
    </div>, document.body);
}
