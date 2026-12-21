"use client";
// CRM → Herramientas → Etiquetado LCL (15/12/2026). Las etiquetas que el proveedor pega afuera de cada
// caja en los marítimos LCL/FCL. Acá aparecen solas las operaciones LCL/FCL recién creadas (las que nacen
// cuando el cliente toca «Avanzar» en el presupuesto, o las cargadas a mano). Por cada una: se sube el
// packing (Excel, PDF o foto) y lo lee la IA, o se cargan las cajas a mano; «Generar» numera los SKU
// (uno por producto, AC-00001 en adelante) y baja un zip con «Outside labels.pdf» (una etiqueta de
// 100 × 150 mm por caja), la guía en chino para el proveedor (qué SKU es cada producto y qué números de
// bulto le tocan) y el PDF de la dirección de envío.
import { useState, useEffect, useCallback, useRef } from "react";
import { C, Btn, Titulo, Cargando, Vacio, Fila, Codigo, Volver, Opciones, inp } from "../gi/_base";
import { api, fechaCorta, Accion } from "./_comun";
import { toast, confirmDialog } from "../../lib/ui";
import { comprimirImagen } from "../../lib/img";

const RUTA = "/api/crm/etiquetado";
const CAJA_VACIA = { n: "1", qty: "", largo: "", ancho: "", alto: "", peso: "" };
const num = (v) => { const n = Number(String(v ?? "").replace(",", ".")); return isFinite(n) && n > 0 ? n : 0; };
const txt = (v) => (v == null || v === 0 ? "" : String(v));
const aTexto = (ps) => (ps || []).map((p) => ({ sku: p.sku || "", descripcion: p.descripcion || "", cajas: (p.cajas?.length ? p.cajas : [CAJA_VACIA]).map((c) => ({ n: txt(c.n) || "1", qty: txt(c.qty), largo: txt(c.largo), ancho: txt(c.ancho), alto: txt(c.alto), peso: txt(c.peso) })) }));
const aNumeros = (ps) => ps.map((p) => ({ sku: p.sku || "", descripcion: p.descripcion.trim(), cajas: p.cajas.map((c) => ({ n: Math.round(num(c.n)), qty: Math.round(num(c.qty)), largo: num(c.largo), ancho: num(c.ancho), alto: num(c.alto), peso: num(c.peso) })).filter((c) => c.n > 0) }));
const cajasDe = (p) => p.cajas.reduce((s, c) => s + Math.round(num(c.n)), 0);
const base64De = (file) => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => mal(new Error("No se pudo leer el archivo")); r.readAsDataURL(file); });

async function bajarZip(opId) {
  const r = await fetch(`${RUTA}?zip=${opId}`, { cache: "no-store" });
  if (!r.ok) { const e = await r.json().catch(() => ({})); toast(e.error || "No se pudo descargar", "error"); return false; }
  const blob = await r.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = decodeURIComponent(r.headers.get("x-nombre") || "Etiquetas.zip");
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return true;
}

// Botón que abre el selector de archivos (el control nativo queda oculto).
function Subir({ children, accept, onArchivo, disabled, v = "sec", small }) {
  const ref = useRef(null);
  return <>
    <input ref={ref} type="file" accept={accept} style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onArchivo(f); }} />
    <Btn v={v} small={small} disabled={disabled} onClick={() => ref.current?.click()}>{children}</Btn>
  </>;
}

const rotulo = { fontSize: 10, fontWeight: 800, color: C.mute, textTransform: "uppercase", letterSpacing: "0.08em" };
const chico = { ...inp, padding: "8px 10px", fontSize: 13.5, textAlign: "right", fontVariantNumeric: "tabular-nums" };

function Editor({ op, direcciones, movil, onVolver, onCambio }) {
  const [ps, setPs] = useState(() => aTexto(op.productos));
  const [dir, setDir] = useState(op.direccion && direcciones.includes(op.direccion) ? op.direccion : direcciones[0] || "");
  const [ocupado, setOcupado] = useState("");
  const [generada, setGenerada] = useState(!!op.generada_at);
  const total = ps.reduce((s, p) => s + cajasDe(p), 0);

  const prod = (i, cambio) => setPs((x) => x.map((p, k) => (k === i ? { ...p, ...cambio } : p)));
  const caja = (i, j, campo, valor) => setPs((x) => x.map((p, k) => (k === i ? { ...p, cajas: p.cajas.map((c, m) => (m === j ? { ...c, [campo]: valor.replace(/[^0-9.,]/g, "") } : c)) } : p)));
  const masCaja = (i) => setPs((x) => x.map((p, k) => (k === i ? { ...p, cajas: [...p.cajas, { ...CAJA_VACIA }] } : p)));
  const menosCaja = (i, j) => setPs((x) => x.map((p, k) => (k === i ? { ...p, cajas: p.cajas.length > 1 ? p.cajas.filter((_, m) => m !== j) : [{ ...CAJA_VACIA }] } : p)));
  const masProducto = () => setPs((x) => [...x, { sku: "", descripcion: "", cajas: [{ ...CAJA_VACIA }] }]);
  const menosProducto = (i) => setPs((x) => x.filter((_, k) => k !== i));

  const leer = async (file) => {
    const nombre = file.name || "packing";
    const ext = (nombre.split(".").pop() || "").toLowerCase();
    setOcupado("leer");
    try {
      let cuerpo;
      if (["xlsx", "xls", "csv"].includes(ext)) {
        const XLSX = await import("xlsx");
        const libro = XLSX.read(await file.arrayBuffer(), { type: "array" });
        const texto = libro.SheetNames.map((h) => `### ${h}\n${XLSX.utils.sheet_to_csv(libro.Sheets[h], { blankrows: false })}`).join("\n\n").slice(0, 60000);
        cuerpo = { texto };
      } else if (file.type.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "heic"].includes(ext)) {
        const img = await comprimirImagen(file, { maxLado: 2200, calidad: 0.86 });
        cuerpo = { archivo: { tipo: img.type || "image/jpeg", base64: await base64De(img) } };
      } else if (ext === "pdf" || file.type === "application/pdf") {
        if (file.size > 3.2 * 1024 * 1024) { toast("El PDF pesa más de 3 MB", "error"); return; }
        cuerpo = { archivo: { tipo: "application/pdf", base64: await base64De(file) } };
      } else { toast("Subí un Excel, un PDF o una foto", "error"); return; }
      const r = await api(RUTA, { accion: "leer", operation_id: op.id, nombre, ...cuerpo });
      if (r.error) { toast(r.error, "error"); return; }
      if (!r.productos?.length) { toast(r.aviso || "No encontré cajas en ese archivo", "error"); return; }
      // Los SKU ya dados se conservan en orden: no se gasta numeración por volver a leer el packing.
      const usados = ps.map((p) => p.sku).filter(Boolean);
      setPs(aTexto(r.productos).map((p, i) => ({ ...p, sku: usados[i] || "" })));
      toast(r.aviso || "Packing leído", r.aviso ? "info" : "success");
    } catch (e) { toast(e.message || "No se pudo leer el archivo", "error"); }
    finally { setOcupado(""); }
  };

  const enviar = async (accion) => {
    const productos = aNumeros(ps).filter((p) => p.cajas.length || p.descripcion);
    if (accion === "generar" && !productos.some((p) => p.cajas.length)) { toast("Cargá al menos una caja", "error"); return null; }
    setOcupado(accion);
    const r = await api(RUTA, { accion, operation_id: op.id, productos, direccion: dir });
    setOcupado("");
    if (r.error) { toast(r.error, "error"); return null; }
    if (r.productos) setPs(aTexto(r.productos));
    onCambio();
    return r;
  };
  const generar = async () => { const r = await enviar("generar"); if (!r) return; setGenerada(true); setOcupado("bajar"); await bajarZip(op.id); setOcupado(""); };
  const guardar = async () => { if (await enviar("guardar")) toast("Guardado", "success"); };
  const noLleva = async () => { if (!(await confirmDialog(`¿Sacar ${op.code} de la lista? No se le generan etiquetas.`))) return; const r = await api(RUTA, { accion: "descartar", operation_id: op.id }); if (r.error) { toast(r.error, "error"); return; } onCambio(); onVolver(); };

  const cols = movil ? "repeat(3, minmax(0, 1fr))" : "74px 104px repeat(4, minmax(0, 1fr)) 30px";
  const CAMPOS = [["n", "Cajas"], ["qty", "Pcs por caja"], ["largo", "Largo cm"], ["ancho", "Ancho cm"], ["alto", "Alto cm"], ["peso", "Peso kg"]];
  return <>
    <Volver onClick={onVolver} />
    <Titulo eyebrow="Etiquetado LCL" right={<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <Subir accept=".xlsx,.xls,.csv,.pdf,image/*" onArchivo={leer} disabled={!!ocupado}>{ocupado === "leer" ? "Leyendo el packing…" : "Subir packing"}</Subir>
    </div>}>{op.code} · {op.cliente || "Sin código"}</Titulo>

    {ps.map((p, i) => <div key={i} style={{ borderTop: `1px solid ${C.line}`, padding: "16px 0 18px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
        <input value={p.descripcion} onChange={(e) => prod(i, { descripcion: e.target.value })} placeholder="Producto" style={{ ...inp, flex: 1, fontWeight: 600 }} />
        {!movil && <span style={{ ...rotulo, whiteSpace: "nowrap" }}>{cajasDe(p)} {cajasDe(p) === 1 ? "etiqueta" : "etiquetas"}</span>}
        {p.sku ? <Codigo>{p.sku}</Codigo> : <span style={{ ...rotulo, whiteSpace: "nowrap" }}>SKU al generar</span>}
        <button type="button" onClick={() => menosProducto(i)} aria-label="Quitar producto" style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 8, border: `1px solid ${C.line}`, background: "transparent", color: C.sub, cursor: "pointer", fontSize: 13 }}>✕</button>
      </div>
      {!movil && <div style={{ display: "grid", gridTemplateColumns: cols, gap: 8, marginBottom: 5 }}>{CAMPOS.map(([k, l]) => <span key={k} style={{ ...rotulo, textAlign: "right", paddingRight: 4 }}>{l}</span>)}<span /></div>}
      {p.cajas.map((c, j) => <div key={j} style={{ display: "grid", gridTemplateColumns: cols, gap: 8, marginBottom: movil ? 14 : 7, alignItems: "end" }}>
        {CAMPOS.map(([k, l]) => <label key={k} style={{ display: "block", minWidth: 0 }}>
          {movil && <span style={{ ...rotulo, display: "block", marginBottom: 4 }}>{l}</span>}
          <input value={c[k]} onChange={(e) => caja(i, j, k, e.target.value)} inputMode="decimal" aria-label={l} style={chico} />
        </label>)}
        {!movil && <button type="button" onClick={() => menosCaja(i, j)} aria-label="Quitar medida" style={{ width: 30, height: 34, borderRadius: 8, border: "none", background: "transparent", color: C.mute, cursor: "pointer", fontSize: 13 }}>✕</button>}
        {movil && p.cajas.length > 1 && <div style={{ gridColumn: "1 / -1", textAlign: "right" }}><Accion c={C.sub} onClick={() => menosCaja(i, j)}>Quitar medida</Accion></div>}
      </div>)}
      <Accion onClick={() => masCaja(i)}>+ Otra medida</Accion>
    </div>)}
    <div style={{ borderTop: `1px solid ${C.line}`, padding: "14px 0 20px" }}><Accion onClick={masProducto}>+ Producto</Accion></div>

    {direcciones.length > 1 && <div style={{ marginBottom: 18 }}>
      <p style={{ ...rotulo, margin: "0 0 8px" }}>Dirección de envío</p>
      <Opciones value={dir} onChange={setDir} items={direcciones.map((n) => ({ k: n, l: n.replace(/^Shipping address\s*-\s*/i, "").replace(/\.pdf$/i, "") }))} />
    </div>}

    <div style={{ position: "sticky", bottom: 0, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "14px 0", background: C.bg, borderTop: `1px solid ${C.lineHi}` }}>
      <div style={{ flex: 1, minWidth: 140 }}>
        <span style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums" }}>{total}</span>
        <span style={{ fontSize: 13, color: C.sub, marginLeft: 7 }}>{total === 1 ? "etiqueta" : "etiquetas"}{direcciones.length === 1 ? ` · ${direcciones[0].replace(/\.pdf$/i, "")}` : ""}{direcciones.length === 0 ? " · sin dirección de envío" : ""}</span>
      </div>
      {!generada && <Btn v="ghost" disabled={!!ocupado} onClick={noLleva}>No lleva</Btn>}
      <Btn disabled={!!ocupado} onClick={guardar}>{ocupado === "guardar" ? "Guardando…" : "Guardar"}</Btn>
      <Btn v="gold" disabled={!!ocupado || total === 0} onClick={generar}>{ocupado === "generar" ? "Generando…" : ocupado === "bajar" ? "Descargando…" : generada ? "Generar de nuevo y descargar" : "Generar y descargar"}</Btn>
    </div>
  </>;
}

// Cuadro de etiquetas con QR del embarcador (18/12/2026): se incrusta con su propia dirección, aislado
// de esta página (no puede leer la sesión del CRM ni llevarse la pestaña a otro sitio).
const hostDe = (url) => { try { return new URL(url).host; } catch { return ""; } };
function CuadroQr({ op, url, onVolver, onCambio }) {
  const ref = useRef(null);
  const [ocupado, setOcupado] = useState("");
  useEffect(() => {
    let origen = ""; try { origen = new URL(url).origin; } catch {}
    const alto = (e) => {
      if (!origen || e.origin !== origen || e.data?.tipo !== "etq-alto") return;
      const h = Number(e.data.h);
      if (ref.current && h > 0 && h < 20000) ref.current.style.height = `${h}px`;
    };
    window.addEventListener("message", alto);
    return () => window.removeEventListener("message", alto);
  }, [url]);
  const marcar = async (accion) => {
    if (accion === "descartar" && !(await confirmDialog(`¿Sacar ${op.code} de la lista? No se le generan etiquetas.`))) return;
    setOcupado(accion);
    const r = await api(RUTA, { accion, operation_id: op.id });
    setOcupado("");
    if (r.error) { toast(r.error, "error"); return; }
    onCambio(); onVolver();
  };
  const copiar = async (t) => { try { await navigator.clipboard.writeText(t); toast("Copiado", "success"); } catch { toast("No se pudo copiar", "error"); } };
  const dato = (l, v) => v ? <button type="button" onClick={() => copiar(v)} title="Copiar" style={{ display: "inline-flex", alignItems: "baseline", gap: 8, padding: 0, border: "none", background: "transparent", color: C.txt, cursor: "pointer", fontSize: 14, fontFamily: "inherit" }}>
    <span style={rotulo}>{l}</span><span style={{ fontWeight: 700 }}>{v}</span>
  </button> : null;
  return <>
    <Volver onClick={onVolver} />
    <Titulo eyebrow="Etiquetado LCL" right={!op.generada_at && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <Btn v="ghost" disabled={!!ocupado} onClick={() => marcar("descartar")}>No lleva</Btn>
      <Btn v="gold" disabled={!!ocupado} onClick={() => marcar("hecha")}>{ocupado === "hecha" ? "Guardando…" : "Ya las generé"}</Btn>
    </div>}>{op.code} · {op.cliente || "Sin código"}</Titulo>
    <div style={{ display: "flex", gap: 26, flexWrap: "wrap", marginBottom: 6 }}>{dato("Nombre", op.nombre)}{dato("WhatsApp", op.whatsapp)}</div>
    <iframe ref={ref} src={url} title="Etiquetas" allow="clipboard-write" referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-modals"
      style={{ width: "100%", border: 0, height: 900, minHeight: 900, borderRadius: 12, background: "#fff", marginTop: 10 }} />
  </>;
}

export default function Etiquetas({ ctx, onPendientes }) {
  const { movil, admin } = ctx;
  const [d, setD] = useState(null);
  const [abierta, setAbierta] = useState(null);
  const [ocupado, setOcupado] = useState("");
  // Una operación LCL/FCL que no está en la lista, abierta por su número.
  const [busca, setBusca] = useState("");
  const [otra, setOtra] = useState(null);
  const buscar = async () => {
    if (!busca.trim() || ocupado) return;
    setOcupado("buscar");
    const r = await api(`${RUTA}?op=${encodeURIComponent(busca.trim())}`);
    setOcupado("");
    if (r.error) { toast(r.error, "error"); return; }
    setOtra(r.op); setAbierta(r.op.id); setBusca("");
  };

  const cargar = useCallback(async () => {
    const r = await api(RUTA);
    if (r.error) { toast(r.error, "error"); setD((x) => x || { error: r.error }); return; }
    setD(r); onPendientes?.(r.pendientes.length);
  }, [onPendientes]);
  useEffect(() => { cargar(); }, [cargar]);

  const subirDireccion = async (file) => {
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) { toast("La dirección va en PDF", "error"); return; }
    if (file.size > 3 * 1024 * 1024) { toast("El PDF pesa más de 3 MB", "error"); return; }
    setOcupado("dir");
    const r = await api(RUTA, { accion: "subir_direccion", nombre: file.name, base64: await base64De(file) });
    setOcupado("");
    if (r.error) { toast(r.error, "error"); return; }
    toast("Dirección guardada", "success"); cargar();
  };
  const quitarDireccion = async (n) => { if (!(await confirmDialog(`¿Quitar «${n}»?`))) return; const r = await api(RUTA, { accion: "quitar_direccion", nombre: n }); if (r.error) { toast(r.error, "error"); return; } cargar(); };

  const [pegado, setPegado] = useState("");
  const guardarCuadro = async (url) => {
    if (ocupado) return;
    if (!url && !(await confirmDialog("¿Desconectar las etiquetas con QR?"))) return;
    setOcupado("cuadro");
    const r = await api(RUTA, { accion: "cuadro", url });
    setOcupado("");
    if (r.error) { toast(r.error, "error"); return; }
    setPegado(""); toast(url ? "Etiquetas con QR conectadas" : "Desconectado", "success"); cargar();
  };

  if (!d) return <><Titulo>Etiquetado LCL</Titulo><Cargando /></>;
  if (d.error) return <><Titulo>Etiquetado LCL</Titulo><p style={{ color: C.sub, fontSize: 14 }}>{d.error}</p></>;
  if (abierta) {
    const op = [...d.pendientes, ...d.generadas, otra].find((o) => o?.id === abierta);
    // Con el cuadro del embarcador conectado, todas las etiquetas salen de ahí (con su QR).
    if (op && d.cuadro) return <CuadroQr key={op.id} op={op} url={d.cuadro} onVolver={() => { setAbierta(null); cargar(); }} onCambio={cargar} />;
    if (op) return <Editor key={op.id} op={op} direcciones={d.direcciones} movil={movil} onVolver={() => { setAbierta(null); cargar(); }} onCambio={cargar} />;
  }

  const renglon = (o, lista) => <Fila key={o.id} onClick={() => setAbierta(o.id)} style={{ marginBottom: 6, flexWrap: movil ? "wrap" : "nowrap" }}>
    <Codigo>{o.code}</Codigo>
    <span style={{ fontWeight: 800, fontSize: 13.5, whiteSpace: "nowrap" }}>{o.cliente || "—"}</span>
    <span style={{ flex: 1, minWidth: 0, fontSize: 13, color: C.sub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{o.resumen}</span>
    {lista === "g" && o.skus && <span style={{ fontSize: 12.5, color: C.sub, whiteSpace: "nowrap" }}>{o.skus} · {o.etiquetas} {o.etiquetas === 1 ? "etiqueta" : "etiquetas"}</span>}
    <span style={{ fontSize: 12, color: C.mute, whiteSpace: "nowrap" }}>{fechaCorta(lista === "g" ? o.generada_at : o.creada)}</span>
    {lista === "g" && o.skus && <Btn small disabled={ocupado === o.id} onClick={async (e) => { e.stopPropagation(); setOcupado(o.id); await bajarZip(o.id); setOcupado(""); }}>{ocupado === o.id ? "Descargando…" : "Descargar"}</Btn>}
  </Fila>;
  const seccion = { ...rotulo, fontSize: 11, margin: "0 0 10px" };

  return <>
    <Titulo right={<input value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") buscar(); }} placeholder="Otra operación · AC-0000" aria-label="Abrir otra operación por su número" disabled={ocupado === "buscar"} style={{ ...inp, width: movil ? "100%" : 220, fontSize: 13.5 }} />}>Etiquetado LCL</Titulo>
    <p style={seccion}>Para etiquetar</p>
    {d.pendientes.length ? d.pendientes.map((o) => renglon(o, "p")) : <Vacio>No hay operaciones esperando etiquetas</Vacio>}
    {d.generadas.length > 0 && <>
      <p style={{ ...seccion, marginTop: 28 }}>Generadas</p>
      {d.generadas.map((o) => renglon(o, "g"))}
    </>}
    {admin && <>
      <p style={{ ...seccion, marginTop: 28 }}>Dirección de envío</p>
      {d.direcciones.map((n) => <div key={n} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: `1px solid ${C.line}`, fontSize: 13.5 }}>
        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n}</span>
        <Accion c={C.sub} onClick={() => quitarDireccion(n)}>Quitar</Accion>
      </div>)}
      <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 12 }}><Subir small accept="application/pdf,.pdf" onArchivo={subirDireccion} disabled={ocupado === "dir"}>{ocupado === "dir" ? "Subiendo…" : "Subir PDF"}</Subir></div>
      <p style={{ ...seccion, marginTop: 28 }}>Cuadro del embarcador</p>
      {d.cuadro
        ? <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: `1px solid ${C.line}`, borderBottom: `1px solid ${C.line}`, fontSize: 13.5 }}>
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Conectado · {hostDe(d.cuadro)}</span>
          <Accion c={C.sub} onClick={() => guardarCuadro("")}>Desconectar</Accion>
        </div>
        : <div style={{ display: "flex", gap: 8, flexWrap: movil ? "wrap" : "nowrap", borderTop: `1px solid ${C.line}`, paddingTop: 12 }}>
          <input value={pegado} onChange={(e) => setPegado(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && pegado.trim()) guardarCuadro(pegado.trim()); }} placeholder="Dirección del cuadro · https://…?k=…" aria-label="Dirección del cuadro de etiquetas con QR" autoComplete="off" spellCheck={false} data-enter-libre style={{ ...inp, flex: 1, minWidth: 0, fontSize: 13.5 }} />
          <Btn small disabled={!pegado.trim() || ocupado === "cuadro"} onClick={() => guardarCuadro(pegado.trim())}>{ocupado === "cuadro" ? "Conectando…" : "Conectar"}</Btn>
        </div>}
    </>}
  </>;
}
