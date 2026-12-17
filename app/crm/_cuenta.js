"use client";
// Mi cuenta (16/12/2026) — CRM → Mis números. La cuenta corriente del vendedor con la empresa:
// las comisiones que se le liquidaron y cada pago que recibió (el de fin de mes, un adelanto o una
// parte), con el saldo. Lo más nuevo arriba. La misma vista se usa en la ficha del vendedor del admin
// (deQuien="admin"), donde además se puede borrar un pago cargado por error.
import { useState, useEffect } from "react";
import { api } from "./_comun";
import { C } from "../gi/_base";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const mesL = (k) => `${MESES[Number(k.slice(5, 7)) - 1]}${k.slice(0, 4) === String(new Date().getFullYear()) ? "" : ` ${k.slice(0, 4)}`}`;
const dia = (d) => { const s = String(d || "").slice(0, 10); return s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(2, 4)}` : ""; };
const usd = (v) => Math.abs(Number(v || 0)).toLocaleString("es-AR", { maximumFractionDigits: 2 });
const VERDE = "#86efac";

const CSS = `
.cu-top{display:flex;align-items:flex-end;gap:46px;flex-wrap:wrap;margin-bottom:26px}
.cu-lb{display:block;font-size:10.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${C.mute}}
.cu-big{margin:6px 0 0;font-size:50px;line-height:1;font-weight:800;letter-spacing:-.03em;color:${C.goldHi};font-variant-numeric:tabular-nums}
.cu-big small{font-size:18px;font-weight:700;letter-spacing:0;margin-right:9px;color:${C.sub}}
.cu-k b{display:block;margin-top:7px;font-size:22px;font-weight:800;color:${C.txt};font-variant-numeric:tabular-nums;white-space:nowrap}
.cu-k b small{font-size:12px;font-weight:700;margin-right:5px;color:${C.mute}}
.cu-f{display:grid;grid-template-columns:96px minmax(0,1fr) 150px 150px 60px;gap:16px;align-items:baseline;padding:13px 2px;border-top:1px solid ${C.line};font-size:14px;color:${C.txt}}
.cu-f.cab{border-top:1px solid ${C.lineHi};padding:10px 2px;font-size:10.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${C.mute}}
.cu-f>span:nth-child(1){color:${C.sub};font-variant-numeric:tabular-nums}
.cu-f>span:nth-child(3),.cu-f>span:nth-child(4){text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.cu-f small{display:block;margin-top:2px;font-size:12px;color:${C.mute}}
.cu-f button{background:none;border:none;padding:0;font:inherit;font-size:12px;font-weight:700;color:#fca5a5;cursor:pointer;text-align:right}
@media (max-width:820px){
 .cu-big{font-size:40px}.cu-top{gap:26px}
 .cu-f{grid-template-columns:minmax(0,1fr) auto;gap:2px 12px}.cu-f.cab{display:none}
 .cu-f>span:nth-child(1){grid-column:1;grid-row:2;font-size:12px}.cu-f>span:nth-child(2){grid-column:1;grid-row:1}
 .cu-f>span:nth-child(3){grid-column:2;grid-row:1}.cu-f>span:nth-child(4){grid-column:2;grid-row:2;font-size:12px;color:${C.mute}}.cu-f>span:nth-child(5){display:none}
}`;

export function CuentaVista({ cuenta, deQuien = "vendedor", onBorrar }) {
  const c = cuenta || { saldo: 0, liquidado: 0, pagado: 0, porLiquidar: [], movs: [] };
  const admin = deQuien === "admin";
  const titulo = c.saldo > 0.004 ? (admin ? "Falta pagarle" : "Te falta cobrar") : c.saldo < -0.004 ? (admin ? "Le adelantaste" : "Cobraste por adelantado") : "Saldo";
  return <div style={{ color: C.txt }}>
    <style>{CSS}</style>
    <div className="cu-top">
      <div><span className="cu-lb">{titulo}</span><p className="cu-big"><small>USD</small>{usd(c.saldo)}</p></div>
      {c.porLiquidar.map((p) => <div key={p.mes} className="cu-k"><span className="cu-lb">{mesL(p.mes)} · {p.enCurso ? "en curso" : "sin liquidar"}</span><b><small>USD</small>{usd(p.comision)}</b></div>)}
      <div className="cu-k"><span className="cu-lb">Comisiones liquidadas</span><b><small>USD</small>{usd(c.liquidado)}</b></div>
      <div className="cu-k"><span className="cu-lb">{admin ? "Pagado" : "Cobrado"}</span><b><small>USD</small>{usd(c.pagado)}</b></div>
    </div>
    {c.movs.length === 0 ? <p style={{ margin: "30px 0", color: C.mute, fontSize: 14, borderTop: `1px solid ${C.lineHi}`, paddingTop: 22 }}>Todavía no hay comisiones liquidadas ni pagos.</p> : <>
      <div className="cu-f cab"><span>Día</span><span>Concepto</span><span>Importe</span><span>Saldo</span><span /></div>
      {c.movs.map((m) => <div key={m.k} className="cu-f">
        <span>{dia(m.fecha)}</span>
        <span>{m.tipo === "comision" ? `Comisión de ${mesL(m.mes)}` : `Pago ${m.medio === "efectivo" ? "en efectivo" : "por transferencia"}`}{m.nota ? <small>{m.nota}</small> : null}</span>
        <span style={{ fontWeight: 750, color: m.importe > 0 ? VERDE : C.txt }}>{m.importe > 0 ? "+" : "−"} USD {usd(m.importe)}</span>
        <span style={{ color: C.sub }}>{m.saldo < -0.004 ? "− " : ""}USD {usd(m.saldo)}</span>
        <span style={{ textAlign: "right" }}>{admin && m.tipo === "pago" && onBorrar ? <button type="button" onClick={() => onBorrar(m)}>Borrar</button> : null}</span>
      </div>)}
    </>}
  </div>;
}

export default function MiCuenta() {
  const [data, setData] = useState(null);
  useEffect(() => { api("/api/crm/objetivos").then((r) => setData(r || { error: "No se pudo cargar" })); }, []);
  if (!data) return <div style={{ padding: 40, color: C.mute, fontSize: 14 }}>Cargando…</div>;
  if (data.error) return <p style={{ color: C.mute, fontSize: 14 }}>{data.error}</p>;
  return <CuentaVista cuenta={data.cuenta} deQuien="vendedor" />;
}
