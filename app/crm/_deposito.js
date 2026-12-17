"use client";
// Depósito y Reclamos del vendedor (16/12/2026). Depósito: qué mercadería de SUS clientes está en el
// depósito aéreo de China (lo que ya es una importación y los bultos sueltos), para contestar «¿llegó
// mi paquete?». Reclamos: cuando un bulto no aparece, se carga el número de seguimiento y el agente de
// China lo busca (lo mismo que Admin → Aéreos → Reclamos). Los datos llegan de /api/crm/deposito.
import { useState, useEffect, useMemo, useRef } from "react";
import { toast, confirmDialog } from "../../lib/ui";
import { api } from "./_comun";
import { C, MONO, inp, Chips, Btn } from "../gi/_base";

const dia = (ts) => { if (!ts) return ""; const d = new Date(ts); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`; };
const hace = (ts) => { if (!ts) return ""; const n = Math.max(0, Math.floor((Date.now() - new Date(ts).getTime()) / 864e5)); return n === 0 ? "hoy" : n === 1 ? "ayer" : `hace ${n} días`; };
const kg = (v) => (v > 0 ? `${Number(v).toLocaleString("es-AR", { maximumFractionDigits: 1 })} kg` : "");
const ESTADO = { en_deposito_origen: "En depósito", en_preparacion: "En preparación" };
const RECLAMO = { pendiente: { l: "Lo está buscando el agente", c: "#fbbf24" }, no_encontrado: { l: "No lo encuentran", c: "#fca5a5" }, recibido: { l: "Apareció", c: "#86efac" }, cancelado: { l: "Cancelado", c: "rgba(255,255,255,0.4)" } };

const CSS = `
.dp-top{display:flex;align-items:flex-end;gap:38px;flex-wrap:wrap;margin-bottom:22px}
.dp-big{margin:6px 0 0;font-size:46px;line-height:1;font-weight:800;letter-spacing:-.03em;color:${C.goldHi};font-variant-numeric:tabular-nums}
.dp-lb{display:block;font-size:10.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${C.mute}}
.dp-k b{display:block;margin-top:7px;font-size:22px;font-weight:800;color:${C.txt};font-variant-numeric:tabular-nums}
.dp-cli{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin:30px 0 2px;padding-bottom:9px;border-bottom:1px solid ${C.lineHi}}
.dp-cli b{font-size:16px;font-weight:750;color:${C.txt}}.dp-cli span{font-family:${MONO};font-size:12px;color:${C.goldHi}}.dp-cli em{font-style:normal;font-size:12.5px;color:${C.mute};margin-left:auto}
.dp-cli button{background:none;border:none;padding:0;font:inherit;font-size:12.5px;font-weight:700;color:${C.goldHi};cursor:pointer}
.dp-grupo{display:flex;gap:10px;align-items:baseline;padding:12px 0 4px;font-size:12.5px;color:${C.sub}}.dp-grupo b{font-family:${MONO};color:${C.txt};font-size:13px}
.dp-b{display:grid;grid-template-columns:minmax(0,1.4fr) 110px 84px 96px;gap:14px;padding:8px 0;border-top:1px solid ${C.line};font-size:13px;align-items:baseline}
.dp-b code{font-family:${MONO};font-size:12.5px;color:${C.txt};overflow-wrap:anywhere}.dp-b span{color:${C.sub};text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.dp-r{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1.2fr) 170px 84px 70px;gap:14px;padding:12px 0;border-top:1px solid ${C.line};font-size:13px;align-items:baseline}
.dp-r code{font-family:${MONO};font-size:12.5px;color:${C.txt};overflow-wrap:anywhere}.dp-r small{display:block;margin-top:2px;font-size:12px;color:${C.mute}}
.dp-r button{background:none;border:none;padding:0;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;text-align:right}
.dp-form{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr) minmax(0,1.2fr) auto;gap:12px;align-items:end;padding-bottom:24px;margin-bottom:6px;border-bottom:1px solid ${C.lineHi}}
.dp-sug{position:absolute;left:0;right:0;top:100%;margin-top:4px;z-index:6;background:#101f36;border:1px solid ${C.lineHi};border-radius:10px;overflow:hidden;box-shadow:0 14px 34px rgba(0,0,0,.45)}
.dp-sug button{display:flex;gap:10px;width:100%;padding:10px 12px;background:none;border:none;border-top:1px solid ${C.line};color:${C.txt};font:inherit;font-size:13.5px;text-align:left;cursor:pointer}.dp-sug button:first-child{border-top:none}.dp-sug button:hover{background:rgba(255,255,255,.05)}
.dp-sug i{font-style:normal;font-family:${MONO};font-size:12px;color:${C.goldHi}}
@media (max-width:820px){
 .dp-b{grid-template-columns:minmax(0,1fr) auto;gap:2px 12px}.dp-b span:nth-of-type(1){display:none}
 .dp-r{grid-template-columns:minmax(0,1fr) auto;gap:3px 12px}.dp-r>div:nth-child(2){grid-column:1}.dp-r>span{grid-column:1}
 .dp-form{grid-template-columns:minmax(0,1fr)}.dp-big{font-size:38px}
}`;

function ElegirCliente({ valor, onChange }) {
  const [q, setQ] = useState(""); const [sug, setSug] = useState([]); const [abierto, setAbierto] = useState(false); const t = useRef(null);
  useEffect(() => { clearTimeout(t.current); if (valor || q.trim().length < 2) { setSug([]); return; } t.current = setTimeout(() => api(`/api/crm/deposito?clientes=${encodeURIComponent(q.trim())}`).then((r) => { setSug(r?.clientes || []); setAbierto(true); }), 220); return () => clearTimeout(t.current); }, [q, valor]);
  if (valor) return <div style={{ ...inp, display: "flex", alignItems: "center", gap: 10 }}><span style={{ fontFamily: MONO, fontSize: 12, color: C.goldHi }}>{valor.codigo}</span><span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{valor.nombre}</span><button type="button" onClick={() => { onChange(null); setQ(""); }} aria-label="Cambiar cliente" style={{ background: "none", border: "none", color: C.sub, cursor: "pointer", fontSize: 15, padding: 0 }}>✕</button></div>;
  return <div style={{ position: "relative" }}>
    <input value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setAbierto(true)} onBlur={() => setTimeout(() => setAbierto(false), 160)} placeholder="Nombre o código" style={inp} data-enter-libre="1" autoComplete="off" />
    {abierto && sug.length > 0 && <div className="dp-sug">{sug.map((c) => <button key={c.id} type="button" onMouseDown={(e) => { e.preventDefault(); onChange(c); setAbierto(false); }}><i>{c.codigo}</i>{c.nombre}</button>)}</div>}
    {abierto && q.trim().length >= 2 && sug.length === 0 && <div className="dp-sug"><div style={{ padding: "10px 12px", fontSize: 13, color: C.mute }}>No hay un cliente tuyo con ese nombre.</div></div>}
  </div>;
}

export default function Deposito({ ctx, vista = "deposito" }) {
  const [data, setData] = useState(null);
  const [q, setQ] = useState(""); const [ver, setVer] = useState("abiertos");
  const [f, setF] = useState({ cliente: null, tracking: "", nota: "" }); const [ocupado, setOcupado] = useState(false);
  const cargar = () => api("/api/crm/deposito").then((r) => setData(r?.error ? { error: r.error, clientes: [], reclamos: [] } : r));
  useEffect(() => { cargar(); }, []);
  const clientes = data?.clientes || []; const reclamos = data?.reclamos || [];
  const filtrados = useMemo(() => { const t = q.trim().toLowerCase(); if (!t) return clientes; return clientes.filter((c) => `${c.nombre} ${c.codigo} ${c.ops.map((o) => `${o.codigo} ${o.bultos.map((b) => b.tracking).join(" ")}`).join(" ")} ${c.sueltos.map((b) => b.tracking).join(" ")}`.toLowerCase().includes(t)); }, [clientes, q]);
  if (!data) return <div style={{ padding: 40, color: C.mute, fontSize: 14 }}>Cargando…</div>;

  if (vista === "reclamos") {
    const abiertos = reclamos.filter((r) => r.estado === "pendiente" || r.estado === "no_encontrado"); const resueltos = reclamos.filter((r) => r.estado === "recibido" || r.estado === "cancelado");
    const lista = ver === "abiertos" ? abiertos : resueltos;
    const reclamar = async () => {
      if (ocupado) return; if (!f.cliente) { toast("Elegí el cliente", "error"); return; }
      setOcupado(true);
      const r = await api("/api/crm/deposito", { accion: "reclamar", cliente: f.cliente.id, tracking: f.tracking, nota: f.nota });
      setOcupado(false);
      if (!r || r.error) { toast(r?.error || "No se pudo abrir el reclamo", "error"); return; }
      toast("Reclamo abierto: lo busca el agente", "success"); setF({ cliente: f.cliente, tracking: "", nota: "" }); setVer("abiertos"); cargar();
    };
    const cancelar = async (r) => {
      if (!await confirmDialog(`Se cancela el reclamo del seguimiento ${r.tracking}.`, { title: "¿Cancelar el reclamo?", confirmText: "Cancelar reclamo" })) return;
      const x = await api("/api/crm/deposito", { accion: "cancelar", cliente: r.cliente, tracking: r.tracking });
      if (!x || x.error) { toast(x?.error || "No se pudo cancelar", "error"); return; }
      cargar();
    };
    return <div style={{ maxWidth: 1080 }}>
      <style>{CSS}</style>
      <div className="dp-form" data-enter-scope="1">
        <label><span className="dp-lb" style={{ marginBottom: 7 }}>Cliente</span><ElegirCliente valor={f.cliente} onChange={(c) => setF((x) => ({ ...x, cliente: c }))} /></label>
        <label><span className="dp-lb" style={{ marginBottom: 7 }}>Número de seguimiento</span><input value={f.tracking} onChange={(e) => setF((x) => ({ ...x, tracking: e.target.value }))} style={{ ...inp, fontFamily: MONO }} autoComplete="off" /></label>
        <label><span className="dp-lb" style={{ marginBottom: 7 }}>Qué es</span><input value={f.nota} onChange={(e) => setF((x) => ({ ...x, nota: e.target.value }))} maxLength={300} style={inp} onKeyDown={(e) => { if (e.key === "Enter") reclamar(); }} data-enter-libre="1" /></label>
        <Btn v="gold" onClick={reclamar} disabled={ocupado || !f.cliente || f.tracking.trim().length < 6}>{ocupado ? "Abriendo…" : "Reclamar bulto"}</Btn>
      </div>
      <div style={{ marginTop: 18 }}><Chips value={ver} onChange={setVer} items={[{ k: "abiertos", l: "Abiertos", n: abiertos.length }, { k: "resueltos", l: "Resueltos (30 días)", n: resueltos.length }]} /></div>
      {data.error && <p style={{ color: C.mute, fontSize: 14 }}>{data.error}</p>}
      {!data.error && lista.length === 0 && <p style={{ margin: "34px 0", color: C.mute, fontSize: 14 }}>{ver === "abiertos" ? "No hay reclamos abiertos." : "Nada resuelto en los últimos 30 días."}</p>}
      {lista.map((r) => { const e = RECLAMO[r.estado] || RECLAMO.pendiente;
        return <div key={`${r.cliente}|${r.tracking}`} className="dp-r">
          <code>{r.tracking}</code>
          <div style={{ minWidth: 0 }}>{r.clienteNombre} <span style={{ fontFamily: MONO, fontSize: 11.5, color: C.goldHi }}>{r.clienteCodigo}</span>{r.nota && <small>{r.nota}</small>}</div>
          <span style={{ color: e.c, fontWeight: 700 }}>{e.l}</span>
          <span style={{ color: C.mute }}>{r.estado === "recibido" && r.resuelto ? dia(r.resuelto) : hace(r.creado)}</span>
          {r.estado === "pendiente" || r.estado === "no_encontrado" ? <button type="button" style={{ color: "#fca5a5" }} onClick={() => cancelar(r)}>Cancelar</button> : r.chat ? <button type="button" style={{ color: C.goldHi }} onClick={() => ctx.ir("chats", { id: r.chat })}>Chat</button> : <span />}
        </div>; })}
    </div>;
  }

  const nBultos = clientes.reduce((s, c) => s + c.sueltos.reduce((a, b) => a + b.cantidad, 0) + c.ops.reduce((a, o) => a + o.bultos.reduce((x, b) => x + b.cantidad, 0), 0), 0);
  const nKg = clientes.reduce((s, c) => s + c.sueltos.reduce((a, b) => a + b.kg, 0) + c.ops.reduce((a, o) => a + o.bultos.reduce((x, b) => x + b.kg, 0), 0), 0);
  const fila = (b) => <div key={b.id} className="dp-b"><code>{b.tracking || "sin seguimiento"}{b.cantidad > 1 ? ` · ${b.cantidad} bultos` : ""}</code><span>{b.medidas}</span><span>{kg(b.kg)}</span><span>llegó {dia(b.llego)}</span></div>;
  return <div style={{ maxWidth: 1080 }}>
    <style>{CSS}</style>
    <div className="dp-top">
      <div><span className="dp-lb">En el depósito de China</span><p className="dp-big">{nBultos}<small style={{ fontSize: 17, fontWeight: 700, letterSpacing: 0, marginLeft: 10, color: C.sub }}>{nBultos === 1 ? "bulto" : "bultos"}</small></p></div>
      <div className="dp-k"><span className="dp-lb">Clientes</span><b>{clientes.length}</b></div>
      <div className="dp-k"><span className="dp-lb">Peso</span><b>{kg(nKg) || "—"}</b></div>
      <div className="dp-k"><span className="dp-lb">Reclamos abiertos</span><b>{reclamos.filter((r) => r.estado === "pendiente" || r.estado === "no_encontrado").length}</b></div>
    </div>
    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por cliente, operación o número de seguimiento" style={inp} data-enter-libre="1" />
    {data.error && <p style={{ color: C.mute, fontSize: 14 }}>{data.error}</p>}
    {!data.error && filtrados.length === 0 && <p style={{ margin: "40px 0", color: C.mute, fontSize: 14 }}>{clientes.length === 0 ? "Hoy no hay mercadería de tus clientes en el depósito." : "Nada con esa búsqueda."}</p>}
    {filtrados.map((c) => { const n = c.sueltos.reduce((a, b) => a + b.cantidad, 0) + c.ops.reduce((a, o) => a + o.bultos.reduce((x, b) => x + b.cantidad, 0), 0);
      return <div key={c.id}>
        <div className="dp-cli"><b>{c.nombre}</b><span>{c.codigo}</span><em>{n} {n === 1 ? "bulto" : "bultos"}</em>{c.chat && <button type="button" onClick={() => ctx.ir("chats", { id: c.chat })}>Chat →</button>}</div>
        {c.ops.map((o) => <div key={o.id}>
          <div className="dp-grupo"><b>{o.codigo}</b>{ESTADO[o.estado] || o.estado} · {hace(o.desde)}{o.descripcion ? ` · ${o.descripcion}` : ""}</div>
          {o.bultos.length === 0 ? <div className="dp-b"><code style={{ color: C.mute }}>Todavía sin bultos cargados</code></div> : o.bultos.map(fila)}
        </div>)}
        {c.sueltos.length > 0 && <div>
          <div className="dp-grupo"><b>Sueltos</b>todavía sin importación armada</div>
          {c.sueltos.map(fila)}
        </div>}
      </div>; })}
  </div>;
}
