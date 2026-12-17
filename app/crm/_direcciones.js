"use client";
// Direcciones de depósito (16/12/2026) — CRM → Herramientas → Direcciones y Admin → Vendedores.
// El texto que se le pasa al cliente para que su proveedor mande la mercadería. El dueño las carga y
// las corrige; el vendedor las ve y las copia. {CODIGO} y {NOMBRE} salen del cliente elegido arriba.
import { useState, useEffect } from "react";
import { toast, confirmDialog } from "../../lib/ui";
import { C, inp, Btn } from "../gi/_base";
import { ElegirCliente } from "./_deposito";

const CSS = `
.dr-top{display:flex;align-items:flex-end;gap:16px;flex-wrap:wrap;margin-bottom:8px}
.dr-lb{display:block;font-size:10.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${C.mute}}
.dr-g{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 48px}
.dr-i{padding:24px 0 26px;border-top:1px solid ${C.lineHi};min-width:0}
.dr-h{display:flex;align-items:baseline;gap:16px;margin-bottom:12px}
.dr-h b{flex:1;min-width:0;font-size:17px;font-weight:750;color:${C.txt}}
.dr-h button{background:none;border:none;padding:0;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;color:${C.sub}}
.dr-h button.oro{color:${C.goldHi}}
.dr-t{margin:0;font-family:inherit;font-size:14px;line-height:1.65;color:rgba(255,255,255,.88);white-space:pre-wrap;overflow-wrap:anywhere}
.dr-t mark{background:rgba(232,208,152,.16);color:${C.goldHi};border-radius:4px;padding:0 4px}
.dr-f{display:grid;gap:12px;padding:22px 0 26px;border-top:1px solid ${C.lineHi}}
@media (max-width:900px){.dr-g{grid-template-columns:minmax(0,1fr)}}`;

const MARCA = /\{(CODIGO|NOMBRE)\}/gi;

export default function Direcciones({ token }) {
  const [data, setData] = useState(null);
  const [cliente, setCliente] = useState(null);
  const [edit, setEdit] = useState(null); // { id?, titulo, texto }
  const [ocupado, setOcupado] = useState(false);
  const pedir = async (cuerpo) => { try { const r = await fetch("/api/crm/direcciones", { method: cuerpo ? "POST" : "GET", cache: "no-store", headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(cuerpo ? { "Content-Type": "application/json" } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined }); return await r.json(); } catch { return { error: "No se pudo conectar" }; } };
  const cargar = () => pedir().then((r) => setData(r?.error ? { error: r.error, direcciones: [] } : r));
  useEffect(() => { cargar(); }, []);
  if (!data) return <div style={{ padding: 40, color: C.mute, fontSize: 14 }}>Cargando…</div>;
  const lista = data.direcciones || []; const editable = !!data.editable;
  const conMarca = lista.some((d) => /\{(CODIGO|NOMBRE)\}/i.test(d.texto));
  const valor = (k) => (k.toUpperCase() === "CODIGO" ? cliente?.codigo : cliente?.nombre);
  const armado = (t) => t.replace(MARCA, (m, k) => valor(k) || m);
  const pintado = (t) => { const out = []; let i = 0; t.replace(MARCA, (m, k, pos) => { out.push(t.slice(i, pos)); out.push(<mark key={pos}>{valor(k) || (k.toUpperCase() === "CODIGO" ? "código del cliente" : "nombre del cliente")}</mark>); i = pos + m.length; return m; }); out.push(t.slice(i)); return out; };
  const copiar = async (d) => {
    if (/\{(CODIGO|NOMBRE)\}/i.test(d.texto) && !cliente) { toast("Elegí el cliente primero", "error"); return; }
    try { await navigator.clipboard.writeText(armado(d.texto)); toast("Dirección copiada", "success"); } catch { toast("No se pudo copiar", "error"); }
  };
  const guardar = async () => {
    if (ocupado) return; setOcupado(true);
    const r = await pedir({ accion: "guardar", ...edit }); setOcupado(false);
    if (!r || r.error) { toast(r?.error || "No se pudo guardar", "error"); return; }
    setEdit(null); cargar();
  };
  const borrar = async () => {
    if (!await confirmDialog(`Se borra «${edit.titulo}».`, { title: "¿Borrar la dirección?", confirmText: "Borrar" })) return;
    const r = await pedir({ accion: "borrar", id: edit.id });
    if (!r || r.error) { toast(r?.error || "No se pudo borrar", "error"); return; }
    setEdit(null); cargar();
  };
  const form = edit && <div className="dr-f" data-enter-scope="1">
    <label><span className="dr-lb" style={{ marginBottom: 7 }}>Nombre</span><input value={edit.titulo} onChange={(e) => setEdit({ ...edit, titulo: e.target.value })} maxLength={80} placeholder="China · Aéreo" style={inp} autoFocus /></label>
    <label><span className="dr-lb" style={{ marginBottom: 7 }}>Dirección</span><textarea value={edit.texto} onChange={(e) => setEdit({ ...edit, texto: e.target.value })} data-enter-libre="1" placeholder="{CODIGO} y {NOMBRE} se completan con los del cliente" style={{ ...inp, minHeight: 210, lineHeight: 1.6, resize: "vertical" }} /></label>
    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
      <Btn v="gold" onClick={guardar} disabled={ocupado || !edit.titulo.trim() || !edit.texto.trim()}>{ocupado ? "Guardando…" : "Guardar"}</Btn>
      <Btn onClick={() => setEdit(null)}>Cancelar</Btn>
      <span style={{ flex: 1 }} />
      {edit.id && <button type="button" onClick={borrar} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 12.5, fontWeight: 700, color: "#fca5a5", cursor: "pointer" }}>Borrar</button>}
    </div>
  </div>;

  return <div style={{ color: C.txt }}>
    <style>{CSS}</style>
    {(conMarca || (editable && !edit)) && <div className="dr-top">
      {conMarca && <label style={{ flex: "0 1 380px", minWidth: 240 }}><span className="dr-lb" style={{ marginBottom: 7 }}>Para qué cliente</span><ElegirCliente valor={cliente} onChange={setCliente} /></label>}
      <span style={{ flex: 1 }} />
      {editable && !edit && <Btn v="gold" onClick={() => setEdit({ titulo: "", texto: "" })}>Nueva dirección</Btn>}
    </div>}
    {data.error && <p style={{ color: C.mute, fontSize: 14 }}>{data.error}</p>}
    {edit && !edit.id && form}
    {!data.error && lista.length === 0 && !edit && <p style={{ margin: "40px 0", color: C.mute, fontSize: 14 }}>Todavía no hay direcciones cargadas.</p>}
    <div className="dr-g" style={{ marginTop: conMarca || (editable && !edit) ? 14 : 0 }}>
      {lista.map((d) => (edit?.id === d.id ? <div key={d.id}>{form}</div> : <div key={d.id} className="dr-i">
        <div className="dr-h"><b>{d.titulo}</b>{editable && <button type="button" onClick={() => setEdit({ id: d.id, titulo: d.titulo, texto: d.texto })}>Editar</button>}<button type="button" className="oro" onClick={() => copiar(d)}>Copiar</button></div>
        <p className="dr-t">{pintado(d.texto)}</p>
      </div>))}
    </div>
  </div>;
}
