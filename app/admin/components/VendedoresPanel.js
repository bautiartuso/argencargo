"use client";
// Vendedores (16/12/2026) — Admin → Comercial → Vendedores. Ver app/api/admin/vendedores/route.js.
// Equipo: cada vendedor en una fila con lo que lleva en el mes; al abrirlo, su ficha: comisión y
// escalón, los últimos meses (liquidar y pagar), su actividad en el CRM, el informe de la IA sobre
// cómo vende, su número de WhatsApp y sus datos. Clientes: de quién es cada uno, para pasarlos de a
// muchos. «Nuevo vendedor» crea la cuenta desde acá.
import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { toast, confirmDialog } from "../../../lib/ui";
// Las operaciones de los clientes del vendedor: la misma pantalla de control del CRM.
const OperacionesCrm = dynamic(() => import("../../crm/_operaciones"), { ssr: false });
// Diseños en prueba del listado (?vd=b tarjetas, ?vd=c comparativa).
const disenoDe = () => { try { const x = new URLSearchParams(window.location.search).get("vd"); return x === "b" || x === "c" ? x : "a"; } catch { return "a"; } };

const GOLD = "#E8D098", SKY = "#8CC8F5", VERDE = "#6ee7b7", ROJO = "#fca5a5", AMBAR = "#fbbf24", NAVY = "#0A1628";
const TENUE = "rgba(255,255,255,0.5)", LINEA = "1px solid rgba(255,255,255,0.08)";
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_L = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const num = (v) => Math.round(Number(v || 0)).toLocaleString("es-AR");
const pct = (v) => `${Number(v || 0).toLocaleString("es-AR", { maximumFractionDigits: 1 })} %`;
const dia = (d) => { const s = String(d || "").slice(0, 10); return s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(2, 4)}` : ""; };
const mesCorto = (k) => MESES[Number(k.slice(5, 7)) - 1];
const mesLargo = (k) => MESES_L[Number(k.slice(5, 7)) - 1];
const mesMas = (k, n) => new Date(Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
const minutos = (m) => (m == null ? "—" : m < 60 ? `${Math.round(m)} min` : m < 1440 ? `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, "0")}` : `${Math.round(m / 1440)} d`);
const pila = (n) => (n || "").split(" ")[0];

const chip = (on, color = GOLD) => ({ padding: "7px 13px", fontSize: 12.5, fontWeight: 700, borderRadius: 999, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap", border: `1px solid ${on ? color : "rgba(255,255,255,0.14)"}`, background: on ? "rgba(232,208,152,0.12)" : "transparent", color: on ? color : "rgba(255,255,255,0.7)" });
const btn = (v = "ghost") => ({ padding: "9px 15px", fontSize: 12.5, fontWeight: 800, borderRadius: 10, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap", border: v === "oro" ? "1px solid rgba(184,149,106,0.6)" : "1px solid rgba(255,255,255,0.16)", background: v === "oro" ? "linear-gradient(135deg,#B8956A,#E8C99B)" : "rgba(255,255,255,0.05)", color: v === "oro" ? NAVY : "#fff" });
const link = (color = SKY) => ({ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 12.5, fontWeight: 700, color, fontFamily: "inherit" });
const campo = { width: "100%", boxSizing: "border-box", padding: "10px 12px", fontSize: 14, borderRadius: 10, border: "1px solid rgba(255,255,255,0.14)", background: "rgba(0,0,0,0.25)", color: "#fff", fontFamily: "inherit", outline: "none" };

const CSS = `
.vd-lb{display:block;font-size:10.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${TENUE}}
.vd-sep{display:flex;align-items:center;gap:12px;margin:40px 0 16px;font-size:10.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${TENUE}}
.vd-sep::after{content:"";flex:1;height:1px;background:rgba(255,255,255,0.08)}
.vd-sep button{order:2}
.vd-fila{display:grid;grid-template-columns:minmax(0,1.5fr) 150px 110px 90px 110px 96px 96px 26px;gap:16px;align-items:center;width:100%;padding:22px 4px;background:transparent;border:none;border-bottom:${LINEA};color:#fff;font-family:inherit;text-align:left;cursor:pointer}
.vd-fila:hover{background:rgba(255,255,255,0.025)}
.vd-cab{display:grid;grid-template-columns:minmax(0,1.5fr) 150px 110px 90px 110px 96px 96px 26px;gap:16px;padding:0 4px 10px;border-bottom:${LINEA}}
.vd-cab span{font-size:10px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:${TENUE};text-align:right}.vd-cab span:first-child{text-align:left}
.vd-n{text-align:right;font-variant-numeric:tabular-nums;font-size:15px;font-weight:700;white-space:nowrap}.vd-n i{display:none;font-style:normal}
.vd-n.oro{font-size:21px;font-weight:800;color:${GOLD}}
.vd-quien b{display:block;font-size:17px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vd-quien span{display:block;margin-top:3px;font-size:12.5px;color:${TENUE};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vd-hero{display:flex;gap:44px;align-items:flex-end;flex-wrap:wrap;margin-top:26px}
.vd-big{margin:8px 0 0;font-size:58px;line-height:1;font-weight:800;letter-spacing:-.03em;color:${GOLD};font-variant-numeric:tabular-nums;white-space:nowrap}
.vd-big small{font-size:20px;font-weight:700;letter-spacing:0;margin-right:10px;opacity:.8}
.vd-kpis{display:flex;flex-wrap:wrap;gap:0;margin-top:6px}
.vd-kpi{padding:2px 26px 4px 0;margin-right:26px;border-right:${LINEA};min-width:104px}.vd-kpi:last-child{border-right:none;margin-right:0}
.vd-kpi b{display:block;margin-top:8px;color:#fff;font-size:24px;font-weight:800;line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums;white-space:nowrap}
.vd-kpi b small{font-size:12px;font-weight:600;letter-spacing:0;color:${TENUE};margin-right:5px}
.vd-kpi em{display:block;margin-top:6px;font-style:normal;font-size:12px;color:${TENUE}}
.vd-barras{display:flex;align-items:flex-end;gap:18px;height:170px;margin-top:6px;max-width:760px}
.vd-barra{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:stretch;gap:6px;height:100%;background:none;border:none;padding:0;cursor:pointer;font-family:inherit;color:#fff;min-width:0}
.vd-barra span{font-size:11.5px;font-weight:700;text-align:center;font-variant-numeric:tabular-nums;white-space:nowrap}
.vd-barra i{display:block;border-radius:4px 4px 0 0;min-height:2px;width:100%;max-width:64px;margin:0 auto}
.vd-barra u{display:block;text-decoration:none;font-size:11px;text-align:center;font-variant-numeric:tabular-nums;white-space:nowrap}
.vd-barra em{font-style:normal;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;text-align:center;padding-top:6px;border-top:${LINEA}}
.vd-dos{display:flex;gap:44px;flex-wrap:wrap}.vd-dos>div{flex:1 1 300px;min-width:0}
.vd-pt{display:flex;gap:10px;padding:8px 0;font-size:14px;line-height:1.45;color:rgba(255,255,255,0.88)}.vd-pt::before{content:"";flex:none;width:6px;height:6px;margin-top:8px;border-radius:50%;background:var(--c)}
.vd-hacer{display:grid;grid-template-columns:130px minmax(0,1fr) minmax(0,1fr);gap:16px;padding:11px 0;border-top:${LINEA};font-size:13.5px;line-height:1.45}
.vd-hacer b{font-weight:700;color:#fff}.vd-hacer span{color:${TENUE}}.vd-hacer div{color:rgba(255,255,255,0.9)}
.vd-op{display:flex;gap:12px;padding:8px 0;border-top:${LINEA};font-size:13px;align-items:baseline}
.vd-tjs{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:0;border-top:${LINEA}}
.vd-tj{display:block;text-align:left;background:none;border:none;border-right:${LINEA};border-bottom:${LINEA};padding:30px 34px 28px;font-family:inherit;color:#fff;cursor:pointer;min-width:0}
.vd-tj:hover{background:rgba(255,255,255,0.022)}
.vd-av{width:52px;height:52px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:17px;font-weight:800;color:${GOLD};background:linear-gradient(135deg,rgba(232,208,152,.2),rgba(232,208,152,.04));border:1px solid rgba(232,208,152,.35)}
.vd-pt2{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:7px;vertical-align:1px}
.vd-mini{display:flex;align-items:flex-end;gap:7px;height:64px}.vd-mini i{flex:1;display:block;border-radius:3px 3px 0 0;min-height:2px;background:rgba(232,208,152,.28)}.vd-mini i.on{background:${GOLD}}
.vd-g3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:20px 18px;margin-top:26px;padding-top:22px;border-top:${LINEA}}
.vd-g3 b{display:block;margin-top:7px;font-size:21px;font-weight:800;color:#fff;line-height:1;font-variant-numeric:tabular-nums;white-space:nowrap}
.vd-cmp{display:grid;border-top:${LINEA}}
.vd-cmp>div{display:contents}.vd-cmp>div>*{padding:15px 18px;border-bottom:${LINEA};min-width:0}
.vd-cmp .l{font-size:12.5px;color:${TENUE};padding-left:4px;align-self:center}
.vd-cmp .v{font-size:17px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums;white-space:nowrap}.vd-cmp .v.m{color:${GOLD}}
.vd-cmp .v small{display:block;margin-top:4px;font-size:11.5px;font-weight:500;color:${TENUE};white-space:normal}
.vd-cmp .h{font-size:19px;font-weight:800;color:#fff;background:none;border:none;border-bottom:${LINEA};text-align:left;font-family:inherit;cursor:pointer}
.vd-cmp .h small{display:block;margin-top:5px;font-size:12px;font-weight:500;color:${TENUE}}.vd-cmp .h:hover{color:${GOLD}}
.vd-parte{display:flex;height:10px;border-radius:5px;overflow:hidden;background:rgba(255,255,255,.07);margin-top:14px}.vd-parte i{display:block;height:100%}
.vd-ficha2{display:grid;grid-template-columns:minmax(300px,0.9fr) minmax(0,1.6fr);gap:56px;align-items:end;margin-top:26px}
.vd-kgrid{display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:26px 18px}
.vd-kgrid .vd-kpi{border-right:none;margin:0;padding:0 0 0 16px;border-left:${LINEA}}
.vd-tres{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:30px 46px}
@media (max-width:860px){
 .vd-kgrid{grid-template-columns:1fr 1fr}.vd-tjs{grid-template-columns:minmax(0,1fr)}.vd-tj{padding:24px 6px;border-right:none}.vd-ficha2{grid-template-columns:minmax(0,1fr);gap:26px}
 .vd-cab{display:none}
 .vd-fila{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px 16px;padding:18px 2px}
 .vd-quien{grid-column:1 / -1}.vd-fila>svg{display:none}
 .vd-n{text-align:left;font-size:15px}.vd-n i{display:block;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:${TENUE};margin-bottom:2px}
 .vd-big{font-size:44px}.vd-hero{gap:22px}.vd-kpi{margin-right:18px;padding-right:18px;margin-bottom:14px}
 .vd-hacer{grid-template-columns:minmax(0,1fr);gap:3px}
}`;

export default function VendedoresPanel({ token }) {
  const [vista, setVista] = useState("equipo");
  const [d, setD] = useState(null);
  const [abierto, setAbierto] = useState(null);
  const [alta, setAlta] = useState(false);
  const api = async (cuerpo, query = "", ruta = "") => {
    const r = await fetch(`/api/admin/vendedores${ruta}${query}`, { method: cuerpo ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, ...(cuerpo ? { "Content-Type": "application/json" } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    const x = await r.json().catch(() => null);
    if (!r.ok || !x || x.error) throw new Error(x?.error || "No se pudo conectar");
    return x;
  };
  const cargar = async () => { try { setD(await api()); } catch (e) { toast(e.message, "error"); } };
  useEffect(() => { cargar(); }, []);
  const v = d && abierto ? d.vendedores.find((x) => x.id === abierto) : null;

  if (v) return <div><style>{CSS}</style><Ficha v={v} d={d} api={api} cargar={cargar} volver={() => setAbierto(null)} /></div>;
  return (
    <div>
      <style>{CSS}</style>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 22, borderBottom: LINEA, marginBottom: 24 }}>
        {[["equipo", "Equipo"], ["clientes", "Clientes"]].map(([k, l]) => (
          <button key={k} onClick={() => setVista(k)} style={{ background: "none", border: "none", borderBottom: `2px solid ${vista === k ? GOLD : "transparent"}`, padding: "0 0 11px", marginBottom: -1, cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, color: vista === k ? "#fff" : TENUE }}>{l}</button>
        ))}
        <span style={{ flex: 1 }} />
        <button onClick={() => setAlta(!alta)} style={{ ...btn(alta ? "ghost" : "oro"), marginBottom: 9 }}>{alta ? "Cancelar" : "Nuevo vendedor"}</button>
      </div>
      {alta ? <Alta d={d} api={api} listo={async (id) => { setAlta(false); await cargar(); if (id) setAbierto(id); }} /> : null}
      {vista === "clientes" ? <Clientes api={api} /> : !d ? <p style={{ color: TENUE, fontSize: 13 }}>Cargando…</p> : <Equipo d={d} abrir={setAbierto} api={api} cargar={cargar} />}
    </div>
  );
}

function Equipo({ d, abrir, api, cargar }) {
  const [ocupado, setOcupado] = useState(false);
  const filas = d.vendedores.map((v) => ({ v, m: v.meses.find((x) => x.mes === d.mes) }));
  const total = filas.reduce((s, { m }) => s + (m.liquidacion ? m.liquidacion.comision : m.comision), 0);
  const limpio = filas.reduce((s, { m }) => s + m.limpio, 0);
  const registros = async (v) => { if (ocupado) return; setOcupado(true); try { await api({ accion: "registros", vendedor: v.id }); toast(`Los registros nuevos quedan de ${v.nombre}`); await cargar(); } catch (e) { toast(e.message, "error"); } setOcupado(false); };
  const asignar = async (n, v) => { if (ocupado) return; setOcupado(true); try { await api({ accion: "numero", phone_number_id: n.id, vendedor: v.id }); toast(`Número de ${v.nombre}`); await cargar(); } catch (e) { toast(e.message, "error"); } setOcupado(false); };
  const diseno = disenoDe();
  const ini = (n) => (n || "").split(" ").filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  const com = (m) => (m.liquidacion ? m.liquidacion.comision : m.comision);
  const COLORES = [GOLD, SKY, VERDE, "#c4b5fd", AMBAR];
  const pie = <>
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "18px 4px", borderBottom: LINEA, fontSize: 13.5, color: "#fff" }}>
      <span style={{ marginRight: 6 }}>Quien se registra solo en el portal queda de</span>
      {d.vendedores.map((v) => <button key={v.id} disabled={ocupado} onClick={() => d.registros !== v.id && registros(v)} style={chip(d.registros === v.id)}>{pila(v.nombre)}</button>)}
    </div>
    {d.sinVendedor.map((n) => (
      <div key={n.id} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "14px 4px", borderBottom: LINEA, fontSize: 13, color: "#fff" }}>
        <span style={{ fontWeight: 700 }}>{n.numero || n.id}</span><span style={{ color: AMBAR }}>sin vendedor</span>
        {d.vendedores.map((v) => <button key={v.id} disabled={ocupado} onClick={() => asignar(n, v)} style={chip(false)}>Es de {pila(v.nombre)}</button>)}
      </div>
    ))}
  </>;
  const cabeza = <div className="vd-hero" style={{ marginTop: 0, marginBottom: 30 }}>
    <div><span className="vd-lb">Comisiones de {mesLargo(d.mes)}</span><p className="vd-big"><small>USD</small>{num(total)}</p></div>
    <div className="vd-kpis">
      <div className="vd-kpi"><span className="vd-lb">Limpio del mes</span><b><small>USD</small>{num(limpio)}</b></div>
      <div className="vd-kpi"><span className="vd-lb">Vendedores</span><b>{d.vendedores.length}</b></div>
      <div className="vd-kpi"><span className="vd-lb">En curso</span><b>{d.vendedores.reduce((s, x) => s + x.opsEnCurso, 0)}</b><em>operaciones</em></div>
      <div className="vd-kpi"><span className="vd-lb">Por cobrar</span><b><small>USD</small>{num(d.vendedores.reduce((s, x) => s + x.porCobrar, 0))}</b></div>
    </div>
  </div>;

  // B · una tarjeta grande por vendedor.
  if (diseno === "b") return <div>
    {cabeza}
    <div className="vd-tjs">{filas.map(({ v, m }) => { const a = v.actividad || {}; const nota = v.informe?.informe?.nota; const tope = Math.max(1, ...v.meses.map((x) => x.trajo)); const conectado = v.numeros.some((n) => n.estado === "conectado" || n.estado === "connected");
      const meta = !m.liquidacion && m.proximo ? m.limpio + m.proximo.falta : null;
      return <button key={v.id} type="button" className="vd-tj" onClick={() => abrir(v.id)}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <span className="vd-av">{ini(v.nombre)}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <b style={{ display: "block", fontSize: 20, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{v.nombre}</b>
            <span style={{ display: "block", marginTop: 4, fontSize: 12.5, color: TENUE }}><i className="vd-pt2" style={{ background: v.numeros.length ? (conectado ? VERDE : AMBAR) : "rgba(255,255,255,.25)" }} />{v.numeros.map((n) => n.numero).join(" · ") || "sin número conectado"} · {num(v.clientes)} clientes</span>
          </div>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={TENUE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 30, marginTop: 28 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <span className="vd-lb">Comisión de {mesLargo(d.mes)}</span>
            <p className="vd-big" style={{ fontSize: 46 }}><small style={{ fontSize: 17 }}>USD</small>{num(com(m))}</p>
            <p style={{ margin: "10px 0 0", fontSize: 13, color: "rgba(255,255,255,.72)" }}>{m.limpio > 0 ? <><b style={{ color: "#fff" }}>{pct(m.pct)}</b> de USD {num(m.limpio)} limpios</> : "Sin limpio todavía"}</p>
            {meta ? <div style={{ height: 4, borderRadius: 2, background: "rgba(255,255,255,.08)", overflow: "hidden", marginTop: 12, maxWidth: 300 }}><div style={{ width: `${Math.max(2, Math.min(100, (m.limpio / meta) * 100))}%`, height: "100%", background: GOLD }} /></div> : null}
          </div>
          <div style={{ width: 170, flex: "none" }}><div className="vd-mini">{[...v.meses].reverse().map((x) => <i key={x.mes} className={x.mes === d.mes ? "on" : ""} style={{ height: `${Math.max(3, (Math.max(0, x.trajo) / tope) * 100)}%` }} />)}</div><span className="vd-lb" style={{ marginTop: 8, fontSize: 9.5 }}>Limpio · 6 meses</span></div>
        </div>
        <div className="vd-g3">
          <div><span className="vd-lb">En curso</span><b>{v.opsEnCurso}</b></div>
          <div><span className="vd-lb">Por cobrar</span><b>{num(v.porCobrar)}</b></div>
          <div><span className="vd-lb">Cerradas</span><b>{m.nOps}</b></div>
          <div><span className="vd-lb">Responde en</span><b>{minutos(a.respuesta_min)}</b></div>
          <div><span className="vd-lb">Sin contestar</span><b style={{ color: a.sin_contestar > 20 ? AMBAR : "#fff" }}>{a.sin_contestar ?? "—"}</b></div>
          <div><span className="vd-lb">Nota de la IA</span><b style={{ color: nota >= 8 ? VERDE : nota >= 6 ? GOLD : nota ? ROJO : "#fff" }}>{nota ? `${nota} / 10` : "—"}</b></div>
        </div>
      </button>; })}</div>
    {pie}
  </div>;

  // C · comparativa: una columna por vendedor, una fila por número; el mejor de cada fila en dorado.
  if (diseno === "c") {
    const totLimpio = Math.max(1, filas.reduce((s, { m }) => s + Math.max(0, m.limpio), 0));
    const F = [
      ["Comisión", ({ m }) => com(m), (x) => `USD ${num(x)}`, 1],
      ["Limpio que trajo", ({ m }) => m.limpio, (x) => `USD ${num(x)}`, 1],
      ["Operaciones cerradas", ({ m }) => m.nOps, (x) => x, 1],
      ["Operaciones en curso", ({ v }) => v.opsEnCurso, (x) => x, 1],
      ["Por cobrar", ({ v }) => v.porCobrar, (x) => `USD ${num(x)}`, 0],
      ["Clientes", ({ v }) => v.clientes, (x) => num(x), 0],
      ["Responde en", ({ v }) => v.actividad?.respuesta_min ?? null, (x) => minutos(x), -1],
      ["Chats sin contestar", ({ v }) => v.actividad?.sin_contestar ?? null, (x) => x ?? "—", -1],
      ["Mensajes · 30 días", ({ v }) => v.actividad?.enviados ?? 0, (x) => num(x), 1],
      ["Cotizaciones · 30 días", ({ v }) => v.actividad?.cotizaciones ?? 0, (x, f) => <>{num(x)}<small>{f.v.actividad?.aceptadas ?? 0} aceptadas</small></>, 1],
      ["Nota de la IA", ({ v }) => v.informe?.informe?.nota ?? null, (x) => (x ? `${x} / 10` : "—"), 1],
    ];
    return <div>
      {cabeza}
      <span className="vd-lb">Quién trajo el limpio de {mesLargo(d.mes)}</span>
      <div className="vd-parte">{filas.map(({ v, m }, i) => <i key={v.id} title={v.nombre} style={{ width: `${(Math.max(0, m.limpio) / totLimpio) * 100}%`, background: COLORES[i % COLORES.length] }} />)}</div>
      <div style={{ display: "flex", gap: 22, flexWrap: "wrap", margin: "10px 0 26px", fontSize: 12.5, color: "rgba(255,255,255,.75)" }}>{filas.map(({ v, m }, i) => <span key={v.id}><i className="vd-pt2" style={{ background: COLORES[i % COLORES.length] }} />{pila(v.nombre)} · {Math.round((Math.max(0, m.limpio) / totLimpio) * 100)} %</span>)}</div>
      <div className="vd-cmp" style={{ gridTemplateColumns: `minmax(170px,240px) repeat(${filas.length}, minmax(0,1fr))` }}>
        <div><span className="l" />{filas.map(({ v }) => <button key={v.id} type="button" className="h" onClick={() => abrir(v.id)}>{v.nombre}<small>{v.numeros.map((n) => n.numero).join(" · ") || "sin número conectado"} · ver ficha →</small></button>)}</div>
        {F.map(([l, val, fmt, mejor]) => { const vals = filas.map((f) => val(f)); const nums = vals.filter((x) => x != null && x !== 0); const top = !mejor || nums.length < 1 ? null : mejor > 0 ? Math.max(...nums) : Math.min(...nums);
          return <div key={l}><span className="l">{l}</span>{filas.map((f, i) => <span key={f.v.id} className={`v${top != null && vals[i] === top && filas.length > 1 ? " m" : ""}`}>{fmt(vals[i], f)}</span>)}</div>; })}
      </div>
      {pie}
    </div>;
  }

  return (
    <div>
      <div className="vd-hero" style={{ marginTop: 0, marginBottom: 34 }}>
        <div><span className="vd-lb">Comisiones de {mesLargo(d.mes)}</span><p className="vd-big"><small>USD</small>{num(total)}</p></div>
        <div className="vd-kpis">
          <div className="vd-kpi"><span className="vd-lb">Limpio del mes</span><b><small>USD</small>{num(limpio)}</b></div>
          <div className="vd-kpi"><span className="vd-lb">Vendedores</span><b>{d.vendedores.length}</b></div>
          <div className="vd-kpi"><span className="vd-lb">En curso</span><b>{d.vendedores.reduce((s, x) => s + x.opsEnCurso, 0)}</b><em>operaciones</em></div>
        </div>
      </div>
      <div className="vd-cab"><span>Vendedor</span><span>Comisión</span><span>Limpio</span><span>En curso</span><span>Por cobrar</span><span>Responde</span><span>Sin contestar</span><span /></div>
      {filas.map(({ v, m }) => { const a = v.actividad || {}; const nota = v.informe?.informe?.nota;
        return (
          <button key={v.id} type="button" className="vd-fila" onClick={() => abrir(v.id)}>
            <span className="vd-quien"><b>{v.nombre}</b><span>{[v.numeros.map((n) => n.numero).join(" · ") || "sin número", `${num(v.clientes)} clientes`, nota ? `nota ${nota}/10` : ""].filter(Boolean).join(" · ")}</span></span>
            <span className="vd-n oro"><i>Comisión</i>USD {num(m.liquidacion ? m.liquidacion.comision : m.comision)}</span>
            <span className="vd-n"><i>Limpio</i>{num(m.limpio)}</span>
            <span className="vd-n"><i>En curso</i>{v.opsEnCurso}</span>
            <span className="vd-n"><i>Por cobrar</i>{num(v.porCobrar)}</span>
            <span className="vd-n"><i>Responde</i>{minutos(a.respuesta_min)}</span>
            <span className="vd-n" style={{ color: a.sin_contestar > 20 ? AMBAR : "#fff" }}><i>Sin contestar</i>{a.sin_contestar ?? "—"}</span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={TENUE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        ); })}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "18px 4px", borderBottom: LINEA, fontSize: 13.5, color: "#fff" }}>
        <span style={{ marginRight: 6 }}>Quien se registra solo en el portal queda de</span>
        {d.vendedores.map((v) => <button key={v.id} disabled={ocupado} onClick={() => d.registros !== v.id && registros(v)} style={chip(d.registros === v.id)}>{pila(v.nombre)}</button>)}
      </div>
      {d.sinVendedor.map((n) => (
        <div key={n.id} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "14px 4px", borderBottom: LINEA, fontSize: 13, color: "#fff" }}>
          <span style={{ fontWeight: 700 }}>{n.numero || n.id}</span><span style={{ color: AMBAR }}>sin vendedor</span>
          {d.vendedores.map((v) => <button key={v.id} disabled={ocupado} onClick={() => asignar(n, v)} style={chip(false)}>Es de {pila(v.nombre)}</button>)}
        </div>
      ))}
    </div>
  );
}

function Alta({ d, api, listo }) {
  const hoy = d?.mes || new Date().toISOString().slice(0, 7);
  const [f, setF] = useState({ nombre: "", email: "", password: "", desde: hoy });
  const [ocupado, setOcupado] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const crear = async () => {
    if (ocupado) return; setOcupado(true);
    try { const r = await api({ accion: "nuevo", ...f }); toast(`${f.nombre} ya es vendedor`); await listo(r.id); } catch (e) { toast(e.message, "error"); }
    setOcupado(false);
  };
  return (
    <div data-enter-scope="1" style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end", padding: "0 0 26px", marginBottom: 26, borderBottom: LINEA }}>
      <label style={{ flex: "1 1 200px" }}><span className="vd-lb" style={{ marginBottom: 7 }}>Nombre y apellido</span><input value={f.nombre} onChange={set("nombre")} style={campo} autoFocus /></label>
      <label style={{ flex: "1 1 220px" }}><span className="vd-lb" style={{ marginBottom: 7 }}>Mail con el que entra</span><input type="email" value={f.email} onChange={set("email")} style={campo} autoComplete="off" /></label>
      <label style={{ flex: "1 1 180px" }}><span className="vd-lb" style={{ marginBottom: 7 }}>Contraseña</span><input type="password" value={f.password} onChange={set("password")} style={campo} autoComplete="new-password" /></label>
      <div><span className="vd-lb" style={{ marginBottom: 7 }}>Cobra comisión desde</span><div style={{ display: "flex", gap: 6 }}>{[0, 1].map((n) => { const k = mesMas(hoy, n); return <button key={k} type="button" onClick={() => setF((x) => ({ ...x, desde: k }))} style={chip(f.desde === k)}>{mesLargo(k)}</button>; })}</div></div>
      <button disabled={ocupado || !f.nombre.trim() || !f.email.trim() || f.password.length < 8} onClick={crear} style={{ ...btn("oro"), opacity: ocupado || !f.nombre.trim() || !f.email.trim() || f.password.length < 8 ? 0.5 : 1 }}>{ocupado ? "Creando…" : "Crear vendedor"}</button>
    </div>
  );
}

function Ficha({ v, d, api, cargar, volver }) {
  const [mes, setMes] = useState(d.mes);
  const [ocupado, setOcupado] = useState(false);
  const [verOps, setVerOps] = useState(false);
  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState({ nombre: v.nombre, desde: v.desde });
  const [informe, setInforme] = useState(v.informe);
  const [armando, setArmando] = useState(false);
  const hacer = async (cuerpo, ok) => { if (ocupado) return false; setOcupado(true); let bien = true; try { await api(cuerpo); if (ok) toast(ok); await cargar(); } catch (e) { toast(e.message, "error"); bien = false; } setOcupado(false); return bien; };
  const armar = async (avisar) => { if (armando) return; setArmando(true); try { const r = await api({ vendedor: v.id }, "", "/informe"); setInforme(r.informe); } catch (e) { if (avisar) toast(e.message, "error"); } setArmando(false); };
  const a = v.actividad || {};
  // El informe se rehace solo cuando tiene más de una semana (o no hay) y el vendedor tiene chats propios.
  useEffect(() => { const viejo = !informe || Date.now() - new Date(informe.created_at).getTime() > 7 * 864e5; if (viejo && (a.enviados || 0) >= 30) armar(false); }, [v.id]);

  const m = v.meses.find((x) => x.mes === mes) || v.meses[0];
  const l = m.liquidacion; const ver = l || m;
  const sinArrancar = v.desde && mes < v.desde;
  const tope = Math.max(1, ...v.meses.map((x) => x.trajo));
  const meta = !l && m.proximo ? m.limpio + m.proximo.falta : null;
  const inf = informe?.informe;
  const libres = d.sinVendedor || [];
  const conv = a.cotizaciones ? Math.round((a.aceptadas / a.cotizaciones) * 100) : null;

  return (
    <div>
      <button onClick={volver} style={{ ...link(TENUE), marginBottom: 18 }}>← Equipo</button>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 18, flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 30, fontWeight: 800, color: "#fff", letterSpacing: "-0.02em" }}>{v.nombre}</h2>
          <p style={{ margin: "6px 0 0", fontSize: 13.5, color: TENUE }}>{[v.email, v.numeros.map((n) => n.numero).join(" · ") || "sin número de WhatsApp", v.desde ? `comisión desde ${mesLargo(v.desde)} ${v.desde.slice(0, 4)}` : "todavía sin comisión"].filter(Boolean).join(" · ")}</p>
        </div>
        <button onClick={() => { setForm({ nombre: v.nombre, desde: v.desde }); setEditando(!editando); }} style={btn()}>{editando ? "Cancelar" : "Editar"}</button>
      </div>
      {editando ? (
        <div data-enter-scope="1" style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end", marginTop: 18, paddingBottom: 22, borderBottom: LINEA }}>
          <label style={{ flex: "1 1 240px" }}><span className="vd-lb" style={{ marginBottom: 7 }}>Nombre y apellido</span><input value={form.nombre} onChange={(e) => setForm((x) => ({ ...x, nombre: e.target.value }))} style={campo} /></label>
          <div><span className="vd-lb" style={{ marginBottom: 7 }}>Cobra comisión desde</span><div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {[-2, -1, 0, 1].map((n) => { const k = mesMas(d.mes, n); return <button key={k} type="button" onClick={() => setForm((x) => ({ ...x, desde: k }))} style={chip(form.desde === k)}>{mesLargo(k)}</button>; })}
            {form.desde && ![-2, -1, 0, 1].some((n) => mesMas(d.mes, n) === form.desde) ? <button type="button" style={chip(true)}>{mesLargo(form.desde)} {form.desde.slice(0, 4)}</button> : null}
            <button type="button" onClick={() => setForm((x) => ({ ...x, desde: null }))} style={chip(!form.desde)}>Sin comisión</button>
          </div></div>
          <button disabled={ocupado} onClick={async () => { if (await hacer({ accion: "editar", vendedor: v.id, nombre: form.nombre, desde: form.desde }, "Guardado")) setEditando(false); }} style={btn("oro")}>Guardar</button>
        </div>
      ) : null}

      <div className="vd-ficha2">
        <div style={{ minWidth: 0 }}>
          <span className="vd-lb">Comisión de {mesLargo(mes)}{l ? (l.pagada ? " · pagada" : " · liquidada") : m.enCurso ? " · en curso" : ""}</span>
          <p className="vd-big"><small>USD</small>{num(ver.comision)}</p>
          <p style={{ margin: "12px 0 0", fontSize: 14, color: "rgba(255,255,255,0.75)" }}>{sinArrancar ? "Todavía no cobraba comisión" : <><b style={{ color: "#fff" }}>{pct(ver.pct)}</b> de USD {num(ver.limpio)} limpios · ganancia {num(ver.ganancia)} − gastos {num(ver.gastos)}</>}</p>
          {meta ? <div style={{ marginTop: 12, maxWidth: 360 }}>
            <div style={{ height: 5, borderRadius: 3, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}><div style={{ width: `${Math.max(2, Math.min(100, (m.limpio / meta) * 100))}%`, height: "100%", background: GOLD, borderRadius: 3 }} /></div>
            <p style={{ margin: "7px 0 0", fontSize: 12.5, color: TENUE }}>Le faltan USD {num(m.proximo.falta)} para el {pct(m.proximo.pct)}</p>
          </div> : null}
        </div>
        <div style={{ minWidth: 0 }}>
          <span className="vd-lb" style={{ marginBottom: 10 }}>Limpio que trajo · últimos meses</span>
          <div className="vd-barras" style={{ maxWidth: "none" }}>
        {[...v.meses].reverse().map((x) => { const c = x.liquidacion ? x.liquidacion.comision : x.comision; const on = x.mes === mes;
          return <button key={x.mes} type="button" className="vd-barra" onClick={() => { setMes(x.mes); setVerOps(false); }}>
            <span style={{ color: on ? "#fff" : TENUE }}>{x.trajo > 0 ? num(x.trajo) : "—"}</span>
            <i style={{ height: `${Math.max(1.5, (Math.max(0, x.trajo) / tope) * 100)}%`, background: on ? GOLD : "rgba(232,208,152,0.28)" }} />
            <em style={{ color: on ? GOLD : TENUE }}>{mesCorto(x.mes)}{x.liquidacion?.pagada ? " ✓" : ""}</em>
            <u style={{ color: c > 0 ? (on ? GOLD : "rgba(255,255,255,0.7)") : "rgba(255,255,255,0.3)" }}>{c > 0 ? `comisión ${num(c)}` : "sin comisión"}</u>
          </button>; })}
          </div>
        </div>
      </div>
      <div className="vd-kgrid" style={{ marginTop: 34 }}>
        <div className="vd-kpi"><span className="vd-lb">Clientes</span><b>{num(v.clientes)}</b></div>
        <div className="vd-kpi"><span className="vd-lb">En curso</span><b>{v.opsEnCurso}</b><em>operaciones</em></div>
        <div className="vd-kpi"><span className="vd-lb">Por cobrar</span><b><small>USD</small>{num(v.porCobrar)}</b></div>
        <div className="vd-kpi"><span className="vd-lb">Cerradas</span><b>{ver.nOps}</b><em>en {mesLargo(mes)}</em></div>
        <div className="vd-kpi"><span className="vd-lb">Responde en</span><b>{minutos(a.respuesta_min)}</b><em>la mitad de las veces</em></div>
        <div className="vd-kpi"><span className="vd-lb">Sin contestar</span><b style={{ color: a.sin_contestar > 20 ? AMBAR : "#fff" }}>{a.sin_contestar ?? "—"}</b><em>chats esperando</em></div>
        <div className="vd-kpi"><span className="vd-lb">Mensajes</span><b>{num(a.enviados)}</b><em>en {num(a.chats)} chats · 30 días</em></div>
        <div className="vd-kpi"><span className="vd-lb">Cotizaciones</span><b>{num(a.cotizaciones)}</b><em>{conv == null ? "30 días" : `${a.aceptadas} aceptadas · ${conv} %`}</em></div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 26 }}>
        {l?.pagada ? <span style={{ fontSize: 13, fontWeight: 700, color: VERDE }}>{mesLargo(mes)}: pagada el {dia(l.pagada)}{l.medio ? (l.medio === "efectivo" ? " en efectivo" : " por transferencia") : ""}</span>
          : l ? <>
            <span style={{ fontSize: 12.5, color: TENUE }}>{mesLargo(mes)}: liquidada el {dia(l.el)}</span>
            <button disabled={ocupado} onClick={() => hacer({ accion: "pagar", id: l.id, medio: "transferencia" }, "Pago registrado")} style={btn("oro")}>Pagué por transferencia</button>
            <button disabled={ocupado} onClick={() => hacer({ accion: "pagar", id: l.id, medio: "efectivo" }, "Pago registrado")} style={btn()}>Pagué en efectivo</button>
            <button disabled={ocupado} onClick={() => hacer({ accion: "anular", id: l.id }, "Liquidación anulada")} style={link(ROJO)}>Anular</button>
          </>
          : m.terminado && !sinArrancar && m.nOps > 0 ? <button disabled={ocupado} onClick={async () => { if (await confirmDialog(`Comisión de ${v.nombre} por ${mesLargo(mes)}: USD ${num(m.comision)} (${pct(m.pct)} de USD ${num(m.limpio)} limpios).`, { title: "¿Liquidar el mes?", confirmText: "Liquidar" })) hacer({ accion: "liquidar", vendedor: v.id, mes }, "Mes liquidado"); }} style={btn("oro")}>Liquidar {mesLargo(mes)}</button>
          : null}
        {m.ops.length ? <button onClick={() => setVerOps(!verOps)} style={link()}>{verOps ? "Ocultar operaciones" : `Ver las ${m.ops.length} operaciones de ${mesLargo(mes)}`}</button> : null}
      </div>
      {verOps ? <div style={{ marginTop: 12 }}>
        {l && Math.abs(l.comision - m.comision) >= 1 ? <div style={{ fontSize: 12.5, color: AMBAR, marginBottom: 8 }}>La cuenta de hoy da USD {num(m.comision)}: cambió después de liquidar.</div> : null}
        {m.ops.map((o) => (
          <div key={o.id} className="vd-op">
            <span style={{ width: 74, flex: "none", fontFamily: "monospace", color: SKY }}>{o.codigo}</span>
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#fff" }}>{o.cliente}</span>
            <span style={{ width: 62, flex: "none", color: TENUE, textAlign: "right" }}>{dia(o.fecha).slice(0, 5)}</span>
            <span style={{ width: 90, flex: "none", textAlign: "right", fontWeight: 700, color: o.ganancia < 0 ? ROJO : "#fff", fontVariantNumeric: "tabular-nums" }}>{o.ganancia < 0 ? "−" : ""}USD {num(Math.abs(o.ganancia))}</span>
          </div>
        ))}
      </div> : null}

      {(v.pagos || []).length ? <>
        <div className="vd-sep">Pagos de comisión</div>
        {v.pagos.map((p) => <div key={p.mes} className="vd-op" style={{ fontSize: 14 }}>
          <span style={{ width: 96, flex: "none", color: "#fff", fontVariantNumeric: "tabular-nums" }}>{dia(p.el)}</span>
          <span style={{ flex: 1, minWidth: 0, color: "rgba(255,255,255,0.8)" }}>Comisión de {mesLargo(p.mes)} {p.mes.slice(0, 4)}{p.medio ? ` · ${p.medio === "efectivo" ? "en efectivo" : "por transferencia"}` : ""}</span>
          <span style={{ flex: "none", fontWeight: 800, color: "#fff", fontVariantNumeric: "tabular-nums" }}>USD {num(p.comision)}</span>
        </div>)}
      </> : null}

      <div className="vd-sep">Cómo vende{inf ? <button disabled={armando} onClick={() => armar(true)} style={link()}>{armando ? "Armando…" : "Actualizar"}</button> : null}</div>
      {!inf ? <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <span style={{ fontSize: 14, color: TENUE }}>{armando ? "La IA está leyendo sus chats…" : (a.enviados || 0) < 30 ? "Todavía no tiene chats propios para leer." : "Sin informe todavía."}</span>
        {!armando && (a.enviados || 0) >= 30 ? <button onClick={() => armar(true)} style={btn("oro")}>Armar informe</button> : null}
      </div> : <div style={{ opacity: armando ? 0.5 : 1 }}>
        <div style={{ display: "flex", gap: 26, alignItems: "flex-start", flexWrap: "wrap" }}>
          <div style={{ flex: "none" }}><span className="vd-lb">Nota</span><p style={{ margin: "6px 0 0", fontSize: 46, lineHeight: 1, fontWeight: 800, color: inf.nota >= 8 ? VERDE : inf.nota >= 6 ? GOLD : ROJO, fontVariantNumeric: "tabular-nums" }}>{inf.nota}<small style={{ fontSize: 16, color: TENUE, fontWeight: 700 }}> / 10</small></p></div>
          <div style={{ flex: "1 1 420px", minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 16, lineHeight: 1.55, color: "#fff" }}>{inf.resumen}</p>
            <p style={{ margin: "8px 0 0", fontSize: 12, color: TENUE }}>Informe del {dia(informe.created_at)} · {informe.n_chats} chats y {num(informe.n_mensajes)} mensajes de los últimos 14 días</p>
          </div>
        </div>
        <div className="vd-tres" style={{ marginTop: 28 }}>
          <div><span className="vd-lb" style={{ color: VERDE, marginBottom: 6 }}>Fortalezas</span>{(inf.fortalezas || []).map((t, i) => <div key={i} className="vd-pt" style={{ "--c": VERDE }}>{t}</div>)}</div>
          <div><span className="vd-lb" style={{ color: AMBAR, marginBottom: 6 }}>Para mejorar</span>{(inf.a_mejorar || []).map((t, i) => <div key={i} className="vd-pt" style={{ "--c": AMBAR }}>{t}</div>)}</div>
          <div><span className="vd-lb" style={{ marginBottom: 6 }}>Qué manda</span>{(inf.que_manda || []).map((t, i) => <div key={i} className="vd-pt" style={{ "--c": SKY }}>{t}</div>)}
            <span className="vd-lb" style={{ margin: "20px 0 8px" }}>Cómo habla</span><p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: "rgba(255,255,255,0.88)" }}>{inf.como_habla}</p></div>
          <div><span className="vd-lb" style={{ marginBottom: 6 }}>Qué le dicen los clientes</span>{(inf.clientes_dicen || []).map((t, i) => <div key={i} className="vd-pt" style={{ "--c": "rgba(255,255,255,0.45)" }}>{t}</div>)}</div>
        </div>
        {(inf.para_hacer || []).length ? <div style={{ marginTop: 26 }}>
          <span className="vd-lb" style={{ marginBottom: 8 }}>Chats para mirar</span>
          {inf.para_hacer.map((x, i) => <div key={i} className="vd-hacer"><b>{x.persona}</b><span>{x.que_paso}</span><div>{x.que_hacer}</div></div>)}
        </div> : null}
      </div>}

      <div className="vd-sep">Operaciones de sus clientes</div>
      <OperacionesCrm ctx={{}} soloVendedor={v.id} />

      <div className="vd-sep">WhatsApp</div>
      {v.numeros.length === 0 && libres.length === 0 ? <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", fontSize: 14, color: TENUE }}>Sin número conectado.<a href="/crm?p=conexiones" target="_blank" rel="noreferrer" style={{ ...link(), textDecoration: "none" }}>Conectar un número en el CRM →</a></div> : null}
      {v.numeros.map((n) => <div key={n.numero} className="vd-op" style={{ fontSize: 14, borderTop: "none" }}><span style={{ fontWeight: 700, color: "#fff" }}>{n.numero}</span><span style={{ color: n.estado === "conectado" ? VERDE : AMBAR }}>{n.estado}</span></div>)}
      {libres.map((n) => <div key={n.id} className="vd-op" style={{ fontSize: 14, alignItems: "center" }}><span style={{ fontWeight: 700, color: "#fff" }}>{n.numero || n.id}</span><span style={{ color: AMBAR }}>sin vendedor</span><button disabled={ocupado} onClick={() => hacer({ accion: "numero", phone_number_id: n.id, vendedor: v.id }, `Número de ${v.nombre}`)} style={chip(false)}>Es de {pila(v.nombre)}</button></div>)}
    </div>
  );
}

function Clientes({ api }) {
  const [d, setD] = useState(null);
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState("todos");
  const [deQuien, setDeQuien] = useState("todos");
  const [sel, setSel] = useState(() => new Set());
  const [tope, setTope] = useState(150);
  const [ocupado, setOcupado] = useState(false);
  const cargar = async () => { try { setD(await api(null, "?clientes=1")); } catch (e) { toast(e.message, "error"); } };
  useEffect(() => { cargar(); }, []);

  const lista = useMemo(() => {
    if (!d) return [];
    const t = q.trim().toLowerCase();
    return d.clientes
      .filter((c) => (filtro === "sin" ? c.ops === 0 : filtro === "con" ? c.ops > 0 : true) && (deQuien === "todos" || c.vendedor === deQuien) && (!t || c.nombre.toLowerCase().includes(t) || c.codigo.toLowerCase().includes(t)))
      .sort((a, b) => b.facturado - a.facturado || b.ops - a.ops || String(b.alta).localeCompare(String(a.alta)));
  }, [d, q, filtro, deQuien]);

  if (!d) return <p style={{ color: TENUE, fontSize: 13 }}>Cargando…</p>;
  const nombreV = Object.fromEntries(d.vendedores.map((v) => [v.id, v.nombre]));
  const cuenta = (id) => d.clientes.filter((c) => c.vendedor === id).length;
  const tocar = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const todosMarcados = lista.length > 0 && lista.every((c) => sel.has(c.id));
  const marcarTodos = () => setSel((s) => { const n = new Set(s); lista.forEach((c) => (todosMarcados ? n.delete(c.id) : n.add(c.id))); return n; });
  const pasar = async (v) => {
    if (ocupado || !sel.size) return;
    if (!await confirmDialog(`${sel.size} ${sel.size === 1 ? "cliente pasa" : "clientes pasan"} a ${v.nombre}. Desde ahora sus operaciones le cuentan a ${v.nombre}.`, { title: "¿Pasar clientes?", confirmText: "Pasar" })) return;
    setOcupado(true);
    try { await api({ accion: "asignar", clientes: [...sel], vendedor: v.id }); toast(`${sel.size} ${sel.size === 1 ? "cliente" : "clientes"} de ${v.nombre}`); setSel(new Set()); await cargar(); } catch (e) { toast(e.message, "error"); }
    setOcupado(false);
  };
  const casilla = (on) => ({ width: 18, height: 18, flex: "none", borderRadius: 5, border: `1.5px solid ${on ? GOLD : "rgba(255,255,255,0.3)"}`, background: on ? GOLD : "transparent", display: "flex", alignItems: "center", justifyContent: "center", color: NAVY, fontSize: 12, fontWeight: 900, cursor: "pointer" });

  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <input value={q} onChange={(e) => { setQ(e.target.value); setTope(150); }} placeholder="Buscar cliente" data-enter-libre style={{ flex: "1 1 200px", minWidth: 160, padding: "9px 12px", fontSize: 13, borderRadius: 10, border: "1px solid rgba(255,255,255,0.14)", background: "rgba(0,0,0,0.25)", color: "#fff", fontFamily: "inherit", outline: "none" }} />
        {[["todos", "Todos"], ["con", "Con operaciones"], ["sin", "Sin operaciones"]].map(([k, l]) => <button key={k} onClick={() => { setFiltro(k); setTope(150); }} style={chip(filtro === k)}>{l}</button>)}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        <button onClick={() => setDeQuien("todos")} style={chip(deQuien === "todos", SKY)}>De todos · {d.clientes.length}</button>
        {d.vendedores.map((v) => <button key={v.id} onClick={() => setDeQuien(v.id)} style={chip(deQuien === v.id, SKY)}>{v.nombre} · {cuenta(v.id)}</button>)}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 0", borderTop: LINEA, borderBottom: LINEA, minHeight: 56 }}>
        <div onClick={marcarTodos} style={casilla(todosMarcados)}>{todosMarcados ? "✓" : ""}</div>
        <span style={{ fontSize: 13, color: sel.size ? "#fff" : TENUE, fontWeight: sel.size ? 800 : 400 }}>{sel.size ? `${sel.size} ${sel.size === 1 ? "elegido" : "elegidos"}` : `${lista.length} ${lista.length === 1 ? "cliente" : "clientes"}`}</span>
        {sel.size ? d.vendedores.map((v) => <button key={v.id} disabled={ocupado} onClick={() => pasar(v)} style={btn(v.duenio ? "ghost" : "oro")}>Pasar a {v.nombre}</button>) : null}
        {sel.size ? <button onClick={() => setSel(new Set())} style={link(TENUE)}>Soltar</button> : null}
      </div>

      {lista.slice(0, tope).map((c) => {
        const on = sel.has(c.id);
        return (
          <div key={c.id} onClick={() => tocar(c.id)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: LINEA, fontSize: 13, cursor: "pointer", background: on ? "rgba(232,208,152,0.05)" : "transparent" }}>
            <div style={casilla(on)}>{on ? "✓" : ""}</div>
            <span style={{ width: 70, flex: "none", fontFamily: "monospace", color: SKY, fontSize: 12 }}>{c.codigo}</span>
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#fff", fontWeight: 600 }}>{c.nombre}</span>
            <span style={{ width: 96, flex: "none", textAlign: "right", color: c.ops ? "#fff" : TENUE, fontVariantNumeric: "tabular-nums" }}>{c.ops ? `USD ${num(c.facturado)}` : "—"}</span>
            <span style={{ width: 58, flex: "none", textAlign: "right", color: TENUE }}>{c.ops ? `${c.ops} op${c.ops === 1 ? "" : "s"}` : ""}</span>
            <span style={{ width: 76, flex: "none", textAlign: "right", color: c.vendedor === d.vendedores.find((v) => v.duenio)?.id ? TENUE : GOLD, fontWeight: 700 }}>{nombreV[c.vendedor] || ""}</span>
          </div>
        );
      })}
      {lista.length > tope ? <button onClick={() => setTope(tope + 300)} style={{ ...link(), margin: "14px 0" }}>Ver más ({lista.length - tope})</button> : null}
    </div>
  );
}
