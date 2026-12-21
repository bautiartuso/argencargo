// /api/crm/etiquetado — Etiquetado LCL (15/12/2026): las etiquetas de caja de los marítimos LCL/FCL.
//   GET                → operaciones para etiquetar, las ya generadas y los PDF de dirección de envío
//   GET ?cuenta=1      → solo cuántas esperan (el globo del menú del CRM)
//   GET ?op=AC-0000    → una operación LCL/FCL cualquiera, para etiquetarla aunque no esté en la lista
//   GET ?zip=<op_id>   → el zip: «Outside labels.pdf» + la guía para el proveedor, en chino + el PDF de la dirección de envío
//   POST {accion}      → guardar | generar | hecha | descartar | leer (packing con IA) | subir_direccion | quitar_direccion | cuadro
// Para etiquetar aparecen solas las operaciones LCL/FCL en su primera etapa, creadas desde que existe
// esta pantalla, y las que alguien abrió por código y dejó guardadas a medias; salen de la lista al
// generar, al marcar «No lleva» o, las que entraron solas, cuando la operación avanza.
// El SKU es por producto (no por caja) y correlativo: AC-00001, AC-00002… Se numera recién al generar
// y una operación conserva los suyos aunque se vuelva a generar.
// Los PDF de dirección viven en un bucket privado (traen nombre y teléfono del depósito): no van al repo.
import { usuarioConRol } from "../../../../lib/auth-server";
import { callClaudeText, limpiarJson } from "../../../../lib/anthropic";
import { etiquetasDe, etiquetasPdf } from "../../../../lib/etiqueta-lcl";
import { guiaPdf } from "../../../../lib/guia-etiquetado";
import { prefillEtiquetas } from "../../../../lib/op-desde-cotizacion";
import { armarZip } from "../../../../lib/zip";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const DESDE = "2026-12-15";
const CARPETA = "direcciones";
const GUIA = "贴标说明 Labeling instructions.pdf";
const sbh = (extra = {}) => { const k = process.env.SUPABASE_SERVICE_ROLE; return { apikey: k, Authorization: `Bearer ${k}`, ...extra }; };
const leer = (p) => fetch(`${SB_URL}/rest/v1${p}`, { headers: sbh(), cache: "no-store" }).then((r) => r.json()).then((r) => (Array.isArray(r) ? r : [])).catch(() => []);
const esUuid = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ""));
const mal = (error, status = 400) => Response.json({ error }, { status });

// ── PDF de dirección de envío (Storage) ──
const obj = (nombre) => `${SB_URL}/storage/v1/object/etiquetado/${CARPETA}/${encodeURIComponent(nombre)}`;
const nombreLimpio = (n) => String(n || "").normalize("NFKD").replace(/[^\w .()-]/g, "").replace(/\s+/g, " ").trim().replace(/\.pdf$/i, "").slice(0, 80);
async function direcciones() {
  const r = await fetch(`${SB_URL}/storage/v1/object/list/etiquetado`, { method: "POST", headers: sbh({ "Content-Type": "application/json" }), body: JSON.stringify({ prefix: CARPETA, limit: 50, sortBy: { column: "name", order: "asc" } }), cache: "no-store" }).then((x) => x.json()).catch(() => []);
  return (Array.isArray(r) ? r : []).map((o) => o.name).filter((n) => /\.pdf$/i.test(n || ""));
}
async function bajarDireccion(nombre) {
  const r = await fetch(obj(nombre), { headers: sbh(), cache: "no-store" }).catch(() => null);
  return r && r.ok ? Buffer.from(await r.arrayBuffer()) : null;
}

// ── Productos y cajas ──
// Cuadro de etiquetas con QR del embarcador marítimo (18/12/2026). El embarcador da un cuadro para
// incrustar: sus etiquetas llevan un QR por caja atado a la orden de ellos. Acá solo se guarda la
// dirección del cuadro (trae la llave, que vale únicamente dentro de nuestro dominio) en el bucket privado.
// Se incrusta con su dirección propia, NO con un rewrite a /etiquetas: con el rewrite el cuadro pasaría
// a ser «de nuestro dominio» y podría leer la sesión abierta del CRM.
const CUADRO = `${SB_URL}/storage/v1/object/etiquetado/config/cuadro.json`;
async function cuadro() {
  const r = await fetch(CUADRO, { headers: sbh(), cache: "no-store" }).catch(() => null);
  if (!r || !r.ok) return "";
  const d = await r.json().catch(() => ({}));
  return direccionCuadro(d.url) || "";
}
// Saca la dirección del cuadro de lo que se pegue (la dirección sola o el código entero del panel).
function direccionCuadro(texto) {
  const m = String(texto || "").match(/https:\/\/[^\s"'<>`)]+/g) || [];
  for (const x of m) {
    try {
      const u = new URL(x);
      if (u.protocol !== "https:" || !u.searchParams.get("k") || /(^|\.)argencargo\.com\.ar$/i.test(u.hostname)) continue;
      return u.toString();
    } catch {}
  }
  return null;
}

const entero = (v, max) => { const n = Math.round(Number(v)); return isFinite(n) && n > 0 ? Math.min(n, max) : 0; };
const dec = (v) => { const n = Number(v); return isFinite(n) && n > 0 ? Math.min(Math.round(n * 100) / 100, 99999) : 0; };
const limpiar = (ps) => (Array.isArray(ps) ? ps : []).slice(0, 80).map((p) => ({
  sku: /^AC-\d{5,}$/.test(String(p?.sku || "")) ? p.sku : "",
  descripcion: String(p?.descripcion || "").replace(/\s+/g, " ").trim().slice(0, 160),
  cajas: (Array.isArray(p?.cajas) ? p.cajas : []).slice(0, 120).map((c) => ({ n: entero(c?.n, 2000), qty: entero(c?.qty, 1e6), largo: dec(c?.largo), ancho: dec(c?.ancho), alto: dec(c?.alto), peso: dec(c?.peso) })).filter((c) => c.n > 0),
})).filter((p) => p.cajas.length || p.descripcion);
// ── Nombre de cada producto en chino, para la guía del proveedor ──
// Se traduce una sola vez y queda guardado con el producto; si la descripción cambia se vuelve a traducir.
// Va con el modelo principal: el barato dejaba palabras sin traducir, y es lo que lee el proveedor (son
// pocas palabras: menos de un centavo de dólar por operación). Si falla, la guía sale igual con el nombre
// como está cargado.
const CHINO = /[\u3400-\u9fff]/;
const heredarZh = (ps, previos) => {
  const m = new Map((previos || []).filter((p) => p?.sku && p?.zh).map((p) => [p.sku, p]));
  return ps.map((p) => { const a = p.sku && m.get(p.sku); return a && a.descripcion === p.descripcion ? { ...p, zh: a.zh } : p; });
};
async function conChino(ps) {
  const faltan = ps.filter((p) => !p.zh && p.descripcion);
  if (!faltan.length) return { productos: ps, cambio: false };
  const nombres = [...new Set(faltan.map((p) => p.descripcion))];
  let zh = [];
  try {
    const out = await callClaudeText({
      feature: "etiquetado-zh", max_tokens: 2000,
      system: "Traducís al chino simplificado nombres de productos de una importación, para que el proveedor chino reconozca cada uno en su propia lista de empaque. Usá el nombre con el que la industria china llama a ese producto (el que pondría una fábrica en su packing list), corto. Traducí todo: no dejes palabras en español ni en inglés, salvo marcas, modelos, códigos, medidas y siglas técnicas (LED, USB, PVC). Si un nombre ya está en chino, devolvelo igual. Respondé SOLO con JSON: {\"zh\":[\"…\"]}, un texto por cada nombre y en el mismo orden.",
      user: JSON.stringify(nombres),
    });
    const j = JSON.parse(limpiarJson(out));
    if (Array.isArray(j?.zh) && j.zh.length === nombres.length) zh = j.zh;
  } catch (e) { console.error("[etiquetado] nombres en chino", e?.message); }
  const de = new Map(nombres.map((n, i) => [n, String(zh[i] || "").replace(/\s+/g, " ").trim().slice(0, 80)]));
  let cambio = false;
  const productos = ps.map((p) => { const t = !p.zh && de.get(p.descripcion); if (t && CHINO.test(t)) { cambio = true; return { ...p, zh: t }; } return p; });
  return { productos, cambio };
}

const contar = (ps) => (ps || []).reduce((s, p) => s + (p.cajas || []).reduce((t, c) => t + (Number(c.n) || 0), 0), 0);
const rangoSkus = (ps) => { const s = (ps || []).map((p) => p.sku).filter(Boolean); return s.length > 1 ? `${s[0]} a ${s[s.length - 1]}` : s[0] || ""; };
const resumenDe = (ps, op) => (ps || []).map((p) => p.descripcion).filter(Boolean).join(" · ") || op.description || "";

const OP_SELECT = "id,operation_code,status,created_at,description,client_id,clients(client_code,first_name,last_name,whatsapp)";
const vista = (op, fila, productos) => ({
  id: op.id, code: op.operation_code, cliente: op.clients?.client_code || "", creada: op.created_at,
  nombre: `${op.clients?.first_name || ""} ${op.clients?.last_name || ""}`.trim(), whatsapp: op.clients?.whatsapp || "",
  productos, direccion: fila?.direccion || "", resumen: resumenDe(productos, op),
  generada_at: fila?.generated_at || null, skus: rangoSkus(productos), etiquetas: contar(productos),
});

// Espera etiquetas: sin generar ni descartar, y recién creada en su primera etapa o con algo ya guardado.
const espera = (o, f) => !f?.generated_at && !f?.descartada_at && ((o.status === "pendiente" && String(o.created_at) >= DESDE) || !!f);
// Productos y bultos de las operaciones dadas → { [operation_id]: productos }.
async function precarga(ids) {
  if (!ids.length) return {};
  const en = `in.(${ids.join(",")})`;
  const [items, paqs] = await Promise.all([
    leer(`/operation_items?operation_id=${en}&select=id,operation_id,description,quantity,package_ids,created_at&order=created_at.asc`),
    leer(`/operation_packages?operation_id=${en}&select=id,operation_id,package_number,quantity,length_cm,width_cm,height_cm,gross_weight_kg&order=package_number.asc`),
  ]);
  return Object.fromEntries(ids.map((id) => [id, prefillEtiquetas(items.filter((i) => i.operation_id === id), paqs.filter((p) => p.operation_id === id))]));
}

async function listado() {
  const [ops, filas, dirs, cq] = await Promise.all([
    leer(`/operations?channel=eq.maritimo_blanco&select=${OP_SELECT}&order=created_at.desc&limit=500`),
    leer(`/lcl_etiquetas?select=*&order=generated_at.desc.nullslast&limit=500`),
    direcciones(),
    cuadro(),
  ]);
  const porOp = new Map(filas.map((f) => [f.operation_id, f]));
  const esperan = ops.filter((o) => espera(o, porOp.get(o.id)));
  // Las que todavía no tienen nada guardado arrancan con los productos y bultos de la operación.
  const pre = await precarga(esperan.filter((o) => !porOp.get(o.id)?.productos?.length).map((o) => o.id));
  const pendientes = esperan.map((o) => { const f = porOp.get(o.id); return vista(o, f, f?.productos?.length ? f.productos : pre[o.id] || []); });
  const opPorId = new Map(ops.map((o) => [o.id, o]));
  const generadas = filas.filter((f) => f.generated_at && opPorId.has(f.operation_id)).slice(0, 80).map((f) => vista(opPorId.get(f.operation_id), f, f.productos || []));
  return { pendientes, generadas, direcciones: dirs, cuadro: cq };
}

export async function GET(req) {
  const u = await usuarioConRol(req);
  if (!u) return mal("Sin permiso", 403);
  const q = new URL(req.url).searchParams;

  if (q.get("cuenta")) {
    const [ops, filas] = await Promise.all([
      leer(`/operations?channel=eq.maritimo_blanco&status=eq.pendiente&created_at=gte.${DESDE}&select=id&limit=500`),
      leer(`/lcl_etiquetas?select=operation_id,generated_at,descartada_at&limit=1000`),
    ]);
    const fuera = new Set(filas.filter((f) => f.generated_at || f.descartada_at).map((f) => f.operation_id));
    const ids = new Set([...ops.map((o) => o.id), ...filas.map((f) => f.operation_id)]);
    return Response.json({ ok: true, pendientes: [...ids].filter((id) => !fuera.has(id)).length });
  }

  const cod = q.get("op");
  if (cod) {
    const d = String(cod).replace(/\D/g, "");
    if (!d) return mal("Escribí el número de la operación");
    const [op] = await leer(`/operations?operation_code=eq.AC-${d.padStart(4, "0")}&channel=eq.maritimo_blanco&select=${OP_SELECT}`);
    if (!op) return mal("No hay una operación LCL/FCL con ese número", 404);
    const [fila] = await leer(`/lcl_etiquetas?operation_id=eq.${op.id}&select=*`);
    const productos = fila?.productos?.length ? fila.productos : (await precarga([op.id]))[op.id] || [];
    return Response.json({ ok: true, op: vista(op, fila, productos) });
  }

  const zip = q.get("zip");
  if (zip) {
    if (!esUuid(zip)) return mal("Falta la operación");
    const [fila] = await leer(`/lcl_etiquetas?operation_id=eq.${zip}&select=*`);
    const [op] = await leer(`/operations?id=eq.${zip}&select=${OP_SELECT}`);
    if (!op || !fila?.generated_at) return mal("Esta operación todavía no tiene etiquetas generadas", 404);
    const cliente = op.clients?.client_code || "";
    const etiquetas = etiquetasDe(cliente, fila.productos || []);
    if (!etiquetas.length) return mal("No hay cajas cargadas", 404);
    // Las generadas antes de que existiera la guía no tienen los nombres en chino: se completan acá y quedan guardados.
    const { productos: conZh, cambio } = await conChino(fila.productos || []);
    if (cambio) await fetch(`${SB_URL}/rest/v1/lcl_etiquetas?operation_id=eq.${zip}`, { method: "PATCH", headers: sbh({ "Content-Type": "application/json", Prefer: "return=minimal" }), body: JSON.stringify({ productos: conZh }) }).catch(() => null);
    const direccion = fila.direccion ? await bajarDireccion(fila.direccion) : null;
    const archivos = [
      { nombre: "Outside labels.pdf", datos: await etiquetasPdf(etiquetas) },
      { nombre: GUIA, datos: await guiaPdf({ cliente, operacion: op.operation_code, productos: conZh, direccion: direccion ? fila.direccion : "" }) },
    ];
    if (direccion) archivos.push({ nombre: fila.direccion, datos: direccion });
    const nombre = `${[cliente, op.operation_code, rangoSkus(fila.productos)].filter(Boolean).join(" - ")}.zip`;
    const ascii = nombre.replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "");
    return new Response(armarZip(archivos), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${ascii}"`, "x-nombre": encodeURIComponent(nombre), "Cache-Control": "no-store" } });
  }

  return Response.json({ ok: true, ...(await listado()) });
}

const SCHEMA = {
  type: "object", additionalProperties: false, required: ["productos", "aviso"],
  properties: {
    productos: { type: "array", items: { type: "object", additionalProperties: false, required: ["descripcion", "cajas"], properties: {
      descripcion: { type: "string" },
      cajas: { type: "array", items: { type: "object", additionalProperties: false, required: ["n", "qty", "largo", "ancho", "alto", "peso"], properties: { n: { type: "number" }, qty: { type: "number" }, largo: { type: "number" }, ancho: { type: "number" }, alto: { type: "number" }, peso: { type: "number" } } } },
    } } },
    aviso: { type: "string" },
  },
};
const PEDIDO = (nombres) => `Te paso el packing list de un proveedor chino (planilla, PDF o foto). Sacá, por cada producto distinto, las cajas (cartons) en las que viaja. Con eso se imprime una etiqueta por caja.

- Un producto es un artículo o modelo distinto del packing. Si el mismo artículo aparece en varias filas con cajas de distinta medida o peso, es UN producto con varios grupos de cajas.
- Cada grupo de cajas lleva: n = cuántas cajas iguales hay; qty = unidades (pcs) que van dentro de CADA caja; largo, ancho y alto en cm de UNA caja; peso = peso bruto (G.W.) en kg de UNA caja.
- Cuidado con los totales: si la fila trae el peso bruto total o las unidades totales de todas las cajas, dividí por la cantidad de cajas. "CTN NO. 1-10" son 10 cajas. Si las medidas vienen en mm, en m o en pulgadas, pasalas a cm.
- Usá el peso bruto (G.W.), no el neto (N.W.). Si solo figura el neto, usá ese.
- Dato que no figura: 0. No inventes ni estimes.
- descripcion: el nombre del producto en pocas palabras, en español si se entiende (si no, como figura), con el modelo si lo trae.
- Ignorá las filas de totales, los encabezados y los datos del proveedor.
- aviso: una nota corta en español solo si algo quedó dudoso o incompleto (por ejemplo "no figuran las medidas de las cajas"). Si está todo, vacío.${nombres ? `\n\nProductos de la operación, por si ayudan a nombrar: ${nombres}` : ""}`;

export async function POST(req) {
  const u = await usuarioConRol(req);
  if (!u) return mal("Sin permiso", 403);
  const b = await req.json().catch(() => ({}));
  const accion = String(b.accion || "");

  if (accion === "subir_direccion" || accion === "quitar_direccion") {
    if (u.role !== "admin") return mal("Solo el administrador cambia la dirección de envío", 403);
    const nombre = nombreLimpio(b.nombre);
    if (!nombre) return mal("Falta el nombre del archivo");
    if (accion === "quitar_direccion") {
      const r = await fetch(obj(`${nombre}.pdf`), { method: "DELETE", headers: sbh() }).catch(() => null);
      return r && r.ok ? Response.json({ ok: true }) : mal("No se pudo quitar", 502);
    }
    const buf = Buffer.from(String(b.base64 || ""), "base64");
    if (buf.length < 100 || buf.subarray(0, 5).toString("latin1") !== "%PDF-") return mal("El archivo no es un PDF");
    if (buf.length > 3.2 * 1024 * 1024) return mal("El PDF pesa más de 3 MB");
    const r = await fetch(obj(`${nombre}.pdf`), { method: "POST", headers: sbh({ "Content-Type": "application/pdf", "x-upsert": "true" }), body: buf }).catch(() => null);
    return r && r.ok ? Response.json({ ok: true, nombre: `${nombre}.pdf` }) : mal("No se pudo guardar la dirección", 502);
  }

  if (accion === "cuadro") {
    if (u.role !== "admin") return mal("Solo el administrador conecta el cuadro de etiquetas", 403);
    if (!String(b.url || "").trim()) {
      await fetch(CUADRO, { method: "DELETE", headers: sbh() }).catch(() => null);
      return Response.json({ ok: true, cuadro: "" });
    }
    const url = direccionCuadro(b.url);
    if (!url) return mal("Pegá la dirección completa del cuadro, con https:// y la llave (k=…)");
    const r = await fetch(CUADRO, { method: "POST", headers: sbh({ "Content-Type": "application/json", "x-upsert": "true" }), body: JSON.stringify({ url, desde: new Date().toISOString() }) }).catch(() => null);
    return r && r.ok ? Response.json({ ok: true, cuadro: url }) : mal("No se pudo guardar", 502);
  }

  if (!esUuid(b.operation_id)) return mal("Falta la operación");
  const [op] = await leer(`/operations?id=eq.${b.operation_id}&select=${OP_SELECT},channel`);
  if (!op || op.channel !== "maritimo_blanco") return mal("Operación inexistente", 404);

  if (accion === "leer") {
    const bloques = [];
    const planilla = b.texto ? String(b.texto).slice(0, 60000) : "";
    // La planilla va como texto junto con el pedido; el PDF o la foto, como archivo.
    if (!planilla && b.archivo?.base64) {
      const data = String(b.archivo.base64), tipo = String(b.archivo.tipo || "");
      if (data.length > 5.6e6) return mal("El archivo es muy pesado");
      if (tipo === "application/pdf") bloques.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data } });
      else if (/^image\/(jpeg|png|webp|gif)$/.test(tipo)) bloques.push({ type: "image", source: { type: "base64", media_type: tipo, data } });
      else return mal("Subí un Excel, un PDF o una foto");
    } else if (!planilla) return mal("Falta el archivo");
    const items = await leer(`/operation_items?operation_id=eq.${op.id}&select=description&limit=40`);
    const pedido = PEDIDO(items.map((i) => i.description).filter(Boolean).join("; ").slice(0, 1200));
    try {
      // Con un PDF o una foto no hay modelo de respaldo que sirva: si Claude no responde, se avisa.
      const out = await callClaudeText({
        system: "Leés packing lists de proveedores chinos y devolvés las cajas de cada producto. Devolvés solo el JSON pedido.",
        user: planilla ? `${pedido}\n\nContenido de la planilla:\n${planilla}` : [...bloques, { type: "text", text: pedido }],
        max_tokens: 8000, json_schema: SCHEMA, thinking: "adaptive", feature: "etiquetado-packing", sin_respaldo: !planilla,
      });
      const j = JSON.parse(limpiarJson(out));
      return Response.json({ ok: true, productos: limpiar(j.productos).filter((p) => p.cajas.length), aviso: String(j.aviso || "").slice(0, 160) });
    } catch (e) {
      console.error("[etiquetado] leer packing", e?.message);
      return mal("No se pudo leer el packing. Probá de nuevo o cargalo a mano.", 502);
    }
  }

  const [fila] = await leer(`/lcl_etiquetas?operation_id=eq.${op.id}&select=*`);
  const guardarFila = async (cambios) => {
    const r = await fetch(`${SB_URL}/rest/v1/lcl_etiquetas?on_conflict=operation_id`, { method: "POST", headers: sbh({ "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=representation" }), body: JSON.stringify({ operation_id: op.id, ...cambios, updated_at: new Date().toISOString() }) });
    const j = await r.json().catch(() => null);
    return r.ok && Array.isArray(j) ? j[0] : null;
  };

  if (accion === "descartar") {
    const f = await guardarFila({ descartada_at: new Date().toISOString() });
    return f ? Response.json({ ok: true }) : mal("No se pudo guardar", 502);
  }

  // Hechas en el cuadro del embarcador (con su QR): acá solo queda anotado que la operación ya tiene etiquetas.
  if (accion === "hecha") {
    const f = await guardarFila({ generated_at: new Date().toISOString(), generated_by: u.id, descartada_at: null });
    return f ? Response.json({ ok: true }) : mal("No se pudo guardar", 502);
  }

  if (accion === "guardar" || accion === "generar") {
    // Solo valen los SKU que esta operación ya tenía: los demás se descartan y se numeran de nuevo.
    const propios = new Set((fila?.productos || []).map((p) => p.sku).filter(Boolean));
    const vistos = new Set();
    let productos = limpiar(b.productos).map((p) => { const ok = p.sku && propios.has(p.sku) && !vistos.has(p.sku); if (ok) vistos.add(p.sku); return { ...p, sku: ok ? p.sku : "" }; });
    productos = heredarZh(productos, fila?.productos);   // el nombre en chino ya traducido se conserva
    const dirs = await direcciones();
    const direccion = dirs.includes(b.direccion) ? b.direccion : dirs[0] || null;

    if (accion === "guardar") {
      const f = await guardarFila({ productos, direccion });
      return f ? Response.json({ ok: true, productos: f.productos }) : mal("No se pudo guardar", 502);
    }

    productos = productos.filter((p) => p.cajas.length);
    if (!productos.length) return mal("Cargá al menos una caja");
    if (contar(productos) > 3000) return mal("Son más de 3.000 etiquetas: revisá las cantidades");
    if (!op.clients?.client_code) return mal("El cliente de la operación no tiene código");
    // Primero se reusan los SKU de la operación que quedaron libres; el resto se numera.
    const libres = [...propios].filter((s) => !vistos.has(s)).sort();
    const faltan = productos.filter((p) => !p.sku).length - libres.length;
    let nuevos = [];
    if (faltan > 0) {
      const r = await fetch(`${SB_URL}/rest/v1/rpc/lcl_tomar_skus`, { method: "POST", headers: sbh({ "Content-Type": "application/json" }), body: JSON.stringify({ cuantos: faltan }) });
      nuevos = await r.json().catch(() => null);
      if (!r.ok || !Array.isArray(nuevos) || nuevos.length < faltan) return mal("No se pudieron numerar los SKU", 502);
    }
    const cola = [...libres, ...nuevos];
    productos = productos.map((p) => (p.sku ? p : { ...p, sku: cola.shift() }));
    productos = (await conChino(productos)).productos;
    const f = await guardarFila({ productos, direccion, generated_at: new Date().toISOString(), generated_by: u.id, descartada_at: null });
    return f ? Response.json({ ok: true, productos: f.productos, etiquetas: contar(f.productos) }) : mal("No se pudieron guardar las etiquetas", 502);
  }

  return mal("Acción desconocida");
}
