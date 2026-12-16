"use client";
// Vendedores (16/12/2026) — Admin → Finanzas → Vendedores. Ver app/api/admin/vendedores/route.js.
// Dos vistas: Comisiones (cada vendedor con lo que lleva en el mes, liquidar a fin de mes y pagar) y
// Clientes (de quién es cada uno, para pasarlos de un vendedor a otro de a muchos).
import { useEffect, useMemo, useState } from "react";
import { toast, confirmDialog } from "../../../lib/ui";

const GOLD = "#E8D098", SKY = "#8CC8F5", VERDE = "#6ee7b7", ROJO = "#fca5a5", NAVY = "#0A1628";
const TENUE = "rgba(255,255,255,0.5)", LINEA = "1px solid rgba(255,255,255,0.08)";
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_L = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const num = (v) => Math.round(Number(v || 0)).toLocaleString("es-AR");
const pct = (v) => `${Number(v || 0).toLocaleString("es-AR", { maximumFractionDigits: 1 })} %`;
const dia = (d) => { const s = String(d || "").slice(0, 10); return s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(2, 4)}` : ""; };
const mesCorto = (k) => MESES[Number(k.slice(5, 7)) - 1];
const mesLargo = (k) => MESES_L[Number(k.slice(5, 7)) - 1];

const chip = (on, color = GOLD) => ({ padding: "7px 13px", fontSize: 12.5, fontWeight: 700, borderRadius: 999, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap", border: `1px solid ${on ? color : "rgba(255,255,255,0.14)"}`, background: on ? "rgba(232,208,152,0.12)" : "transparent", color: on ? color : "rgba(255,255,255,0.7)" });
const btn = (v = "ghost") => ({ padding: "9px 15px", fontSize: 12.5, fontWeight: 800, borderRadius: 10, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap", border: v === "oro" ? "1px solid rgba(184,149,106,0.6)" : "1px solid rgba(255,255,255,0.16)", background: v === "oro" ? "linear-gradient(135deg,#B8956A,#E8C99B)" : "rgba(255,255,255,0.05)", color: v === "oro" ? NAVY : "#fff" });
const link = (color = SKY) => ({ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 12.5, fontWeight: 700, color, fontFamily: "inherit" });

export default function VendedoresPanel({ token }) {
  const [vista, setVista] = useState("comisiones");
  const api = async (cuerpo, query = "") => {
    const r = await fetch(`/api/admin/vendedores${query}`, { method: cuerpo ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, ...(cuerpo ? { "Content-Type": "application/json" } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || d.error) throw new Error(d?.error || "No se pudo conectar");
    return d;
  };
  return (
    <div style={{ maxWidth: 1040 }}>
      <div style={{ display: "flex", gap: 22, borderBottom: LINEA, marginBottom: 22 }}>
        {[["comisiones", "Comisiones"], ["clientes", "Clientes"]].map(([k, l]) => (
          <button key={k} onClick={() => setVista(k)} style={{ background: "none", border: "none", borderBottom: `2px solid ${vista === k ? GOLD : "transparent"}`, padding: "0 0 11px", marginBottom: -1, cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, color: vista === k ? "#fff" : TENUE }}>{l}</button>
        ))}
      </div>
      {vista === "comisiones" ? <Comisiones api={api} /> : <Clientes api={api} />}
    </div>
  );
}

function Comisiones({ api }) {
  const [d, setD] = useState(null);
  const [mes, setMes] = useState(null);
  const [abierto, setAbierto] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const cargar = async () => { try { const x = await api(); setD(x); setMes((m) => m || x.mes); } catch (e) { toast(e.message, "error"); } };
  useEffect(() => { cargar(); }, []);
  const hacer = async (cuerpo, ok) => { if (ocupado) return; setOcupado(true); try { await api(cuerpo); if (ok) toast(ok); await cargar(); } catch (e) { toast(e.message, "error"); } setOcupado(false); };

  if (!d || !mes) return <p style={{ color: TENUE, fontSize: 13 }}>Cargando…</p>;
  const meses = d.vendedores[0]?.meses.map((m) => m.mes) || [];
  const filas = d.vendedores.map((v) => ({ v, m: v.meses.find((x) => x.mes === mes) }));
  const total = filas.reduce((s, { m }) => s + (m.liquidacion ? m.liquidacion.comision : m.comision), 0);

  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        {meses.map((k) => <button key={k} onClick={() => { setMes(k); setAbierto(null); }} style={chip(k === mes)}>{mesCorto(k)}{k.slice(0, 4) !== d.mes.slice(0, 4) ? ` ${k.slice(2, 4)}` : ""}</button>)}
      </div>

      {filas.map(({ v, m }) => {
        const l = m.liquidacion;
        const ver = l || m;
        const sinArrancar = v.desde && mes < v.desde;
        return (
          <div key={v.id} style={{ borderBottom: LINEA, padding: "22px 0" }}>
            <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 18, flexWrap: "wrap" }}>
              <div style={{ minWidth: 220 }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: GOLD, letterSpacing: "0.06em", textTransform: "uppercase" }}>{v.nombre}</div>
                <div style={{ fontSize: 40, fontWeight: 800, color: "#fff", lineHeight: 1.15, margin: "4px 0 2px", fontVariantNumeric: "tabular-nums" }}>USD {num(ver.comision)}</div>
                <div style={{ fontSize: 13, color: TENUE }}>
                  {sinArrancar ? "Todavía no cobraba comisión" : <>{pct(ver.pct)} de USD {num(ver.limpio)} limpios (ganancia {num(ver.ganancia)} − gastos {num(ver.gastos)}) · {ver.nOps} {ver.nOps === 1 ? "operación" : "operaciones"}</>}
                  {v.numeros.length ? <> · {v.numeros.map((n) => n.numero).join(" · ")}</> : null}
                  {v.clientes != null ? <> · {v.clientes} {v.clientes === 1 ? "cliente" : "clientes"}</> : null}
                </div>
                {!l && m.enCurso && m.proximo ? <div style={{ fontSize: 12.5, color: TENUE, marginTop: 4 }}>A USD {num(m.proximo.falta)} del {pct(m.proximo.pct)}</div> : null}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                {l?.pagada ? <span style={{ fontSize: 13, fontWeight: 700, color: VERDE }}>Pagada el {dia(l.pagada)}</span>
                  : l ? <>
                    <span style={{ fontSize: 12.5, color: TENUE }}>Liquidada el {dia(l.el)}</span>
                    <button disabled={ocupado} onClick={() => hacer({ accion: "pagar", id: l.id, medio: "transferencia" }, "Pago registrado")} style={btn("oro")}>Pagué por transferencia</button>
                    <button disabled={ocupado} onClick={() => hacer({ accion: "pagar", id: l.id, medio: "efectivo" }, "Pago registrado")} style={btn()}>Pagué en efectivo</button>
                    <button disabled={ocupado} onClick={() => hacer({ accion: "anular", id: l.id }, "Liquidación anulada")} style={link(ROJO)}>Anular</button>
                  </>
                  : m.terminado && !sinArrancar && m.nOps > 0 ? <button disabled={ocupado} onClick={async () => { if (await confirmDialog(`Comisión de ${v.nombre} por ${mesLargo(mes)}: USD ${num(m.comision)} (${pct(m.pct)} de USD ${num(m.limpio)} limpios).`, { title: "¿Liquidar el mes?", confirmText: "Liquidar" })) hacer({ accion: "liquidar", vendedor: v.id, mes }, "Mes liquidado"); }} style={btn("oro")}>Liquidar {mesLargo(mes)}</button>
                  : m.enCurso ? <span style={{ fontSize: 12.5, color: TENUE }}>Mes en curso</span> : null}
                {m.ops.length ? <button onClick={() => setAbierto(abierto === v.id ? null : v.id)} style={link()}>{abierto === v.id ? "Ocultar operaciones" : "Ver operaciones"}</button> : null}
              </div>
            </div>
            {abierto === v.id ? (
              <div style={{ marginTop: 14 }}>
                {l && Math.abs(l.comision - m.comision) >= 1 ? <div style={{ fontSize: 12.5, color: "#fbbf24", marginBottom: 8 }}>La cuenta de hoy da USD {num(m.comision)}: cambió después de liquidar.</div> : null}
                {m.ops.map((o) => (
                  <div key={o.id} style={{ display: "flex", gap: 12, padding: "8px 0", borderTop: LINEA, fontSize: 13, alignItems: "baseline" }}>
                    <span style={{ width: 74, flex: "none", fontFamily: "monospace", color: SKY }}>{o.codigo}</span>
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#fff" }}>{o.cliente}</span>
                    <span style={{ width: 62, flex: "none", color: TENUE, textAlign: "right" }}>{dia(o.fecha).slice(0, 5)}</span>
                    <span style={{ width: 90, flex: "none", textAlign: "right", fontWeight: 700, color: o.ganancia < 0 ? ROJO : "#fff", fontVariantNumeric: "tabular-nums" }}>{o.ganancia < 0 ? "−" : ""}USD {num(Math.abs(o.ganancia))}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}

      <div style={{ display: "flex", justifyContent: "space-between", padding: "16px 0", fontSize: 14, fontWeight: 800, color: "#fff" }}>
        <span>Comisiones de {mesLargo(mes)}</span><span style={{ fontVariantNumeric: "tabular-nums" }}>USD {num(total)}</span>
      </div>

      {d.sinVendedor.map((n) => (
        <div key={n.id} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "12px 0", borderTop: LINEA, fontSize: 13, color: "#fff" }}>
          <span style={{ fontWeight: 700 }}>{n.numero || n.id}</span><span style={{ color: "#fbbf24" }}>sin vendedor</span>
          {d.vendedores.map((v) => <button key={v.id} disabled={ocupado} onClick={() => hacer({ accion: "numero", phone_number_id: n.id, vendedor: v.id }, `Número de ${v.nombre}`)} style={chip(false)}>Es de {v.nombre}</button>)}
        </div>
      ))}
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
