"use client";
// Papeles del proveedor en el marítimo LCL/FCL (18/12/2026): la factura y el packing list del proveedor
// chino. Hacen falta para embarcar, así que se adjuntan cuando la carga llega al depósito. Van al bucket
// privado del legajo (PDF, Excel o foto). Puede haber más de un archivo de cada uno.
import { useRef, useState } from "react";
import { TIPOS_PROVEEDOR, subirPapelProveedor, quitarLegajo, urlFirmada } from "../../../lib/legajo";

const ACEPTA = "application/pdf,.pdf,.xlsx,.xls,image/png,image/jpeg,image/webp";
const VALIDO = /\.(pdf|xlsx|xls|png|jpe?g|webp)$/i;
const LINK = { background: "none", border: "none", padding: 0, fontFamily: "inherit", fontSize: 12.5, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" };

function Renglon({ token, op, tipo, docs, onCambio, avisar }) {
  const inp = useRef(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState("");
  const [quitar, setQuitar] = useState(null);
  const [sobre, setSobre] = useState(false);

  const subir = async (lista) => {
    const archivos = [...(lista || [])];
    if (!archivos.length || subiendo) return;
    setSubiendo(true); setError("");
    const errs = [];
    for (const f of archivos) {
      if (!VALIDO.test(f.name || "")) { errs.push(`«${f.name}» no es PDF, Excel ni foto.`); continue; }
      if (f.size > 10 * 1024 * 1024) { errs.push(`«${f.name}» pesa más de 10 MB.`); continue; }
      try { await subirPapelProveedor(token, { opId: op.id, tipo, file: f }); } catch { errs.push(`«${f.name}» no se pudo guardar.`); }
    }
    setSubiendo(false); setError(errs.join(" "));
    if (inp.current) inp.current.value = "";
    onCambio?.();
  };
  const ver = async (d) => {
    const w = window.open("", "_blank");
    const u = await urlFirmada(token, d.storage_path, 600);
    if (w && u) w.location = u; else if (w) w.close();
  };
  const sacar = async (d) => { setQuitar(null); await quitarLegajo(token, d.id); onCambio?.(); };

  return <div onDragOver={(e) => { e.preventDefault(); setSobre(true); }} onDragLeave={() => setSobre(false)} onDrop={(e) => { e.preventDefault(); setSobre(false); subir(e.dataTransfer?.files); }}
    style={{ padding: "7px 0", borderTop: "1px solid rgba(255,255,255,0.06)", minHeight: 35, boxSizing: "border-box", borderRadius: sobre ? 6 : 0, background: sobre ? "rgba(140,200,245,0.07)" : "transparent" }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, fontSize: 12.5 }}>
      <span style={{ color: "rgba(255,255,255,0.6)" }}>{TIPOS_PROVEEDOR[tipo]}</span>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
        {!docs.length && !subiendo && avisar && <span style={{ color: "#fbbf24", fontWeight: 700 }}>falta</span>}
        <button type="button" disabled={subiendo} onClick={() => inp.current?.click()} style={{ ...LINK, color: subiendo ? "rgba(255,255,255,0.4)" : "#8CC8F5", cursor: subiendo ? "wait" : "pointer" }}>{subiendo ? "Subiendo…" : "＋ Subir"}</button>
      </span>
      <input ref={inp} type="file" accept={ACEPTA} multiple onChange={(e) => subir(e.target.files)} style={{ display: "none" }} />
    </div>
    {docs.map((d) => <div key={d.id} style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 5 }}>
      <span style={{ flex: "1 1 0", minWidth: 0, fontSize: 12.5, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.file_name || TIPOS_PROVEEDOR[tipo]}</span>
      {quitar === d.id
        ? <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}><span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.6)" }}>¿Quitar?</span><button type="button" onClick={() => sacar(d)} style={{ ...LINK, color: "#f87171" }}>Sí</button><button type="button" onClick={() => setQuitar(null)} style={{ ...LINK, color: "rgba(255,255,255,0.6)" }}>No</button></span>
        : <span style={{ display: "inline-flex", alignItems: "center", gap: 12 }}><button type="button" onClick={() => ver(d)} style={{ ...LINK, color: "#8CC8F5" }}>Ver</button><button type="button" aria-label="Quitar" onClick={() => setQuitar(d.id)} style={{ ...LINK, color: "rgba(255,255,255,0.4)", fontSize: 15 }}>×</button></span>}
    </div>)}
    {error && <p style={{ margin: "5px 0 0", fontSize: 12, fontWeight: 700, color: "#f87171" }}>{error}</p>}
  </div>;
}

// avisar: marca «falta» en ámbar (desde que la carga está en el depósito).
export default function PapelesProveedor({ token, op, docs = [], onCambio, avisar = false }) {
  return <>{Object.keys(TIPOS_PROVEEDOR).map((t) => <Renglon key={t} token={token} op={op} tipo={t} docs={docs.filter((d) => d.tipo === t)} onCambio={onCambio} avisar={avisar} />)}</>;
}
