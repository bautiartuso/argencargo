"use client";
// Operaciones — vista de control del vendedor (16/12/2026). Solo lectura: dónde está cada carga de
// SUS clientes, para contestar «¿qué onda mi carga?» sin entrar al panel. Agrupada por etapa, con
// buscador; al abrir una se ve el seguimiento que ve el cliente, los bultos y la guía. El dueño ve
// todas y puede filtrar por vendedor. Los datos llegan armados de /api/crm/operaciones (sin costos).
import { useState, useEffect, useMemo } from "react";
import { api } from "./_comun";
import { C, MONO, inp, Chips } from "../gi/_base";

const ETAPAS = [
  { k: "pendiente", l: "Pendiente", c: "#94a3b8" },
  { k: "en_deposito_origen", l: "En depósito origen", c: "#fbbf24" },
  { k: "en_preparacion", l: "En preparación", c: "#fbbf24" },
  { k: "en_transito", l: "En tránsito", c: "#60a5fa" },
  { k: "arribo_argentina", l: "Arribó a Argentina", c: "#a78bfa" },
  { k: "en_aduana", l: "En aduana", c: "#fb923c" },
  { k: "entregada", l: "Lista para retirar", c: "#86efac" },
  { k: "operacion_cerrada", l: "Cerrada", c: "rgba(255,255,255,0.45)" },
];
const etapa = (k) => ETAPAS.find((e) => e.k === k) || { k, l: k, c: C.sub };
const CANAL = { aereo_blanco: "Aéreo Courier", aereo_negro: "Aéreo Integral", maritimo_blanco: "Marítimo LCL/FCL", maritimo_negro: "Marítimo Integral" };
const ENTREGA = { propio: "Envío a domicilio", carrier: "Transportista", oficina: "Retira por oficina" };
const dia = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : "");
const diaHora = (ts) => { if (!ts) return ""; const d = new Date(ts); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const diasDesde = (ts) => (ts ? Math.max(0, Math.floor((Date.now() - new Date(ts).getTime()) / 864e5)) : null);
const num = (v) => Math.round(Number(v || 0)).toLocaleString("es-AR");
// Desde cuándo está en la etapa actual (la fecha que la abrió).
const desdeEtapa = (o) => ({ en_deposito_origen: o.enOrigen, en_preparacion: o.enOrigen, en_transito: o.despachada, arribo_argentina: o.enArgentina, en_aduana: o.enArgentina, entregada: o.lista, operacion_cerrada: o.cerrada }[o.estado] || o.creada);

const CSS = `
.op-fila{display:grid;grid-template-columns:92px minmax(0,1.5fr) minmax(0,1fr) 96px 104px;gap:14px;align-items:center;width:100%;padding:13px 4px;background:transparent;border:none;border-top:1px solid ${C.line};color:${C.txt};font-family:inherit;text-align:left;cursor:pointer}
.op-fila:hover{background:rgba(255,255,255,0.025)}
.op-cod{font-family:${MONO};font-size:13px;font-weight:700;color:${C.goldHi}}
.op-cli{min-width:0}.op-cli b{display:block;font-size:14px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.op-cli span,.op-can{display:block;font-size:12px;color:${C.mute};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.op-can b{display:block;font-size:12.5px;font-weight:600;color:${C.sub}}
.op-num{font-size:12.5px;color:${C.sub};text-align:right;white-space:nowrap}.op-num b{display:block;font-family:${MONO};font-size:13px;color:${C.txt};font-weight:700}
.op-sep{display:flex;align-items:center;gap:10px;margin:30px 0 4px;font-size:10.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase}
.op-sep i{width:7px;height:7px;border-radius:50%}.op-sep em{font-style:normal;color:${C.mute}}
.op-det{padding:6px 4px 22px 110px;display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:34px}
.op-lb{display:block;margin:0 0 9px;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${C.mute}}
.op-ev{display:grid;grid-template-columns:92px minmax(0,1fr);gap:12px;padding:7px 0;font-size:13px;line-height:1.4}
.op-ev time{font-family:${MONO};font-size:11.5px;color:${C.mute};padding-top:1px}.op-ev span{display:block;font-size:12px;color:${C.mute}}
.op-dato{display:flex;justify-content:space-between;gap:14px;padding:7px 0;border-top:1px solid ${C.line};font-size:13px}.op-dato:first-of-type{border-top:none}
.op-dato span{color:${C.mute}}.op-dato b{font-weight:600;text-align:right;min-width:0;overflow-wrap:anywhere}
.op-aviso{display:inline-block;margin-left:8px;font-size:10px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#fca5a5}
.op-link{background:transparent;border:none;padding:0;margin-top:14px;font:inherit;font-size:13px;font-weight:700;color:${C.goldHi};cursor:pointer}
@media (max-width:820px){
 .op-fila{grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;padding:13px 2px}
 .op-cod{grid-column:1;grid-row:1}.op-cli{grid-column:1;grid-row:2}.op-can{grid-column:1;grid-row:3}
 .op-num{grid-column:2}.op-num.a{grid-row:1}.op-num.b{grid-row:2 / span 2;align-self:start}
 .op-det{padding:4px 2px 20px;grid-template-columns:minmax(0,1fr);gap:22px}
}`;

function Detalle({ o, ir }) {
  const [d, setD] = useState(null);
  useEffect(() => { if (o.maritima) { setD({ eventos: [], bultos: [], items: [], vuelos: [], contenedores: [] }); return; } let vivo = true; api(`/api/crm/operaciones?id=${o.id}`).then((r) => { if (vivo) setD(r?.error ? { error: r.error } : r); }); return () => { vivo = false; }; }, [o.id]);
  if (!d) return <div className="op-det" style={{ color: C.mute, fontSize: 13 }}>Cargando…</div>;
  if (d.error) return <div className="op-det" style={{ color: C.mute, fontSize: 13 }}>{d.error}</div>;
  const bultos = d.bultos || []; const nb = bultos.reduce((s, b) => s + Number(b.quantity || 1), 0);
  const cont = (d.contenedores || [])[0]; const vuelo = (d.vuelos || [])[0];
  const fechas = [["Creada", o.creada], ["En depósito origen", o.enOrigen], ["Despachada", o.despachada], ["Arribó a Argentina", o.enArgentina], ["Liberada de aduana", o.liberada], ["Lista para retirar", o.lista], ["Entregada", o.entregada], ["Cerrada", o.cerrada]].filter((x) => x[1]);
  return <div className="op-det">
    <div>
      <span className="op-lb">Seguimiento que ve el cliente</span>
      {o.maritima ? <p style={{ margin: 0, fontSize: 13, color: C.sub, lineHeight: 1.5 }}>{o.descripcion || "Carga marítima"}{o.buque ? ` · ${o.buque}` : ""}</p> : (d.eventos || []).length === 0 ? <p style={{ margin: 0, fontSize: 13, color: C.mute }}>Todavía no hay novedades cargadas.</p> : d.eventos.map((e, i) => <div key={i} className="op-ev"><time>{diaHora(e.occurred_at)}</time><div>{e.title}{(e.location || e.description) && <span>{[e.location, e.description].filter(Boolean).join(" · ")}</span>}</div></div>)}
      {(d.items || []).length > 0 && <><span className="op-lb" style={{ marginTop: 22 }}>Mercadería</span>{d.items.map((it, i) => <div key={i} style={{ fontSize: 13, padding: "3px 0", color: C.sub }}>{it.quantity ? `${num(it.quantity)} × ` : ""}{it.description}</div>)}</>}
    </div>
    <div>
      <span className="op-lb">Datos</span>
      {fechas.map(([l, f]) => <div key={l} className="op-dato"><span>{l}</span><b>{dia(f)}</b></div>)}
      {o.eta && <div className="op-dato"><span>Llegada estimada</span><b>{dia(o.eta)}</b></div>}
      {(o.guia || vuelo?.international_tracking) && <div className="op-dato"><span>{o.maritima ? "Seguimiento en China" : "Guía"} {String(o.courier || vuelo?.international_carrier || "").toUpperCase()}</span><b style={{ fontFamily: MONO }}>{o.guia || vuelo?.international_tracking}</b></div>}
      {o.vuelo && <div className="op-dato"><span>{o.maritima ? "Contenedor" : "Vuelo"}</span><b style={{ fontFamily: MONO }}>{o.vuelo}</b></div>}
      {cont && <div className="op-dato"><span>Contenedor</span><b>{[cont.container_number, cont.vessel, cont.shipping_line].filter(Boolean).join(" · ")}</b></div>}
      {cont?.tracking_last && <div className="op-dato"><span>Último dato del buque</span><b>{typeof cont.tracking_last === "string" ? cont.tracking_last : cont.tracking_last?.descripcion || cont.tracking_last?.title || ""}</b></div>}
      {nb > 0 && <div className="op-dato"><span>Bultos</span><b>{nb}{o.kg > 0 ? ` · ${num(o.kg)} kg` : ""}{o.cbm > 0 ? ` · ${o.cbm.toLocaleString("es-AR", { maximumFractionDigits: 2 })} m³` : ""}</b></div>}
      {o.total > 0 && <div className="op-dato"><span>Presupuesto</span><b>USD {num(o.total)} · {o.cobrada ? "cobrada" : "sin cobrar"}</b></div>}
      {o.entrega && <div className="op-dato"><span>Entrega</span><b>{ENTREGA[o.entrega] || o.entrega}{o.dia ? ` · ${dia(o.dia)}` : ""}</b></div>}
      {o.chat && <button type="button" className="op-link" onClick={() => ir("chats", { id: o.chat })}>Abrir el chat del cliente →</button>}
    </div>
  </div>;
}

export default function Operaciones({ ctx }) {
  const [data, setData] = useState(null);
  const [q, setQ] = useState(""); const [ver, setVer] = useState("curso"); const [vend, setVend] = useState("todos"); const [abierta, setAbierta] = useState(null);
  useEffect(() => { api("/api/crm/operaciones").then((r) => setData(r?.error ? { error: r.error, ops: [] } : r)); }, []);
  const ops = data?.ops || []; const vendedores = data?.vendedores || [];
  const nombreV = useMemo(() => Object.fromEntries(vendedores.map((v) => [v.id, v.nombre])), [vendedores]);
  const filtradas = useMemo(() => {
    const t = q.trim().toLowerCase();
    return ops.filter((o) => (vend === "todos" || o.vendedor === vend) && (t ? `${o.codigo} ${o.cliente} ${o.clienteCodigo} ${o.empresa} ${o.descripcion} ${o.guia}`.toLowerCase().includes(t) : ver === "cerradas" ? o.estado === "operacion_cerrada" : ver === "retirar" ? o.estado === "entregada" : o.estado !== "operacion_cerrada"));
  }, [ops, q, ver, vend]);
  const deVend = ops.filter((o) => vend === "todos" || o.vendedor === vend);
  const cuenta = { curso: deVend.filter((o) => o.estado !== "operacion_cerrada").length, retirar: deVend.filter((o) => o.estado === "entregada").length, cerradas: deVend.filter((o) => o.estado === "operacion_cerrada").length };
  if (!data) return <div style={{ padding: 40, color: C.mute, fontSize: 14 }}>Cargando…</div>;
  return <div style={{ maxWidth: 1080 }}>
    <style>{CSS}</style>
    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por cliente, operación o guía" style={{ ...inp, marginBottom: 14 }} data-enter-libre="1" />
    <Chips value={ver} onChange={setVer} items={[{ k: "curso", l: "En curso", n: cuenta.curso }, { k: "retirar", l: "Para retirar", n: cuenta.retirar }, { k: "cerradas", l: "Cerradas (60 días)", n: cuenta.cerradas }]} />
    {vendedores.length > 1 && <Chips value={vend} onChange={setVend} items={[{ k: "todos", l: "De todos" }, ...vendedores.map((v) => ({ k: v.id, l: v.nombre.split(" ")[0], n: ops.filter((o) => o.vendedor === v.id && o.estado !== "operacion_cerrada").length }))]} />}
    {data.error && <p style={{ color: C.mute, fontSize: 14 }}>{data.error}</p>}
    {!data.error && filtradas.length === 0 && <p style={{ margin: "40px 0", color: C.mute, fontSize: 14 }}>{ops.length === 0 ? "Todavía no hay operaciones de tus clientes." : "Nada con ese filtro."}</p>}
    {ETAPAS.map((e) => { const g = filtradas.filter((o) => o.estado === e.k); if (!g.length) return null;
      return <div key={e.k}>
        <div className="op-sep" style={{ color: e.c }}><i style={{ background: e.c }} />{e.l}<em>{g.length}</em></div>
        {g.map((o) => { const dd = diasDesde(desdeEtapa(o)); const on = abierta === o.id;
          return <div key={o.id}>
            <button type="button" className="op-fila" onClick={() => setAbierta(on ? null : o.id)}>
              <span className="op-cod">{o.codigo}</span>
              <span className="op-cli"><b>{o.cliente}{o.retenida && <i className="op-aviso" style={{ fontStyle: "normal" }}>Retenida</i>}{o.perdida && <i className="op-aviso" style={{ fontStyle: "normal" }}>Decomisada</i>}</b><span>{[o.clienteCodigo, vend === "todos" && vendedores.length > 1 ? (nombreV[o.vendedor] || "").split(" ")[0] : "", o.descripcion].filter(Boolean).join(" · ")}</span></span>
              <span className="op-can"><b>{CANAL[o.canal] || o.canal}</b>{[o.vuelo, o.guia].filter(Boolean).join(" · ")}</span>
              <span className="op-num a"><b>{dd === null ? "—" : dd === 0 ? "hoy" : `${dd} d`}</b>en la etapa</span>
              <span className="op-num b"><b>{o.eta ? dia(o.eta) : "—"}</b>llegada est.</span>
            </button>
            {on && <Detalle o={o} ir={ctx.ir} />}
          </div>; })}
      </div>; })}
  </div>;
}
