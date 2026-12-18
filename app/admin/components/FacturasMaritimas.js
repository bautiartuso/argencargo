"use client";
// Facturas del importador en el marítimo LCL/FCL (18/12/2026): se sube el PDF que emite el importador a
// nombre del cliente y se guarda con el logo de Argencargo en lugar del logo comercial del emisor
// (lib/factura-logo.js). Una op puede tener varias. Van al bucket privado del legajo.
import { useRef, useState } from "react";
import { subirFacturaMaritima, quitarLegajo, urlFirmada } from "../../../lib/legajo";
import { cambiarLogoFactura } from "../../../lib/factura-logo";

const soloNum = (v) => String(v || "").replace(/\D/g, "");
const cuitLindo = (v) => { const d = soloNum(v); return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : d; };
const pesos = (v) => `$ ${Number(v || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = (d) => { if (!d) return ""; const [y, m, dd] = String(d).slice(0, 10).split("-"); return `${dd}/${m}/${y.slice(2)}`; };
export const tituloFactura = (d) => { const x = d?.datos || {}; return x.numero ? `Factura ${x.letra || ""} ${x.numero}`.replace(/\s+/g, " ") : (d?.file_name || "Factura").replace(/\.pdf$/i, ""); };

// Logo de un solo color, en el azul que ya usa la factura (18/12/2026: chico y sobrio, que se vea natural).
// Hay una versión en negro al lado: /brand/logo-factura-negro.png.
const LOGO = "/brand/logo-factura-azul.png";
let logoP = null;
const logoArgencargo = () => (logoP = logoP || fetch(LOGO).then((r) => { if (!r.ok) throw new Error("logo"); return r.arrayBuffer(); }).then((b) => new Uint8Array(b)).catch((e) => { logoP = null; throw e; }));

// plano: sin caja (para la ficha de la operación, que es de líneas finas).
export default function FacturasMaritimas({ token, op, docs = [], onCambio, plano = false }) {
  const inp = useRef(null);
  const [subiendo, setSubiendo] = useState(null);
  const [errores, setErrores] = useState([]);
  const [sobre, setSobre] = useState(false);
  const [quitar, setQuitar] = useState(null);
  const cuitCliente = soloNum(op?.clients?.cuit);

  const subir = async (lista) => {
    const archivos = [...(lista || [])];
    if (!archivos.length || subiendo) return;
    const errs = [];
    for (const f of archivos) {
      setSubiendo(f.name);
      try {
        if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") { errs.push(`«${f.name}» no es un PDF.`); continue; }
        const [logo, buf] = await Promise.all([logoArgencargo(), f.arrayBuffer()]);
        const r = await cambiarLogoFactura(new Uint8Array(buf), logo);
        if (!r.cambiado) { errs.push(`No encontré el logo en «${f.name}». No se guardó.`); continue; }
        if (r.datos?.numero && docs.some((d) => d.datos?.numero === r.datos.numero)) { errs.push(`La ${r.datos.numero} ya estaba cargada.`); continue; }
        await subirFacturaMaritima(token, { opId: op.id, bytes: r.bytes, fileName: f.name, datos: r.datos });
      } catch (e) { errs.push(`«${f.name}»: ${e?.message === "logo" ? "no pude cargar el logo de Argencargo" : "no se pudo leer o guardar"}.`); }
    }
    setSubiendo(null); setErrores(errs);
    if (inp.current) inp.current.value = "";
    onCambio?.();
  };
  const ver = async (d) => {
    const w = window.open("", "_blank");
    const u = await urlFirmada(token, d.storage_path, 600);
    if (w && u) w.location = u; else if (w) w.close();
  };
  const sacar = async (d) => { setQuitar(null); await quitarLegajo(token, d.id); onCambio?.(); };

  const LINK = { background: "none", border: "none", padding: 0, fontFamily: "inherit", fontSize: 12.5, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" };
  return <div onDragOver={(e) => { e.preventDefault(); setSobre(true); }} onDragLeave={() => setSobre(false)} onDrop={(e) => { e.preventDefault(); setSobre(false); subir(e.dataTransfer?.files); }}
    style={plano ? { borderRadius: 8, outline: sobre ? "1px dashed rgba(140,200,245,0.6)" : "none", outlineOffset: 6, background: sobre ? "rgba(140,200,245,0.06)" : "transparent" }
      : { padding: "12px 14px", borderRadius: 12, background: sobre ? "rgba(140,200,245,0.08)" : "rgba(255,255,255,0.025)", border: `1px ${sobre ? "dashed rgba(140,200,245,0.6)" : "solid rgba(255,255,255,0.06)"}` }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: docs.length || subiendo || errores.length ? 8 : 0 }}>
      <p style={{ margin: 0, fontSize: 10, fontWeight: 800, letterSpacing: "0.09em", textTransform: "uppercase", color: "rgba(255,255,255,0.4)" }}>Facturas</p>
      <button type="button" disabled={!!subiendo} onClick={() => inp.current?.click()} style={{ ...LINK, color: subiendo ? "rgba(255,255,255,0.4)" : "#8CC8F5", cursor: subiendo ? "wait" : "pointer" }}>{subiendo ? "Cambiando el logo…" : "＋ Subir factura"}</button>
      <input ref={inp} type="file" accept="application/pdf,.pdf" multiple onChange={(e) => subir(e.target.files)} style={{ display: "none" }} />
    </div>
    {docs.map((d) => {
      const x = d.datos || {}; const otro = cuitCliente && x.cuit_receptor && soloNum(x.cuit_receptor) !== cuitCliente;
      return <div key={d.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 0", borderTop: "1px solid rgba(255,255,255,0.06)", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 180px", minWidth: 0 }}>
          <span style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tituloFactura(d)}</span>
          <span style={{ display: "block", fontSize: 11.5, color: "rgba(255,255,255,0.5)", marginTop: 1 }}>{[fecha(x.fecha), x.total_ars ? pesos(x.total_ars) : null].filter(Boolean).join(" · ") || fecha(d.uploaded_at)}</span>
          {otro && <span style={{ display: "block", fontSize: 11.5, fontWeight: 700, color: "#fbbf24", marginTop: 1 }}>A nombre de otro CUIT: {cuitLindo(x.cuit_receptor)}</span>}
        </div>
        {quitar === d.id
          ? <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}><span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.6)" }}>¿Quitarla?</span><button type="button" onClick={() => sacar(d)} style={{ ...LINK, color: "#f87171" }}>Sí</button><button type="button" onClick={() => setQuitar(null)} style={{ ...LINK, color: "rgba(255,255,255,0.6)" }}>No</button></span>
          : <span style={{ display: "inline-flex", alignItems: "center", gap: 12 }}><button type="button" onClick={() => ver(d)} style={{ ...LINK, color: "#8CC8F5" }}>Ver</button><button type="button" aria-label="Quitar" onClick={() => setQuitar(d.id)} style={{ ...LINK, color: "rgba(255,255,255,0.4)", fontSize: 15 }}>×</button></span>}
      </div>;
    })}
    {!docs.length && !subiendo && !errores.length && <p style={{ margin: "8px 0 0", fontSize: 12.5, color: "rgba(255,255,255,0.4)" }}>Sin facturas cargadas.</p>}
    {errores.map((e, i) => <p key={i} style={{ margin: "6px 0 0", fontSize: 12, fontWeight: 700, color: "#f87171" }}>{e}</p>)}
  </div>;
}
