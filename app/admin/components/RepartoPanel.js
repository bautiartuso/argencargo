"use client";
// Reparto (13/11/2026): lado del dueño de la app de los fletes locales (Argencargo + MyBox).
// Rehecho el 11/12/2026 sin cajas: cada repartidor arriba con sus tres números (valor por km, que se
// cambia tocándolo, lo que se le debe y el efectivo que tiene para rendir), después lo que hay para
// repartir agrupado por día, lo que está en la calle y los viajes terminados.
import { useEffect, useState, useCallback, useRef } from "react";
import { toast, confirmDialog } from "../../../lib/ui";

const GOLD = "#B8956A", GOLD_LIGHT = "#E8D098", VERDE_MB = "#8BEA3A";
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
const MOTIVOS = { no_estaba: "no había nadie", direccion: "dirección mal", rechazo: "no lo quiso recibir", sin_pago: "no tenía el pago", otro: "otro motivo" };
const useEsCelu = (ancho = 760) => { const [c, setC] = useState(false); useEffect(() => { const f = () => setC(window.innerWidth < ancho); f(); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, [ancho]); return c; };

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
function Tarifa({ valor, onGuardar, estilo }) {
  const [txt, setTxt] = useState(null);
  const ref = useRef(null), cancelado = useRef(false);
  const editando = txt != null;
  useEffect(() => { if (editando) { ref.current?.focus(); ref.current?.select(); } }, [editando]);
  const cerrar = () => { const t = txt; setTxt(null); if (cancelado.current) { cancelado.current = false; return; } if (t != null && t.trim() !== "" && aNumero(t) !== Number(valor || 0)) onGuardar(t); };
  if (!editando) return (
    <button type="button" onClick={() => setTxt(plata(valor, Number(valor) % 1 ? 2 : 0))} aria-label="Cambiar el valor por kilómetro" style={{ ...estilo, display: "inline-flex", alignItems: "center", gap: 8, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit" }}>$ {plata(valor, Number(valor) % 1 ? 2 : 0)}<Lapiz /></button>
  );
  return (
    <span style={{ ...estilo, display: "inline-flex", alignItems: "baseline", gap: 6 }}>$
      <input ref={ref} value={txt} inputMode="decimal" aria-label="Pesos por kilómetro" onChange={(e) => setTxt(e.target.value.replace(/[^\d.,]/g, ""))} onBlur={cerrar}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } else if (e.key === "Escape") { e.preventDefault(); cancelado.current = true; e.currentTarget.blur(); } }}
        style={{ width: `${Math.max(4, txt.length + 1)}ch`, font: "inherit", color: "#fff", background: "transparent", border: "none", borderBottom: `2px solid ${GOLD}`, borderRadius: 0, outline: "none", padding: 0, margin: 0 }} />
    </span>
  );
}

function FormRepartidor({ inicial, onGuardar, onCancelar, onBorrar, guardando }) {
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
        {onBorrar && <button style={{ ...enlace("#f87171"), marginLeft: "auto" }} disabled={guardando} onClick={onBorrar}>Borrar repartidor</button>}
      </div>
    </div>
  );
}

export default function RepartoPanel({ token }) {
  const celu = useEsCelu();
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null); // "nuevo" | id
  const [abierto, setAbierto] = useState(null); // viaje desplegado
  const [km, setKm] = useState({}); // viaje_id → texto en edición
  const [guardando, setGuardando] = useState(false);
  const [pagando, setPagando] = useState(null); // viaje al que se le está eligiendo cómo se pagó
  const [soloSinPagar, setSoloSinPagar] = useState(false);

  const pedir = useCallback(async (cuerpo) => {
    const r = await fetch("/api/reparto/admin", { method: cuerpo ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, ...(cuerpo ? { "Content-Type": "application/json" } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined, cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "No se pudo");
    if (j.repartidores) setD(j);
    return j;
  }, [token]);
  useEffect(() => { pedir().catch((e) => setError(e.message)); }, [pedir]);
  const hacer = async (cuerpo, ok) => { setGuardando(true); try { const j = await pedir(cuerpo); if (j.aviso) toast(j.aviso, "error"); else if (ok) toast(ok); return true; } catch (e) { toast(e.message, "error"); return false; } finally { setGuardando(false); } };

  if (error) return <div style={{ color: "#fca5a5", fontSize: 14, padding: "8px 0" }}>{error}</div>;
  if (!d) return <div style={{ color: TENUE, fontSize: 14, padding: "8px 0" }}>Cargando…</div>;

  const reps = d.repartidores, porId = Object.fromEntries(reps.map((r) => [r.id, r]));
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
    return { rendir: rendirTxt(t), debe: suyos.filter((v) => v.estado === "terminado" && !v.pagado_at).reduce((a, v) => a + v.pago_final, 0) };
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

  const seccion = { borderTop: LINEA, padding: celu ? "20px 0 6px" : "26px 0 8px" };
  const numero = { fontSize: celu ? 19 : 28, fontWeight: 800, letterSpacing: "-0.02em", color: "#fff", fontVariantNumeric: "tabular-nums", lineHeight: 1.1 };
  // Un número con su rótulo: en la compu el número arriba y el rótulo abajo; en el celu, una fila.
  const Dato = ({ titulo, children, extra }) => celu
    ? <div style={{ borderTop: LINEA, padding: extra ? "0 0 12px" : 0 }}><div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 46 }}><span style={{ fontSize: 12.5, fontWeight: 600, color: TENUE, flexShrink: 0 }}>{titulo}</span><span style={{ textAlign: "right", whiteSpace: "nowrap" }}>{children}</span></div>{extra}</div>
    : <div style={{ minWidth: 150 }}><div style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 36 }}>{children}{extra}</div><div style={{ marginTop: 6, fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: TENUE }}>{titulo}</div></div>;

  const paradaFila = (p) => (
    <div key={p.id} style={{ display: "flex", flexWrap: celu ? "wrap" : "nowrap", gap: celu ? "2px 10px" : 12, alignItems: "baseline", padding: "9px 0", borderTop: "1px solid rgba(255,255,255,0.05)", fontSize: 13 }}>
      <span style={{ width: 14, flexShrink: 0, fontWeight: 800, color: p.estado === "entregado" ? "#4ade80" : p.estado === "no_entregado" ? "#f87171" : APAGADO }}>{p.estado === "entregado" ? "✓" : p.estado === "no_entregado" ? "✕" : "·"}</span>
      <span style={{ ...mono(p.base), width: celu ? "auto" : 78 }}>{p.operation_code}</span>
      <span style={{ flex: celu ? "1 1 100%" : 1, order: celu ? 5 : 0, minWidth: 0, paddingLeft: celu ? 24 : 0, color: "#fff", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.datos?.cliente}<span style={{ color: TENUE, fontWeight: 500 }}> · {p.datos?.calle}{p.datos?.localidad ? `, ${p.datos.localidad}` : ""}</span></span>
      <span style={{ flexShrink: 0, marginLeft: celu ? "auto" : 0, textAlign: "right", color: p.estado === "no_entregado" ? "#fca5a5" : p.cobros?.length ? "#fbbf24" : TENUE, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
        {p.estado === "cargado" ? `${p.datos?.franja || ""}` : p.estado === "no_entregado" ? MOTIVOS[p.motivo] || "no entregado" : p.cobros?.length ? `cobró ${cobroTxt(p.cobros)}${p.anotado?.ok && !p.anotado.a_mano ? " ✓" : ""}` : p.datos?.pagado ? "ya paga" : "sin cobrar"}
        {p.resuelto_at ? <span style={{ color: APAGADO, fontWeight: 500 }}> · {hora(p.resuelto_at)}</span> : null}
      </span>
      {p.cobros?.length > 0 && p.anotado && !p.anotado.ok && <span style={{ display: "inline-flex", gap: 12, alignItems: "center", flexShrink: 0, order: celu ? 6 : 0, paddingLeft: celu ? 24 : 0 }}>
        <span style={chip("#f87171")} title={p.anotado.motivo}>SIN ANOTAR</span>
        <button disabled={guardando} onClick={() => hacer({ accion: "anotar", parada_id: p.id }, "Cobro anotado en la operación")} style={{ ...enlace(), fontSize: 12.5, minHeight: 24 }}>Reintentar</button>
        <button disabled={guardando} onClick={() => hacer({ accion: "anotar", parada_id: p.id, a_mano: true }, "Listo")} style={{ ...enlace(), fontSize: 12.5, minHeight: 24 }}>Ya lo cargué</button>
      </span>}
      {p.foto_path && <button onClick={async () => { try { const j = await pedir({ accion: "foto", parada_id: p.id }); window.open(j.url, "_blank", "noopener"); } catch (e) { toast(e.message, "error"); } }} style={{ ...enlace(), fontSize: 12.5, minHeight: 24, flexShrink: 0, order: celu ? 7 : 0 }}>Foto</button>}
    </div>
  );

  const viajes = soloSinPagar ? sinPagar : terminados;
  const filtro = (activo, texto, onClick) => <button type="button" onClick={onClick} aria-pressed={activo} style={{ ...enlace(activo ? "#fff" : TENUE), minHeight: 28, fontSize: 12.5, borderBottom: `2px solid ${activo ? GOLD : "transparent"}`, borderRadius: 0 }}>{texto}</button>;

  return (
    <div style={{ maxWidth: 1080 }}>
      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: celu ? 16 : 22, marginBottom: celu ? 4 : 0, minHeight: 32 }}>
        {!d.mybox && <span style={chip("#f87171")}>MyBox sin conectar</span>}
        {form !== "nuevo" && <button style={enlace()} onClick={() => setForm("nuevo")}>+ Repartidor</button>}
        <button style={enlace(TENUE)} onClick={() => pedir().catch((e) => toast(e.message, "error"))}>Actualizar</button>
      </div>

      {form === "nuevo" && <FormRepartidor guardando={guardando} onCancelar={() => setForm(null)} onGuardar={async (f) => { if (await hacer({ accion: "repartidor", ...f }, "Repartidor creado")) setForm(null); }} />}
      {reps.length === 0 && form !== "nuevo" && <div style={{ color: TENUE, fontSize: 14, padding: "4px 0 26px" }}>Todavía no hay repartidores.</div>}
      {reps.map((r, i) => {
        if (form === r.id) return <FormRepartidor key={r.id} inicial={r} guardando={guardando} onCancelar={() => setForm(null)} onGuardar={async (f) => { if (await hacer({ accion: "repartidor", id: r.id, ...f }, "Guardado")) setForm(null); }}
          onBorrar={async () => { if (await confirmDialog(`¿Borrar a ${r.nombre}? Su link deja de funcionar.`, { title: "Borrar repartidor", confirmText: "Borrar" })) { if (await hacer({ accion: "borrar_repartidor", id: r.id }, "Repartidor borrado")) setForm(null); } }} />;
        const s = saldo(r);
        return (
          <div key={r.id} style={{ padding: `${i === 0 ? 0 : celu ? 20 : 26}px 0 ${celu ? 18 : 26}px`, borderTop: i === 0 ? "none" : LINEA, marginTop: i === 0 && !celu && form !== "nuevo" ? -32 : 0, opacity: r.activo ? 1 : 0.55 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", minHeight: 32, paddingRight: celu ? 0 : 220 }}>
              <h2 style={{ margin: 0, fontSize: celu ? 24 : 30, fontWeight: 800, letterSpacing: "-0.025em", color: "#fff", lineHeight: 1.05 }}>{r.nombre}</h2>
              {r.prueba && <span style={chip("#fbbf24")}>PRUEBA</span>}{!r.activo && <span style={chip("#94a3b8")}>INACTIVO</span>}
            </div>
            <div style={{ display: "flex", flexDirection: celu ? "column" : "row", flexWrap: "wrap", gap: celu ? 0 : "20px 64px", marginTop: celu ? 12 : 22, borderBottom: celu ? LINEA : "none" }}>
              <Dato titulo={`Por km${r.cuenta_vuelta ? "" : " · sin la vuelta"}`}><Tarifa valor={r.tarifa_km_ars} estilo={numero} onGuardar={(t) => hacer({ accion: "tarifa", id: r.id, tarifa_km_ars: t }, "Valor por km guardado")} /></Dato>
              <Dato titulo="Se le debe"><span style={{ ...numero, color: s.debe > 0 ? GOLD_LIGHT : APAGADO }}>$ {plata(s.debe)}</span></Dato>
              <Dato titulo="Tiene para rendir" extra={s.rendir ? <button style={{ ...btn(true), height: celu ? 42 : 32, padding: "0 12px", width: celu ? "100%" : "auto", fontSize: celu ? 13.5 : 12.5 }} disabled={guardando} onClick={async () => { if (await confirmDialog(`¿${r.nombre} te entregó ${s.rendir}?`, { title: "Rendición", confirmText: "Me lo entregó" })) hacer({ accion: "rendido", repartidor_id: r.id }, "Rendición anotada"); }}>Me lo entregó</button> : null}>
                <span style={{ ...numero, ...(celu && s.rendir.length > 12 ? { fontSize: 16 } : {}), color: s.rendir ? "#fbbf24" : APAGADO }}>{s.rendir || "—"}</span>
              </Dato>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: celu ? "0 20px" : "4px 26px", marginTop: celu ? 6 : 18 }}>
              <button style={{ ...enlace(), minHeight: celu ? 40 : 32 }} onClick={() => { navigator.clipboard?.writeText(link(r)); toast("Link copiado"); }}>Copiar link</button>
              {r.telefono && <a style={{ ...enlace(), minHeight: celu ? 40 : 32 }} href={`https://wa.me/${String(r.telefono).replace(/\D/g, "")}?text=${encodeURIComponent(`Hola ${r.nombre}! Este es tu link del reparto: ${link(r)}`)}`} target="_blank" rel="noreferrer">{celu ? "WhatsApp" : "Mandar por WhatsApp"}</a>}
              <button style={{ ...enlace(), minHeight: celu ? 40 : 32 }} onClick={() => setForm(r.id)}>Editar</button>
              <button style={{ ...enlace(TENUE), minHeight: celu ? 40 : 32 }} onClick={async () => { if (await confirmDialog(`¿Darle un link nuevo a ${r.nombre}? El que tiene ahora deja de funcionar.`, { title: "Link nuevo", confirmText: "Link nuevo" })) hacer({ accion: "link", id: r.id }, "Link nuevo generado"); }}>Link nuevo</button>
            </div>
          </div>
        );
      })}

      {enCalle.length > 0 && (
        <div style={seccion}>
          <h3 style={rotulo}>En la calle</h3>
          {enCalle.map((v) => {
            const hechas = v.paradas.filter((p) => p.estado !== "cargado").length;
            return (
              <div key={v.id} style={{ margin: "14px 0 16px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, marginBottom: 6 }}>
                  <div style={{ fontSize: 17, fontWeight: 800, color: "#fff", letterSpacing: "-0.01em" }}>{porId[v.repartidor_id]?.nombre || "—"}<span style={{ color: TENUE, fontWeight: 600, fontSize: 13.5, marginLeft: 10, fontVariantNumeric: "tabular-nums" }}>{hechas} de {v.paradas.length}</span></div>
                  {(porId[v.repartidor_id]?.prueba || hechas === 0) && <button style={enlace(TENUE)} onClick={async () => { if (await confirmDialog("¿Borrar este viaje? Los envíos vuelven a quedar para cargar.", { title: "Borrar viaje", confirmText: "Borrar" })) hacer({ accion: "borrar_viaje", viaje_id: v.id }, "Viaje borrado"); }}>Borrar</button>}
                </div>
                {v.paradas.map(paradaFila)}
              </div>
            );
          })}
        </div>
      )}

      <div style={seccion}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
          <h3 style={rotulo}>Para repartir</h3>
          {d.sin_cargar.length > 0 && <span style={{ fontSize: 12.5, fontWeight: 600, color: TENUE, fontVariantNumeric: "tabular-nums" }}>{d.sin_cargar.length} {d.sin_cargar.length === 1 ? "envío" : "envíos"}</span>}
        </div>
        {d.sin_cargar.length === 0 && <div style={{ color: TENUE, fontSize: 13.5, padding: "12px 0 14px" }}>No hay envíos coordinados sin cargar.</div>}
        {[...porDia.entries()].map(([k, lista]) => (
          <div key={k || "sin"} style={{ margin: "16px 0 18px" }}>
            <div style={{ fontSize: celu ? 15 : 16, fontWeight: 800, letterSpacing: "-0.01em", color: k && k < hoy ? "#fca5a5" : "#fff", marginBottom: 6 }}>{tituloDia(k)}</div>
            {lista.map((e) => (
              <div key={`${e.base}${e.codigo}`} style={{ display: "flex", flexWrap: celu ? "wrap" : "nowrap", gap: celu ? "2px 12px" : 16, alignItems: "baseline", padding: "10px 0", borderTop: "1px solid rgba(255,255,255,0.05)", fontSize: 13.5 }}>
                <span style={{ width: celu ? "auto" : 112, flexShrink: 0, color: e.franja ? "#fff" : APAGADO, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{e.franja || "sin horario"}</span>
                <span style={{ ...mono(e.base), width: celu ? "auto" : 78, marginLeft: celu ? "auto" : 0 }}>{e.codigo}</span>
                <span style={{ flex: celu ? "1 1 100%" : 1, minWidth: 0, color: "#fff", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.cliente}{celu && e.localidad ? <span style={{ color: TENUE, fontWeight: 500 }}> · {e.localidad}</span> : null}</span>
                {!celu && <span style={{ flexShrink: 0, color: TENUE, fontWeight: 500 }}>{e.localidad || ""}</span>}
              </div>
            ))}
          </div>
        ))}
      </div>

      <div style={seccion}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <h3 style={rotulo}>Viajes</h3>
          {terminados.length > 0 && <div style={{ display: "flex", gap: 20 }}>{filtro(!soloSinPagar, "Todos", () => setSoloSinPagar(false))}{filtro(soloSinPagar, `Sin pagar${sinPagar.length ? ` · ${sinPagar.length}` : ""}`, () => setSoloSinPagar(true))}</div>}
        </div>
        {viajes.length === 0 && <div style={{ color: TENUE, fontSize: 13.5, padding: "12px 0 14px" }}>{terminados.length === 0 ? "Todavía no hay viajes terminados." : "No hay viajes sin pagar."}</div>}
        <div style={{ marginTop: viajes.length ? 10 : 0 }}>
          {viajes.map((v, i) => {
            const r = porId[v.repartidor_id], rendir = rendirTxt(rendirDe(v)), entregas = v.paradas.filter((p) => p.estado === "entregado").length, on = abierto === v.id;
            const cobroAlgo = v.paradas.some((p) => (p.cobros || []).some((c) => c.metodo === "efectivo"));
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
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: celu ? "8px 12px" : "8px 20px" }}>
                  <button onClick={() => setAbierto(on ? null : v.id)} aria-expanded={on} style={{ flex: celu ? "1 1 100%" : "1 1 260px", minWidth: 0, display: "flex", alignItems: "baseline", gap: celu ? 10 : 16, textAlign: "left", background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", color: "#fff" }}>
                    <span style={{ width: celu ? "auto" : 104, flexShrink: 0, fontSize: 14.5, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}><span aria-hidden="true" style={{ display: "inline-block", width: 10, marginRight: 8, textAlign: "center", color: APAGADO, transform: on ? "rotate(90deg)" : "none", transition: "transform 150ms" }}>›</span>{fecha(v.fecha)}</span>
                    <span style={{ minWidth: 0, fontSize: 13, color: TENUE, fontVariantNumeric: "tabular-nums", lineHeight: 1.45 }}><span style={{ color: "#fff", fontWeight: 700, fontSize: 14 }}>{r?.nombre || "—"}</span>{r?.prueba ? <span style={{ ...chip("#fbbf24"), marginLeft: 8 }}>PRUEBA</span> : null} · {entregas} {entregas === 1 ? "entrega" : "entregas"} · {plata(v.km_final, 1)} km{v.km_manual != null ? " (corregido)" : ""} × $ {plata(v.tarifa_km_ars)}{rendir ? <span style={{ color: "#fbbf24", fontWeight: 700 }}> · rendir {rendir}</span> : null}</span>
                  </button>
                  <div style={{ flex: celu ? 1 : "0 0 auto", minWidth: celu ? 0 : 120, textAlign: celu ? "left" : "right", paddingLeft: celu ? 14 : 0, fontSize: 17, fontWeight: 800, letterSpacing: "-0.01em", color: v.pagado_at ? TENUE : "#fff", fontVariantNumeric: "tabular-nums" }}>$ {plata(v.pago_final)}</div>
                  <div style={{ display: "flex", justifyContent: "flex-end", minWidth: celu ? 0 : 150 }}>{accion}</div>
                </div>
                {on && (
                  <div style={{ margin: "12px 0 6px", paddingLeft: celu ? 12 : 16, borderLeft: "2px solid rgba(232,208,152,0.22)" }}>
                    {v.paradas.map(paradaFila)}
                    <div data-enter-scope style={{ display: "flex", flexWrap: "wrap", gap: "10px 20px", alignItems: "flex-end", marginTop: 14 }}>
                      <label style={{ width: 130 }}><span style={rot}>Km del viaje</span><input style={{ ...inp, height: 36 }} inputMode="decimal" value={km[v.id] ?? String(v.km_final).replace(".", ",")} onChange={(e) => setKm((p) => ({ ...p, [v.id]: e.target.value.replace(/[^\d.,]/g, "") }))} /></label>
                      <button style={btn(false)} disabled={guardando || km[v.id] == null} onClick={async () => { if (await hacer({ accion: "km", viaje_id: v.id, km: km[v.id] }, "Kilómetros corregidos")) setKm((p) => { const n = { ...p }; delete n[v.id]; return n; }); }}>Guardar km</button>
                      {v.km_manual != null && <button style={{ ...enlace(), minHeight: 36 }} disabled={guardando} onClick={() => hacer({ accion: "km", viaje_id: v.id, km: "" }, `Volvió a ${plata(v.km, 1)} km`)}>Usar los {plata(v.km, 1)} km medidos</button>}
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
      </div>
    </div>
  );
}
