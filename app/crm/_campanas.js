"use client";
// Campañas (30/10/2026): qué anuncio trae leads que importan. Por campaña → conjunto → anuncio:
// gasto (Meta Ads), leads que escribieron por ese anuncio, cuántos hablaron, cotizaron e importaron,
// facturado y costo por lead / por importador. La plata la ven el admin y el vendedor (08/12/2026); al
// empleado común la RPC se la devuelve null. Abajo, los que escribieron sin anuncio, para comparar.
// 08/12/2026: debajo, quiénes llegaron y en qué quedó cada uno (RPC crm_campana_personas). Tocar un
// anuncio de la tabla deja solo a los que llegaron por ese.
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { C, MONO, dq, arr, Vacio, Cargando, Chips, Btn, hace } from "../gi/_base";
import { usd, Etapa, fmtTel } from "./_comun";

const RANGOS = [["30", "30 días"], ["90", "90 días"], ["mes", "Este mes"], ["365", "12 meses"]];
const iso = (d) => new Date(d).toISOString().slice(0, 10);
const n0 = (n) => Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 0 });
const pct = (a, b) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");
const TANDA = 50;
const diaMes = (ts) => { if (!ts) return "—"; const d = new Date(ts); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`; };
// En qué quedó: primero lo que pide acción (espera respuesta), después lo que ya pasó.
const quedo = (f) => {
  if (f.operaciones > 0) return { t: `${f.operaciones} operaci${f.operaciones === 1 ? "ón" : "ones"} después del anuncio`, c: C.green };
  if (f.last_direction === "in") return { t: `Espera respuesta · ${hace(f.last_in_at || f.last_msg_at)}`, c: "#f87171" };
  if (f.cotizaciones > 0) return { t: `Cotizado ${hace(f.quote_fecha)}${f.cotizaciones > 1 ? ` · ${f.cotizaciones} cotizaciones` : ""}`, c: C.sub };
  if (f.ya_cliente) return { t: "Ya era cliente", c: C.mute };
  if (f.last_out_at) return { t: `Le escribimos ${hace(f.last_out_at)}`, c: C.mute };
  return { t: "Sin contactar", c: C.mute };
};

export default function Campanas({ ctx }) {
  const { token, movil, ir } = ctx;
  const admin = ctx.admin || ctx.vendedor; // acá `admin` = ve la plata
  const [rango, setRango] = useState("30");
  const [filas, setFilas] = useState(null);
  const [organico, setOrganico] = useState(null);
  const [abiertas, setAbiertas] = useState({});
  const [filtro, setFiltro] = useState("todos");
  const [ad, setAd] = useState(null);
  const [pers, setPers] = useState(null);
  const [cu, setCu] = useState({});
  const [mas, setMas] = useState(false);
  const pedido = useRef(0);
  const fechas = useMemo(() => { const hoy = new Date(); if (rango === "mes") return { desde: iso(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), hasta: iso(hoy) }; return { desde: iso(Date.now() - Number(rango) * 864e5), hasta: iso(hoy) }; }, [rango]);
  const cargar = useCallback(async () => {
    setFilas(null);
    const [r, o] = await Promise.all([
      dq("rpc/crm_campanas", { token, method: "POST", body: { p_desde: fechas.desde, p_hasta: fechas.hasta } }),
      dq("crm_contacts", { token, filters: `?select=stage&source=eq.organico&first_in_at=gte.${fechas.desde}&limit=1000` }),
    ]);
    setFilas(arr(r)); const oo = arr(o); setOrganico({ leads: oo.length, hablaron: oo.filter((c) => ["hablando", "cotizo", "importo"].includes(c.stage)).length, cotizaron: oo.filter((c) => ["cotizo", "importo"].includes(c.stage)).length, importaron: oo.filter((c) => c.stage === "importo").length });
  }, [token, fechas]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { setAd(null); }, [fechas]);

  // Quiénes llegaron: de a tandas, con el filtro y el anuncio elegidos.
  const traer = useCallback(async (salto) => {
    const n = ++pedido.current;
    if (salto) setMas(true); else setPers(null);
    const r = await dq("rpc/crm_campana_personas", { token, method: "POST", body: { p_desde: fechas.desde, p_hasta: fechas.hasta, p_ad: ad?.id || null, p_filtro: filtro, p_limite: TANDA, p_salto: salto } });
    if (n !== pedido.current) return;
    const filasN = arr(r?.filas);
    if (r?.cuentas) setCu(r.cuentas);
    setPers((p) => ({ filas: salto ? [...(p?.filas || []), ...filasN] : filasN, hayMas: filasN.length === TANDA }));
    setMas(false);
  }, [token, fechas, filtro, ad]);
  useEffect(() => { traer(0); }, [traer]);

  // Campaña → conjunto → anuncio, con totales en cada nivel.
  const arbol = useMemo(() => {
    const suma = (acc, f) => { for (const k of ["spend", "impressions", "clicks", "conversaciones", "leads", "hablaron", "cotizaron", "importaron", "facturado"]) acc[k] = (acc[k] || 0) + Number(f[k] || 0); return acc; };
    const camps = {};
    for (const f of filas || []) {
      const ck = f.campaign_id || "sin", ak = f.adset_id || "sin";
      camps[ck] = camps[ck] || { id: ck, nombre: f.campaign_name || "Sin campaña", t: {}, sets: {} };
      suma(camps[ck].t, f);
      camps[ck].sets[ak] = camps[ck].sets[ak] || { id: ak, nombre: f.adset_name || "Sin conjunto", t: {}, ads: [] };
      suma(camps[ck].sets[ak].t, f); camps[ck].sets[ak].ads.push(f);
    }
    const orden = (a, b) => (b.t.leads - a.t.leads) || (b.t.spend - a.t.spend);
    return Object.values(camps).sort(orden).map((c) => ({ ...c, sets: Object.values(c.sets).sort(orden).map((s) => ({ ...s, ads: s.ads.sort((x, y) => (y.leads - x.leads) || (y.spend - x.spend)) })) }));
  }, [filas]);
  const total = useMemo(() => arbol.reduce((acc, c) => { for (const k in c.t) acc[k] = (acc[k] || 0) + c.t[k]; return acc; }, {}), [arbol]);

  // Con una sola campaña con leads (o un solo conjunto) se muestra abierta sin tener que tocarla.
  const conLeads = arbol.filter((c) => c.t.leads > 0).length;
  const abierta = (k, sola) => abiertas[k] ?? sola;
  const alternar = (k, sola) => setAbiertas((a) => ({ ...a, [k]: !(a[k] ?? sola) }));

  const colsP = `minmax(170px,1.25fr) minmax(120px,0.9fr) 56px minmax(220px,1.7fr) 120px${admin ? " 96px" : ""}`;
  const quienes = <div style={{ marginTop: 30 }}>
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
      <span style={{ fontSize: 10.5, fontWeight: 800, color: C.mute, textTransform: "uppercase", letterSpacing: "0.08em" }}>Quiénes llegaron</span>
      {ad && <button onClick={() => setAd(null)} style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "4px 10px", borderRadius: 999, border: `1px solid ${C.gold}`, background: C.goldBg, color: C.goldHi, fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", maxWidth: "100%" }}><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{ad.nombre}</span><span aria-hidden style={{ fontSize: 13, lineHeight: 1 }}>×</span></button>}
    </div>
    <Chips value={filtro} onChange={setFiltro} items={[{ k: "todos", l: "Todos", n: cu.todos }, { k: "esperan", l: "Esperan respuesta", n: cu.esperan }, { k: "cotizaron", l: "Cotizaron", n: cu.cotizaron }, { k: "importaron", l: "Importaron", n: cu.importaron }]} />
    {pers === null ? <Cargando /> : !pers.filas.length ? <Vacio>Nadie en este filtro.</Vacio> : <>
      {movil ? <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {pers.filas.map((f) => { const q = quedo(f); return <button key={f.id} onClick={() => ir?.("chats", { id: f.id })} style={{ textAlign: "left", padding: "11px 12px", borderRadius: 12, background: "rgba(255,255,255,0.03)", border: `1px solid ${C.line}`, color: C.txt, fontFamily: "inherit", cursor: "pointer" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 14, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.nombre || fmtTel(f.phone)}</span>
            <Etapa k={f.stage} />
          </div>
          <p style={{ margin: "5px 0 0", fontSize: 12.5, color: q.c }}>{q.t}{f.quote_total > 0 ? <span style={{ color: C.txt, fontFamily: MONO }}> · {usd(f.quote_total)}</span> : null}</p>
          <p style={{ margin: "4px 0 0", fontSize: 11.5, color: C.mute, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.ad_name || "Anuncio"} · llegó el {diaMes(f.ad_at)}{admin && f.facturado > 0 ? ` · facturado ${usd(f.facturado)}` : ""}</p>
        </button>; })}
      </div> : <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "grid", gridTemplateColumns: colsP, gap: 14, padding: "4px 10px 8px", fontSize: 10.5, fontWeight: 800, color: C.mute, textTransform: "uppercase", letterSpacing: "0.08em" }}>
          <span>Quién</span><span>Anuncio</span><span>Llegó</span><span>En qué quedó</span><span style={{ textAlign: "right" }}>Cotización</span>{admin && <span style={{ textAlign: "right" }}>Facturado</span>}
        </div>
        {pers.filas.map((f) => { const q = quedo(f); return <button key={f.id} className="cp-fila" onClick={() => ir?.("chats", { id: f.id })} style={{ display: "grid", gridTemplateColumns: colsP, gap: 14, alignItems: "center", width: "100%", padding: "10px", border: "none", borderTop: `1px solid ${C.line}`, background: "transparent", color: C.txt, textAlign: "left", fontFamily: "inherit", cursor: "pointer" }}>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: "block", fontSize: 13.5, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.nombre || fmtTel(f.phone)}</span>
            <span style={{ display: "block", marginTop: 2, fontSize: 11, fontFamily: MONO, color: C.mute, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{[f.client_code, f.nombre ? fmtTel(f.phone) : null].filter(Boolean).join(" · ") || "sin registrar"}</span>
          </span>
          <span style={{ fontSize: 12.5, color: C.sub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.ad_name || "—"}</span>
          <span style={{ fontSize: 12, fontFamily: MONO, color: C.sub }}>{diaMes(f.ad_at)}</span>
          <span style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}><Etapa k={f.stage} /><span style={{ fontSize: 12.5, color: q.c, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{q.t}</span></span>
          <span style={{ textAlign: "right", fontSize: 12.5, fontFamily: MONO, fontWeight: 700, color: f.quote_total > 0 ? C.txt : C.mute, whiteSpace: "nowrap" }}>{f.quote_total > 0 ? usd(f.quote_total) : "—"}</span>
          {admin && <span style={{ textAlign: "right", fontSize: 12.5, fontFamily: MONO, fontWeight: 700, color: f.facturado > 0 ? C.green : C.mute, whiteSpace: "nowrap" }}>{f.facturado > 0 ? usd(f.facturado) : "—"}</span>}
        </button>; })}
      </div>}
      {pers.hayMas && <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}><Btn small disabled={mas} onClick={() => traer(pers.filas.length)}>{mas ? "Cargando…" : "Ver más"}</Btn></div>}
    </>}
  </div>;

  const cols = admin ? "minmax(220px,2fr) 90px 60px 70px 70px 70px 90px 90px 100px" : "minmax(220px,2fr) 60px 70px 70px 70px";
  const Celda = ({ children, c, mono = true, b }) => <span style={{ fontSize: 12.5, color: c || C.txt, fontFamily: mono ? MONO : "inherit", textAlign: "right", fontWeight: b ? 800 : 500, whiteSpace: "nowrap" }}>{children}</span>;
  const Nums = ({ t, b }) => <>
    {admin && <Celda b={b}>{t.spend > 0 ? usd(t.spend) : "—"}</Celda>}
    <Celda b={b}>{n0(t.leads)}</Celda>
    <Celda b={b} c={C.sub}>{n0(t.hablaron)}</Celda>
    <Celda b={b} c="#a78bfa">{n0(t.cotizaron)}</Celda>
    <Celda b={b} c={C.green}>{n0(t.importaron)}</Celda>
    {admin && <Celda b={b}>{t.facturado > 0 ? usd(t.facturado) : "—"}</Celda>}
    {admin && <Celda b={b} c={C.sub}>{t.leads > 0 && t.spend > 0 ? usd(t.spend / t.leads) : "—"}</Celda>}
    {admin && <Celda b={b} c={C.sub}>{t.importaron > 0 && t.spend > 0 ? usd(t.spend / t.importaron) : "—"}</Celda>}
  </>;
  const Fila = ({ nivel, nombre, t, abierta, onClick, sub, b, sel }) => <button onClick={onClick} style={{ display: "grid", gridTemplateColumns: cols, gap: 10, alignItems: "center", width: "100%", padding: `8px 10px 8px ${10 + nivel * 18}px`, borderRadius: 10, border: "none", background: sel ? "rgba(232,208,152,0.12)" : nivel === 0 ? "rgba(255,255,255,0.03)" : "transparent", cursor: onClick ? "pointer" : "default", textAlign: "left", fontFamily: "inherit", color: C.txt }}>
    <span style={{ fontSize: nivel === 0 ? 13.5 : 12.5, fontWeight: nivel === 0 ? 800 : nivel === 1 ? 700 : 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: sel ? C.goldHi : nivel === 2 ? C.sub : C.txt }}>{abierta != null ? <span style={{ display: "inline-block", width: 14, color: C.mute }}>{abierta ? "▾" : "▸"}</span> : <span style={{ display: "inline-block", width: 14 }} />}{nombre}{sub && <span style={{ color: C.mute, fontWeight: 500, marginLeft: 8, fontSize: 11.5 }}>{sub}</span>}</span>
    <Nums t={t} b={b} />
  </button>;

  const linea = filas === null ? "Cargando…" : !filas.length ? "Sin anuncios en este período." :
    `${admin && total.spend > 0 ? `Gastaste ${usd(total.spend)} · ` : ""}${n0(total.leads)} leads · ${n0(total.cotizaron)} cotizaron · ${n0(total.importaron)} importaron${admin && total.leads > 0 && total.spend > 0 ? ` · ${usd(total.spend / total.leads)} por lead` : ""}${admin && total.importaron > 0 && total.spend > 0 ? ` · ${usd(total.spend / total.importaron)} por importador` : ""}`;

  return <div>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
      <p style={{ margin: 0, fontSize: 13, color: C.sub }}>{linea}</p>
      <div style={{ display: "flex", gap: 4 }}>{RANGOS.map(([k, l]) => <button key={k} onClick={() => setRango(k)} style={{ padding: "6px 10px", borderRadius: 999, border: `1px solid ${rango === k ? C.goldHi : C.line}`, background: rango === k ? "rgba(232,208,152,0.14)" : "transparent", color: rango === k ? C.goldHi : C.sub, fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>)}</div>
    </div>
    {filas === null ? <Cargando /> : !filas.length ? <Vacio>Todavía no hay anuncios con gasto ni leads en este período. Cuando conectes Meta Ads en Conexiones y corran las campañas, aparecen acá.</Vacio> :
      movil ? <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {arbol.map((c) => <div key={c.id} style={{ padding: "10px 12px", borderRadius: 12, background: "rgba(255,255,255,0.03)", border: `1px solid ${C.line}` }}>
          <p style={{ margin: "0 0 6px", fontSize: 13.5, fontWeight: 800 }}>{c.nombre}</p>
          <p style={{ margin: 0, fontSize: 12.5, color: C.sub }}>{admin && c.t.spend > 0 ? `${usd(c.t.spend)} · ` : ""}{n0(c.t.leads)} leads · {n0(c.t.cotizaron)} cotizaron · <span style={{ color: C.green }}>{n0(c.t.importaron)} importaron</span>{admin && c.t.leads > 0 && c.t.spend > 0 ? ` · ${usd(c.t.spend / c.t.leads)}/lead` : ""}</p>
        </div>)}
      </div> : <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <div style={{ display: "grid", gridTemplateColumns: cols, gap: 10, padding: "4px 10px", fontSize: 10.5, fontWeight: 800, color: C.mute, textTransform: "uppercase", letterSpacing: "0.08em" }}>
          <span>Campaña</span>{admin && <span style={{ textAlign: "right" }}>Gasto</span>}<span style={{ textAlign: "right" }}>Leads</span><span style={{ textAlign: "right" }}>Hablaron</span><span style={{ textAlign: "right" }}>Cotizaron</span><span style={{ textAlign: "right" }}>Importaron</span>{admin && <><span style={{ textAlign: "right" }}>Facturado</span><span style={{ textAlign: "right" }}>Por lead</span><span style={{ textAlign: "right" }}>Por importador</span></>}
        </div>
        {arbol.map((c) => <div key={c.id}>
          <Fila nivel={0} nombre={c.nombre} t={c.t} abierta={abierta(c.id, c.t.leads > 0 && conLeads === 1)} onClick={() => alternar(c.id, c.t.leads > 0 && conLeads === 1)} sub={`${pct(c.t.importaron, c.t.leads)} importan`} />
          {abierta(c.id, c.t.leads > 0 && conLeads === 1) && c.sets.map((s) => <div key={s.id}>
            <Fila nivel={1} nombre={s.nombre} t={s.t} abierta={abierta(c.id + s.id, c.sets.length === 1)} onClick={() => alternar(c.id + s.id, c.sets.length === 1)} />
            {abierta(c.id + s.id, c.sets.length === 1) && s.ads.map((f) => <Fila key={f.ad_id} nivel={2} nombre={f.ad_name || f.ad_id} t={f} sel={ad?.id === f.ad_id} onClick={f.leads > 0 ? () => setAd(ad?.id === f.ad_id ? null : { id: f.ad_id, nombre: f.ad_name || f.ad_id }) : undefined} sub={f.impressions > 0 ? `${n0(f.impressions)} vistas · ${n0(f.clicks)} clics` : ""} />)}
          </div>)}
        </div>)}
        <div style={{ borderTop: `1px solid ${C.lineHi}`, marginTop: 4 }}><Fila nivel={0} nombre="Total" t={total} b /></div>
        {organico && <Fila nivel={0} nombre="Sin anuncio (escribieron solos)" t={{ ...organico, spend: 0, facturado: 0 }} sub={`${pct(organico.importaron, organico.leads)} importan`} />}
      </div>}
    {filas !== null && total.leads > 0 && quienes}
    <style>{`.cp-fila:hover{background:rgba(255,255,255,0.035)!important}`}</style>
  </div>;
}
