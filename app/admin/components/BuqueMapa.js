"use client";
// Mapa del buque (08/12/2026): dónde está el buque que trae el contenedor, con el mapa gratuito de
// VesselFinder (por número IMO). El mapa se monta recién al abrir el modal y se desmonta al cerrarlo:
// mientras está cerrado no ocupa memoria ni hace pedidos.
// El IMO se carga una sola vez por contenedor: el número suelto o el link del buque (VesselFinder,
// MarineTraffic…), de donde se saca solo.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

const GOLD_LIGHT = "#E8D098";

// IMO: 7 dígitos, el último es verificador (d1×7 + d2×6 + … + d6×2, último dígito de la suma).
export const imoValido = (s) => {
  const t = String(s || "");
  if (!/^\d{7}$/.test(t)) return false;
  let suma = 0;
  for (let i = 0; i < 6; i++) suma += Number(t[i]) * (7 - i);
  return suma % 10 === Number(t[6]);
};
// Saca el IMO de lo que se pegue: "9968865", "IMO 9968865" o un link que lo traiga. El MMSI (9 dígitos) no se confunde.
export const leerImo = (txt) => {
  const grupos = String(txt || "").match(/(?<!\d)\d{7}(?!\d)/g) || [];
  return grupos.find(imoValido) || null;
};
// "KOTA EMBUN 008W" → "KOTA EMBUN": el número de viaje no es parte del nombre.
export const nombreBuque = (s) => String(s || "").trim().replace(/\s+[A-Z]{0,3}\d{2,}[A-Z]{0,2}$/i, "").trim();

const urlMapa = (imo) => `https://www.vesselfinder.com/aismap?zoom=5&lat=undefined&lon=undefined&width=100%25&height=600&names=true&imo=${imo}&track=true&fleet=false&fleet_name=false&clicktoact=false&store_pos=false&ra=${encodeURIComponent(typeof window !== "undefined" ? window.location.origin : "")}`;

// Ícono del botón (pin de mapa), para usar donde haga falta.
export const IconoMapa = ({ size = 15 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z" /><circle cx="12" cy="10" r="2.5" /></svg>;

// contenedor: código que se muestra · buque / imo: lo guardado · onGuardar({imo, buque}) → Promise<boolean>
export default function BuqueMapa({ contenedor, buque, imo, color = "#60a5fa", onGuardar, onClose }) {
  const [celu, setCelu] = useState(false);
  const [imoOk, setImoOk] = useState(imoValido(imo) ? String(imo) : null);
  const [editando, setEditando] = useState(!imoValido(imo));
  const [nombre, setNombre] = useState(nombreBuque(buque));
  const [dato, setDato] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [cargado, setCargado] = useState(false);

  useEffect(() => { const f = () => setCelu(window.innerWidth < 760); f(); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  useEffect(() => { const esc = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc); }, [onClose]);

  const leido = leerImo(dato);
  const guardar = async () => {
    if (!leido || guardando) return;
    setGuardando(true);
    const ok = await onGuardar({ imo: leido, buque: nombre.trim() || null });
    setGuardando(false);
    if (ok) { setImoOk(leido); setCargado(false); setEditando(false); setDato(""); }
  };

  const inp = { width: "100%", height: 44, padding: "0 13px", borderRadius: 11, border: "1px solid rgba(255,255,255,0.16)", background: "rgba(255,255,255,0.05)", color: "#fff", fontSize: 14.5, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
  const lbl = { display: "block", fontSize: 11, fontWeight: 800, letterSpacing: ".07em", textTransform: "uppercase", color: "rgba(255,255,255,0.55)", marginBottom: 6 };
  const chico = { height: 34, padding: "0 12px", borderRadius: 9, border: "1px solid rgba(255,255,255,0.16)", background: "rgba(255,255,255,0.05)", color: "rgba(255,255,255,0.85)", fontSize: 12.5, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" };

  return createPortal(
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(3,8,18,0.82)", zIndex: 2500, display: "flex", alignItems: "center", justifyContent: "center", padding: celu ? 0 : 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#0F1D33", border: celu ? "none" : `1px solid ${color}77`, borderRadius: celu ? 0 : 16, width: "100%", maxWidth: editando ? 520 : 1180, height: editando ? "auto" : celu ? "100%" : "min(88vh,780px)", display: "flex", flexDirection: "column", overflow: "hidden", color: "#fff", boxShadow: "0 30px 80px rgba(0,0,0,0.6)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: celu ? "12px 14px" : "14px 18px", borderBottom: "1px solid rgba(255,255,255,0.08)", flexWrap: "wrap" }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>🚢 {nombre || "Buque"}</div>
            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.55)", fontFamily: "'JetBrains Mono',monospace", marginTop: 2 }}>{contenedor}{imoOk && !editando ? ` · IMO ${imoOk}` : ""}</div>
          </div>
          <div style={{ display: "flex", gap: 7, alignItems: "center", flexWrap: "wrap" }}>
            {imoOk && !editando && <>
              <button type="button" onClick={() => { setEditando(true); setDato(""); }} style={chico}>Cambiar buque</button>
              <a href={`https://www.vesselfinder.com/vessels/details/${imoOk}`} target="_blank" rel="noreferrer" style={{ ...chico, color: "#8CC8F5", borderColor: "rgba(140,200,245,0.35)" }}>VesselFinder ↗</a>
            </>}
            <button type="button" onClick={onClose} aria-label="Cerrar" style={{ ...chico, width: 34, padding: 0, justifyContent: "center", fontSize: 17 }}>×</button>
          </div>
        </div>

        {editando
          ? <div style={{ padding: celu ? 14 : 18, display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <label style={lbl}>Buque</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input data-enter-libre value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre del buque" style={inp} />
                <a href={`https://www.vesselfinder.com/vessels?name=${encodeURIComponent(nombre.trim())}`} target="_blank" rel="noreferrer" style={{ ...chico, height: 44, color: "#8CC8F5", borderColor: "rgba(140,200,245,0.35)", pointerEvents: nombre.trim() ? "auto" : "none", opacity: nombre.trim() ? 1 : 0.45 }}>Buscar ↗</a>
              </div>
            </div>
            <div>
              <label style={lbl}>IMO o link del buque</label>
              <input data-enter-libre autoFocus value={dato} onChange={(e) => setDato(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") guardar(); }} placeholder="7 dígitos o el link de VesselFinder / MarineTraffic" style={{ ...inp, borderColor: dato && !leido ? "rgba(248,113,113,0.6)" : leido ? "rgba(74,222,128,0.55)" : "rgba(255,255,255,0.16)" }} />
              {leido && <div style={{ fontSize: 12, color: "#4ade80", marginTop: 6, fontWeight: 700 }}>IMO {leido}</div>}
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              {imoOk && <button type="button" onClick={() => setEditando(false)} style={{ ...chico, height: 42, padding: "0 16px" }}>Volver al mapa</button>}
              <button type="button" disabled={!leido || guardando} onClick={guardar} style={{ height: 42, padding: "0 20px", borderRadius: 11, border: "none", background: leido ? "linear-gradient(135deg,#B8956A,#E8C99B)" : "rgba(255,255,255,0.08)", color: leido ? "#0F1A2D" : "rgba(255,255,255,0.4)", fontSize: 14, fontWeight: 800, fontFamily: "inherit", cursor: leido && !guardando ? "pointer" : "default" }}>{guardando ? "Guardando…" : "Ver en el mapa"}</button>
            </div>
          </div>
          : <div style={{ position: "relative", flex: 1, minHeight: celu ? 0 : 420, background: "#b3d1ea" }}>
            {!cargado && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#0F1A2D", fontSize: 13.5, fontWeight: 700 }}>Cargando el mapa…</div>}
            <iframe key={imoOk} title="Mapa del buque" src={urlMapa(imoOk)} onLoad={() => setCargado(true)} referrerPolicy="origin" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: "none", display: "block" }} />
          </div>}
      </div>
    </div>, document.body);
}
