"use client";
// Reparto (13/11/2026): lado del dueño de la app de los fletes locales (Argencargo + MyBox).
// Rehecho el 11/12/2026: arriba va una solapa por repartidor (punto verde si está en la calle y, al lado
// del nombre, la plata pendiente). "Todos" muestra lo que hay para repartir, quién está en la calle y los
// viajes; al tocar un nombre se abre la pantalla de ese repartidor: valor por km (se cambia tocándolo),
// lo que se le debe, el efectivo que tiene para rendir, su ruta de hoy y sus viajes.
// Retiros (11/12/2026): "+ Retiro" manda al flete a una dirección, en un horario, a buscar cajas y/o a
// dejar plata. No es una operación: aparece en "Para repartir" junto con los envíos y él lo suma a su ruta.
import { useEffect, useState, useCallback, useRef } from "react";
import { toast, confirmDialog } from "../../../lib/ui";
import DatePicker from "../../components/DatePicker";

const GOLD = "#B8956A", GOLD_LIGHT = "#E8D098", VERDE_MB = "#8BEA3A", VIOLETA = "#C4B5FD";
const TENUE = "rgba(255,255,255,0.5)", APAGADO = "rgba(255,255,255,0.32)", LINEA = "1px solid rgba(255,255,255,0.07)";
const plata = (n, dec = 0) => Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
const aNumero = (v) => Number(String(v ?? "").replace(/\./g, "").replace(",", ".")) || 0;
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const deIso = (iso) => new Date(`${String(iso).slice(0, 10)}T12:00:00`);
const fecha = (iso) => { if (!iso) return "—"; const d = deIso(iso); return `${DIAS[d.getDay()].slice(0, 3)} ${d.getDate()}/${d.getMonth() + 1}`; };
const hoyAR = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
const diaSiguiente = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); };
const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false }) : "");
const cobroTxt = (cobros) => (cobros || []).map((c) => `${c.moneda === "ARS" ? "$" : "USD"} ${plata(c.monto, c.monto % 1 ? 2 : 0)}${c.metodo === "transferencia" ? " transf." : ""}`).join(" + ");
const MOTIVOS = { no_estaba: "no había nadie", direccion: "dirección mal", rechazo: "no lo quiso recibir", sin_pago: "no tenía el pago", sin_carga: "no tenían la carga lista", otro: "otro motivo" };
const miles = (t) => { const n = String(t ?? "").replace(/\D/g, ""); return n ? Number(n).toLocaleString("es-AR") : ""; };
// "9" → "09:00", "930" → "09:30". Lo que no se entiende queda como está (lo rechaza el servidor).
const arreglarHora = (t) => { const m = String(t || "").trim().match(/^(\d{1,2})(?:[:.h ]?(\d{2}))?$/); if (!m) return String(t || "").trim(); const h = Number(m[1]), mi = Number(m[2] || 0); return h > 23 || mi > 59 ? String(t).trim() : `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`; };
const llevarTxt = (l) => [Number(l?.USD) > 0 ? `USD\u00A0${plata(l.USD, l.USD % 1 ? 2 : 0)}` : "", Number(l?.ARS) > 0 ? `$\u00A0${plata(l.ARS)}` : ""].filter(Boolean).join(" + ");
const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
// "4 envíos · 1 retiro"
const cuenta = (lista) => { const r = lista.filter((e) => e.base === "retiro").length, e = lista.length - r; return [e ? cuantos(e, "envío", "envíos") : "", r ? cuantos(r, "retiro", "retiros") : ""].filter(Boolean).join(" · "); };
const useAncho = () => { const [a, setA] = useState(1440); useEffect(() => { const f = () => setA(window.innerWidth); f(); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []); return a; };
// Un tono por repartidor, en el orden en que se crearon: su círculo en la solapa y el punto en sus viajes.
const TONOS = ["#E8D098", "#7DD3FC", "#86EFAC", "#FDBA74", "#F9A8D4", "#A5B4FC"];
const iniciales = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
const Cara = ({ nombre, tono, lado = 46 }) => <span aria-hidden="true" style={{ width: lado, height: lado, borderRadius: lado / 2, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", background: `${tono}26`, color: tono, fontSize: Math.round(lado * 0.4), fontWeight: 800, letterSpacing: "-0.02em" }}>{iniciales(nombre)}</span>;

const rotulo = { margin: 0, fontSize: 11.5, color: GOLD_LIGHT, letterSpacing: "0.1em", textTransform: "uppercase", fontWeight: 700 };
const inp = { width: "100%", height: 42, padding: "0 12px", fontSize: 14, fontWeight: 600, boxSizing: "border-box", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 10, background: "rgba(0,0,0,0.25)", color: "#fff", outline: "none", fontFamily: "inherit" };
const rot = { display: "block", fontSize: 11, fontWeight: 700, color: TENUE, marginBottom: 5, letterSpacing: "0.03em" };
const btn = (lleno) => ({ height: 36, padding: "0 16px", borderRadius: 9, border: `1px solid ${lleno ? "transparent" : "rgba(255,255,255,0.14)"}`, background: lleno ? `linear-gradient(180deg,${GOLD_LIGHT},${GOLD})` : "rgba(255,255,255,0.04)", color: lleno ? "#0F1E3D" : "#fff", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" });
const enlace = (color = GOLD_LIGHT) => ({ display: "inline-flex", alignItems: "center", minHeight: 32, background: "none", border: "none", padding: 0, color, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", textDecoration: "none", whiteSpace: "nowrap" });
const chip = (color) => ({ display: "inline-flex", alignItems: "center", height: 20, padding: "0 7px", borderRadius: 5, fontSize: 10.5, fontWeight: 800, letterSpacing: "0.04em", color, background: `${color}22`, whiteSpace: "nowrap" });
const mono = (base) => ({ fontFamily: "'JetBrains Mono',monospace", fontSize: 12, fontWeight: 600, color: base === "mybox" ? VERDE_MB : GOLD_LIGHT, flexShrink: 0 });
const Lapiz = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ opacity: 0.45, flexShrink: 0 }}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>;
const Llave = ({ on, onCambio, texto }) => (
  <button type="button" onClick={() => onCambio(!on)} aria-pressed={on} style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "none", border: "none", padding: 0, color: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
    <span style={{ width: 36, height: 20, borderRadius: 10, background: on ? GOLD : "rgba(255,255,255,0.15)", position: "relative", transition: "background 150ms", flexShrink: 0 }}><span style={{ position: "absolute", top: 2, left: on ? 18 : 2, width: 16, height: 16, borderRadius: 8, background: "#fff", transition: "left 150ms" }} /></span>{texto}
  </button>
);

// El valor por kilómetro se cambia en el lugar: se toca el número, se escribe y se sale del campo.
function Tarifa({ valor, onGuardar, estilo, etiqueta = "Pesos por kilómetro" }) {
  const [txt, setTxt] = useState(null);
  const ref = useRef(null), cancelado = useRef(false);
  const editando = txt != null;
  useEffect(() => { if (editando) { ref.current?.focus(); ref.current?.select(); } }, [editando]);
  const cerrar = () => { const t = txt; setTxt(null); if (cancelado.current) { cancelado.current = false; return; } if (t != null && t.trim() !== "" && aNumero(t) !== Number(valor || 0)) onGuardar(t); };
  if (!editando) return (
    <button type="button" onClick={() => setTxt(plata(valor, Number(valor) % 1 ? 2 : 0))} aria-label={`Cambiar: ${etiqueta}`} style={{ ...estilo, display: "inline-flex", alignItems: "center", gap: 8, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit" }}>$ {plata(valor, Number(valor) % 1 ? 2 : 0)}<Lapiz /></button>
  );
  return (
    <span style={{ ...estilo, display: "inline-flex", alignItems: "baseline", gap: 6 }}>$
      <input ref={ref} value={txt} inputMode="decimal" aria-label={etiqueta} onChange={(e) => setTxt(e.target.value.replace(/[^\d.,]/g, ""))} onBlur={cerrar}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } else if (e.key === "Escape") { e.preventDefault(); cancelado.current = true; e.currentTarget.blur(); } }}
        style={{ width: `${Math.max(4, txt.length + 1)}ch`, font: "inherit", color: "#fff", background: "transparent", border: "none", borderBottom: `2px solid ${GOLD}`, borderRadius: 0, outline: "none", padding: 0, margin: 0 }} />
    </span>
  );
}

function FormRepartidor({ inicial, onGuardar, onCancelar, onBorrar, onLinkNuevo, guardando }) {
  const [f, setF] = useState(() => ({ nombre: "", telefono: "", tarifa_km_ars: "", cuenta_vuelta: true, activo: true, prueba: false, ...(inicial || {}), ...(inicial ? { tarifa_km_ars: String(inicial.tarifa_km_ars ?? "").replace(".", ",") } : {}) }));
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <div data-enter-scope style={{ padding: 16, borderRadius: 14, background: "rgba(0,0,0,0.22)", border: "1px solid rgba(255,255,255,0.08)", margin: "0 0 22px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 12, marginBottom: 16 }}>
        <label><span style={rot}>Nombre</span><input style={inp} value={f.nombre} onChange={set("nombre")} autoFocus /></label>
        <label><span style={rot}>WhatsApp</span><input style={inp} value={f.telefono || ""} onChange={set("telefono")} inputMode="tel" /></label>
        <label><span style={rot}>Pesos por km</span><input style={inp} value={f.tarifa_km_ars} onChange={(e) => setF((p) => ({ ...p, tarifa_km_ars: e.target.value.replace(/[^\d.,]/g, "") }))} inputMode="decimal" /></label>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "12px 22px", marginBottom: 16 }}>
        <Llave on={f.cuenta_vuelta} onCambio={(v) => setF((p) => ({ ...p, cuenta_vuelta: v }))} texto="Se le paga la vuelta a la oficina" />
        <Llave on={f.prueba} onCambio={(v) => setF((p) => ({ ...p, prueba: v }))} texto="De prueba" />
        {inicial && <Llave on={f.activo} onCambio={(v) => setF((p) => ({ ...p, activo: v }))} texto="Activo" />}
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button style={btn(true)} disabled={guardando} onClick={() => onGuardar(f)}>{guardando ? "Guardando…" : "Guardar"}</button>
        <button style={btn(false)} onClick={onCancelar}>Cancelar</button>
        {onLinkNuevo && <button style={{ ...enlace(TENUE), marginLeft: "auto" }} disabled={guardando} onClick={onLinkNuevo}>Anular su link y darle otro</button>}
        {onBorrar && <button style={{ ...enlace("#f87171"), marginLeft: onLinkNuevo ? 12 : "auto" }} disabled={guardando} onClick={onBorrar}>Borrar repartidor</button>}
      </div>
    </div>
  );
}

// Retiro: ir a una dirección, en un horario, a buscar cajas y/o a dejar plata.
function FormRetiro({ inicial, onGuardar, onCancelar, onBorrar, guardando }) {
  const [f, setF] = useState(() => {
    const r = inicial || {}, [desde = "", hasta = ""] = String(r.franja || "").split(" a ");
    return { nombre: r.nombre || "", direccion: r.direccion || "", localidad: r.localidad || "", telefono: r.telefono || "", dia: r.dia ? String(r.dia).slice(0, 10) : hoyAR(), desde, hasta, bultos: r.bultos ? String(r.bultos) : "", llevar_usd: miles(Math.round(Number(r.llevar_usd || 0)) || ""), llevar_ars: miles(Math.round(Number(r.llevar_ars || 0)) || ""), notas: r.notas || "" };
  });
  const set = (k, limpiar) => (e) => { const v = e.target.value; setF((p) => ({ ...p, [k]: limpiar ? limpiar(v) : v })); };
  const hora = (k) => ({ value: f[k], onChange: set(k, (v) => v.replace(/[^\d:.]/g, "").slice(0, 5)), onBlur: () => setF((p) => ({ ...p, [k]: arreglarHora(p[k]) })), inputMode: "numeric", placeholder: k === "desde" ? "10:00" : "13:00" });
  return (
    <div data-enter-scope style={{ padding: 16, borderRadius: 14, background: "rgba(0,0,0,0.22)", border: "1px solid rgba(255,255,255,0.08)", margin: "0 0 22px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12, marginBottom: 12 }}>
        <label><span style={rot}>Dónde retira</span><input style={inp} value={f.nombre} onChange={set("nombre")} autoFocus /></label>
        <label><span style={rot}>Dirección</span><input style={inp} value={f.direccion} onChange={set("direccion")} /></label>
        <label><span style={rot}>Localidad</span><input style={inp} value={f.localidad} onChange={set("localidad")} /></label>
        <label><span style={rot}>Teléfono</span><input style={inp} value={f.telefono} onChange={set("telefono")} inputMode="tel" /></label>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 12 }}>
        <div style={{ flex: "1 1 150px", minWidth: 150 }}><span style={rot}>Día</span><DatePicker value={f.dia} onChange={(v) => setF((p) => ({ ...p, dia: v }))} /></div>
        <label style={{ flex: "1 1 92px", minWidth: 0 }}><span style={rot}>Desde</span><input style={inp} {...hora("desde")} /></label>
        <label style={{ flex: "1 1 92px", minWidth: 0 }}><span style={rot}>Hasta</span><input style={inp} {...hora("hasta")} /></label>
        <label style={{ flex: "1 1 92px", minWidth: 0 }}><span style={rot}>Cajas</span><input style={inp} value={f.bultos} onChange={set("bultos", (v) => v.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" /></label>
        <label style={{ flex: "1 1 120px", minWidth: 0 }}><span style={rot}>Deja en USD</span><input style={inp} value={f.llevar_usd} onChange={set("llevar_usd", miles)} inputMode="numeric" /></label>
        <label style={{ flex: "1 1 120px", minWidth: 0 }}><span style={rot}>Deja en pesos</span><input style={inp} value={f.llevar_ars} onChange={set("llevar_ars", miles)} inputMode="numeric" /></label>
      </div>
      <label style={{ display: "block", marginBottom: 16 }}><span style={rot}>Nota para el flete</span><input style={inp} value={f.notas} onChange={set("notas")} /></label>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button style={btn(true)} disabled={guardando} onClick={() => onGuardar({ ...f, desde: arreglarHora(f.desde), hasta: arreglarHora(f.hasta) })}>{guardando ? "Guardando…" : "Guardar"}</button>
        <button style={btn(false)} onClick={onCancelar}>Cancelar</button>
        {onBorrar && <button style={{ ...enlace("#f87171"), marginLeft: "auto" }} disabled={guardando} onClick={onBorrar}>Borrar retiro</button>}
      </div>
    </div>
  );
}

export default function RepartoPanel({ token }) {
  const ancho = useAncho(), celu = ancho < 760, dosCol = ancho >= 1340;
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null); // "nuevo" | id del repartidor | "retiro" | "retiro:<id>"
  const [abierto, setAbierto] = useState(null); // viaje desplegado
  const [km, setKm] = useState({}); // viaje_id → texto en edición
  const [guardando, setGuardando] = useState(false);
  const [pagando, setPagando] = useState(null); // viaje al que se le está eligiendo cómo se pagó
  const [soloSinPagar, setSoloSinPagar] = useState(false);
  const [sel, setSel] = useState(null); // solapa abierta: id del repartidor (null = todos)

  const pedir = useCallback(async (cuerpo) => {
    const r = await fetch("/api/reparto/admin", { method: cuerpo ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, ...(cuerpo ? { "Content-Type": "application/json" } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined, cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "No se pudo");
    if (j.repartidores) setD(j);
    return j;
  }, [token]);
  useEffect(() => { pedir().catch((e) => setError(e.message)); }, [pedir]);
  const hacer = async (cuerpo, ok) => { setGuardando(true); try { const j = await pedir(cuerpo); if (j.aviso) toast(j.aviso, "warn"); else if (ok) toast(ok); return true; } catch (e) { toast(e.message, "error"); return false; } finally { setGuardando(false); } };

  if (error) return <div style={{ color: "#fca5a5", fontSize: 14, padding: "8px 0" }}>{error}</div>;
  if (!d) return <div style={{ color: TENUE, fontSize: 14, padding: "8px 0" }}>Cargando…</div>;

  const reps = d.repartidores, porId = Object.fromEntries(reps.map((r) => [r.id, r]));
  const tonoDe = Object.fromEntries(reps.map((r, i) => [r.id, TONOS[i % TONOS.length]]));
  const link = (r) => `${window.location.origin.replace("argenmaq.vercel.app", "www.argencargo.com.ar")}/reparto/${r.token}`;
  const enCalle = d.viajes.filter((v) => v.estado === "abierto");
  const terminados = d.viajes.filter((v) => v.estado === "terminado");
  const sinPagar = terminados.filter((v) => !v.pagado_at);
  const rendirDe = (v) => { const t = { USD: 0, ARS: 0 }; for (const p of v.paradas) if (!p.rendido_at) for (const c of p.cobros || []) if (c.metodo === "efectivo") t[c.moneda === "ARS" ? "ARS" : "USD"] += Number(c.monto || 0); return t; };
  const rendirTxt = (t) => [t.USD > 0 ? `USD ${plata(t.USD, t.USD % 1 ? 2 : 0)}` : "", t.ARS > 0 ? `$ ${plata(t.ARS)}` : ""].filter(Boolean).join(" + ");
  // Lo que cada uno tiene pendiente: efectivo sin rendir y viajes sin pagar.
  const saldo = (r) => {
    const suyos = d.viajes.filter((v) => v.repartidor_id === r.id);
    const t = { USD: 0, ARS: 0 };
    for (const v of suyos) { const x = rendirDe(v); t.USD += x.USD; t.ARS += x.ARS; }
    const impagos = suyos.filter((v) => v.estado === "terminado" && !v.pagado_at);
    return { rendir: rendirTxt(t), debe: impagos.reduce((a, v) => a + v.pago_final, 0), impagos: impagos.length, ultimo: suyos.filter((v) => v.estado === "terminado").map((v) => String(v.fecha || "")).sort().pop() || "" };
  };

  // Lo coordinado que todavía nadie cargó, por día (lo atrasado primero) y dentro del día por horario.
  const hoy = hoyAR(), maniana = diaSiguiente(hoy);
  const porDia = new Map();
  for (const e of [...d.sin_cargar].sort((a, b) => String(a.dia || "9").localeCompare(String(b.dia || "9")) || String(a.franja || "").localeCompare(String(b.franja || "")))) {
    const k = e.dia ? String(e.dia).slice(0, 10) : "";
    if (!porDia.has(k)) porDia.set(k, []);
    porDia.get(k).push(e);
  }
  const tituloDia = (k) => { if (!k) return "Sin día"; const dd = deIso(k), largo = `${DIAS[dd.getDay()]} ${dd.getDate()}/${dd.getMonth() + 1}`; return k === hoy ? `Hoy · ${largo}` : k === maniana ? `Mañana · ${largo}` : k < hoy ? `${largo} · atrasado` : largo; };

  const apretado = celu || dosCol; // filas en dos renglones: el celu, o una de las dos columnas de la compu
  const numero = { fontSize: celu ? 19 : 27, fontWeight: 800, letterSpacing: "-0.02em", color: "#fff", fontVariantNumeric: "tabular-nums", lineHeight: 1.1 };
  // Un número del repartidor con su rótulo: en la compu una celda (número arriba, rótulo abajo); en el celu, una fila.
  const dato = (titulo, contenido, extra, primero) => celu
    ? <div style={{ borderTop: LINEA, paddingBottom: extra ? 12 : 0 }}><div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 46 }}><span style={{ fontSize: 12.5, fontWeight: 600, color: TENUE, flexShrink: 0 }}>{titulo}</span><span style={{ textAlign: "right", whiteSpace: "nowrap" }}>{contenido}</span></div>{extra}</div>
    : <div style={{ flex: "1 1 0", minWidth: 0, padding: primero ? "16px 24px 17px 0" : "16px 24px 17px", borderLeft: primero ? "none" : LINEA }}><div style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 36 }}>{contenido}{extra ? <span style={{ marginLeft: "auto", flexShrink: 0 }}>{extra}</span> : null}</div><div style={{ marginTop: 5, fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: TENUE }}>{titulo}</div></div>;

  // Parada de un retiro: cuántas cajas trajo y qué pasó con la plata que llevaba para dejar.
  const retiroTxt = (p) => {
    const lleva = llevarTxt(p.datos?.llevar);
    if (p.estado === "cargado") return [p.datos?.franja, lleva ? `deja ${lleva}` : ""].filter(Boolean).join(" · ");
    const plataTxt = p.pagos?.length ? `dejó ${cobroTxt(p.pagos)}` : p.cobros?.length ? `vuelve con ${cobroTxt(p.cobros)}` : "";
    return [p.estado === "no_entregado" ? MOTIVOS[p.motivo] || "no retiró" : p.cajas ? `retiró ${cuantos(p.cajas, "caja", "cajas")}` : "retirado", plataTxt].filter(Boolean).join(" · ");
  };
  // angosto: la fila va en dos renglones (el celu, o una columna de las dos de la compu).
  const paradaFila = (p, angosto) => (
    <div key={p.id} style={{ display: "flex", flexWrap: angosto ? "wrap" : "nowrap", gap: angosto ? "2px 10px" : 12, alignItems: "baseline", padding: "9px 0", borderTop: "1px solid rgba(255,255,255,0.05)", fontSize: 13 }}>
      <span style={{ width: 14, flexShrink: 0, fontWeight: 800, color: p.estado === "entregado" ? "#4ade80" : p.estado === "no_entregado" ? "#f87171" : APAGADO }}>{p.estado === "entregado" ? "✓" : p.estado === "no_entregado" ? "✕" : "·"}</span>
      {p.base === "retiro" ? <span style={{ width: angosto ? "auto" : 78, flexShrink: 0 }}><span style={chip(VIOLETA)}>RETIRO</span></span> : <span style={{ ...mono(p.base), width: angosto ? "auto" : 78 }}>{p.operation_code}</span>}
      <span style={{ flex: angosto ? "1 1 100%" : 1, order: angosto ? 5 : 0, minWidth: 0, paddingLeft: angosto ? 24 : 0, color: "#fff", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.datos?.cliente}<span style={{ color: TENUE, fontWeight: 500 }}> · {p.datos?.calle}{p.datos?.localidad ? `, ${p.datos.localidad}` : ""}</span></span>
      <span style={{ flexShrink: 0, marginLeft: angosto ? "auto" : 0, textAlign: "right", color: p.estado === "no_entregado" ? "#fca5a5" : p.cobros?.length ? "#fbbf24" : p.pagos?.length || (p.base === "retiro" && p.estado === "cargado" && llevarTxt(p.datos?.llevar)) ? VIOLETA : TENUE, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
        {p.base === "retiro" ? retiroTxt(p) : p.estado === "cargado" ? `${p.datos?.franja || ""}` : p.estado === "no_entregado" ? MOTIVOS[p.motivo] || "no entregado" : p.cobros?.length ? `cobró ${cobroTxt(p.cobros)}${p.anotado?.ok && !p.anotado.a_mano ? " ✓" : ""}` : p.datos?.pagado ? "ya paga" : "sin cobrar"}
        {p.base !== "retiro" && p.anotado?.ok && p.anotado.exceso > 0 ? <span style={{ color: p.anotado.a_favor ? APAGADO : "#fca5a5", fontWeight: 500 }}> · USD {plata(p.anotado.exceso, p.anotado.exceso % 1 ? 2 : 0)} {p.anotado.a_favor ? "a favor del cliente" : "de más, sin acreditar"}</span> : null}
        {p.resuelto_at ? <span style={{ color: APAGADO, fontWeight: 500 }}> · {hora(p.resuelto_at)}</span> : null}
      </span>
      {p.base !== "retiro" && p.cobros?.length > 0 && p.anotado && !p.anotado.ok && <span style={{ display: "inline-flex", gap: 12, alignItems: "center", flexShrink: 0, order: angosto ? 6 : 0, paddingLeft: angosto ? 24 : 0 }}>
        <span style={chip("#f87171")} title={p.anotado.motivo}>SIN ANOTAR</span>
        <button disabled={guardando} onClick={() => hacer({ accion: "anotar", parada_id: p.id }, "Cobro anotado en la operación")} style={{ ...enlace(), fontSize: 12.5, minHeight: 24 }}>Reintentar</button>
        <button disabled={guardando} onClick={() => hacer({ accion: "anotar", parada_id: p.id, a_mano: true }, "Listo")} style={{ ...enlace(), fontSize: 12.5, minHeight: 24 }}>Ya lo cargué</button>
      </span>}
      {p.foto_path && <button onClick={async () => { try { const j = await pedir({ accion: "foto", parada_id: p.id }); window.open(j.url, "_blank", "noopener"); } catch (e) { toast(e.message, "error"); } }} style={{ ...enlace(), fontSize: 12.5, minHeight: 24, flexShrink: 0, order: angosto ? 7 : 0 }}>Foto</button>}
    </div>
  );

  // ── Repartidores: una solapa por cada uno ──
  const elegido = sel ? porId[sel] || null : null;
  const info = (r) => { const s = saldo(r), v = enCalle.find((x) => x.repartidor_id === r.id); return { s, v, hechas: v ? v.paradas.filter((p) => p.estado !== "cargado").length : 0 }; };
  const estadoTxt = ({ s, v, hechas }) => (v ? `En la calle · ${hechas} de ${v.paradas.length}` : s.ultimo ? `Último viaje · ${fecha(s.ultimo)}` : "Todavía sin viajes");
  const waLink = (r) => `https://wa.me/${String(r.telefono).replace(/\D/g, "")}?text=${encodeURIComponent(`Hola ${r.nombre}! Este es tu link del reparto: ${link(r)}`)}`;
  const formDe = (r) => <FormRepartidor key={r.id} inicial={r} guardando={guardando} onCancelar={() => setForm(null)} onGuardar={async (f) => { if (await hacer({ accion: "repartidor", id: r.id, ...f }, "Guardado")) setForm(null); }}
    onLinkNuevo={async () => { if (await confirmDialog(`¿Anular el link de ${r.nombre} y darle otro? El que tiene ahora deja de funcionar.`, { title: "Link nuevo", confirmText: "Darle otro" })) hacer({ accion: "link", id: r.id }, "Link nuevo: copiáselo de nuevo"); }}
    onBorrar={async () => { if (await confirmDialog(`¿Borrar a ${r.nombre}? Su link deja de funcionar.`, { title: "Borrar repartidor", confirmText: "Borrar" })) { if (await hacer({ accion: "borrar_repartidor", id: r.id }, "Repartidor borrado")) setForm(null); } }} />;
  const links = (r) => { const alto = celu ? 40 : 32; return (<>
    <button style={{ ...enlace(), minHeight: alto }} onClick={() => { navigator.clipboard?.writeText(link(r)); toast("Link copiado"); }}>Copiar link</button>
    {r.telefono && <a style={{ ...enlace(), minHeight: alto }} href={waLink(r)} target="_blank" rel="noreferrer">{celu ? "Link por WhatsApp" : "Mandarle el link por WhatsApp"}</a>}
    <button style={{ ...enlace(), minHeight: alto }} onClick={() => setForm(r.id)}>Editar</button>
  </>); };
  const chips = (r) => <>{r.prueba && <span style={chip("#fbbf24")}>PRUEBA</span>}{!r.activo && <span style={chip("#94a3b8")}>INACTIVO</span>}</>;
  const borrarViaje = (v) => <button style={{ ...enlace(TENUE), minHeight: 24 }} onClick={async () => { if (await confirmDialog("¿Borrar este viaje? Los envíos vuelven a quedar para cargar.", { title: "Borrar viaje", confirmText: "Borrar" })) hacer({ accion: "borrar_viaje", viaje_id: v.id }, "Viaje borrado"); }}>Borrar viaje</button>;
  const cuentaChica = { marginLeft: 12, color: TENUE, letterSpacing: 0, textTransform: "none", fontSize: 12.5, fontWeight: 600, fontVariantNumeric: "tabular-nums" };

  const solapa = (id, contenido, apagada) => { const on = (elegido ? sel : null) === id; return <button key={id || "todos"} type="button" aria-pressed={on} onClick={() => { setSel(id); setForm(null); }} style={{ display: "inline-flex", alignItems: "center", gap: 9, flexShrink: 0, height: 42, padding: id ? "0 16px 0 7px" : "0 18px", borderRadius: 21, border: `1px solid ${on ? "rgba(232,208,152,0.55)" : "rgba(255,255,255,0.1)"}`, background: on ? "rgba(232,208,152,0.12)" : "transparent", color: on ? "#fff" : "rgba(255,255,255,0.75)", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap", opacity: apagada ? 0.6 : 1 }}>{contenido}</button>; };
  const solapas = (
    <div style={{ display: "flex", flexDirection: celu ? "column-reverse" : "row", alignItems: celu ? "stretch" : "center", gap: celu ? 6 : 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: celu ? 8 : 10, flex: 1, minWidth: 0, flexWrap: celu ? "nowrap" : "wrap", overflowX: celu ? "auto" : "visible", margin: celu ? "0 -18px" : 0, padding: celu ? "2px 18px" : 0, scrollbarWidth: "none" }}>
        {solapa(null, "Todos")}
        {reps.map((r) => { const { s, v } = info(r); return solapa(r.id, <>
          <Cara nombre={r.nombre} tono={tonoDe[r.id]} lado={28} />{r.nombre}
          {v ? <span aria-label="En la calle" style={{ width: 8, height: 8, borderRadius: 4, background: "#4ade80" }} /> : null}
          {s.debe > 0 ? <span style={{ fontSize: 12.5, color: GOLD_LIGHT, fontVariantNumeric: "tabular-nums" }}>$ {plata(s.debe)}</span> : null}
          {s.rendir ? <span style={{ fontSize: 12.5, color: "#fbbf24", fontVariantNumeric: "tabular-nums" }}>{s.rendir}</span> : null}
        </>, !r.activo); })}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: celu ? 18 : 22, minHeight: celu ? 36 : 32, flexShrink: 0 }}>
        {!d.mybox && <span style={chip("#f87171")}>MyBox sin conectar</span>}
        {form !== "nuevo" && <button style={enlace()} onClick={() => { setSel(null); setForm("nuevo"); }}>+ Repartidor</button>}
        <button style={enlace(TENUE)} onClick={() => pedir().catch((e) => toast(e.message, "error"))}>Actualizar</button>
      </div>
    </div>
  );

  // La pantalla de un repartidor.
  const pantallaDe = (r) => {
    if (form === r.id) return <div style={{ marginTop: celu ? 18 : 26 }}>{formDe(r)}</div>;
    const i = info(r), { s, v, hechas } = i;
    const entrego = s.rendir ? <button style={{ ...btn(true), height: celu ? 42 : 32, padding: "0 12px", width: celu ? "100%" : "auto", fontSize: celu ? 13.5 : 12.5 }} disabled={guardando} onClick={async () => { if (await confirmDialog(`¿${r.nombre} te entregó ${s.rendir}?`, { title: "Rendición", confirmText: "Me lo entregó" })) hacer({ accion: "rendido", repartidor_id: r.id }, "Rendición anotada"); }}>Me lo entregó</button> : null;
    const suRuta = (
      <>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 32 }}>
          <h3 style={rotulo}>En la calle{v ? <span style={cuentaChica}>{hechas} de {v.paradas.length}</span> : null}</h3>
          {v && (r.prueba || hechas === 0) ? borrarViaje(v) : null}
        </div>
        {v ? <div style={{ marginTop: 8 }}>{v.paradas.map((p) => paradaFila(p, apretado))}</div> : <div style={{ color: TENUE, fontSize: 13.5, padding: "12px 0 14px" }}>Ahora no está repartiendo.</div>}
      </>
    );
    return (
      <div style={{ marginTop: celu ? 22 : 30, opacity: r.activo ? 1 : 0.75 }}>
        <div style={{ display: "flex", alignItems: "center", gap: celu ? 14 : 18 }}>
          <Cara nombre={r.nombre} tono={tonoDe[r.id]} lado={celu ? 48 : 60} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}><h2 style={{ margin: 0, fontSize: celu ? 24 : 30, fontWeight: 800, letterSpacing: "-0.025em", color: "#fff", lineHeight: 1.1 }}>{r.nombre}</h2>{chips(r)}</div>
            <div style={{ marginTop: 5, fontSize: celu ? 12.5 : 13.5, fontWeight: 600, color: v ? "#4ade80" : TENUE, fontVariantNumeric: "tabular-nums" }}>{estadoTxt(i)}</div>
          </div>
          {!celu && <div style={{ display: "flex", gap: 26 }}>{links(r)}</div>}
        </div>
        <div style={{ display: "flex", flexDirection: celu ? "column" : "row", borderTop: celu ? "none" : LINEA, borderBottom: LINEA, marginTop: celu ? 16 : 22 }}>
          {dato(`Por km${r.cuenta_vuelta ? "" : " · sin la vuelta"}`, <Tarifa valor={r.tarifa_km_ars} estilo={numero} onGuardar={(t) => hacer({ accion: "tarifa", id: r.id, tarifa_km_ars: t }, "Valor por km guardado")} />, null, true)}
          {dato(`Se le debe${s.impagos ? ` · ${cuantos(s.impagos, "viaje", "viajes")}` : ""}`, <span style={{ ...numero, color: s.debe > 0 ? GOLD_LIGHT : APAGADO }}>$ {plata(s.debe)}</span>)}
          {dato("Tiene para rendir", <span style={{ ...numero, ...(s.rendir.length > 12 ? { fontSize: celu ? 16 : 21 } : {}), color: s.rendir ? "#fbbf24" : APAGADO }}>{s.rendir || "—"}</span>, entrego)}
        </div>
        {celu && <div style={{ display: "flex", gap: "0 22px", flexWrap: "wrap", borderBottom: LINEA, padding: "2px 0" }}>{links(r)}</div>}
        {dosCol ? (
          <div style={{ display: "flex", alignItems: "flex-start", marginTop: 30 }}>
            <div style={{ flex: "1 1 0", minWidth: 0, paddingRight: 36 }}>{suRuta}</div>
            <div style={{ flex: "1.12 1 0", minWidth: 0, paddingLeft: 36, borderLeft: LINEA }}>{losViajes(r.id)}</div>
          </div>
        ) : (
          <>
            <div style={{ marginTop: celu ? 22 : 30 }}>{suRuta}</div>
            <div style={{ borderTop: LINEA, marginTop: 10, paddingTop: celu ? 20 : 26 }}>{losViajes(r.id)}</div>
          </>
        )}
      </div>
    );
  };

  // En "Todos": quién está repartiendo ahora y cómo va. El nombre lleva a su pantalla.
  const enLaCalle = enCalle.length > 0 && (
    <div style={{ marginBottom: 26 }}>
      <div style={{ display: "flex", alignItems: "center", minHeight: 32 }}><h3 style={rotulo}>En la calle</h3></div>
      {enCalle.map((v) => { const r = porId[v.repartidor_id], hechas = v.paradas.filter((p) => p.estado !== "cargado").length; return (
        <div key={v.id} style={{ marginTop: 8 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, minHeight: 32 }}>
            <button type="button" onClick={() => { if (r) { setSel(r.id); setForm(null); } }} style={{ ...enlace("#fff"), fontSize: 14.5, fontWeight: 800 }}><span aria-hidden="true" style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, marginRight: 8, background: tonoDe[v.repartidor_id] || APAGADO }} />{r?.nombre || "—"}<span style={{ marginLeft: 10, fontSize: 12.5, fontWeight: 600, color: "#4ade80", fontVariantNumeric: "tabular-nums" }}>{hechas} de {v.paradas.length}</span></button>
            {(r?.prueba || hechas === 0) && borrarViaje(v)}
          </div>
          {v.paradas.map((p) => paradaFila(p, apretado))}
        </div>
      ); })}
    </div>
  );

  const filtro = (activo, texto, onClick) => <button type="button" onClick={onClick} aria-pressed={activo} style={{ ...enlace(activo ? "#fff" : TENUE), minHeight: 28, fontSize: 12.5, borderBottom: `2px solid ${activo ? GOLD : "transparent"}`, borderRadius: 0 }}>{texto}</button>;
  // Un retiro pendiente. Apretado (celu o columna): arriba horario y acciones, abajo el lugar.
  const fila = { display: "flex", gap: celu ? "2px 12px" : 16, alignItems: "baseline", padding: "10px 0", borderTop: "1px solid rgba(255,255,255,0.05)", fontSize: 13.5 };
  const retiroFila = (e) => {
    if (form === `retiro:${e.id}` && e.retiro) return (
      <div key={e.id} style={{ paddingTop: 12 }}>
        <FormRetiro inicial={e.retiro} guardando={guardando} onCancelar={() => setForm(null)} onGuardar={async (f) => { if (await hacer({ accion: "retiro", id: e.id, ...f }, "Guardado")) setForm(null); }}
          onBorrar={async () => { if (await confirmDialog(`¿Borrar el retiro en ${e.cliente}?`, { title: "Borrar retiro", confirmText: "Borrar" })) { if (await hacer({ accion: "borrar_retiro", id: e.id }, "Retiro borrado")) setForm(null); } }} />
      </div>
    );
    const detalle = [e.bultos ? cuantos(e.bultos, "caja", "cajas") : "", llevarTxt(e.llevar) ? `deja ${llevarTxt(e.llevar)}` : ""].filter(Boolean).join(" · ");
    const abrir = () => setForm(`retiro:${e.id}`);
    return (
      <div key={e.id} role="button" tabIndex={0} aria-label={`Editar el retiro en ${e.cliente}`} onClick={abrir} onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); abrir(); } }} style={{ ...fila, flexWrap: apretado ? "wrap" : "nowrap", cursor: "pointer" }}>
        <span style={{ width: celu ? "auto" : 112, flexShrink: 0, color: e.franja ? "#fff" : APAGADO, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{e.franja || "sin horario"}</span>
        <span style={{ width: celu ? "auto" : 78, flexShrink: 0 }}><span style={chip(VIOLETA)}>RETIRO</span></span>
        <span style={{ flex: celu ? "1 1 100%" : 1, order: celu ? 5 : 0, minWidth: 0, color: "#fff", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.cliente}<span style={{ color: TENUE, fontWeight: 500 }}> · {[e.calle, celu ? e.localidad : ""].filter(Boolean).join(", ")}</span></span>
        {detalle && <span style={{ flexShrink: 0, order: apretado ? 6 : 0, flexBasis: apretado ? "100%" : "auto", boxSizing: "border-box", paddingLeft: apretado && !celu ? 222 : 0, color: VIOLETA, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{detalle}</span>}
        {!celu && <span style={{ flexShrink: 0, color: TENUE, fontWeight: 500 }}>{e.localidad || ""}</span>}
        <span style={{ flexShrink: 0, marginLeft: celu ? "auto" : 0, color: GOLD_LIGHT, display: "inline-flex", alignSelf: "center" }}><Lapiz /></span>
      </div>
    );
  };
  const hayRetiros = d.sin_cargar.some((e) => e.base === "retiro");
  const envioFila = (e) => (
    <div key={`${e.base}${e.codigo}`} style={{ ...fila, flexWrap: celu ? "wrap" : "nowrap" }}>
      <span style={{ width: celu ? "auto" : 112, flexShrink: 0, color: e.franja ? "#fff" : APAGADO, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{e.franja || "sin horario"}</span>
      <span style={{ ...mono(e.base), width: celu ? "auto" : 78, marginLeft: celu ? "auto" : 0 }}>{e.codigo}</span>
      <span style={{ flex: celu ? "1 1 100%" : 1, minWidth: 0, color: "#fff", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.cliente}{celu && e.localidad ? <span style={{ color: TENUE, fontWeight: 500 }}> · {e.localidad}</span> : null}</span>
      {!celu && <span style={{ flexShrink: 0, color: TENUE, fontWeight: 500 }}>{e.localidad || ""}</span>}
      {!celu && hayRetiros && <span aria-hidden="true" style={{ width: 13, flexShrink: 0 }} />}
    </div>
  );

  const paraRepartir = (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 32 }}>
        <h3 style={rotulo}>Para repartir{d.sin_cargar.length > 0 && <span style={cuentaChica}>{cuenta(d.sin_cargar)}</span>}</h3>
        {form !== "retiro" && <button style={{ ...btn(true), height: 32, padding: "0 13px" }} onClick={() => setForm("retiro")}>+ Retiro</button>}
      </div>
      {form === "retiro" && <div style={{ marginTop: 12 }}><FormRetiro guardando={guardando} onCancelar={() => setForm(null)} onGuardar={async (f) => { if (await hacer({ accion: "retiro", ...f }, "Retiro cargado")) setForm(null); }} /></div>}
      {d.sin_cargar.length === 0 && <div style={{ color: TENUE, fontSize: 13.5, padding: "12px 0 14px" }}>No hay nada coordinado sin cargar.</div>}
      {[...porDia.entries()].map(([k, lista]) => (
        <div key={k || "sin"} style={{ margin: "14px 0 18px" }}>
          <div style={{ fontSize: celu ? 15 : 16, fontWeight: 800, letterSpacing: "-0.01em", color: k && k < hoy ? "#fca5a5" : "#fff", marginBottom: 6 }}>{tituloDia(k)}</div>
          {lista.map((e) => (e.base === "retiro" ? retiroFila(e) : envioFila(e)))}
        </div>
      ))}
    </>
  );

  const losViajes = (repId) => {
    const base = repId ? terminados.filter((v) => v.repartidor_id === repId) : terminados, sp = base.filter((v) => !v.pagado_at), viajes = soloSinPagar ? sp : base;
    return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", minHeight: 32 }}>
        <h3 style={rotulo}>Viajes</h3>
        {base.length > 0 && <div style={{ display: "flex", gap: 20 }}>{filtro(!soloSinPagar, "Todos", () => setSoloSinPagar(false))}{filtro(soloSinPagar, `Sin pagar${sp.length ? ` · ${sp.length}` : ""}`, () => setSoloSinPagar(true))}</div>}
      </div>
      {viajes.length === 0 && <div style={{ color: TENUE, fontSize: 13.5, padding: "12px 0 14px" }}>{base.length === 0 ? "Todavía no hay viajes terminados." : "No hay viajes sin pagar."}</div>}
      <div style={{ marginTop: viajes.length ? 8 : 0 }}>
        {viajes.map((v, i) => {
          const r = porId[v.repartidor_id], rendir = rendirTxt(rendirDe(v)), entregas = v.paradas.filter((p) => p.estado === "entregado" && p.base !== "retiro").length, retirados = v.paradas.filter((p) => p.estado === "entregado" && p.base === "retiro").length, on = abierto === v.id;
          const cobroAlgo = v.paradas.some((p) => (p.cobros || []).some((c) => c.metodo === "efectivo"));
          const trozos = [entregas || !retirados ? cuantos(entregas, "entrega", "entregas") : "", retirados ? cuantos(retirados, "retiro", "retiros") : "", `${plata(v.km_final, 1)} km${v.km_manual != null ? " (corregido)" : ""}${v.pago_manual_ars != null ? "" : ` × $ ${plata(v.tarifa_km_ars)}`}`, v.pago_manual_ars != null ? "monto a mano" : ""].filter(Boolean);
          const accion = v.pagado_at
            ? <button style={{ ...enlace(TENUE), justifyContent: "flex-end" }} disabled={guardando} onClick={async () => { if (await confirmDialog("¿Marcar este viaje como no pagado? Se saca el flete local que se había anotado en las operaciones.", { title: "Deshacer pago", confirmText: "Deshacer" })) hacer({ accion: "pagado", viaje_id: v.id, si: false }, "Marcado sin pagar"); }}>✓ Pagado{v.pago_metodo === "transferencia" ? " · transf." : ""}</button>
            : pagando === v.id
              ? <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                  <button style={btn(true)} disabled={guardando} onClick={async () => { if (await hacer({ accion: "pagado", viaje_id: v.id, si: true, metodo: "efectivo" }, "Viaje pagado y anotado en las operaciones")) setPagando(null); }}>Efectivo</button>
                  <button style={btn(true)} disabled={guardando} onClick={async () => { if (await hacer({ accion: "pagado", viaje_id: v.id, si: true, metodo: "transferencia" }, "Viaje pagado y anotado en las operaciones")) setPagando(null); }}>Transferencia</button>
                  <button style={{ ...enlace(TENUE), padding: "0 6px" }} disabled={guardando} onClick={() => setPagando(null)} aria-label="Cancelar">✕</button>
                </span>
              : <button style={btn(true)} disabled={guardando} onClick={() => setPagando(v.id)}>Pagar</button>;
          return (
            <div key={v.id} style={{ borderTop: i === 0 ? "none" : "1px solid rgba(255,255,255,0.05)", padding: "12px 0" }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: celu ? "8px 12px" : "8px 18px" }}>
                <button onClick={() => setAbierto(on ? null : v.id)} aria-expanded={on} style={{ flex: celu ? "1 1 100%" : "1 1 250px", minWidth: 0, display: "flex", alignItems: "baseline", gap: celu ? 10 : 14, textAlign: "left", background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", color: "#fff" }}>
                  <span style={{ width: celu ? "auto" : 98, flexShrink: 0, fontSize: 14.5, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}><span aria-hidden="true" style={{ display: "inline-block", width: 10, marginRight: 8, textAlign: "center", color: APAGADO, transform: on ? "rotate(90deg)" : "none", transition: "transform 150ms" }}>›</span>{fecha(v.fecha)}</span>
                  <span style={{ minWidth: 0, fontSize: 13, color: TENUE, fontVariantNumeric: "tabular-nums", lineHeight: 1.5 }}>
                    {!repId && <><span style={{ whiteSpace: "nowrap" }}><span aria-hidden="true" style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, marginRight: 7, background: tonoDe[v.repartidor_id] || APAGADO }} /><span style={{ color: "#fff", fontWeight: 700, fontSize: 14 }}>{r?.nombre || "—"}</span>{r?.prueba ? <span style={{ ...chip("#fbbf24"), marginLeft: 8 }}>PRUEBA</span> : null} ·</span>{" "}</>}
                    {trozos.map((t, n) => <span key={t}><span style={{ whiteSpace: "nowrap" }}>{t}{n < trozos.length - 1 || rendir ? " ·" : ""}</span>{" "}</span>)}
                    {rendir ? <span style={{ whiteSpace: "nowrap", color: "#fbbf24", fontWeight: 700 }}>rendir {rendir}</span> : null}
                  </span>
                </button>
                <div style={{ flex: celu ? 1 : "0 0 auto", minWidth: celu ? 0 : 104, textAlign: celu ? "left" : "right", paddingLeft: celu ? 14 : 0, fontSize: 17, fontWeight: 800, letterSpacing: "-0.01em", color: v.pagado_at ? TENUE : "#fff", fontVariantNumeric: "tabular-nums" }}>{v.pagado_at ? <>$ {plata(v.pago_final)}</> : <Tarifa valor={v.pago_final} etiqueta="Monto del viaje" estilo={{ font: "inherit", color: "#fff", letterSpacing: "inherit" }} onGuardar={(t) => hacer({ accion: "monto", viaje_id: v.id, monto: t }, "Monto del viaje guardado")} />}</div>
                <div style={{ display: "flex", justifyContent: "flex-end", minWidth: celu ? 0 : 124 }}>{accion}</div>
              </div>
              {on && (
                <div style={{ margin: "12px 0 6px", paddingLeft: celu ? 12 : 16, borderLeft: "2px solid rgba(232,208,152,0.22)" }}>
                  {v.paradas.map((p) => paradaFila(p, apretado))}
                  <div data-enter-scope style={{ display: "flex", flexWrap: "wrap", gap: "10px 20px", alignItems: "flex-end", marginTop: 14 }}>
                    <label style={{ width: 130 }}><span style={rot}>Km del viaje</span><input style={{ ...inp, height: 36 }} inputMode="decimal" value={km[v.id] ?? String(v.km_final).replace(".", ",")} onChange={(e) => setKm((p) => ({ ...p, [v.id]: e.target.value.replace(/[^\d.,]/g, "") }))} /></label>
                    <button style={btn(false)} disabled={guardando || km[v.id] == null} onClick={async () => { if (await hacer({ accion: "km", viaje_id: v.id, km: km[v.id] }, "Kilómetros corregidos")) setKm((p) => { const n = { ...p }; delete n[v.id]; return n; }); }}>Guardar km</button>
                    {v.km_manual != null && <button style={{ ...enlace(), minHeight: 36 }} disabled={guardando} onClick={() => hacer({ accion: "km", viaje_id: v.id, km: "" }, `Volvió a ${plata(v.km, 1)} km`)}>Usar los {plata(v.km, 1)} km medidos</button>}
                    {v.pago_manual_ars != null && !v.pagado_at && <button style={{ ...enlace(), minHeight: 36 }} disabled={guardando} onClick={() => hacer({ accion: "monto", viaje_id: v.id, monto: "" }, "Volvió al cálculo por km")}>Calcular por km</button>}
                    {cobroAlgo && (rendir
                      ? <button style={btn(true)} disabled={guardando} onClick={() => hacer({ accion: "rendido", viaje_id: v.id, si: true }, "Efectivo rendido")}>Rindió el efectivo</button>
                      : <button style={{ ...enlace(TENUE), minHeight: 36 }} disabled={guardando} onClick={() => hacer({ accion: "rendido", viaje_id: v.id, si: false }, "Marcado sin rendir")}>✓ Rendido</button>)}
                    {r?.prueba && <button style={{ ...enlace("#f87171"), minHeight: 36 }} disabled={guardando} onClick={() => hacer({ accion: "borrar_viaje", viaje_id: v.id }, "Viaje borrado")}>Borrar</button>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
    );
  };

  const todos = dosCol ? (
    <div style={{ display: "flex", alignItems: "flex-start", marginTop: 30 }}>
      <div style={{ flex: "1 1 0", minWidth: 0, paddingRight: 36 }}>{paraRepartir}</div>
      <div style={{ flex: "1.12 1 0", minWidth: 0, paddingLeft: 36, borderLeft: LINEA }}>{enLaCalle}{losViajes()}</div>
    </div>
  ) : (
    <>
      <div style={{ marginTop: celu ? 22 : 30 }}>{paraRepartir}</div>
      <div style={{ borderTop: LINEA, marginTop: 6, paddingTop: celu ? 20 : 26 }}>{enLaCalle}{losViajes()}</div>
    </>
  );
  return (
    <div>
      {solapas}
      {form === "nuevo" && <div style={{ marginTop: 16 }}><FormRepartidor guardando={guardando} onCancelar={() => setForm(null)} onGuardar={async (f) => { if (await hacer({ accion: "repartidor", ...f }, "Repartidor creado")) setForm(null); }} /></div>}
      {reps.length === 0 && form !== "nuevo" && <div style={{ color: TENUE, fontSize: 14, padding: "14px 0 0" }}>Todavía no hay repartidores.</div>}
      <div key={elegido ? elegido.id : "todos"}>{elegido ? pantallaDe(elegido) : todos}</div>
    </div>
  );
}
