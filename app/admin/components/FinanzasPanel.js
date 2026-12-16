"use client";
// Panel único de Finanzas (14/12/2026): Argencargo + MyBox en una sola pantalla.
// Acá solo se DIBUJA: las cuentas llegan hechas desde FinanceDashboard (app/admin/page.js), que usa
// las de siempre para Argencargo y lib/mybox-finanzas para MyBox.
// Forma: sin título, números grandes sin caja, líneas finas y listas planas; solo tres cajas
// (Cash disponible, Pendiente por cobrar, En tránsito). Dorado = Argencargo, lima = MyBox.
// 16/12/2026: los logos de la barra filtran la marca entera (vista "ac" / "mb"): es la misma pantalla
// general con los números de esa marca sola. Orden: Entró · Salió · Quedó, las tres cajas, Por mes,
// Qué servicio deja más, Por concepto y Mejores clientes.
import { useEffect, useRef, useState } from "react";

const ORO = "#E8D098", LIMA = "#C6F24E", VERDE = "#5fd68b", ROJO = "#ff8a80", AMBAR = "#f5c26b";
const T45 = "rgba(255,255,255,0.45)", T70 = "rgba(255,255,255,0.72)";
const LINEA = "rgba(255,255,255,0.1)", LINEA_S = "rgba(255,255,255,0.06)";
const MARCA = {
  ac: { l: "Argencargo", c: ORO, logo: "/argencargo/isotipo-blanco.png", alto: 15 },
  mb: { l: "MyBox", c: LIMA, logo: "/brand/mybox.png", alto: 14 },
};

const n0 = (v) => Math.round(Number(v || 0)).toLocaleString("es-AR");
const n1 = (v) => Number(v || 0).toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n2 = (v) => Number(v || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = (v) => `USD ${n2(v)}`;
const usdS = (v) => `${v < -0.004 ? "−" : ""}USD ${n2(Math.abs(v))}`;
const colorNeto = (v) => (v > 0.005 ? VERDE : v < -0.005 ? ROJO : T45);
const pl = (n, uno, muchos) => `${n0(n)} ${Math.round(n) === 1 ? uno : muchos}`;
const margenDe = (gan, cobrado) => (cobrado > 0.005 ? (gan / cobrado) * 100 : null);
const pct = (v) => (v == null ? "—" : `${n0(v)}%`);
const cuando = (d) => (d === 0 ? "hoy" : d === 1 ? "ayer" : `hace ${n0(d)} días`);

const CSS = `
@keyframes fu-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
.fu{position:relative;padding-bottom:36px;color:#fff;font-variant-numeric:tabular-nums}
.fu-in{animation:fu-in .5s cubic-bezier(.2,.8,.2,1) backwards}
.fu-lbl{margin:0;font-size:11px;font-weight:700;letter-spacing:.13em;text-transform:uppercase;color:rgba(255,255,255,.45)}
.fu-num{margin:8px 0 0;font-size:34px;font-weight:800;letter-spacing:-.03em;line-height:1.05;white-space:nowrap}
.fu-usd{font-size:.4em;font-weight:700;letter-spacing:.06em;color:rgba(255,255,255,.45);margin-right:.4em;vertical-align:.55em}
.fu-caja{padding:22px 24px;border-radius:18px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.09);min-width:0}
.fu-tab{background:none;border:none;padding:7px 0;margin:0;font:inherit;font-size:13.5px;font-weight:600;color:rgba(255,255,255,.5);cursor:pointer;white-space:nowrap;transition:color .15s}
.fu-tab:hover{color:#fff}
.fu-tab.on{color:#fff;box-shadow:inset 0 -2px 0 #E8D098}
.fu-tab.b{padding:6px 0 13px}
.fu-logo{display:flex;align-items:center;flex-shrink:0;padding:6px 0 14px;opacity:.5;transition:opacity .15s}
.fu-logo:hover,.fu-logo.suya{opacity:1}
.fu-fila{transition:background .15s}
.fu-fila.clic{cursor:pointer}
.fu-fila.clic:hover{background:rgba(255,255,255,.035)}
.fu-link{background:none;border:none;padding:0;font:inherit;font-size:12.5px;font-weight:600;color:#E8D098;cursor:pointer;text-decoration:underline;text-underline-offset:4px}
.fu-flecha{background:none;border:none;width:30px;height:30px;font:inherit;font-size:18px;font-weight:700;color:#fff;cursor:pointer;border-radius:8px}
.fu-flecha:disabled{color:rgba(255,255,255,.18);cursor:default}
.fu-scroll{overflow-x:auto;scrollbar-width:none}
.fu-scroll::-webkit-scrollbar{display:none}
.fu-barra{height:100%;border-radius:99px;transition:width .7s cubic-bezier(.2,.8,.2,1)}
.fu-col{transform-origin:bottom;transition:height .6s cubic-bezier(.2,.8,.2,1)}
@media (prefers-reduced-motion:reduce){.fu-in{animation:none}.fu-barra,.fu-col{transition:none}}
`;

// Número que cuenta hasta su valor (y del anterior al nuevo cuando cambia el período).
function Cuenta({ v }) {
  const [d, setD] = useState(0);
  const ref = useRef({ cur: 0, raf: 0 });
  useEffect(() => {
    const from = ref.current.cur || 0, to = Number(v) || 0;
    if (from === to) { setD(to); return; }
    const t0 = performance.now();
    cancelAnimationFrame(ref.current.raf);
    const paso = (t) => {
      const p = Math.min(1, (t - t0) / 800), e = 1 - Math.pow(1 - p, 3), cur = from + (to - from) * e;
      ref.current.cur = cur; setD(cur);
      if (p < 1) ref.current.raf = requestAnimationFrame(paso);
    };
    ref.current.raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(ref.current.raf);
  }, [v]);
  return <><span className="fu-usd">USD</span>{d < -0.5 ? "−" : ""}{n0(Math.abs(d))}</>;
}

const Punto = ({ m, t = 7 }) => <span style={{ display: "inline-block", width: t, height: t, borderRadius: 99, background: MARCA[m].c, marginRight: 8, flexShrink: 0, verticalAlign: "middle" }} />;

// Barra fina con la parte de cada marca. Si alguna es negativa no hay reparto que mostrar.
function Reparto({ ac, mb }) {
  const ok = mb != null && ac > 0.005 && mb > 0.005;
  const w = ok ? (ac / (ac + mb)) * 100 : 100;
  return (
    <div style={{ display: "flex", gap: 2, height: 4, margin: "14px 0 10px" }}>
      <div className="fu-barra" style={{ width: `${w}%`, background: ok || ac > 0.005 ? ORO : "rgba(255,255,255,0.12)", opacity: ok || ac > 0.005 ? 0.9 : 1 }} />
      {ok && <div className="fu-barra" style={{ flex: 1, background: LIMA, opacity: 0.9 }} />}
    </div>
  );
}

function PorMarca({ ac, mb, mbEstado, signo, corto }) {
  const valor = (v) => (corto ? `${v < -0.5 ? "−" : ""}${n0(Math.abs(v))}` : signo ? usdS(v) : usd(v));
  const fila = (m, v) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: corto ? 6 : 12, fontSize: corto ? 12.5 : 13, padding: "3px 0", whiteSpace: "nowrap" }}>
      <span style={{ color: T70, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}><Punto m={m} />{MARCA[m].l}</span>
      <span style={{ color: v == null ? T45 : "#fff", fontWeight: 600 }}>{v == null ? (mbEstado === "cargando" ? "…" : "—") : valor(v)}</span>
    </div>
  );
  return <div>{fila("ac", ac)}{fila("mb", mb)}</div>;
}

function Heroe({ label, v, color, ac, mb, mbEstado, pie, celu, grande, sola, borde }) {
  if (celu) return (
    <div style={{ minWidth: 0, display: "flex", justifyContent: "flex-start" }}>
      <div style={{ minWidth: 0, flex: 1, maxWidth: grande ? 280 : "none" }}>
        <p className="fu-lbl">{label}</p>
        <p className="fu-num" style={{ fontSize: grande ? 44 : 26, color, letterSpacing: "-0.035em" }}><Cuenta v={v} /></p>
        {!sola && <Reparto ac={ac} mb={mb} />}
        {!sola && <PorMarca ac={ac} mb={mb} mbEstado={mbEstado} signo corto={!grande} />}
        {pie && <p style={{ margin: "8px 0 0", fontSize: 12.5, color: T45 }}>{pie}</p>}
      </div>
    </div>
  );
  // En la compu los tres van alineados con las cajas de abajo y separados por una línea fina: se leen
  // como una sola cuenta (Entró − Salió = Quedó) y no como tres números sueltos.
  const corto = (x) => `${x < -0.5 ? "−" : ""}${n0(Math.abs(x))}`;
  const lado = (m, x) => (
    <span style={{ whiteSpace: "nowrap", color: T70 }}><Punto m={m} />{MARCA[m].l}<b style={{ marginLeft: 8, fontWeight: 600, color: x == null ? T45 : "#fff" }}>{x == null ? (mbEstado === "cargando" ? "…" : "—") : corto(x)}</b></span>
  );
  return (
    <div style={{ minWidth: 0, padding: "2px 24px", borderLeft: borde ? `1px solid ${LINEA}` : "none" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
        <p className="fu-lbl">{label}</p>
        {pie && <span style={{ fontSize: 12.5, color: T45, whiteSpace: "nowrap" }}>{pie}</span>}
      </div>
      <p className="fu-num" style={{ fontSize: 52, color, letterSpacing: "-0.04em", marginTop: 10 }}><Cuenta v={v} /></p>
      {!sola && <Reparto ac={ac} mb={mb} />}
      {!sola && <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "4px 18px", fontSize: 13 }}>{lado("ac", ac)}{lado("mb", mb)}</div>}
    </div>
  );
}

// Los últimos 12 cierres de mes del cash, en una línea.
function Tendencia({ serie }) {
  if (!serie || serie.length < 2) return null;
  const min = Math.min(...serie), max = Math.max(...serie), r = max - min || 1;
  const W = 300, H = 46;
  const pts = serie.map((v, i) => [(i / (serie.length - 1)) * W, H - 4 - ((v - min) / r) * (H - 10)]);
  const linea = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const [ux, uy] = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ display: "block", width: "100%", height: 46, margin: "14px 0 4px" }} aria-hidden="true">
      <polygon points={`0,${H} ${linea} ${W},${H}`} fill="rgba(232,208,152,0.08)" />
      <polyline points={linea} fill="none" stroke={ORO} strokeWidth="1.75" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={ux} cy={uy} r="2.6" fill={ORO} />
    </svg>
  );
}

const Seccion = ({ label, derecha, children, style }) => (
  <section className="fu-in" style={{ borderTop: `1px solid ${LINEA}`, paddingTop: 22, marginTop: 34, ...(style || {}) }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, flexWrap: "wrap", marginBottom: 10 }}>
      <p className="fu-lbl">{label}</p>
      {derecha}
    </div>
    {children}
  </section>
);

const Tabs = ({ op, v, set, gap = 18 }) => (
  <div style={{ display: "flex", gap }}>
    {op.map(([k, l]) => <button key={k} className={`fu-tab${v === k ? " on" : ""}`} onClick={() => set(k)}>{l}</button>)}
  </div>
);

const cab = { fontSize: 10.5, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: "rgba(255,255,255,0.38)", whiteSpace: "nowrap" };
const der = { textAlign: "right", whiteSpace: "nowrap" };
const corta = { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };

const BarraGan = ({ v, max }) => (
  <div style={{ height: 5, background: "rgba(255,255,255,0.06)", borderRadius: 99, overflow: "hidden" }}>
    <div className="fu-barra" style={{ width: `${Math.min(100, Math.max(2, (Math.abs(v) / (max || 1)) * 100))}%`, background: v >= 0 ? VERDE : ROJO, opacity: 0.85 }} />
  </div>
);

function movio(s) {
  const base = s.cuenta === "bultos" ? pl(s.n, "bulto", "bultos") : s.cuenta === "envios" ? pl(s.n, "envío", "envíos") : pl(s.n, "operación", "operaciones");
  if (s.unidad === "kg" && s.kg > 0.05) return `${base} · ${n0(s.kg)} kg`;
  if (s.unidad === "m3" && s.cbm > 0.005) return `${base} · ${n2(s.cbm)} m³`;
  return base;
}

// ───────────────────────── Barra de arriba: servicio y período ─────────────────────────
function Barra({ celu, vista, setVista, serviciosAC, periodo }) {
  // El logo es la solapa de la marca entera: todas sus operaciones, de cualquier servicio.
  const logo = (m) => (
    <button key={`logo-${m}`} className={`fu-tab fu-logo${vista === m ? " on" : ""}${vista === m || vista.startsWith(`${m}:`) ? " suya" : ""}`} onClick={() => setVista(m)} aria-label={`Todo ${MARCA[m].l}`} aria-pressed={vista === m}>
      <img src={MARCA[m].logo} alt="" style={{ height: MARCA[m].alto, width: "auto", display: "block" }} />
    </button>
  );
  const tab = (k, l, on, clic) => <button key={k} className={`fu-tab b${on ? " on" : ""}`} onClick={clic}>{l}</button>;
  const sep = (k) => <span key={k} style={{ width: 1, height: 16, background: LINEA, flexShrink: 0, marginBottom: 14 }} />;
  const serv = (k, l) => tab(k, l, vista === k, () => setVista(k));
  const pk = periodo.k === "today" ? "day" : periodo.k;
  // Las solapas llegan hasta la línea de abajo: la raya dorada de la activa la pisa, así queda una sola.
  const servicios = (
    <div className="fu-scroll" style={{ display: "flex", alignItems: "flex-end", gap: celu ? 16 : 20, minWidth: 0, maxWidth: "100%", marginBottom: -1 }}>
      {serv("todo", "Todo")}
      {sep("s1")}
      {logo("ac")}
      {serviciosAC.map((s) => serv(s.k, s.l))}
      {sep("s2")}
      {logo("mb")}
      {serv("mb:aereo", "Aéreo")}
      {serv("mb:maritimo", "Marítimo")}
    </div>
  );
  const periodos = (
    <div style={{ display: "flex", alignItems: "flex-end", gap: celu ? 16 : 18, marginBottom: -1, flexShrink: 0 }}>
      {[["day", "Día"], ["week", "Semana"], ["month", "Mes"], ["year", "Año"], ["all", "Total"]].map(([k, l]) => tab(k, l, pk === k, () => periodo.elegir(k)))}
    </div>
  );
  const nav = periodo.nav && (
    <div style={{ display: "flex", alignItems: "center", gap: 2, paddingBottom: celu ? 0 : 6, flexShrink: 0 }}>
      <button className="fu-flecha" onClick={periodo.nav.prev} aria-label="Anterior">‹</button>
      <span style={{ fontSize: 13.5, fontWeight: 700, minWidth: celu ? 0 : 124, textAlign: "center", whiteSpace: "nowrap" }}>{periodo.nav.l}</span>
      <button className="fu-flecha" onClick={periodo.nav.next} disabled={periodo.nav.fin} aria-label="Siguiente">›</button>
    </div>
  );
  if (celu) return (
    <div className="fu-in" style={{ marginBottom: 24 }}>
      <div style={{ borderBottom: `1px solid ${LINEA}` }}>{servicios}</div>
      <div style={{ display: "flex", borderBottom: `1px solid ${LINEA}`, paddingTop: 8 }}>{periodos}</div>
      {nav && <div style={{ display: "flex", paddingTop: 10, marginLeft: -8 }}>{nav}</div>}
    </div>
  );
  return (
    <div className="fu-in" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 20, borderBottom: `1px solid ${LINEA}`, marginBottom: 34 }}>
      {servicios}
      <div style={{ display: "flex", alignItems: "flex-end", gap: 22, flexShrink: 0 }}>{periodos}{nav}</div>
    </div>
  );
}

// ───────────────────────── Cajas ─────────────────────────
function CajaCash({ cash, mbEstado }) {
  const sube = cash.mes >= 0;
  return (
    <section className="fu-caja">
      <p className="fu-lbl">Cash disponible</p>
      <p className="fu-num" style={{ color: cash.total >= 0 ? "#fff" : ROJO }}><Cuenta v={cash.total} /></p>
      <p style={{ margin: "6px 0 0", fontSize: 12.5, fontWeight: 600, color: sube ? VERDE : ROJO }}>{sube ? "▲" : "▼"} {usd(Math.abs(cash.mes))} este mes</p>
      <Tendencia serie={cash.serie} />
      {!cash.sola && (
        <div style={{ borderTop: `1px solid ${LINEA_S}`, paddingTop: 10 }}>
          {[["ac", cash.ac], ["mb", cash.mb]].map(([m, v]) => (
            <div key={m} style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 13.5, padding: "5px 0" }}>
              <span style={{ color: T70 }}><Punto m={m} />{MARCA[m].l}</span>
              <span style={{ fontWeight: 600, color: v == null ? T45 : v < -0.005 ? ROJO : "#fff" }}>{v == null ? (mbEstado === "cargando" ? "…" : "—") : usdS(v)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// La caja queda corta: el total, cuántos deben y hace cuánto. Quién debe se abre aparte, a lo ancho,
// debajo de las tres cajas (16/12/2026: con la lista adentro las tres quedaban muy altas).
function CajaCobrar({ cobrar, abierto, setAbierto, style }) {
  const t = cobrar.tramos, suma = t.dia + t.q + t.m || 1, n = cobrar.quienes.length;
  const tramo = (l, v, c) => v > 0.005 && (
    <span style={{ fontSize: 12, color: T70, whiteSpace: "nowrap" }}><span style={{ display: "inline-block", width: 7, height: 7, borderRadius: 2, background: c, marginRight: 6 }} />{l} <b style={{ color: "#fff", fontWeight: 600 }}>{usd(v)}</b></span>
  );
  return (
    <section className="fu-caja" style={{ display: "flex", flexDirection: "column", ...(style || {}) }}>
      <p className="fu-lbl">Pendiente por cobrar</p>
      <p className="fu-num"><Cuenta v={cobrar.total} /></p>
      <p style={{ margin: "6px 0 0", fontSize: 12.5, color: T45 }}>{n ? pl(n, "cliente", "clientes") : "Nadie te debe nada"}</p>
      {cobrar.total > 0.005 && <>
        <div style={{ display: "flex", gap: 2, height: 6, margin: "16px 0 9px", borderRadius: 99, overflow: "hidden" }}>
          {t.dia > 0.005 && <div className="fu-barra" style={{ width: `${(t.dia / suma) * 100}%`, background: "rgba(255,255,255,0.55)", borderRadius: 0 }} />}
          {t.q > 0.005 && <div className="fu-barra" style={{ width: `${(t.q / suma) * 100}%`, background: AMBAR, borderRadius: 0 }} />}
          {t.m > 0.005 && <div className="fu-barra" style={{ width: `${(t.m / suma) * 100}%`, background: ROJO, borderRadius: 0 }} />}
        </div>
        <div style={{ display: "flex", gap: "4px 16px", flexWrap: "wrap" }}>
          {tramo("Al día", t.dia, "rgba(255,255,255,0.55)")}{tramo("Más de 15 días", t.q, AMBAR)}{tramo("Más de 30 días", t.m, ROJO)}
        </div>
      </>}
      {cobrar.porPagar.map((p) => (
        <div key={p.l} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, padding: "10px 0 0", marginTop: 10, borderTop: `1px solid ${LINEA_S}`, fontSize: 13 }}>
          <span style={{ color: T70 }}>{p.l}{p.sub ? <span style={{ color: T45 }}> · {p.sub}</span> : null}</span>
          <span style={{ fontWeight: 600, color: ROJO, whiteSpace: "nowrap" }}>−{usd(p.v)}</span>
        </div>
      ))}
      {n > 0 && <div style={{ marginTop: "auto", paddingTop: 14 }}><button className="fu-link" onClick={() => setAbierto(!abierto)} aria-expanded={abierto}>{abierto ? "Ocultar quién debe" : "Ver quién debe"}</button></div>}
    </section>
  );
}

function Deben({ quienes, celu, conMarca }) {
  return (
    <section className="fu-in" style={{ marginTop: 22, padding: celu ? 0 : "0 8px" }}>
      <p className="fu-lbl" style={{ marginBottom: 6 }}>Quién debe · {n0(quienes.length)}</p>
      <div style={{ columnCount: celu ? 1 : 3, columnGap: 40 }}>
        {quienes.map((q) => (
          <div key={`${q.marca}|${q.nombre}`} style={{ breakInside: "avoid", display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, padding: "10px 0", borderBottom: `1px solid ${LINEA_S}` }}>
            <span style={{ minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 13.5, fontWeight: 600, ...corta }}>{conMarca && <Punto m={q.marca} />}{q.nombre}</span>
              <span style={{ display: "block", fontSize: 12, color: q.dias != null && q.dias > 30 ? ROJO : q.dias != null && q.dias > 15 ? AMBAR : T45, marginTop: 2, paddingLeft: conMarca ? 15 : 0, lineHeight: 1.35 }}>{q.tipos.join(" · ")}{q.dias != null ? ` · ${q.mov ? "último movimiento " : ""}${cuando(q.dias)}` : ""}</span>
            </span>
            <span style={{ fontSize: 13.5, fontWeight: 700, whiteSpace: "nowrap" }}>{usd(q.monto)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

// ───────────────────────── Tablas planas ─────────────────────────
function Servicios({ servicios, celu, setVista }) {
  const max = Math.max(...servicios.map((s) => Math.abs(s.gan)), 1);
  const COLS = "minmax(0,1.5fr) minmax(0,1.3fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) 56px minmax(0,0.9fr) 16px";
  const tot = servicios.reduce((a, s) => ({ cobrado: a.cobrado + s.cobrado, costo: a.costo + s.costo, gan: a.gan + s.gan }), { cobrado: 0, costo: 0, gan: 0 });
  if (!servicios.length) return <p style={{ margin: "10px 0 0", fontSize: 13.5, color: T45 }}>Sin operaciones cobradas en el período.</p>;
  return (
    <div>
      {!celu && (
        <div style={{ display: "grid", gridTemplateColumns: COLS, gap: 14, padding: "6px 8px 9px", borderBottom: `1px solid ${LINEA_S}` }}>
          {["Servicio", "Movió", "Ingreso", "Costo", "Ganancia", "Margen", "", ""].map((h, i) => <span key={i} style={{ ...cab, textAlign: i >= 2 && i <= 5 ? "right" : "left" }}>{h}</span>)}
        </div>
      )}
      {servicios.map((s) => {
        const clic = !!s.vista, mg = margenDe(s.gan, s.cobrado);
        const nombre = <span style={{ fontSize: 14.5, fontWeight: 700, ...corta }}><Punto m={s.marca} />{s.marca === "mb" ? `MyBox ${s.nombre}` : s.nombre}</span>;
        return celu ? (
          <div key={s.key} className={`fu-fila${clic ? " clic" : ""}`} onClick={() => clic && setVista(s.vista)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "13px 0", borderBottom: `1px solid ${LINEA_S}` }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", ...corta }}>{nombre}</span>
              <span style={{ display: "block", fontSize: 12, color: T45, marginTop: 3, paddingLeft: 15, ...corta }}>{movio(s)}</span>
            </span>
            <span style={der}>
              <span style={{ display: "block", fontSize: 14.5, fontWeight: 800, color: colorNeto(s.gan) }}>{usdS(s.gan)}</span>
              <span style={{ display: "block", fontSize: 12, color: T45, marginTop: 3 }}>{mg == null ? "sin cobro" : `${n0(mg)}% de margen`}</span>
            </span>
            <span style={{ width: 10, color: T45, fontSize: 15 }}>{clic ? "›" : ""}</span>
          </div>
        ) : (
          <div key={s.key} className={`fu-fila${clic ? " clic" : ""}`} onClick={() => clic && setVista(s.vista)} style={{ display: "grid", gridTemplateColumns: COLS, gap: 14, alignItems: "center", padding: "14px 8px", borderBottom: `1px solid ${LINEA_S}` }}>
            {nombre}
            <span style={{ fontSize: 13, color: T70, ...corta }}>{movio(s)}</span>
            <span style={{ ...der, fontSize: 13.5, color: "rgba(255,255,255,0.88)" }}>{n2(s.cobrado)}</span>
            <span style={{ ...der, fontSize: 13.5, color: T70 }}>{n2(s.costo)}</span>
            <span style={{ ...der, fontSize: 14.5, fontWeight: 800, color: colorNeto(s.gan) }}>{usdS(s.gan)}</span>
            <span style={{ ...der, fontSize: 13, color: T70 }}>{pct(mg)}</span>
            <BarraGan v={s.gan} max={max} />
            <span style={{ color: T45, fontSize: 15, textAlign: "right" }}>{clic ? "›" : ""}</span>
          </div>
        );
      })}
      {celu ? (
        <div style={{ display: "flex", justifyContent: "space-between", padding: "14px 0 0", fontSize: 14.5, fontWeight: 800 }}>
          <span style={{ ...cab, alignSelf: "center" }}>Total</span><span style={{ color: colorNeto(tot.gan) }}>{usdS(tot.gan)}</span>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: COLS, gap: 14, alignItems: "center", padding: "14px 8px 0" }}>
          <span style={cab}>Total</span><span />
          <span style={{ ...der, fontSize: 13.5, fontWeight: 700 }}>{n2(tot.cobrado)}</span>
          <span style={{ ...der, fontSize: 13.5, fontWeight: 700, color: T70 }}>{n2(tot.costo)}</span>
          <span style={{ ...der, fontSize: 15.5, fontWeight: 800, color: colorNeto(tot.gan) }}>{usdS(tot.gan)}</span>
          <span style={{ ...der, fontSize: 13, color: T70 }}>{pct(margenDe(tot.gan, tot.cobrado))}</span>
          <span /><span />
        </div>
      )}
    </div>
  );
}

function Conceptos({ conceptos, celu, hayMb }) {
  const [abierto, setAbierto] = useState(null);
  if (!conceptos.length) return <p style={{ margin: "10px 0 0", fontSize: 13.5, color: T45 }}>Sin movimientos en el período.</p>;
  const COLS = "minmax(0,1.5fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr) 14px";
  const filas = conceptos.map((c) => {
    const e = c.ent.ac + c.ent.mb, s = c.sal.ac + c.sal.mb;
    return { ...c, e, s, q: e - s, abre: hayMb && Math.abs(c.ent.mb) + Math.abs(c.sal.mb) > 0.005 };
  });
  const tot = filas.reduce((a, f) => ({ e: a.e + f.e, s: a.s + f.s }), { e: 0, s: 0 });
  const mas = (v) => (v > 0.005 ? n2(v) : "—");
  const menos = (v) => (v > 0.005 ? `−${n2(v)}` : "—");
  const chico = (e, s) => [e > 0.005 && `entró ${n0(e)}`, s > 0.005 && `salió ${n0(s)}`].filter(Boolean).join(" · ");
  return (
    <div>
      {!celu && (
        <div style={{ display: "grid", gridTemplateColumns: COLS, gap: 14, padding: "6px 0 9px", borderBottom: `1px solid ${LINEA_S}` }}>
          <span style={cab}>Concepto</span><span style={{ ...cab, ...der }}>Entró</span><span style={{ ...cab, ...der }}>Salió</span><span style={{ ...cab, ...der }}>Quedó</span><span />
        </div>
      )}
      {filas.map((f) => {
        const on = abierto === f.k;
        const flecha = <span style={{ color: T45, fontSize: 14, textAlign: "right", transform: on ? "rotate(90deg)" : "none", transition: "transform .15s" }}>{f.abre ? "›" : ""}</span>;
        const clic = () => f.abre && setAbierto(on ? null : f.k);
        return (
          <div key={f.k} style={{ borderBottom: `1px solid ${LINEA_S}` }}>
            {celu ? (
              <div className={`fu-fila${f.abre ? " clic" : ""}`} onClick={clic} style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 0" }}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 14, fontWeight: 600, ...corta }}>{f.l}</span>
                  <span style={{ display: "block", fontSize: 12, color: T45, marginTop: 3, lineHeight: 1.35 }}>{chico(f.e, f.s)}{f.nota ? ` · ${f.nota}` : ""}</span>
                </span>
                <span style={{ fontSize: 14, fontWeight: 800, color: colorNeto(f.q), whiteSpace: "nowrap" }}>{usdS(f.q)}</span>
                <span style={{ width: 10 }}>{flecha}</span>
              </div>
            ) : (
              <div className={`fu-fila${f.abre ? " clic" : ""}`} onClick={clic} style={{ display: "grid", gridTemplateColumns: COLS, gap: 14, alignItems: "center", padding: "11px 0" }}>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 14, fontWeight: 600, ...corta }}>{f.l}</span>
                  {f.nota && <span style={{ display: "block", fontSize: 12, color: AMBAR, marginTop: 2, ...corta }}>{f.nota}</span>}
                </span>
                <span style={{ ...der, fontSize: 13.5, color: f.e > 0.005 ? "rgba(255,255,255,0.88)" : "rgba(255,255,255,0.22)" }}>{mas(f.e)}</span>
                <span style={{ ...der, fontSize: 13.5, color: f.s > 0.005 ? T70 : "rgba(255,255,255,0.22)" }}>{menos(f.s)}</span>
                <span style={{ ...der, fontSize: 14, fontWeight: 800, color: colorNeto(f.q) }}>{usdS(f.q)}</span>
                {flecha}
              </div>
            )}
            {on && (
              <div className="fu-in" style={{ padding: "0 0 12px" }}>
                {["ac", "mb"].map((m) => {
                  const e = f.ent[m], s = f.sal[m];
                  if (Math.abs(e) + Math.abs(s) < 0.005) return null;
                  return celu ? (
                    <div key={m} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, padding: "5px 20px 5px 0", fontSize: 13 }}>
                      <span style={{ minWidth: 0, color: T70, ...corta }}><Punto m={m} />{MARCA[m].l} <span style={{ color: T45, fontSize: 12 }}>· {chico(e, s)}</span></span>
                      <span style={{ fontWeight: 700, color: colorNeto(e - s), whiteSpace: "nowrap" }}>{usdS(e - s)}</span>
                    </div>
                  ) : (
                    <div key={m} style={{ display: "grid", gridTemplateColumns: COLS, gap: 14, alignItems: "center", padding: "5px 0", fontSize: 13 }}>
                      <span style={{ color: T70, paddingLeft: 2 }}><Punto m={m} />{MARCA[m].l}</span>
                      <span style={{ ...der, color: T70 }}>{mas(e)}</span>
                      <span style={{ ...der, color: T45 }}>{menos(s)}</span>
                      <span style={{ ...der, fontWeight: 700, color: colorNeto(e - s) }}>{usdS(e - s)}</span>
                      <span />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {celu ? (
        <div style={{ display: "flex", justifyContent: "space-between", padding: "14px 20px 0 0", fontSize: 14.5, fontWeight: 800 }}>
          <span style={{ ...cab, alignSelf: "center" }}>Operativa</span><span style={{ color: colorNeto(tot.e - tot.s) }}>{usdS(tot.e - tot.s)}</span>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: COLS, gap: 14, alignItems: "center", padding: "14px 0 0" }}>
          <span style={cab}>Operativa</span>
          <span style={{ ...der, fontSize: 13.5, fontWeight: 700 }}>{mas(tot.e)}</span>
          <span style={{ ...der, fontSize: 13.5, fontWeight: 700, color: T70 }}>{menos(tot.s)}</span>
          <span style={{ ...der, fontSize: 15.5, fontWeight: 800, color: colorNeto(tot.e - tot.s) }}>{usdS(tot.e - tot.s)}</span>
          <span />
        </div>
      )}
    </div>
  );
}

function Gastos({ gastos, celu, hayMb }) {
  // Lo que no es de ninguna operación: salarios, software, oficina… Va solo, sin ingreso contra qué compararlo.
  const COLS = hayMb ? "minmax(0,1.5fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)" : "minmax(0,1.5fr) minmax(0,1fr)";
  const tot = gastos.reduce((a, g) => ({ ac: a.ac + g.ac, mb: a.mb + g.mb }), { ac: 0, mb: 0 });
  const num = (v, fuerte) => <span style={{ ...der, fontSize: 13.5, fontWeight: fuerte ? 700 : 400, color: Math.abs(v) < 0.005 ? "rgba(255,255,255,0.22)" : fuerte ? "#fff" : T70 }}>{Math.abs(v) < 0.005 ? "—" : n2(v)}</span>;
  if (!gastos.length) return <p style={{ margin: "10px 0 0", fontSize: 13.5, color: T45 }}>Sin gastos en el período.</p>;
  if (celu) return (
    <div>
      {gastos.map((g) => (
        <div key={g.k} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, padding: "11px 0", borderBottom: `1px solid ${LINEA_S}` }}>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: "block", fontSize: 14, fontWeight: 600, ...corta }}>{g.l}</span>
            {hayMb && <span style={{ display: "block", fontSize: 12, color: T45, marginTop: 3 }}>{g.ac > 0.005 && <><Punto m="ac" t={6} />{n0(g.ac)}</>}{g.ac > 0.005 && g.mb > 0.005 ? <span style={{ margin: "0 8px" }} /> : null}{g.mb > 0.005 && <><Punto m="mb" t={6} />{n0(g.mb)}</>}</span>}
          </span>
          <span style={{ fontSize: 14, fontWeight: 700, whiteSpace: "nowrap" }}>{usd(g.ac + g.mb)}</span>
        </div>
      ))}
      <div style={{ display: "flex", justifyContent: "space-between", padding: "14px 0 0", fontSize: 14.5, fontWeight: 800 }}><span style={{ ...cab, alignSelf: "center" }}>Total</span><span>{usd(tot.ac + tot.mb)}</span></div>
    </div>
  );
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: COLS, gap: 14, padding: "6px 0 9px", borderBottom: `1px solid ${LINEA_S}` }}>
        <span style={cab}>Concepto</span>
        {hayMb && <span style={{ ...cab, ...der }}><Punto m="ac" t={6} />Argencargo</span>}
        {hayMb && <span style={{ ...cab, ...der }}><Punto m="mb" t={6} />MyBox</span>}
        <span style={{ ...cab, ...der }}>Total</span>
      </div>
      {gastos.map((g) => (
        <div key={g.k} style={{ display: "grid", gridTemplateColumns: COLS, gap: 14, alignItems: "center", padding: "11px 0", borderBottom: `1px solid ${LINEA_S}` }}>
          <span style={{ fontSize: 14, fontWeight: 600, ...corta }}>{g.l}</span>
          {hayMb && num(g.ac)}{hayMb && num(g.mb)}{num(g.ac + g.mb, true)}
        </div>
      ))}
      <div style={{ display: "grid", gridTemplateColumns: COLS, gap: 14, alignItems: "center", padding: "14px 0 0" }}>
        <span style={cab}>Total</span>
        {hayMb && num(tot.ac, true)}{hayMb && num(tot.mb, true)}
        <span style={{ ...der, fontSize: 15.5, fontWeight: 800 }}>{n2(tot.ac + tot.mb)}</span>
      </div>
    </div>
  );
}

function Columnas({ items, alto = 118, celu }) {
  const max = Math.max(...items.map((x) => Math.abs(x.v)), 1);
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: celu ? 4 : 10, height: alto, padding: "0 2px 8px", borderBottom: `1px solid ${LINEA_S}` }}>
      {items.map((x, i) => {
        const nulo = Math.abs(x.v) < 0.005, c = x.v >= 0 ? VERDE : ROJO;
        return (
          <div key={x.key} onClick={x.onClick} title={`${x.label}: ${usdS(x.v)}`} style={{ flex: 1, minWidth: 0, height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", gap: 6, cursor: x.onClick ? "pointer" : "default" }}>
            {x.valor && <span style={{ fontSize: 11.5, fontWeight: 700, color: colorNeto(x.v), whiteSpace: "nowrap" }}>{x.v < -0.5 ? "−" : ""}{n0(Math.abs(x.v))}</span>}
            <div className="fu-col fu-in" style={{ width: "100%", maxWidth: 46, height: `${Math.max(3, (Math.abs(x.v) / max) * (x.valor ? 62 : 80))}%`, borderRadius: "8px 8px 3px 3px", background: nulo ? "rgba(255,255,255,0.06)" : `linear-gradient(180deg,${c},${c}33)`, boxShadow: x.fuerte && !nulo ? `0 0 18px ${c}55` : "none", opacity: x.fuerte ? 1 : 0.7, animationDelay: `${i * 40}ms` }} />
            <span style={{ fontSize: 10.5, fontWeight: x.fuerte ? 800 : 600, color: x.fuerte ? "#fff" : "rgba(255,255,255,0.4)", whiteSpace: "nowrap" }}>{celu ? x.corto : x.label}</span>
          </div>
        );
      })}
    </div>
  );
}

function PorMes({ meses, detMes, celu, style }) {
  const [modo, setModo] = useState("caja");
  const [abierto, setAbierto] = useState(null);
  const [verOps, setVerOps] = useState(false);
  const filas = meses.map((m) => {
    const x = m[modo === "caja" ? "caja" : "res"];
    const lados = [x.ac, x.mb].filter(Boolean);
    const a = lados.reduce((t, l) => t + l.a, 0), b = lados.reduce((t, l) => t + l.b, 0), fij = modo === "caja" ? 0 : lados.reduce((t, l) => t + (l.fij || 0), 0);
    return { ...m, a, b, fij, neto: a - b - fij, x };
  });
  const abrir = (k) => { setAbierto((p) => (p === k ? null : k)); setVerOps(false); };
  const res = modo === "resultado";
  const COLS = celu ? "minmax(0,1fr) minmax(0,1.1fr) 14px" : res ? "minmax(0,0.8fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr) 14px" : "minmax(0,0.8fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr) 14px";
  const tot = filas.reduce((s, f) => ({ a: s.a + f.a, b: s.b + f.b, fij: s.fij + f.fij, neto: s.neto + f.neto }), { a: 0, b: 0, fij: 0, neto: 0 });
  const menos = (v) => (v > 0.005 ? `−${n2(v)}` : "—");
  const renglon = (l, v, clave) => (
    <div key={clave || l} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "5px 0", fontSize: 13 }}>
      <span style={{ color: T70, ...corta }}>{l}</span><span style={{ fontWeight: 600, color: colorNeto(v), whiteSpace: "nowrap" }}>{usdS(v)}</span>
    </div>
  );
  return (
    <Seccion label="Por mes" style={style} derecha={<Tabs op={[["caja", "Caja"], ["resultado", "Resultado"]]} v={modo} set={(k) => { setModo(k); setAbierto(null); }} />}>
      <Columnas key={modo} celu={celu} items={filas.map((f) => ({ key: f.key, label: f.label, corto: f.label.slice(0, 3), v: f.neto, fuerte: f.actual || f.key === abierto, onClick: () => abrir(f.key) }))} />
      <div style={{ display: "grid", gridTemplateColumns: COLS, gap: 12, padding: "10px 0 8px" }}>
        <span style={cab}>Mes</span>
        {!celu && <span style={{ ...cab, ...der }}>{res ? "Ingresos" : "Entró"}</span>}
        {!celu && <span style={{ ...cab, ...der }}>{res ? "Costos" : "Salió"}</span>}
        {!celu && res && <span style={{ ...cab, ...der }}>Fijos</span>}
        <span style={{ ...cab, ...der }}>{res ? "Resultado" : "Quedó"}</span><span />
      </div>
      {[...filas].reverse().map((f) => {
        const vacio = Math.abs(f.a) < 0.005 && Math.abs(f.b) < 0.005 && Math.abs(f.fij) < 0.005, on = abierto === f.key;
        const det = on && res ? detMes(f.i) : null;
        return (
          <div key={f.key} style={{ borderTop: `1px solid ${LINEA_S}`, opacity: vacio ? 0.35 : 1 }}>
            <div className={`fu-fila${vacio ? "" : " clic"}`} onClick={() => !vacio && abrir(f.key)} style={{ display: "grid", gridTemplateColumns: COLS, gap: 12, alignItems: "center", padding: "10px 0" }}>
              <span style={{ fontSize: 13.5, fontWeight: f.actual ? 800 : 500, color: f.actual ? "#fff" : T70 }}>{f.label}</span>
              {!celu && <span style={{ ...der, fontSize: 13.5, color: "rgba(255,255,255,0.85)" }}>{f.a > 0.005 ? n2(f.a) : "—"}</span>}
              {!celu && <span style={{ ...der, fontSize: 13.5, color: T70 }}>{menos(f.b)}</span>}
              {!celu && res && <span style={{ ...der, fontSize: 13.5, color: T70 }}>{menos(f.fij)}</span>}
              <span style={{ ...der, fontSize: 14, fontWeight: 800, color: colorNeto(f.neto) }}>{Math.abs(f.neto) < 0.005 ? "—" : usdS(f.neto)}</span>
              <span style={{ color: T45, fontSize: 14, transform: on ? "rotate(90deg)" : "none", transition: "transform .15s" }}>{vacio ? "" : "›"}</span>
            </div>
            {on && (
              <div className="fu-in" style={{ display: "grid", gridTemplateColumns: celu ? "minmax(0,1fr)" : "minmax(0,1fr) minmax(0,1fr)", gap: celu ? 14 : 28, padding: "4px 0 16px" }}>
                {["ac", "mb"].map((m) => {
                  const lado = f.x[m], d = det ? det[m] : null;
                  if (!lado) return null;
                  const neto = res ? (d ? d.neto : lado.a - lado.b - lado.fij) : lado.a - lado.b;
                  return (
                    <div key={m} style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "0 0 6px", marginBottom: 2, borderBottom: `1px solid ${LINEA_S}`, fontSize: 13.5, fontWeight: 700 }}>
                        <span><Punto m={m} />{MARCA[m].l}</span><span style={{ color: colorNeto(neto) }}>{usdS(neto)}</span>
                      </div>
                      {res && d ? d.lineas.map((l) => renglon(l.l, l.v)) : <>{renglon("Entró", lado.a)}{renglon("Salió", -lado.b)}</>}
                      {res && d && m === "ac" && d.ops.length > 0 && (
                        <div style={{ paddingTop: 6 }}>
                          <button className="fu-link" onClick={() => setVerOps((v) => !v)}>{verOps ? "Ocultar las operaciones" : `Ver las ${d.ops.length} operaciones cerradas`}</button>
                          {verOps && d.ops.map((o) => (
                            <div key={o.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "6px 0", borderTop: `1px solid ${LINEA_S}`, fontSize: 12.5, marginTop: 6 }}>
                              <span style={corta}><b style={{ color: ORO, fontWeight: 700 }}>{o.code}</b> <span style={{ color: T70 }}>{o.cliente}</span> <span style={{ color: T45 }}>· {o.servicio}</span></span>
                              <span style={{ fontWeight: 700, color: colorNeto(o.gan), whiteSpace: "nowrap" }}>{usdS(o.gan)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      {res && d && m === "mb" && d.nCargas > 0 && <p style={{ margin: "6px 0 0", fontSize: 12, color: T45 }}>{pl(d.nCargas, "carga", "cargas")}</p>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      <div style={{ display: "grid", gridTemplateColumns: COLS, gap: 12, alignItems: "center", padding: "13px 0 0", borderTop: `1px solid ${LINEA}` }}>
        <span style={cab}>12 meses</span>
        {!celu && <span style={{ ...der, fontSize: 13.5, fontWeight: 700 }}>{n2(tot.a)}</span>}
        {!celu && <span style={{ ...der, fontSize: 13.5, fontWeight: 700, color: T70 }}>{menos(tot.b)}</span>}
        {!celu && res && <span style={{ ...der, fontSize: 13.5, fontWeight: 700, color: T70 }}>{menos(tot.fij)}</span>}
        <span style={{ ...der, fontSize: 15.5, fontWeight: 800, color: colorNeto(tot.neto) }}>{usdS(tot.neto)}</span><span />
      </div>
    </Seccion>
  );
}

function Clientes({ lista, celu, conMarca }) {
  if (!lista.length) return <p style={{ margin: "10px 0 0", fontSize: 13.5, color: T45 }}>Sin operaciones cobradas en el período.</p>;
  return (
    <div style={{ display: "grid", gridTemplateColumns: celu ? "minmax(0,1fr)" : "minmax(0,1fr) minmax(0,1fr)", columnGap: 56 }}>
      {lista.map((c, i) => (
        <div key={`${i}|${c.marca || ""}|${c.nombre}`} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, padding: "11px 0", borderBottom: `1px solid ${LINEA_S}` }}>
          {celu ? (
            <span style={{ minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 14, fontWeight: 600, ...corta }}><span style={{ display: "inline-block", width: 22, color: "rgba(255,255,255,0.3)", fontWeight: 700 }}>{i + 1}</span>{conMarca && <Punto m={c.marca} />}{c.nombre}</span>
              <span style={{ display: "block", fontSize: 12, color: T45, marginTop: 2, paddingLeft: 22 + (conMarca ? 15 : 0) }}>{pl(c.ops, "operación", "operaciones")}</span>
            </span>
          ) : (
            <span style={{ fontSize: 14, fontWeight: 600, ...corta }}><span style={{ display: "inline-block", width: 22, color: "rgba(255,255,255,0.3)", fontWeight: 700 }}>{i + 1}</span>{conMarca && <Punto m={c.marca} />}{c.nombre} <span style={{ fontSize: 12, fontWeight: 400, color: T45 }}>· {pl(c.ops, "operación", "operaciones")}</span></span>
          )}
          <span style={{ fontSize: 14, fontWeight: 800, color: colorNeto(c.gan), whiteSpace: "nowrap" }}>{usdS(c.gan)}</span>
        </div>
      ))}
    </div>
  );
}

// ───────────────────────── Detalle de un servicio ─────────────────────────
function Detalle({ d, celu }) {
  const [orden, setOrden] = useState(d.filasSon === "cargas" ? "fecha" : "mas");
  const [todas, setTodas] = useState(false);
  const t = d.tot, gan = t.cobrado - t.costo, mg = margenDe(gan, t.cobrado);
  const esKg = d.unidad === "kg", base = esKg ? t.kg : d.unidad === "m3" ? t.cbm : 0, uni = esKg ? "kilo" : "m³";
  if (!t.n) return <p style={{ margin: 0, fontSize: 14, color: T45 }}>No hay {d.filasSon === "cargas" ? "cargas" : "operaciones cobradas"} de este servicio en el período.</p>;
  const dato = (l, v) => (
    <div style={{ minWidth: 0, padding: celu ? "10px 0" : "0 26px 0 0" }}>
      <p className="fu-lbl" style={{ fontSize: 10.5 }}>{l}</p>
      <p style={{ margin: "6px 0 0", fontSize: 19, fontWeight: 700, letterSpacing: "-0.01em", whiteSpace: "nowrap" }}>{v}</p>
    </div>
  );
  const tabla = d.conceptos || d.origenes || [];
  const COLS_T = celu ? "minmax(0,1.2fr) minmax(0,1fr)" : "minmax(0,1.5fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr) 52px";
  const filas = orden === "fecha" ? d.filas : [...d.filas].sort((a, b) => (orden === "mas" ? b.gan - a.gan : a.gan - b.gan));
  const visibles = todas ? filas : filas.slice(0, 10);
  const medida = (f) => (esKg ? (f.kg > 0.05 ? n1(f.kg) : "—") : f.cbm > 0.005 ? n2(f.cbm) : "—");
  const COLS_F = celu ? "minmax(0,1fr) auto" : "88px minmax(0,1.6fr) minmax(0,0.7fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr) 52px";
  const ordenes = d.filasSon === "cargas" ? [["fecha", "Las más nuevas"], ["mas", "Las que más dejaron"], ["menos", "Las que menos"]] : [["mas", "Las que más dejaron"], ["menos", "Las que menos"]];
  return (
    <div>
      <div className="fu-in" style={{ display: "grid", gridTemplateColumns: celu ? "minmax(0,1fr) minmax(0,1fr)" : "minmax(0,1fr) minmax(0,1fr) minmax(0,1.15fr)", gap: celu ? "22px 16px" : 40, alignItems: "start" }}>
        {celu && <div style={{ gridColumn: "1 / -1" }}><p className="fu-lbl">Dejó</p><p className="fu-num" style={{ fontSize: 44, color: colorNeto(gan) }}><Cuenta v={gan} /></p><p style={{ margin: "8px 0 0", fontSize: 12.5, color: T45 }}>{mg == null ? "sin cobro" : `${n1(mg)}% de margen`}</p></div>}
        <div><p className="fu-lbl">{d.ingreso}</p><p className="fu-num" style={{ fontSize: celu ? 26 : 52 }}><Cuenta v={t.cobrado} /></p>{t.comision > 0.01 && <p style={{ margin: "8px 0 0", fontSize: 12.5, color: T45 }}>ya sin {usd(t.comision)} de comisión</p>}{t.yaCobrado != null && <p style={{ margin: "8px 0 0", fontSize: 12.5, color: T45 }}>{t.cobrado - t.yaCobrado > 0.5 ? `ya cobrado ${usd(t.yaCobrado)} · falta ${usd(t.cobrado - t.yaCobrado)}` : "todo cobrado"}</p>}</div>
        <div><p className="fu-lbl">Costó</p><p className="fu-num" style={{ fontSize: celu ? 26 : 52, color: ROJO }}><Cuenta v={t.costo} /></p></div>
        {!celu && <div><p className="fu-lbl">Dejó</p><p className="fu-num" style={{ fontSize: 52, color: colorNeto(gan) }}><Cuenta v={gan} /></p><p style={{ margin: "8px 0 0", fontSize: 12.5, color: T45 }}>{mg == null ? "sin cobro" : `${n1(mg)}% de margen`}</p></div>}
      </div>
      <div className="fu-in" style={{ display: "grid", gridTemplateColumns: celu ? "minmax(0,1fr) minmax(0,1fr)" : "auto auto auto auto 1fr", gap: celu ? "0 16px" : 0, marginTop: celu ? 18 : 30, paddingTop: celu ? 8 : 20, borderTop: `1px solid ${LINEA}` }}>
        {dato(t.cuenta === "bultos" ? "Bultos" : "Operaciones", n0(t.n))}
        {base > 0.005 && dato(esKg ? "Kilos" : "Volumen", esKg ? `${n1(base)} kg` : `${n2(base)} m³`)}
        {base > 0.005 && dato(`${d.ingreso} por ${uni}`, usd(t.cobrado / base))}
        {base > 0.005 ? dato(`Ganancia por ${uni}`, <span style={{ color: colorNeto(gan) }}>{usdS(gan / base)}</span>) : dato(t.cuenta === "bultos" ? "Ganancia por bulto" : "Ganancia por operación", <span style={{ color: colorNeto(gan) }}>{usdS(gan / t.n)}</span>)}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: celu || !tabla.length ? "minmax(0,1fr)" : "minmax(0,1.35fr) minmax(0,1fr)", gap: celu ? 0 : 56, alignItems: "start", marginTop: 34 }}>
        {tabla.length > 0 && (
          <Seccion label={d.conceptos ? "Por concepto" : "Por origen"} style={{ marginTop: 0 }}>
            <div style={{ display: "grid", gridTemplateColumns: COLS_T, gap: 14, padding: "6px 0 9px", borderBottom: `1px solid ${LINEA_S}` }}>
              <span style={cab}>{d.conceptos ? "Concepto" : "Origen"}</span>
              {!celu && <span style={{ ...cab, ...der }}>{d.ingreso}</span>}{!celu && <span style={{ ...cab, ...der }}>Costo</span>}
              <span style={{ ...cab, ...der }}>Ganancia</span>{!celu && <span style={{ ...cab, ...der }}>Margen</span>}
            </div>
            {tabla.map((c) => {
              const g = c.cobrado - c.costo, m = margenDe(g, c.cobrado);
              return (
                <div key={c.k} style={{ display: "grid", gridTemplateColumns: COLS_T, gap: 14, alignItems: "center", padding: "12px 0", borderBottom: `1px solid ${LINEA_S}` }}>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: 14, fontWeight: 600, ...corta }}>{c.l}</span>
                    {(c.n != null || celu) && <span style={{ display: "block", fontSize: 12, color: T45, marginTop: 3, ...corta }}>{c.n != null ? `${pl(c.n, "bulto", "bultos")} · ${esKg ? `${n1(c.kg)} kg` : `${n2(c.cbm)} m³`}` : `${d.ingreso.toLowerCase()} ${n0(c.cobrado)} · costo ${n0(c.costo)}`}</span>}
                  </span>
                  {!celu && <span style={{ ...der, fontSize: 13.5, color: "rgba(255,255,255,0.88)" }}>{n2(c.cobrado)}</span>}
                  {!celu && <span style={{ ...der, fontSize: 13.5, color: T70 }}>{n2(c.costo)}</span>}
                  <span style={{ ...der, fontSize: 14, fontWeight: 800, color: colorNeto(g) }}>{usdS(g)}</span>
                  {!celu && <span style={{ ...der, fontSize: 13, color: T70 }}>{c.cobrado > 0.005 ? pct(m) : "—"}</span>}
                </div>
              );
            })}
          </Seccion>
        )}
        <Seccion label="Lo que dejó cada mes" style={{ marginTop: celu && tabla.length ? 34 : 0 }}>
          <Columnas alto={150} items={d.meses.map((m) => ({ key: m.label, label: m.label, corto: m.label, v: m.v, fuerte: m.actual, valor: true }))} />
        </Seccion>
      </div>

      <Seccion label={d.filasSon === "cargas" ? `Cargas · ${n0(d.filas.length)}` : `Operaciones · ${n0(d.filas.length)}`} derecha={<div className="fu-scroll" style={{ maxWidth: "100%" }}><Tabs op={ordenes} v={orden} set={setOrden} /></div>}>
        {!celu && (
          <div style={{ display: "grid", gridTemplateColumns: COLS_F, gap: 14, padding: "6px 0 9px", borderBottom: `1px solid ${LINEA_S}` }}>
            <span style={cab}>{d.filasSon === "cargas" ? "Fecha" : "Operación"}</span><span style={cab}>{d.filasSon === "cargas" ? "Carga" : "Cliente"}</span>
            <span style={{ ...cab, ...der }}>{esKg ? "Kilos" : d.unidad === "m3" ? "m³" : ""}</span><span style={{ ...cab, ...der }}>{d.ingreso}</span><span style={{ ...cab, ...der }}>Costo</span><span style={{ ...cab, ...der }}>Ganancia</span><span style={{ ...cab, ...der }}>Margen</span>
          </div>
        )}
        {visibles.map((f) => {
          const m = margenDe(f.gan, f.cobrado);
          return celu ? (
            <div key={f.id} style={{ display: "grid", gridTemplateColumns: COLS_F, gap: 12, alignItems: "center", padding: "11px 0", borderBottom: `1px solid ${LINEA_S}` }}>
              <span style={{ minWidth: 0 }}>
                <span style={{ display: "block", fontSize: 13.5, ...corta }}><b style={{ color: d.marca === "mb" ? LIMA : ORO, fontWeight: 700 }}>{f.code}</b> <span style={{ color: T70 }}>{f.cliente}</span></span>
                <span style={{ display: "block", fontSize: 12, color: T45, marginTop: 3, ...corta }}>{d.unidad ? `${medida(f)} ${esKg ? "kg" : "m³"} · ` : ""}{d.ingreso.toLowerCase()} {n0(f.cobrado)} · costo {n0(f.costo)}</span>
              </span>
              <span style={{ ...der, fontSize: 13.5, fontWeight: 800, color: colorNeto(f.gan) }}>{usdS(f.gan)}</span>
            </div>
          ) : (
            <div key={f.id} style={{ display: "grid", gridTemplateColumns: COLS_F, gap: 14, alignItems: "center", padding: "11px 0", borderBottom: `1px solid ${LINEA_S}` }}>
              <span style={{ fontSize: 13.5, fontWeight: 700, color: d.marca === "mb" ? LIMA : ORO, ...corta }}>{f.code}</span>
              <span style={{ fontSize: 13.5, color: "rgba(255,255,255,0.88)", ...corta }}>{f.cliente}{d.filasSon === "cargas" ? <span style={{ color: T45 }}> · {pl(f.n, "bulto", "bultos")}</span> : null}</span>
              <span style={{ ...der, fontSize: 13.5, color: T70 }}>{d.unidad ? medida(f) : ""}</span>
              <span style={{ ...der, fontSize: 13.5, color: "rgba(255,255,255,0.88)" }}>{n2(f.cobrado)}</span>
              <span style={{ ...der, fontSize: 13.5, color: T70 }}>{n2(f.costo)}</span>
              <span style={{ ...der, fontSize: 14, fontWeight: 800, color: colorNeto(f.gan) }}>{usdS(f.gan)}</span>
              <span style={{ ...der, fontSize: 13, color: T70 }}>{f.cobrado > 0.005 ? pct(m) : "—"}</span>
            </div>
          );
        })}
        {filas.length > 10 && <div style={{ paddingTop: 12 }}><button className="fu-link" onClick={() => setTodas((x) => !x)}>{todas ? "Ver menos" : `Ver las ${filas.length}`}</button></div>}
      </Seccion>

      {d.clientes.length > 0 && <Seccion label="Mejores clientes"><Clientes lista={d.clientes} celu={celu} /></Seccion>}
    </div>
  );
}

// ───────────────────────── Pantalla ─────────────────────────
export default function FinanzasPanel({ celu, vista, setVista, serviciosAC, periodo, mbEstado, hero, cash, cobrar, servicios, conceptos, fijos, meses, detMes, mejores, detalle, transito, onViejo }) {
  const [verDeben, setVerDeben] = useState(false);
  // marca = el logo tocado: la pantalla general con los números de esa marca sola.
  const marca = vista === "ac" || vista === "mb" ? vista : null;
  const general = vista === "todo" || !!marca;
  const esMb = vista === "mb" || vista.startsWith("mb:");
  const H = marca ? hero[marca] : null;
  const ing = marca ? (H ? H.ing : 0) : hero.ac.ing + (hero.mb ? hero.mb.ing : 0);
  const cost = marca ? (H ? H.cost : 0) : hero.ac.cost + (hero.mb ? hero.mb.cost : 0);
  const quedo = ing - cost;
  const margen = ing > 0.005 ? (quedo / ing) * 100 : null;
  const sola = (o) => ({ ac: marca === "ac" ? o.ac : null, mb: marca === "mb" ? o.mb : null });
  const cero = (o) => ({ ac: marca === "ac" ? o.ac : 0, mb: marca === "mb" ? o.mb : 0 });
  let cashV = cash, cobrarV = cobrar, serviciosV = servicios, conceptosV = conceptos, fijosV = fijos, mesesV = meses, mejoresV = mejores;
  if (marca) {
    const neto = meses.map((m) => { const l = m.caja[marca]; return l ? (l.real != null ? l.real : l.a - l.b) : 0; });
    const serie = []; let c = cash[marca] || 0;
    for (let i = neto.length - 1; i >= 0; i--) { serie[i] = c; c -= neto[i]; }
    cashV = { total: cash[marca] || 0, mes: neto[neto.length - 1] || 0, serie, sola: true };
    cobrarV = { total: cobrar[marca] || 0, quienes: cobrar.quienes.filter((q) => q.marca === marca), tramos: cobrar.tramosPor[marca], porPagar: marca === "ac" ? cobrar.porPagar : [] };
    serviciosV = servicios.filter((s) => s.marca === marca);
    conceptosV = conceptos.map((x) => ({ ...x, ent: cero(x.ent), sal: cero(x.sal) })).filter((x) => Math.abs(x.ent[marca]) + Math.abs(x.sal[marca]) > 0.005);
    fijosV = fijos.map((g) => ({ ...g, ...cero(g) })).filter((g) => Math.abs(g[marca]) > 0.005);
    mesesV = meses.map((m) => ({ ...m, caja: sola(m.caja), res: sola(m.res) }));
    mejoresV = mejores.filter((x) => x.marca === marca);
  }
  const hayMb = !marca && !!hero.mb;
  const COLS3 = "minmax(0,1fr) minmax(0,1.25fr) minmax(0,1fr)";
  const pieQuedo = margen == null ? null : `${n1(margen)}% de margen`;
  return (
    <div className="fu">
      <style>{CSS}</style>
      <Barra celu={celu} vista={vista} setVista={setVista} serviciosAC={serviciosAC} periodo={periodo} />
      {mbEstado === "error" && <p style={{ margin: "-14px 0 24px", fontSize: 13, color: AMBAR }}>No se pudo leer MyBox: {vista === "todo" ? "estos números son solo de Argencargo." : "probá recargar la página."}</p>}

      {general && (!marca || H) ? (
        <>
          <div className="fu-in" style={{ display: "grid", gridTemplateColumns: celu ? "minmax(0,1fr) minmax(0,1fr)" : COLS3, gap: celu ? "26px 16px" : 16, alignItems: "stretch" }}>
            {celu && <div style={{ gridColumn: "1 / -1" }}><Heroe celu grande sola={!!marca} label="Quedó" v={quedo} color={colorNeto(quedo)} ac={hero.ac.ing - hero.ac.cost} mb={hero.mb ? hero.mb.ing - hero.mb.cost : null} mbEstado={mbEstado} pie={pieQuedo} /></div>}
            <Heroe celu={celu} sola={!!marca} label="Entró" v={ing} color="#fff" ac={hero.ac.ing} mb={hero.mb ? hero.mb.ing : null} mbEstado={mbEstado} />
            <Heroe celu={celu} sola={!!marca} borde label="Salió" v={cost} color={ROJO} ac={hero.ac.cost} mb={hero.mb ? hero.mb.cost : null} mbEstado={mbEstado} />
            {!celu && <Heroe sola={!!marca} borde label="Quedó" v={quedo} color={colorNeto(quedo)} ac={hero.ac.ing - hero.ac.cost} mb={hero.mb ? hero.mb.ing - hero.mb.cost : null} mbEstado={mbEstado} pie={pieQuedo} />}
          </div>

          <div className="fu-in" style={{ display: "grid", gridTemplateColumns: celu ? "minmax(0,1fr)" : COLS3, gap: 16, alignItems: "stretch", marginTop: celu ? 30 : 30, animationDelay: "80ms" }}>
            <CajaCash cash={cashV} mbEstado={mbEstado} />
            <CajaCobrar cobrar={cobrarV} abierto={verDeben} setAbierto={setVerDeben} style={marca === "mb" && !celu ? { gridColumn: "2 / -1" } : null} />
            {marca !== "mb" && transito}
          </div>
          {verDeben && cobrarV.quienes.length > 0 && <Deben quienes={cobrarV.quienes} celu={celu} conMarca={!marca} />}

          <PorMes key={marca || "todo"} meses={mesesV} detMes={detMes} celu={celu} style={{ animationDelay: "140ms" }} />

          <Seccion label="Qué servicio deja más" style={{ animationDelay: "200ms" }}><Servicios servicios={serviciosV} celu={celu} setVista={setVista} /></Seccion>

          <div style={{ display: "grid", gridTemplateColumns: celu ? "minmax(0,1fr)" : "minmax(0,1.45fr) minmax(0,1fr)", gap: celu ? 0 : 56, alignItems: "start" }}>
            <Seccion label="Por concepto" style={{ animationDelay: "240ms" }}><Conceptos conceptos={conceptosV} celu={celu} hayMb={hayMb} /></Seccion>
            <Seccion label="Gastos del negocio" style={{ animationDelay: "280ms" }}><Gastos gastos={fijosV} celu={celu} hayMb={hayMb} /></Seccion>
          </div>

          <Seccion label="Mejores clientes"><Clientes lista={mejoresV.slice(0, 8)} celu={celu} conMarca={!marca} /></Seccion>
        </>
      ) : detalle ? (
        <Detalle key={vista} d={detalle} celu={celu} />
      ) : (
        <p style={{ margin: 0, fontSize: 14, color: T45 }}>{esMb && mbEstado === "cargando" ? "Cargando MyBox…" : "Sin datos para mostrar."}</p>
      )}

      <div style={{ marginTop: 44, textAlign: "right" }}><button className="fu-link" style={{ color: T45, fontWeight: 500 }} onClick={onViejo}>Ver el panel anterior</button></div>
    </div>
  );
}
