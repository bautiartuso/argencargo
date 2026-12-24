"use client";
// Libro diario (24/12/2026, rehecho): los gastos del negocio de las dos marcas se cargan acá (MyBox ya
// no tiene libro propio; lo único que se separa por marca es la publicidad). Acá solo se DIBUJA: los
// movimientos llegan armados desde FinancePanel (app/admin/page.js), que también guarda y borra.
// Forma: sin título, período arriba, números grandes sin caja, líneas finas y listas planas por día.
// Las solapas Dolarización y Deuda tarjeta siguen en FinancePanel y entran como children.
import { useMemo, useState } from "react";
import DatePicker from "../../components/DatePicker";

const ORO = "#E8D098", VERDE = "#5fd68b", ROJO = "#ff8a80", AMBAR = "#f5c26b";
const T45 = "rgba(255,255,255,0.45)", T70 = "rgba(255,255,255,0.72)";
const LINEA = "rgba(255,255,255,0.1)", LINEA_S = "rgba(255,255,255,0.06)";

const n2 = (v) => Number(v || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n0 = (v) => Math.round(Number(v || 0)).toLocaleString("es-AR");
const usd = (v) => `USD ${n2(v)}`;

const PERIODOS = [["dia", "Día"], ["semana", "Semana"], ["mes", "Mes"], ["ano", "Año"], ["total", "Total"]];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const METODOS = [["transferencia", "Transferencia"], ["efectivo", "Efectivo"], ["tarjeta_debito", "Débito"], ["tarjeta_credito", "Crédito"]];
const METODO_LBL = { transferencia: "Transferencia", efectivo: "Efectivo", tarjeta_debito: "Débito", tarjeta_credito: "Tarjeta de crédito" };
const ORIGENES = [["", "Todo"], ["op", "Operaciones"], ["pmt", "Gestión de pagos"], ["gi", "Gestión integral"], ["agente", "Agente"], ["manual", "Negocio"]];
const ORIGEN_DE = { op: "op", client_pmt: "op", supplier_pmt: "gi", pmt: "pmt", agente: "agente", manual: "manual" };
const ORIGEN_LBL = { op: "Operación", gi: "Gestión integral", pmt: "Gestión de pagos", agente: "Agente", manual: "Negocio" };
const TOPE = 400;

const isoDe = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const corto = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function rangoDe(periodo, offset) {
  const hoy = new Date();
  if (periodo === "total") return { desde: null, hasta: null, label: "Todo" };
  if (periodo === "dia") {
    const d = new Date(hoy); d.setDate(d.getDate() + offset);
    const iso = isoDe(d);
    return { desde: iso, hasta: iso, label: `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}` };
  }
  if (periodo === "semana") {
    const lun = new Date(hoy); lun.setDate(lun.getDate() - ((lun.getDay() + 6) % 7) + offset * 7);
    const dom = new Date(lun); dom.setDate(dom.getDate() + 6);
    return { desde: isoDe(lun), hasta: isoDe(dom), label: `${corto(isoDe(lun))} al ${corto(isoDe(dom))}` };
  }
  if (periodo === "mes") {
    const ini = new Date(hoy.getFullYear(), hoy.getMonth() + offset, 1);
    const fin = new Date(ini.getFullYear(), ini.getMonth() + 1, 0);
    return { desde: isoDe(ini), hasta: isoDe(fin), label: `${cap(MESES[ini.getMonth()])} ${ini.getFullYear()}` };
  }
  const y = hoy.getFullYear() + offset;
  return { desde: `${y}-01-01`, hasta: `${y}-12-31`, label: String(y) };
}

function tituloDia(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "Sin fecha";
  const [y, m, d] = iso.split("-").map(Number);
  const f = new Date(y, m - 1, d);
  return `${DIAS[f.getDay()]} ${d} de ${MESES[m - 1]}${y !== new Date().getFullYear() ? ` de ${y}` : ""}`;
}

// Junta filas consecutivas del mismo día (la lista ya viene ordenada de lo más nuevo a lo más viejo).
function porDia(filas, fechaDe) {
  const dias = [];
  for (const f of filas) {
    const d = fechaDe(f);
    const ult = dias[dias.length - 1];
    if (ult && ult.dia === d) ult.filas.push(f);
    else dias.push({ dia: d, filas: [f] });
  }
  return dias;
}

const CSS = `
@keyframes ld-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes ld-sube{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:none}}
.ld{color:#fff;font-variant-numeric:tabular-nums;padding-bottom:36px}
.ld-in{animation:ld-in .45s cubic-bezier(.2,.8,.2,1) backwards}
.ld-lbl{margin:0;font-size:11px;font-weight:700;letter-spacing:.13em;text-transform:uppercase;color:rgba(255,255,255,.45)}
.ld-num{margin:8px 0 0;font-size:30px;font-weight:800;letter-spacing:-.03em;line-height:1.05;white-space:nowrap}
.ld-usd{font-size:.4em;font-weight:700;letter-spacing:.06em;color:rgba(255,255,255,.45);margin-right:.4em;vertical-align:.55em}
.ld-tab{background:none;border:none;padding:7px 0;margin:0;font:inherit;font-size:13.5px;font-weight:600;color:rgba(255,255,255,.5);cursor:pointer;white-space:nowrap;transition:color .15s}
.ld-tab:hover{color:#fff}
.ld-tab.on{color:#fff;box-shadow:inset 0 -2px 0 #E8D098}
.ld-tab.b{padding:6px 0 13px;font-size:14px}
.ld-flecha{background:none;border:none;width:30px;height:30px;font:inherit;font-size:18px;font-weight:700;color:#fff;cursor:pointer;border-radius:8px}
.ld-flecha:hover:not(:disabled){background:rgba(255,255,255,.06)}
.ld-flecha:disabled{color:rgba(255,255,255,.18);cursor:default}
.ld-link{background:none;border:none;padding:0;font:inherit;font-size:12.5px;font-weight:600;color:rgba(255,255,255,.55);cursor:pointer;white-space:nowrap;transition:color .15s}
.ld-link:hover{color:#E8D098}
.ld-nuevo{height:38px;padding:0 18px;border-radius:99px;border:none;background:#E8D098;color:#0A1628;font:inherit;font-size:13px;font-weight:800;cursor:pointer;white-space:nowrap;transition:transform .15s,box-shadow .15s}
.ld-nuevo:hover{transform:translateY(-1px);box-shadow:0 8px 22px rgba(232,208,152,.25)}
.ld-fila{transition:background .15s}
.ld-fila.clic{cursor:pointer}
.ld-fila.clic:hover{background:rgba(255,255,255,.04)}
.ld-busca{width:100%;box-sizing:border-box;background:none;border:none;border-bottom:1px solid rgba(255,255,255,.12);padding:9px 0;font:inherit;font-size:13.5px;color:#fff;outline:none;transition:border-color .15s}
.ld-busca:focus{border-bottom-color:#E8D098}
.ld-busca::placeholder{color:rgba(255,255,255,.35)}
.ld-chip{display:inline-flex;align-items:center;gap:7px;height:34px;padding:0 13px;border-radius:99px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.03);color:rgba(255,255,255,.8);font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;white-space:nowrap;transition:border-color .15s,background .15s,color .15s}
.ld-chip:hover{border-color:rgba(255,255,255,.3);color:#fff}
.ld-chip.on{border-color:#E8D098;background:rgba(232,208,152,.14);color:#fff}
.ld-barra{height:100%;border-radius:99px;transition:width .6s cubic-bezier(.2,.8,.2,1)}
.ld-scroll{overflow-x:auto;scrollbar-width:none}
.ld-scroll::-webkit-scrollbar{display:none}
.ld-velo{position:fixed;inset:0;z-index:1000;background:rgba(4,9,20,.72);backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:20px}
.ld-hoja{width:100%;max-width:700px;max-height:92%;overflow-y:auto;box-sizing:border-box;background:linear-gradient(180deg,#152340,#0F1A2D);border:1px solid rgba(255,255,255,.12);border-radius:20px;padding:24px 26px;box-shadow:0 30px 80px rgba(0,0,0,.6);animation:ld-in .28s cubic-bezier(.2,.8,.2,1)}
.ld-velo.celu{align-items:flex-end;padding:0}
.ld-velo.celu .ld-hoja{max-width:none;max-height:94%;border-radius:22px 22px 0 0;border-bottom:none;padding:20px 18px 26px;animation:ld-sube .3s cubic-bezier(.2,.8,.2,1)}
.ld-moneda{display:flex;padding:3px;border-radius:11px;background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.08)}
.ld-moneda button{flex:1;height:33px;padding:0 16px;border:none;border-radius:8px;background:none;color:rgba(255,255,255,.5);font:inherit;font-size:12.5px;font-weight:700;cursor:pointer}
.ld-moneda button.on{background:rgba(232,208,152,.2);color:#E8D098}
.ld-borrar{background:none;border:none;padding:0;font:inherit;font-size:13px;font-weight:600;color:#ff8a80;cursor:pointer}
@media (prefers-reduced-motion:reduce){.ld-in,.ld-hoja{animation:none!important}.ld-barra{transition:none}}
`;

const Punto = ({ c, t = 8 }) => <span style={{ display: "inline-block", width: t, height: t, borderRadius: 99, background: c, flexShrink: 0 }} />;
const subLbl = { display: "block", fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,0.55)", marginBottom: 5, textTransform: "uppercase", letterSpacing: "0.06em" };

export default function LibroDiarioPanel({
  celu, cargando, ledger, gastos, cats, catLbl, catColor,
  tab, setTab, nDeuda, onCierre,
  form, setForm, editando, abierto, onNuevo, onEditar, onGuardar, onCancelar, onBorrar,
  token, Inp, Btn, CreditCardPicker, children,
}) {
  const [periodo, setPeriodo] = useState("mes");
  const [offset, setOffset] = useState(0);
  const [cat, setCat] = useState("");
  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState("");
  const [origen, setOrigen] = useState("");
  const [verTodo, setVerTodo] = useState(false);

  const rango = rangoDe(periodo, offset);
  const en = (f) => {
    if (!rango.desde) return true;
    const d = f ? String(f).slice(0, 10) : "";
    return /^\d{4}/.test(d) && d >= rango.desde && d <= rango.hasta;
  };
  const cambiarPeriodo = (p) => { setPeriodo(p); setOffset(0); setVerTodo(false); };
  const mover = (d) => { setOffset((o) => Math.min(0, o + d)); setVerTodo(false); };

  // Los cuatro números de arriba salen del libro (base caja: cada peso el día que entró o salió).
  const { movs, entro, salioOp, negocio } = useMemo(() => {
    const m = (ledger || []).filter((l) => en(l.date));
    let a = 0, b = 0, c = 0;
    for (const l of m) {
      if (l.type === "ingreso") a += l.amount; else if (l.origen === "manual") c += l.amount; else b += l.amount;
    }
    return { movs: m, entro: a, salioOp: b, negocio: c };
  }, [ledger, rango.desde, rango.hasta]);
  const quedo = entro - salioOp - negocio;

  // Gastos del negocio del período, por la fecha del gasto (los de tarjeta figuran aunque falte debitar).
  const { gastosP, porCat, totalCat } = useMemo(() => {
    const g = (gastos || []).filter((e) => e.type !== "ingreso" && en(e.date));
    const m = {};
    let t = 0;
    for (const e of g) { const k = e.category || "otros"; const v = Number(e.amount || 0); m[k] = (m[k] || 0) + v; t += v; }
    const lista = Object.entries(m).map(([k, v]) => ({ k, v })).sort((x, y) => y.v - x.v);
    return { gastosP: g, porCat: lista, totalCat: t };
  }, [gastos, rango.desde, rango.hasta]);
  const q = busca.trim().toLowerCase();
  const gastosVista = gastosP.filter((e) => {
    if (cat && (e.category || "otros") !== cat) return false;
    if (q && !`${e.detail || ""} ${e.description || ""} ${catLbl[e.category || "otros"] || ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const maxCat = porCat.length ? Math.max(...porCat.map((x) => x.v), 0.01) : 1;

  const movsVista = movs.filter((l) => {
    if (tipo && l.type !== tipo) return false;
    if (origen && (ORIGEN_DE[l.origen] || "manual") !== origen) return false;
    if (q && !`${l.desc || ""} ${l.detail || ""} ${l.cat ? catLbl[l.cat] || "" : ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const subIng = movsVista.reduce((s, l) => s + (l.type === "ingreso" ? l.amount : 0), 0);
  const subGas = movsVista.reduce((s, l) => s + (l.type === "gasto" ? l.amount : 0), 0);
  const filtrando = !!(tipo || origen || q);

  const numero = (l, v, color, i) => (
    <div key={l} className="ld-in" style={{ animationDelay: `${i * 60}ms`, minWidth: 0 }}>
      <p className="ld-lbl">{l}</p>
      <p className="ld-num" style={{ color, fontSize: celu ? 21 : 30 }}><span className="ld-usd">USD</span>{v < -0.5 ? "−" : ""}{n0(Math.abs(v))}</p>
    </div>
  );

  const set = (patch) => setForm((p) => ({ ...p, ...patch }));
  const grupos = [];
  (cats || []).forEach((c) => { const g = grupos.find((x) => x.g === c.g); if (g) g.cats.push(c); else grupos.push({ g: c.g, cats: [c] }); });
  const esTC = form.payment_method === "tarjeta_credito";
  const esARS = form.currency === "ARS";
  const equivale = esARS && !esTC && Number(form.amount_ars) > 0 && Number(form.exchange_rate) > 0 ? Number(form.amount_ars) / Number(form.exchange_rate) : null;

  const montoGasto = (e) => {
    const sinDolarizar = e.currency === "ARS" && !(Number(e.amount || 0) > 0) && Number(e.amount_ars || 0) > 0;
    return sinDolarizar ? `$ ${n2(e.amount_ars)}` : `−${usd(e.amount)}`;
  };
  const pendiente = (e) => e.payment_method === "tarjeta_credito" && !e.is_paid;

  return (
    <div className="ld">
      <style>{CSS}</style>

      {/* Período + acciones */}
      <div style={{ display: "flex", alignItems: "center", gap: celu ? 12 : 22, flexWrap: "wrap", marginBottom: celu ? 20 : 26 }}>
        <div className="ld-scroll" style={{ display: "flex", gap: 18, flex: celu ? "1 1 100%" : "0 0 auto" }}>
          {PERIODOS.map(([k, l]) => <button key={k} className={`ld-tab${periodo === k ? " on" : ""}`} onClick={() => cambiarPeriodo(k)}>{l}</button>)}
        </div>
        {periodo !== "total" && (
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <button className="ld-flecha" onClick={() => mover(-1)}>‹</button>
            <span style={{ fontSize: 14, fontWeight: 700, minWidth: celu ? 0 : 150, textAlign: "center", whiteSpace: "nowrap" }}>{rango.label}</span>
            <button className="ld-flecha" disabled={offset >= 0} onClick={() => mover(1)}>›</button>
          </div>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 18, marginLeft: "auto" }}>
          {!celu && <button className="ld-link" onClick={() => onCierre(-1)}>Cierre del mes anterior</button>}
          {!celu && <button className="ld-link" onClick={() => onCierre(0)}>Cierre del mes</button>}
          <button className="ld-nuevo" onClick={onNuevo}>+ Nuevo gasto</button>
        </div>
      </div>

      {/* Los cuatro números */}
      <div style={{ display: "grid", gridTemplateColumns: celu ? "1fr 1fr" : "repeat(4,minmax(0,1fr))", gap: celu ? "20px 14px" : 28, paddingBottom: celu ? 22 : 30 }}>
        {numero("Entró", entro, "#fff", 0)}
        {numero("Costo de operaciones", salioOp, ROJO, 1)}
        {numero("Gastos del negocio", negocio, AMBAR, 2)}
        {numero("Quedó", quedo, quedo >= 0 ? VERDE : ROJO, 3)}
      </div>

      {/* Solapas */}
      <div className="ld-scroll" style={{ display: "flex", gap: 26, borderBottom: `1px solid ${LINEA}`, marginBottom: 22 }}>
        {[["fixed", "Gastos del negocio"], ["ledger", "Movimientos"], ["dollar", "Dolarización"], ["tcdebt", nDeuda > 0 ? `Deuda tarjeta · ${nDeuda}` : "Deuda tarjeta"]].map(([k, l]) => (
          <button key={k} className={`ld-tab b${tab === k ? " on" : ""}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {(tab === "fixed" || tab === "ledger") && cargando && <p style={{ color: T45, fontSize: 13 }}>Cargando…</p>}

      {/* ── Gastos del negocio ── */}
      {tab === "fixed" && !cargando && (
        <div style={{ display: "grid", gridTemplateColumns: celu ? "1fr" : "minmax(0,300px) minmax(0,1fr)", gap: celu ? 26 : 48, alignItems: "start" }}>
          <div>
            <p className="ld-lbl" style={{ marginBottom: 12 }}>Por categoría</p>
            {porCat.length === 0 && <p style={{ color: T45, fontSize: 13, margin: 0 }}>Sin gastos en este período.</p>}
            {porCat.map(({ k, v }) => {
              const on = cat === k;
              return (
                <div key={k} className="ld-fila clic" onClick={() => setCat(on ? "" : k)} style={{ padding: "9px 8px", margin: "0 -8px", borderRadius: 10, background: on ? "rgba(232,208,152,0.1)" : undefined, opacity: cat && !on ? 0.5 : 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 13.5 }}>
                    <Punto c={catColor[k] || "#94a3b8"} />
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 600 }}>{catLbl[k] || k}</span>
                    <span style={{ fontWeight: 700 }}>{n0(v)}</span>
                    <span style={{ width: 36, textAlign: "right", fontSize: 12, color: T45 }}>{totalCat > 0.005 ? `${n0((v / totalCat) * 100)}%` : ""}</span>
                  </div>
                  <div style={{ height: 3, borderRadius: 99, background: LINEA_S, marginTop: 7 }}>
                    <div className="ld-barra" style={{ width: `${Math.max(2, (v / maxCat) * 100)}%`, background: catColor[k] || "#94a3b8" }} />
                  </div>
                </div>
              );
            })}
            {porCat.length > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "12px 0 0", marginTop: 8, borderTop: `1px solid ${LINEA}` }}>
                <span style={{ color: T45, fontWeight: 600 }}>Total</span><span style={{ fontWeight: 800 }}>{usd(totalCat)}</span>
              </div>
            )}
          </div>
          <div style={{ minWidth: 0 }}>
            <input className="ld-busca" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar" />
            {gastosVista.length === 0 && <p style={{ color: T45, fontSize: 13, margin: "22px 0 0" }}>{gastosP.length === 0 ? "Sin gastos en este período." : "Nada con ese filtro."}</p>}
            {porDia(gastosVista, (e) => String(e.date || "").slice(0, 10)).map(({ dia, filas }) => (
              <div key={dia}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "20px 0 8px", borderBottom: `1px solid ${LINEA}` }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: T70 }}>{tituloDia(dia)}</span>
                  <span style={{ fontSize: 12.5, color: T45 }}>{usd(filas.reduce((s, e) => s + Number(e.amount || 0), 0))}</span>
                </div>
                {filas.map((e) => {
                  const k = e.category || "otros";
                  const met = pendiente(e) ? "Tarjeta · sin debitar" : METODO_LBL[e.payment_method] || "";
                  return celu ? (
                    <div key={e.id} className="ld-fila clic" onClick={() => onEditar(e)} style={{ padding: "12px 0", borderBottom: `1px solid ${LINEA_S}` }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "baseline" }}>
                        <span style={{ fontSize: 14, fontWeight: 600, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.detail || catLbl[k] || k}</span>
                        <span style={{ fontSize: 14, fontWeight: 800, color: ROJO, whiteSpace: "nowrap" }}>{montoGasto(e)}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 4, fontSize: 12, color: T45 }}>
                        <Punto c={catColor[k] || "#94a3b8"} t={7} /><span>{catLbl[k] || k}</span>{met && <span style={{ color: pendiente(e) ? AMBAR : T45 }}>· {met}</span>}
                      </div>
                    </div>
                  ) : (
                    <div key={e.id} className="ld-fila clic" onClick={() => onEditar(e)} style={{ display: "flex", gap: 16, alignItems: "center", padding: "12px 8px", margin: "0 -8px", borderRadius: 8, borderBottom: `1px solid ${LINEA_S}` }}>
                      <Punto c={catColor[k] || "#94a3b8"} />
                      <span style={{ flex: "1 1 0", minWidth: 0, fontSize: 14, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.detail || catLbl[k] || k}</span>
                      <span style={{ flex: "0 1 auto", minWidth: 0, fontSize: 12.5, color: T45, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.detail ? `${catLbl[k] || k} · ` : ""}<span style={{ color: pendiente(e) ? AMBAR : T45 }}>{met}</span></span>
                      <span style={{ flex: "0 0 132px", textAlign: "right", fontSize: 14, fontWeight: 800, color: ROJO, whiteSpace: "nowrap" }}>{montoGasto(e)}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Movimientos ── */}
      {tab === "ledger" && !cargando && (
        <div>
          <div style={{ display: "flex", gap: celu ? 14 : 30, alignItems: "center" }}>
            <div style={{ flex: "1 1 0", minWidth: 0 }}><input className="ld-busca" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar" /></div>
            <div style={{ display: "flex", gap: 16, flexShrink: 0 }}>
              {[["", "Todo"], ["ingreso", "Ingresos"], ["gasto", "Gastos"]].map(([k, l]) => <button key={k} className={`ld-tab${tipo === k ? " on" : ""}`} onClick={() => setTipo(k)}>{l}</button>)}
            </div>
          </div>
          <div className="ld-scroll" style={{ display: "flex", gap: 7, marginTop: 16 }}>
            {ORIGENES.map(([k, l]) => <button key={k} className={`ld-chip${origen === k ? " on" : ""}`} onClick={() => setOrigen(k)}>{l}</button>)}
          </div>
          {filtrando && movsVista.length > 0 && (
            <div style={{ display: "flex", gap: 20, flexWrap: "wrap", fontSize: 12.5, padding: "16px 0 0", color: T45 }}>
              <span>{n0(movsVista.length)} {movsVista.length === 1 ? "movimiento" : "movimientos"}</span>
              <span style={{ marginLeft: celu ? 0 : "auto", color: VERDE }}>+{usd(subIng)}</span>
              <span style={{ color: ROJO }}>−{usd(subGas)}</span>
              <span style={{ color: subIng - subGas >= 0 ? VERDE : ROJO, fontWeight: 700 }}>{subIng - subGas < 0 ? "−" : ""}{usd(Math.abs(subIng - subGas))}</span>
            </div>
          )}
          {movsVista.length === 0 && <p style={{ color: T45, fontSize: 13, margin: "22px 0 0" }}>{movs.length === 0 ? "Sin movimientos en este período." : "Nada con ese filtro."}</p>}
          {porDia(verTodo ? movsVista : movsVista.slice(0, TOPE), (l) => l.date).map(({ dia, filas }) => {
            const neto = filas.reduce((s, l) => s + (l.type === "ingreso" ? l.amount : -l.amount), 0);
            return (
              <div key={dia}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "20px 0 8px", borderBottom: `1px solid ${LINEA}` }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: T70 }}>{tituloDia(dia)}</span>
                  <span style={{ fontSize: 12.5, color: T45 }}>{neto < 0 ? "−" : "+"}{usd(Math.abs(neto))}</span>
                </div>
                {filas.map((l, i) => {
                  const ing = l.type === "ingreso";
                  const o = ORIGEN_DE[l.origen] || "manual";
                  const editable = l.origen === "manual" && !ing && l.id;
                  const det = l.detail || (l.cat ? catLbl[l.cat] : "");
                  const monto = <span style={{ fontSize: 14, fontWeight: 800, color: ing ? VERDE : ROJO, whiteSpace: "nowrap" }}>{ing ? "+" : "−"}{usd(l.amount)}</span>;
                  const abrir = editable ? () => { const e = (gastos || []).find((x) => x.id === l.id); if (e) onEditar(e); } : undefined;
                  return celu ? (
                    <div key={i} className={`ld-fila${editable ? " clic" : ""}`} onClick={abrir} style={{ padding: "12px 0", borderBottom: `1px solid ${LINEA_S}` }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "baseline" }}>
                        <span style={{ fontSize: 14, fontWeight: 600, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.desc}</span>{monto}
                      </div>
                      <p style={{ margin: "4px 0 0", fontSize: 12, color: T45, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{ORIGEN_LBL[o]}{det ? ` · ${det}` : ""}</p>
                    </div>
                  ) : (
                    <div key={i} className={`ld-fila${editable ? " clic" : ""}`} onClick={abrir} style={{ display: "grid", gridTemplateColumns: "8px minmax(0,1.1fr) minmax(0,1fr) 130px 150px", gap: 14, alignItems: "center", padding: "10px 8px", margin: "0 -8px", borderRadius: 8, borderBottom: `1px solid ${LINEA_S}` }}>
                      <Punto c={ing ? VERDE : ROJO} t={7} />
                      <span style={{ fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.desc}</span>
                      <span style={{ fontSize: 12, color: T45, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{det}</span>
                      <span style={{ fontSize: 12, fontWeight: 600, color: T45, whiteSpace: "nowrap" }}>{ORIGEN_LBL[o]}</span>
                      <span style={{ textAlign: "right" }}>{monto}</span>
                    </div>
                  );
                })}
              </div>
            );
          })}
          {!verTodo && movsVista.length > TOPE && (
            <div style={{ textAlign: "center", paddingTop: 22 }}><button className="ld-link" style={{ color: ORO }} onClick={() => setVerTodo(true)}>Ver los {n0(movsVista.length)}</button></div>
          )}
        </div>
      )}

      {children}

      {/* ── Nuevo gasto / editar ── */}
      {abierto && (
        <div className={`ld-velo${celu ? " celu" : ""}`} onClick={onCancelar}>
          <div className="ld-hoja" data-entry-form onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, letterSpacing: "-0.01em" }}>{editando ? "Editar gasto" : "Nuevo gasto"}</h3>
              <button className="ld-flecha" style={{ fontSize: 22, fontWeight: 400, color: T70 }} onClick={onCancelar}>×</button>
            </div>

            {grupos.map(({ g, cats: cs }) => (
              <div key={g} style={{ display: celu ? "block" : "grid", gridTemplateColumns: "118px minmax(0,1fr)", alignItems: "start", marginBottom: celu ? 12 : 9 }}>
                <label style={{ ...subLbl, marginBottom: celu ? 7 : 0, paddingTop: celu ? 0 : 10 }}>{g}</label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                  {cs.map((c) => (
                    <button key={c.k} type="button" className={`ld-chip${form.category === c.k ? " on" : ""}`} onClick={() => set({ category: c.k })}>
                      <Punto c={catColor[c.k] || "#94a3b8"} t={7} />{c.l}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            <div style={{ marginTop: 18 }}>
              <Inp label="Detalle" value={form.detail} onChange={(v) => set({ detail: v })} />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: celu ? "1fr" : esARS && !esTC ? "150px 1fr 1fr" : "150px 1fr", gap: "0 12px", alignItems: "end" }}>
              <div style={{ marginBottom: 12 }}>
                <label style={subLbl}>Moneda</label>
                <div className="ld-moneda">
                  <button type="button" className={!esARS ? "on" : ""} onClick={() => set({ currency: "USD" })}>USD</button>
                  <button type="button" className={esARS ? "on" : ""} onClick={() => set({ currency: "ARS" })}>Pesos</button>
                </div>
              </div>
              {esARS
                ? <Inp label="Monto en pesos" type="number" step="0.01" value={form.amount_ars} onChange={(v) => set({ amount_ars: v })} placeholder="0,00" />
                : <Inp label="Monto" type="number" step="0.01" value={form.amount} onChange={(v) => set({ amount: v })} placeholder="0,00" />}
              {esARS && !esTC && <Inp label="Tipo de cambio" type="number" step="0.01" value={form.exchange_rate} onChange={(v) => set({ exchange_rate: v })} placeholder="0" />}
            </div>
            {equivale != null && <p style={{ fontSize: 12.5, fontWeight: 700, color: ORO, margin: "-4px 0 12px" }}>= {usd(equivale)}</p>}

            <div style={{ marginBottom: 14 }}>
              <label style={subLbl}>Cómo se pagó</label>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                {METODOS.map(([k, l]) => <button key={k} type="button" className={`ld-chip${form.payment_method === k ? " on" : ""}`} onClick={() => set({ payment_method: k })}>{l}</button>)}
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: celu || !esTC ? "1fr" : "1fr 1fr 1fr", gap: "0 12px" }}>
              <div style={{ marginBottom: 12 }}>
                <label style={subLbl}>Fecha</label>
                <DatePicker value={form.date} onChange={(v) => set({ date: v })} />
              </div>
              {esTC && <CreditCardPicker token={token} value={form.credit_card_id} onChange={(v) => set({ credit_card_id: v })} />}
              {esTC && (
                <div style={{ marginBottom: 12 }}>
                  <label style={subLbl}>Cierre de la tarjeta</label>
                  <DatePicker value={form.card_closing_date} onChange={(v) => set({ card_closing_date: v })} />
                </div>
              )}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12 }}>
              <Btn onClick={onGuardar}>{editando ? "Guardar cambios" : "Guardar"}</Btn>
              <Btn variant="secondary" onClick={onCancelar}>Cancelar</Btn>
              {editando && <button className="ld-borrar" style={{ marginLeft: "auto" }} onClick={() => onBorrar(editando)}>Eliminar</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
