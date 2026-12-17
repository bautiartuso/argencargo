"use client";
// Objetivos del vendedor (08/12/2026): cuánto lleva ganado de comisión en el mes, en qué escalón está
// y qué le falta para el siguiente, los meses anteriores y el acumulado del año, y de dónde sale cada
// número (operación por operación). La cuenta la hace el servidor (lib/objetivos.js); los escalones
// llegan en la misma respuesta (están guardados en la base). Solo entran operaciones cerradas y
// cobradas del todo.
// 09/12/2026: «Por cobrar» (lo que ya llegó o cerró y falta cobrar, con acceso al chat del cliente) y
// «Dio pérdida»: cada operación con pérdida con su porqué, cuánto baja el limpio y la comisión del mes
// y, para el admin, la nota con el motivo. La pérdida cuenta siempre: sale del limpio, no de la comisión.
import { useState, useEffect, useRef, useCallback } from "react";
import { useEsCelu } from "./_compat";
import { api } from "./_comun";
import { C, MONO, inp } from "../gi/_base";
import { toast } from "../../lib/ui";
import { comisionDe } from "../../lib/comision";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MES3 = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const CANAL = { aereo_blanco: "Aéreo Courier Comercial", aereo_negro: "Aéreo Integral", maritimo_blanco: "Marítimo LCL/FCL", maritimo_negro: "Marítimo Integral", gi: "Gestión Integral", otro: "Otro servicio" };
const num = (v) => Math.round(Number(v || 0)).toLocaleString("es-AR");
const signo = (v) => (v < -0.5 ? `− ${num(Math.abs(v))}` : num(v));
const pctTxt = (p) => `${String(p).replace(".", ",")} %`;
const dm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");
const nombreMes = (k) => MESES[Number(String(k).slice(5, 7)) - 1] || "";
const VERDE = "#86efac", ROJO = "#fca5a5";

const CSS = `
.ob-lb{display:block;font-size:10.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${C.mute}}
.ob-hero{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr) minmax(0,1fr);align-items:end;margin-top:26px}
.ob-big{margin:10px 0 0;font-family:${MONO};font-weight:800;font-size:56px;line-height:1;letter-spacing:-.03em;color:${C.goldHi};white-space:nowrap}
.ob-big small{font-size:20px;font-weight:700;letter-spacing:0;color:${C.gold};margin-right:10px}
.ob-sub{margin:12px 0 0;font-size:14px;line-height:1.5;color:${C.sub}}.ob-sub b{color:${C.txt};font-weight:700}
.ob-cmp{margin:4px 0 0;font-size:12.5px;font-weight:600;color:${C.mute}}
.ob-kpi{padding:2px 0 4px 26px;border-left:1px solid ${C.line}}
.ob-kpi b{display:block;margin-top:9px;font-family:${MONO};font-size:24px;font-weight:700;line-height:1;letter-spacing:-.02em;color:${C.txt};white-space:nowrap}
.ob-kpi b small{font-size:12px;font-weight:600;letter-spacing:0;color:${C.mute};margin-right:6px}
.ob-kpi em{display:block;margin-top:7px;font-style:normal;font-size:12.5px;color:${C.sub}}
.ob-sep{display:flex;align-items:center;gap:12px;margin:38px 0 16px;font-size:10.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:${C.mute}}
.ob-sep::after{content:"";flex:1;height:1px;background:${C.line}}
.ob-esc{display:grid;gap:5px}
.ob-seg{min-width:0}
.ob-bar{position:relative;height:12px;border-radius:7px;background:rgba(255,255,255,.07)}
.ob-bar i{position:absolute;left:0;top:0;bottom:0;border-radius:7px;background:linear-gradient(90deg,#B8956A,#E8D098);transition:width .7s cubic-bezier(.22,1,.36,1)}
.ob-bar u{position:absolute;top:-5px;bottom:-5px;width:3px;margin-left:-1.5px;border-radius:2px;background:#fff;box-shadow:0 0 0 3px rgba(232,208,152,.22);transition:left .7s cubic-bezier(.22,1,.36,1)}
.ob-seg b{display:block;margin-top:11px;font-family:${MONO};font-size:14px;font-weight:700;line-height:1;color:${C.mute};white-space:nowrap}
.ob-seg span{display:block;margin-top:5px;font-family:${MONO};font-size:11px;line-height:1;color:${C.mute};white-space:nowrap}
.ob-seg.ok b{color:${C.sub}}.ob-seg.on b{color:${C.goldHi}}.ob-seg.on span{color:${C.sub}}
.ob-nota{margin:9px 0 0;font-size:11px;color:${C.mute}}
.ob-falta{margin:18px 0 0;padding:15px 0;border-top:1px solid ${C.line};border-bottom:1px solid ${C.line};font-size:15px;line-height:1.55;color:${C.txt}}
.ob-falta b{color:${C.goldHi};font-weight:700;white-space:nowrap}.ob-falta small{display:block;margin-top:2px;font-size:12.5px;color:${C.sub}}
.ob-meses{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:6px;align-items:end}
.ob-m{display:flex;flex-direction:column;align-items:stretch;justify-content:flex-end;min-width:0;height:188px;padding:0;border:none;background:none;font-family:inherit;cursor:pointer;color:${C.mute}}
.ob-m:disabled{cursor:default}
.ob-m var{font-style:normal;font-family:${MONO};font-size:11.5px;font-weight:700;line-height:1;text-align:center;margin-bottom:7px;white-space:nowrap;color:${C.sub}}
.ob-m i{display:block;border-radius:6px 6px 2px 2px;background:rgba(255,255,255,.1);transition:height .6s cubic-bezier(.22,1,.36,1),background .15s}
.ob-m:hover:not(:disabled) i{background:rgba(255,255,255,.2)}
.ob-m.on i{background:linear-gradient(180deg,#E8D098,#B8956A)}.ob-m.on var{color:${C.goldHi}}
.ob-m b{margin-top:10px;font-size:12px;font-weight:700;line-height:1;text-align:center;text-transform:capitalize}
.ob-m em{margin-top:5px;font-style:normal;font-family:${MONO};font-size:10.5px;line-height:1;text-align:center}
.ob-m.on b{color:${C.txt}}.ob-m.on em{color:${C.goldHi}}
.ob-dos{display:grid;grid-template-columns:minmax(0,560px) minmax(0,1fr);gap:64px;align-items:start}
.ob-sv{display:grid;grid-template-columns:minmax(0,1fr) 84px;gap:6px 16px;align-items:baseline;padding:10px 0;border-top:1px solid ${C.line};font-size:13.5px;color:${C.sub}}
.ob-sv:first-of-type{border-top:none}
.ob-sv small{font-size:11.5px;color:${C.mute};margin-left:8px}
.ob-sv span:nth-child(2){text-align:right;font-family:${MONO};font-weight:700;color:${C.txt};white-space:nowrap}
.ob-sv div{grid-column:1/-1;height:5px;border-radius:4px;background:rgba(255,255,255,.07);overflow:hidden}
.ob-sv div i{display:block;height:100%;border-radius:4px;background:linear-gradient(90deg,#B8956A,#E8D098);transition:width .6s cubic-bezier(.22,1,.36,1)}
.ob-r{display:flex;justify-content:space-between;align-items:baseline;gap:16px;padding:10px 0;border-top:1px solid ${C.line};font-size:13.5px;color:${C.sub}}
.ob-r:first-child{border-top:none}
.ob-r span:last-child{font-family:${MONO};font-weight:700;color:${C.txt};white-space:nowrap}
.ob-r.t{border-top-color:${C.lineHi};color:${C.txt};font-weight:700}
.ob-r.f{border-top-color:${C.lineHi};padding-top:13px;font-size:15.5px;font-weight:800;color:${C.goldHi}}.ob-r.f span:last-child{font-size:20px;color:${C.goldHi}}
.ob-th,.ob-tr{display:grid;grid-template-columns:92px minmax(130px,1.5fr) minmax(130px,1.1fr) 78px 100px 100px 100px;gap:14px;align-items:baseline}
.ob-th{padding:0 0 9px;font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:${C.mute}}
.ob-tr{padding:10px 0;border-top:1px solid rgba(255,255,255,.06);font-size:13px;color:${C.sub}}
.ob-tr>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ob-n{text-align:right;font-family:${MONO}}
.ob-cod{font-family:${MONO};font-weight:700;color:${C.goldHi}}
.ob-cli{color:${C.txt};font-weight:600}
.ob-mas{display:block;margin:16px auto 0;height:36px;padding:0 18px;border-radius:10px;border:1px solid ${C.line};background:transparent;color:${C.sub};font-weight:700;font-size:12.5px;line-height:1;font-family:inherit;cursor:pointer}
.ob-mas:hover{border-color:${C.lineHi};color:${C.txt}}
.ob-an{display:flex;gap:6px}
.ob-an button{height:32px;padding:0 13px;border-radius:999px;border:1px solid ${C.line};background:transparent;color:${C.sub};font-family:${MONO};font-weight:700;font-size:12px;line-height:1;cursor:pointer}
.ob-an button.on{border-color:${C.goldHi};color:${C.goldHi};background:rgba(232,208,152,.1)}
.ob-vac{padding:26px 0;font-size:13.5px;color:${C.mute}}
.ob-pc-tot{display:flex;align-items:baseline;gap:6px 18px;flex-wrap:wrap;margin:0 0 14px;font-size:13.5px;color:${C.sub}}
.ob-pc-tot b{font-family:${MONO};font-size:28px;font-weight:800;line-height:1;letter-spacing:-.02em;color:${C.txt};white-space:nowrap}
.ob-pc-tot b small{font-size:13px;font-weight:700;letter-spacing:0;color:${C.mute};margin-right:7px}
.ob-pc-tot i{font-style:normal;white-space:nowrap}.ob-pc-tot i u{text-decoration:none;font-weight:700;color:${C.txt}}
.ob-pth,.ob-pc{display:grid;grid-template-columns:92px minmax(130px,1.5fr) minmax(150px,1.2fr) 110px 110px 84px;gap:14px;align-items:baseline}
.ob-pth{padding:0 0 9px;font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:${C.mute}}
.ob-pc{width:100%;padding:10px 0;border:none;border-top:1px solid rgba(255,255,255,.06);background:none;font-family:inherit;font-size:13px;color:${C.sub};text-align:left}
.ob-pc>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
button.ob-pc{cursor:pointer}button.ob-pc:hover{background:rgba(255,255,255,.03)}
.ob-pc em{font-style:normal;font-size:11.5px;font-weight:700;color:${C.goldHi};text-align:right}
.ob-pe{padding:12px 0;border-top:1px solid rgba(255,255,255,.06);font-size:13.5px}
.ob-sep+.ob-pe{border-top:none;padding-top:0}
.ob-pe .ob-c1{display:flex;justify-content:space-between;gap:10px;align-items:baseline}
.ob-pq{margin-top:6px;max-width:820px;font-size:13px;line-height:1.55;color:${C.sub}}
.ob-pq b{color:${C.txt};font-weight:700;white-space:nowrap}.ob-pq span{font-size:12px;color:${C.mute}}
.ob-pq p{margin:3px 0 0}.ob-pq .n{color:${C.txt}}
.ob-lk{padding:0;border:none;background:none;font-family:inherit;font-size:12px;font-weight:700;color:${C.goldHi};cursor:pointer}
.ob-ed{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:8px}
.ob-ed button.g{height:36px;padding:0 16px;border-radius:10px;border:none;background:linear-gradient(135deg,#B8956A,#E8D098,#B8956A);color:#0A1628;font-family:inherit;font-weight:800;font-size:12.5px;cursor:pointer}
.ob-ed button.g:disabled{opacity:.5;cursor:default}
@media (max-width:759px){
  .ob-hero{grid-template-columns:1fr 1fr;row-gap:22px;margin-top:20px}
  .ob-main{grid-column:1/-1}
  .ob-big{font-size:44px}.ob-big small{font-size:17px;margin-right:8px}
  .ob-kpi{padding-left:0;border-left:none;padding-top:14px;border-top:1px solid ${C.line}}
  .ob-kpi b{font-size:20px}
  .ob-sep{margin:30px 0 14px}
  .ob-esc{gap:3px}.ob-seg b{font-size:11px;margin-top:9px}.ob-seg span{font-size:9px}
  .ob-falta{font-size:14px}
  .ob-dos{grid-template-columns:1fr;gap:26px}
  .ob-meses{gap:3px}.ob-m{height:158px}.ob-m var{font-size:9px;letter-spacing:-.04em}.ob-m b{font-size:10.5px}.ob-m em{display:none}
  .ob-th,.ob-pth{display:none}
  .ob-tr,.ob-pc{display:block;padding:11px 0}
  .ob-pc-tot b{font-size:24px}
  .ob-c1{display:flex;justify-content:space-between;gap:10px;align-items:baseline}
  .ob-c2{margin-top:4px;font-size:11.5px;color:${C.mute};white-space:normal}
}
@media (prefers-reduced-motion:reduce){.ob-bar i,.ob-bar u,.ob-m i,.ob-sv div i{transition:none}}
`;

// El número grande sube contando hasta su valor (y se queda quieto si el usuario pidió menos movimiento).
function useCuenta(v, ms = 750) {
  const [d, setD] = useState(Number(v || 0));
  const de = useRef(0);
  useEffect(() => {
    const a = Number(v || 0);
    if (typeof window === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { de.current = a; setD(a); return undefined; }
    const ini = de.current, t0 = performance.now(); let raf;
    const paso = (t) => { const k = Math.min(1, (t - t0) / ms), x = ini + (a - ini) * (1 - Math.pow(1 - k, 3)); de.current = x; setD(x); if (k < 1) raf = requestAnimationFrame(paso); };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
  }, [v, ms]);
  return d;
}

// La escala de comisión: un tramo por escalón, todos del mismo ancho, con la marca donde está el mes.
function Escala({ limpio, escalones }) {
  const L = Math.max(0, Number(limpio || 0));
  const { escalon } = comisionDe(L, escalones);
  return <div>
    <div className="ob-esc" style={{ gridTemplateColumns: `repeat(${escalones.length}, minmax(0, 1fr))` }}>
      {escalones.map((e, i) => {
        const sig = escalones[i + 1];
        const lleno = i < escalon ? 1 : i > escalon ? 0 : (sig ? Math.min(1, (L - e.desde) / (sig.desde - e.desde)) : 1);
        return <div key={e.desde} className={`ob-seg${i < escalon ? " ok" : i === escalon ? " on" : ""}`}>
          <div className="ob-bar"><i style={{ width: `${lleno * 100}%` }} />{i === escalon && <u style={{ left: `${lleno * 100}%` }} />}</div>
          <b>{pctTxt(e.pct)}</b>
          <span>{sig ? `${e.desde / 1000}–${sig.desde / 1000}` : `${e.desde / 1000} +`}</span>
        </div>;
      })}
    </div>
    <p className="ob-nota">Limpio del mes, en miles de dólares</p>
  </div>;
}

const ESTADO_PC = { retirar: "Lista para retirar", entregada: "Entregada sin cobrar", cuenta: "Cerrada · debe en cuenta" };
const diasDesde = (iso, hoy) => { if (!iso || !hoy) return ""; const n = Math.round((new Date(`${hoy}T12:00:00Z`) - new Date(`${iso}T12:00:00Z`)) / 864e5); return n <= 0 ? "hoy" : n === 1 ? "ayer" : `hace ${n} días`; };

export function ObjetivosPanel({ ir }) {
  const celu = useEsCelu();
  const [anio, setAnio] = useState(null);
  const [data, setData] = useState(null);
  const [lo, setLo] = useState(true);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState(null);
  const [todas, setTodas] = useState(false);
  const [todasPc, setTodasPc] = useState(false);
  const [ed, setEd] = useState(null); // pérdida en edición (solo admin): { id, nota }
  const [guardando, setGuardando] = useState(false);

  // mantener: después de guardar una nota se vuelve a pedir la cuenta sin cambiar el mes que se mira.
  const cargar = useCallback(async (a, mantener) => {
    setLo(true); setErr("");
    const r = await api(`/api/crm/objetivos${a ? `?anio=${a}` : ""}`);
    if (!r || r.error || !Array.isArray(r.meses)) { setErr(r?.error || "No se pudo cargar"); setLo(false); return; }
    setData(r); setAnio(r.anio);
    if (!mantener) { setSel(r.meses.length ? r.meses[r.meses.length - 1].mes : null); setTodas(false); }
    setLo(false);
  }, []);
  const guardarPerdida = async () => {
    setGuardando(true);
    const r = await api("/api/crm/objetivos", ed);
    setGuardando(false);
    if (!r || r.error) { toast(r?.error || "No se pudo guardar", "error"); return; }
    setEd(null); toast("Guardado", "success"); cargar(anio, true);
  };
  useEffect(() => { cargar(null); }, [cargar]);

  const meses = data?.meses || [];
  const m = meses.find((x) => x.mes === sel) || null;
  const comisionAnim = useCuenta(m ? m.comision : 0);

  const titulo = <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
    <h1 style={{ margin: 0, fontSize: celu ? 20 : 22, fontWeight: 800, color: C.txt, letterSpacing: "-0.01em" }}>Objetivos</h1>
    {data && data.anios.length > 1 && <div className="ob-an">{data.anios.map((a) => <button key={a} type="button" className={a === anio ? "on" : ""} onClick={() => a !== anio && cargar(a)}>{a}</button>)}</div>}
  </div>;

  if (!data) return <div><style>{CSS}</style>{titulo}<p className="ob-vac">{err || "Cargando…"}</p></div>;
  if (!m) return <div><style>{CSS}</style>{titulo}<p className="ob-vac">Todavía no hay meses para mostrar.</p></div>;

  const escalones = data.escalones || [];
  const c = comisionDe(m.limpio, escalones);
  const idx = meses.indexOf(m);
  // Al vendedor la cuenta le corre desde su mes de arranque: no se compara contra un mes anterior a ese.
  const ant = idx > 0 && !(data.desde && meses[idx - 1].mes < data.desde) ? meses[idx - 1] : null;
  const acumulado = meses.reduce((s, x) => s + x.comision, 0);
  const conOps = meses.filter((x) => x.nOps > 0);
  const mejor = meses.reduce((b, x) => (x.comision > (b?.comision || 0) ? x : b), null);
  // Ganancia promedio por operación de los últimos tres meses con movimiento: para decir cuántas faltan.
  const base3 = conOps.slice(-3);
  const promOp = base3.reduce((s, x) => s + x.nOps, 0) > 0 ? base3.reduce((s, x) => s + x.ganancia, 0) / base3.reduce((s, x) => s + x.nOps, 0) : 0;
  const maxCom = Math.max(1, ...meses.map((x) => x.comision));
  const altoMax = celu ? 96 : 128;
  const dif = ant ? m.comision - ant.comision : 0;
  const lista = todas ? m.ops : m.ops.slice(0, 12);
  // De qué servicio viene la ganancia del mes.
  const porServicio = Object.values(m.ops.reduce((a, o) => { const k = CANAL[o.canal] ? o.canal : "otro"; a[k] = a[k] || { k, n: 0, g: 0 }; a[k].n++; a[k].g += o.ganancia; return a; }, {})).sort((a, b) => b.g - a.g);
  const maxServ = Math.max(1, ...porServicio.map((x) => x.g));
  const hoyTxt = dm(data.hoy);

  // Por qué dio pérdida una operación: lo que dicen sus números, la nota del dueño y cuánto baja el
  // limpio del mes (y con eso, la comisión).
  const porQue = (o) => {
    const baja = comisionDe(m.limpio - o.ganancia, escalones).comision - m.comision;
    return <div className="ob-pq">
      <p>{o.perdida.motivo}.</p>
      <p><span>Cobrado {num(o.cobrado)}{o.perdida.partes.map((x) => ` · ${x.l} ${num(x.v)}`).join("")}</span></p>
      {o.perdida.nota && ed?.id !== o.id && <p className="n">{o.perdida.nota}</p>}
      <p>Baja el limpio de {nombreMes(m.mes)} en <b>USD {num(Math.abs(o.ganancia))}</b>{baja >= 1 ? <> · <b>USD {num(baja)}</b> menos de comisión</> : null}.</p>
      {data.esAdmin && (ed?.id === o.id
        ? <div className="ob-ed">
          <input style={{ ...inp, flex: "1 1 260px", width: "auto", padding: "8px 11px", fontSize: 13 }} value={ed.nota} maxLength={300} placeholder="Motivo" data-enter-libre="1" onChange={(e) => setEd({ ...ed, nota: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") guardarPerdida(); }} />
          <button type="button" className="g" onClick={guardarPerdida} disabled={guardando}>{guardando ? "Guardando…" : "Guardar"}</button>
          <button type="button" className="ob-lk" style={{ color: C.sub }} onClick={() => setEd(null)}>Cancelar</button>
        </div>
        : <p><button type="button" className="ob-lk" onClick={() => setEd({ id: o.id, nota: o.perdida.nota || "" })}>{o.perdida.nota ? "Editar" : "Anotar el motivo"}</button></p>)}
    </div>;
  };
  const perdidas = m.ops.filter((o) => o.perdida);
  const colorGan = (o) => (o.ganancia < 0 ? ROJO : VERDE);
  const pc = data.porCobrar || [];
  const pcTotal = pc.reduce((s, x) => s + x.saldo, 0);
  const pcDe = (e) => pc.filter((x) => x.estado === e);
  const pcLista = todasPc ? pc : pc.slice(0, 8);

  let falta;
  if (m.limpio <= 0) falta = <>{m.enCurso ? "El mes todavía no tiene limpio" : "El mes cerró sin limpio"}.</>;
  else if (!c.proximo) falta = <>{m.enCurso ? "Estás" : "Cerró"} en el escalón más alto: <b>{pctTxt(c.pct)}</b> de todo el limpio.</>;
  else if (m.enCurso) falta = <>Te faltan <b>USD {num(c.proximo.falta)}</b> limpios para el <b>{pctTxt(c.proximo.pct)}</b>. Ahí pasás a cobrar <b>USD {num(c.proximo.comision)}</b>.
    {promOp > 0 && <small>Con la ganancia promedio por operación (USD {num(promOp)}), son unas {Math.max(1, Math.ceil(c.proximo.falta / promOp))} operaciones más.</small>}</>;
  else falta = <>Cerró en el <b>{pctTxt(c.pct)}</b>, a <b>USD {num(c.proximo.falta)}</b> limpios del {pctTxt(c.proximo.pct)}.</>;

  return <div>
    <style>{CSS}</style>
    {titulo}

    <div className="ob-hero" style={{ opacity: lo ? 0.55 : 1, transition: "opacity .2s" }}>
      <div className="ob-main">
        <span className="ob-lb">Tu comisión · {nombreMes(m.mes)}{m.enCurso ? ` · al ${hoyTxt}` : ""}</span>
        <p className="ob-big"><small>USD</small>{num(comisionAnim)}</p>
        <p className="ob-sub">{m.limpio > 0 ? <><b>{pctTxt(c.pct)}</b> de USD {num(m.limpio)} limpios</> : <>Sin limpio{m.enCurso ? " todavía" : ""}</>} · {m.nOps} {m.nOps === 1 ? "operación" : "operaciones"}</p>
        {ant && Math.abs(dif) >= 1 && <p className="ob-cmp" style={dif > 0 ? { color: VERDE } : null}>USD {num(Math.abs(dif))} {dif > 0 ? "más" : "menos"} que en {nombreMes(ant.mes)}</p>}
      </div>
      <div className="ob-kpi">
        <span className="ob-lb">Acumulado {anio}</span>
        <b><small>USD</small>{num(acumulado)}</b>
        <em>{conOps.length} {conOps.length === 1 ? "mes" : "meses"} con operaciones</em>
      </div>
      <div className="ob-kpi">
        <span className="ob-lb">Mejor mes</span>
        <b><small>USD</small>{num(mejor?.comision || 0)}</b>
        <em style={{ textTransform: "capitalize" }}>{mejor && mejor.comision > 0 ? nombreMes(mejor.mes) : "—"}</em>
      </div>
    </div>

    <div className="ob-sep">Escalones</div>
    <Escala limpio={m.limpio} escalones={escalones} />
    <p className="ob-falta">{falta}</p>

    {m.enCurso && pc.length > 0 && <>
      <div className="ob-sep">Por cobrar · al {hoyTxt}</div>
      <p className="ob-pc-tot"><b><small>USD</small>{num(pcTotal)}</b>
        <i>en {pc.length} {pc.length === 1 ? "operación" : "operaciones"}</i>
        {["retirar", "entregada", "cuenta"].map((e) => pcDe(e).length > 0 && <i key={e}><u>{num(pcDe(e).reduce((s, x) => s + x.saldo, 0))}</u> {e === "retirar" ? "listas para retirar" : e === "entregada" ? "entregadas sin cobrar" : "en cuenta corriente"}</i>)}
      </p>
      <div className="ob-pth"><span>Operación</span><span>Cliente</span><span>Estado</span><span>Desde</span><span className="ob-n">Falta cobrar</span><span /></div>
      {pcLista.map((x) => {
        const abrir = x.ficha && ir ? () => ir("chats", { id: x.ficha }) : null;
        const Fila = abrir ? "button" : "div";
        return celu
          ? <Fila key={x.id} type={abrir ? "button" : undefined} className="ob-pc" onClick={abrir || undefined}>
            <div className="ob-c1"><span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><span className="ob-cod">{x.codigo}</span> <span className="ob-cli">· {x.cliente}</span></span><span className="ob-n" style={{ fontWeight: 700, color: C.txt, flexShrink: 0 }}>{num(x.saldo)}</span></div>
            <div className="ob-c2">{ESTADO_PC[x.estado]} · {diasDesde(x.desde, data.hoy)}{abrir ? " · abrir chat" : ""}</div>
          </Fila>
          : <Fila key={x.id} type={abrir ? "button" : undefined} className="ob-pc" onClick={abrir || undefined}>
            <span className="ob-cod">{x.codigo}</span>
            <span className="ob-cli">{x.cliente}</span>
            <span>{ESTADO_PC[x.estado]}</span>
            <span>{diasDesde(x.desde, data.hoy)}</span>
            <span className="ob-n" style={{ fontWeight: 700, color: C.txt }}>{num(x.saldo)}</span>
            <em>{abrir ? "Abrir chat" : ""}</em>
          </Fila>;
      })}
      {!todasPc && pc.length > pcLista.length && <button type="button" className="ob-mas" onClick={() => setTodasPc(true)}>Ver las {pc.length} operaciones</button>}
    </>}

    <div className="ob-sep">Mes a mes · {anio}</div>
    <div className="ob-meses">
      {MES3.map((nm, i) => {
        const k = `${anio}-${String(i + 1).padStart(2, "0")}`;
        const x = meses.find((y) => y.mes === k);
        if (!x) return <button key={k} type="button" className="ob-m" disabled><i style={{ height: 2, background: "rgba(255,255,255,.06)" }} /><b style={{ opacity: 0.5 }}>{nm}</b><em>&nbsp;</em></button>;
        return <button key={k} type="button" className={`ob-m${k === sel ? " on" : ""}`} title={`Limpio USD ${signo(x.limpio)} · ${x.nOps} operaciones`} onClick={() => { setSel(k); setTodas(false); }}>
          <var>{x.comision >= 1 ? num(x.comision) : "–"}</var>
          <i style={{ height: Math.max(3, Math.round((x.comision / maxCom) * altoMax)) }} />
          <b>{nm}</b>
          <em>{x.nOps > 0 ? pctTxt(x.pct) : " "}</em>
        </button>;
      })}
    </div>

    {(data.pagos || []).length > 0 && <>
      <div className="ob-sep">Pagos de comisión</div>
      {data.pagos.map((p) => <div key={p.mes} className="ob-r">
        <span style={{ textTransform: "capitalize" }}>{nombreMes(p.mes)} {p.mes.slice(0, 4)}<small style={{ display: "block", textTransform: "none", marginTop: 2, fontSize: 12, color: p.pagada ? VERDE : C.mute }}>{p.pagada ? `Pagada el ${dm(String(p.pagada).slice(0, 10))}${p.medio ? ` · ${p.medio === "efectivo" ? "en efectivo" : "por transferencia"}` : ""}` : `Liquidada el ${dm(String(p.liquidada).slice(0, 10))} · falta pagar`}</small></span>
        <span>USD {num(p.comision)}</span>
      </div>)}
    </>}

    <div className="ob-sep">De dónde sale · {nombreMes(m.mes)}</div>
    <div className="ob-dos">
      <div>
        <div className="ob-r"><span>Ganancia de {m.nOps === 1 ? "la operación cerrada y cobrada" : `las ${m.nOps} operaciones cerradas y cobradas`}</span><span style={{ color: m.ganancia < 0 ? ROJO : VERDE }}>{signo(m.ganancia)}</span></div>
        <div className="ob-r"><span>Gastos del mes{m.enCurso ? ` · cargados al ${hoyTxt}` : ""}</span><span>− {num(m.gastos)}</span></div>
        <div className="ob-r t"><span>Limpio del mes</span><span style={m.limpio < 0 ? { color: ROJO } : null}>{signo(m.limpio)}</span></div>
        <div className="ob-r f"><span>{m.limpio > 0 ? `Tu ${pctTxt(c.pct)}` : "Tu comisión"}</span><span>USD {num(m.comision)}</span></div>
      </div>
      {porServicio.length > 0 && <div>
        {porServicio.map((x) => <div key={x.k} className="ob-sv">
          <span>{CANAL[x.k]}<small>{x.n} {x.n === 1 ? "operación" : "operaciones"}</small></span>
          <span style={x.g < 0 ? { color: ROJO } : null}>{signo(x.g)}</span>
          <div><i style={{ width: `${Math.max(0, (x.g / maxServ) * 100)}%` }} /></div>
        </div>)}
      </div>}
    </div>

    {perdidas.length > 0 && <>
      <div className="ob-sep">{perdidas.length === 1 ? "Dio pérdida" : `Dieron pérdida · ${perdidas.length}`} · {nombreMes(m.mes)}</div>
      {perdidas.map((o) => <div key={o.id} className="ob-pe">
        <div className="ob-c1"><span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><span className="ob-cod">{o.codigo}</span> <span className="ob-cli">· {o.cliente}</span> <span style={{ color: C.mute }}>· {CANAL[o.canal] || CANAL.otro}</span></span><span className="ob-n" style={{ fontWeight: 700, color: colorGan(o), flexShrink: 0 }}>{signo(o.ganancia)}</span></div>
        {porQue(o)}
      </div>)}
    </>}

    <div className="ob-sep">{m.nOps === 1 ? "La operación" : `Las ${m.nOps} operaciones`} · en dólares</div>
    {m.nOps === 0 ? <p className="ob-vac" style={{ paddingTop: 0 }}>{m.enCurso ? "Todavía no hay operaciones cerradas y cobradas este mes." : "No hubo operaciones cerradas y cobradas."}</p> : <>
      <div className="ob-th"><span>Operación</span><span>Cliente</span><span>Servicio</span><span>Entró</span><span className="ob-n">Cobrado</span><span className="ob-n">Costo</span><span className="ob-n">Ganancia</span></div>
      {lista.map((o) => celu
        ? <div key={o.id} className="ob-tr">
          <div className="ob-c1"><span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><span className="ob-cod">{o.codigo}</span> <span className="ob-cli">· {o.cliente}</span></span><span className="ob-n" style={{ fontWeight: 700, color: colorGan(o), flexShrink: 0 }}>{signo(o.ganancia)}</span></div>
          <div className="ob-c2">{CANAL[o.canal] || CANAL.otro} · {dm(o.fecha)} · cobrado {num(o.cobrado)} · costo {num(o.costo)}</div>
        </div>
        : <div key={o.id} className="ob-tr">
          <span className="ob-cod">{o.codigo}</span>
          <span className="ob-cli">{o.cliente}</span>
          <span>{CANAL[o.canal] || CANAL.otro}</span>
          <span style={{ fontFamily: MONO, fontSize: 12 }} title={o.cerro !== o.fecha ? `Cerró el ${dm(o.cerro)} y se terminó de cobrar el ${dm(o.fecha)}` : undefined}>{dm(o.fecha)}</span>
          <span className="ob-n">{num(o.cobrado)}</span>
          <span className="ob-n">{num(o.costo)}</span>
          <span className="ob-n" style={{ fontWeight: 700, color: colorGan(o) }}>{signo(o.ganancia)}</span>
        </div>)}
      {!todas && m.ops.length > lista.length && <button type="button" className="ob-mas" onClick={() => setTodas(true)}>Ver las {m.ops.length} operaciones</button>}
    </>}
  </div>;
}
