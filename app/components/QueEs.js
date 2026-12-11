"use client";
// El "?" al lado de un concepto (11/12/2026, impuestos internos): se toca y abre la explicación en un
// cuadro propio, sin el globo nativo del navegador. Se cierra tocando afuera, con Escape, al mover la
// página o con el mismo "?". El cuadro se dibuja sobre el body y con posición fija para que ninguna
// tabla con scroll lo recorte, y se acomoda para no salirse de la pantalla del celular.
// `claro` = fondo claro (links públicos); por defecto va sobre el navy del panel y del portal.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export default function QueEs({ titulo, children, claro = false, ancho = 300 }) {
  const [pos, setPos] = useState(null); // { left, top, width, medido } o null si está cerrado
  const btn = useRef(null);
  const caja = useRef(null);
  const abierto = !!pos;
  useEffect(() => {
    if (!abierto) return;
    const cerrar = () => setPos(null);
    const fuera = (e) => { if (!btn.current?.contains(e.target) && !caja.current?.contains(e.target)) cerrar(); };
    const tecla = (e) => { if (e.key === "Escape") cerrar(); };
    const mover = (e) => { if (!caja.current?.contains(e.target)) cerrar(); };
    document.addEventListener("mousedown", fuera); document.addEventListener("touchstart", fuera);
    document.addEventListener("keydown", tecla); window.addEventListener("scroll", mover, true); window.addEventListener("resize", cerrar);
    return () => {
      document.removeEventListener("mousedown", fuera); document.removeEventListener("touchstart", fuera);
      document.removeEventListener("keydown", tecla); window.removeEventListener("scroll", mover, true); window.removeEventListener("resize", cerrar);
    };
  }, [abierto]);
  // Si abajo no entra, se abre hacia arriba (se mide ya dibujado).
  useEffect(() => {
    if (!pos || pos.medido || !caja.current || !btn.current) return;
    const alto = caja.current.offsetHeight, r = btn.current.getBoundingClientRect();
    const abajo = r.bottom + 6, cabe = abajo + alto <= window.innerHeight - 8;
    setPos((p) => p && { ...p, top: cabe || r.top - 6 - alto < 8 ? abajo : r.top - 6 - alto, medido: true });
  }, [pos]);
  const alternar = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (pos) { setPos(null); return; }
    const r = btn.current.getBoundingClientRect();
    const width = Math.min(ancho, window.innerWidth - 24);
    const left = Math.max(12, Math.min(r.left - 8, window.innerWidth - 12 - width));
    setPos({ left, top: r.bottom + 6, width, medido: false });
  };
  const c = claro
    ? { btn: "#1B4F8A", btnBg: "rgba(27,79,138,0.08)", btnBr: "rgba(27,79,138,0.35)", sobre: "#fff", bg: "#fff", br: "rgba(10,22,40,0.14)", tit: "#0A1628", txt: "#334155", sombra: "0 14px 40px rgba(10,22,40,0.22)" }
    : { btn: "#E8D098", btnBg: "rgba(232,208,152,0.12)", btnBr: "rgba(232,208,152,0.45)", sobre: "#0A1628", bg: "#12233f", br: "rgba(232,208,152,0.35)", tit: "#E8D098", txt: "rgba(255,255,255,0.86)", sombra: "0 16px 44px rgba(0,0,0,0.55)" };
  return <>
    <button ref={btn} type="button" onClick={alternar} aria-label={`Qué es${titulo ? `: ${titulo}` : ""}`} aria-expanded={abierto}
      style={{ width: 18, height: 18, minWidth: 18, minHeight: 0, padding: 0, marginLeft: 6, borderRadius: 999, border: `1px solid ${c.btnBr}`, background: abierto ? c.btn : c.btnBg, color: abierto ? c.sobre : c.btn, fontSize: 11, fontWeight: 800, lineHeight: 1, cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", justifyContent: "center", verticalAlign: "middle", flex: "none", textTransform: "none", letterSpacing: 0 }}>?</button>
    {pos && typeof document !== "undefined" && createPortal(
      <div ref={caja} role="dialog" aria-label={titulo || "Explicación"} onClick={(e) => e.stopPropagation()}
        style={{ position: "fixed", left: pos.left, top: pos.top, width: pos.width, zIndex: 100000, boxSizing: "border-box", padding: "12px 14px", borderRadius: 12, background: c.bg, border: `1px solid ${c.br}`, boxShadow: c.sombra, textAlign: "left", fontFamily: "'Inter',system-ui,sans-serif", visibility: pos.medido ? "visible" : "hidden" }}>
        {titulo && <p style={{ margin: "0 0 5px", fontSize: 12.5, fontWeight: 800, color: c.tit }}>{titulo}</p>}
        <p style={{ margin: 0, fontSize: 12.5, fontWeight: 500, lineHeight: 1.5, color: c.txt }}>{children}</p>
      </div>, document.body)}
  </>;
}
