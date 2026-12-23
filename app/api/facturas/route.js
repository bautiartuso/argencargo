// GET  /api/facturas?operation_id=… | ?limit=…  → facturas emitidas (admin)
// POST /api/facturas → emite una Factura C vía ARCA y la guarda (admin)
// POST /api/facturas {action:"omitir"|"reponer", operation_id} → marca/desmarca una op como "no se factura"
//   (cs_settings facturas_omitidas, lista de ids) para que salga de "Por facturar".
// POST /api/facturas {action:"nota_credito", invoice_id, importe?, motivo} → Nota de Crédito C (tipo 13)
//   asociada a esa factura, por el total (default) o parcial. Queda en invoices con tipo_cbte 13 y
//   anula_id = la factura (si la columna no existe todavía, la referencia va en el detalle).
//   body: { operation_id?, client_id?, doc_tipo (80 CUIT/96 DNI/99 CF), doc_nro,
//           receptor_nombre, receptor_domicilio, receptor_cond_iva, importe (ARS),
//           detalle, fecha? (default hoy AR) }
//
// El flujo es de una sola vía: se llama a ARCA únicamente acá, al emitir.
//
// Varios CUIT (02/12/2026): cada comprobante guarda su emisor (invoices.emisor_id → arca_config.id).
//   GET  → además devuelve `emisores` (sin credenciales); ?action=monotributo → { hoy, emisores: { id: datos } }
//   POST → emisor_id elige quién emite (default: el principal). Acciones nuevas:
//     emisor_guardar { id?, nombre, cuit, razon_social, domicilio, inicio_actividades, punto_venta }
//     emisor_principal { id } · emisor_quitar { id } (solo sin comprobantes y si no es el principal)
//   El monotributo de cada emisor vive en cs_settings: "monotributo" (emisor 1) / "monotributo_<id>".

import { callClaudeText, HAIKU_MODEL } from "../../../lib/anthropic";
import { cerrarEntregadas } from "../../../lib/autocierre";
import { arcaReady, arcaConfig, arcaEmisores, arcaEnvNames, emitirFacturaC, listarActividades, categoriaMonotributoPropia, ultimoComprobante, consultarComprobante } from "../../../lib/arca";
import { CATEGORIAS, ventana12 } from "../../../lib/monotributo";
import { hoyAR } from "../../../lib/fecha-ar";
import { payloadVerificado } from "../../../lib/auth-server";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const SB_SERVICE = process.env.SUPABASE_SERVICE_ROLE;

export const maxDuration = 60;

async function sb(path, opts = {}) {
  const r = await fetch(`${SB_URL}/rest/v1${path}`, {
    ...opts,
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", Prefer: opts.method === "POST" || opts.method === "PATCH" ? "return=representation" : undefined, ...(opts.headers || {}) },
  });
  const t = await r.text();
  let b = null; try { b = JSON.parse(t); } catch {}
  return { status: r.status, body: b };
}

async function isAdmin(req) {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  try {
    const payload = (await payloadVerificado(auth.slice(7)));
    const p = await sb(`/profiles?select=role&id=eq.${payload.sub}`);
    return Array.isArray(p.body) && p.body[0]?.role === "admin";
  } catch { return false; }
}

async function omitidas() {
  const r = await sb(`/cs_settings?key=eq.facturas_omitidas&select=value`);
  const v = Array.isArray(r.body) && r.body[0] ? r.body[0].value : null;
  return Array.isArray(v) ? v : [];
}
async function guardarOmitidas(lista) {
  await sb(`/cs_settings?on_conflict=key`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key: "facturas_omitidas", value: lista.slice(0, 2000), updated_at: new Date().toISOString() }) });
}

// ── Monotributo (12/11/2026): lo facturado por mes en los últimos 12 meses + la categoría ──────────
// cs_settings "monotributo": { categoria, categoria_fuente: "arca"|"manual", categoria_at, externos: {"AAAA-MM": pesos} }
// externos = lo facturado por fuera del sistema (web de ARCA), cargado a mano en el panel.
const monoKey = (id) => (Number(id || 1) === 1 ? "monotributo" : `monotributo_${Number(id)}`);
async function monoConfig(id) {
  const r = await sb(`/cs_settings?key=eq.${monoKey(id)}&select=value`);
  const v = Array.isArray(r.body) && r.body[0] ? r.body[0].value : null;
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}
async function guardarMonoConfig(v, id) {
  await sb(`/cs_settings?on_conflict=key`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key: monoKey(id), value: v, updated_at: new Date().toISOString() }) });
}
async function monotributoDe(id) {
  const hoy = hoyAR();
  const meses = ventana12(hoy);
  const em = `emisor_id=eq.${Number(id || 1)}&`;
  const [fs, primera, cfg] = await Promise.all([
    sb(`/invoices?${em}status=eq.emitida&environment=eq.produccion&fecha=gte.${meses[0]}-01&select=fecha,importe,tipo_cbte&limit=5000`),
    sb(`/invoices?${em}status=eq.emitida&environment=eq.produccion&select=fecha&order=fecha.asc&limit=1`),
    monoConfig(id),
  ]);
  const sistema = {};
  (Array.isArray(fs.body) ? fs.body : []).forEach((f) => { const m = String(f.fecha || "").slice(0, 7); if (!m) return; sistema[m] = (sistema[m] || 0) + (Number(f.tipo_cbte) === 13 ? -1 : 1) * Number(f.importe || 0); });
  Object.keys(sistema).forEach((m) => { sistema[m] = Math.round(sistema[m] * 100) / 100; });
  // Otros puntos de venta traídos de ARCA (cfg.arca = { "<pv>": { meses: {"AAAA-MM": pesos}, n, at } }).
  const otros = {};
  Object.values(cfg.arca || {}).forEach((pv) => Object.entries(pv?.meses || {}).forEach(([m, v]) => { otros[m] = Math.round(((otros[m] || 0) + Number(v || 0)) * 100) / 100; }));
  const otros_pv = Object.entries(cfg.arca || {}).map(([pv, d]) => ({ pv: Number(pv), n: d?.n || 0, at: d?.at || null, total: Math.round(Object.values(d?.meses || {}).reduce((a, v) => a + Number(v || 0), 0)) }));
  // externos_al: fecha hasta la que lo facturado por fuera está cargado desde el listado de ARCA
  // (Mis Comprobantes); los meses hasta ahí sin importe son ceros de verdad, no datos que falten.
  return { hoy, sistema, otros, otros_pv, externos: cfg.externos || {}, externos_al: cfg.externos_al || null, categoria: cfg.categoria || null, categoria_fuente: cfg.categoria_fuente || null, categoria_at: cfg.categoria_at || null, primera_factura: Array.isArray(primera.body) && primera.body[0] ? primera.body[0].fecha : null };
}
// El monotributo de todos los emisores: { hoy, emisores: { "<id>": datos } }.
async function monotributo() {
  const ems = await arcaEmisores();
  const datos = await Promise.all(ems.map((e) => monotributoDe(e.id)));
  return { hoy: hoyAR(), emisores: Object.fromEntries(ems.map((e, i) => [String(e.id), datos[i]])) };
}

// Lo que el panel ve de cada emisor: nunca el token de ARCA ni las credenciales, solo si están cargadas
// y cómo se llaman las variables de Vercel que le corresponden.
const emisorPublico = (e) => ({
  id: e.id, nombre: e.nombre || e.razon_social || `CUIT ${e.id}`, razon_social: e.razon_social || null, cuit: e.cuit || null,
  domicilio: e.domicilio || null, inicio_actividades: e.inicio_actividades || null, punto_venta: Number(e.punto_venta || 1),
  environment: e.environment || "homologacion", principal: !!e.principal, listo: arcaReady(e),
  variables: [arcaEnvNames(e).cert, arcaEnvNames(e).key],
});
const envDe = (e) => (e?.environment === "produccion" ? "produccion" : "homologacion");
const sinCert = (e) => `Falta el certificado de ${e?.nombre || e?.razon_social || "ese CUIT"} en Vercel: ${arcaEnvNames(e).cert} y ${arcaEnvNames(e).key}`;

export async function GET(req) {
  if (!(await isAdmin(req))) return Response.json({ error: "unauthorized" }, { status: 401 });
  const url = new URL(req.url);
  // Actividades del emisor en ARCA (03/11/2026): para elegir qué servicio se factura.
  const emId = Number(url.searchParams.get("emisor_id")) || null;
  if (url.searchParams.get("action") === "actividades") {
    try { const em = await arcaConfig(emId); if (!em || !arcaReady(em)) return Response.json({ actividades: [] }); return Response.json({ actividades: await listarActividades(envDe(em), em) }); }
    catch (e) { return Response.json({ actividades: [], error: String(e.message) }); }
  }
  // Datos del emisor para la vista previa del facturador (17/11/2026).
  if (url.searchParams.get("action") === "emisor") {
    const c = await arcaConfig(emId);
    return Response.json({ emisor: { razon_social: c?.razon_social || null, domicilio: c?.domicilio || null, cuit: c?.cuit || null, inicio_actividades: c?.inicio_actividades || null, punto_venta: Number(c?.punto_venta || 1) } });
  }
  if (url.searchParams.get("action") === "monotributo") return Response.json(await monotributo(), { headers: { "Cache-Control": "no-store" } });
  const opId = url.searchParams.get("operation_id");
  const limit = Math.min(Number(url.searchParams.get("limit") || 300), 500);
  const filt = opId ? `operation_id=eq.${opId}&` : "";
  const r = await sb(`/invoices?${filt}select=*,operations(operation_code),clients(first_name,last_name,client_code)&order=created_at.desc&limit=${limit}`);
  if (r.status >= 400) return Response.json({ error: JSON.stringify(r.body || "").slice(0, 200) }, { status: 500 });
  const ems = (await arcaEmisores()).map(emisorPublico);
  return Response.json({ facturas: Array.isArray(r.body) ? r.body : [], configured: ems.some((e) => e.principal && e.listo), emisores: ems, omitidas: await omitidas() });
}

const pad = (n, l) => String(n ?? 0).padStart(l, "0");

async function notaCredito(body) {
  const id = String(body.invoice_id || "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Factura inválida" }, { status: 400 });
  const r0 = await sb(`/invoices?id=eq.${id}&select=*&limit=1`);
  const fc = Array.isArray(r0.body) ? r0.body[0] : null;
  if (!fc || fc.status !== "emitida" || !fc.numero) return Response.json({ error: "La factura no está emitida" }, { status: 409 });
  if (Number(fc.tipo_cbte || 11) === 13) return Response.json({ error: "Eso ya es una nota de crédito" }, { status: 409 });
  const total = Math.round(Number(fc.importe) * 100) / 100;
  const importe = body.importe != null && body.importe !== "" ? Math.round(Number(body.importe) * 100) / 100 : total;
  if (!(importe > 0) || importe > total + 0.005) return Response.json({ error: `El importe tiene que ser mayor a 0 y hasta $ ${total.toFixed(2)}` }, { status: 400 });
  const motivo = String(body.motivo || "").trim().slice(0, 300);
  // La nota sale del mismo CUIT que emitió la factura.
  const cfg = await arcaConfig(fc.emisor_id || 1);
  if (!cfg || !arcaReady(cfg)) return Response.json({ error: sinCert(cfg) }, { status: 500 });
  const env = envDe(cfg);
  if (fc.environment && fc.environment !== env) return Response.json({ error: `La factura es de ${fc.environment} y ARCA está en ${env}` }, { status: 409 });
  const fecha = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const nroFc = `${pad(fc.punto_venta, 5)}-${pad(fc.numero, 8)}`;
  const detalle = `Nota de crédito ${importe < total ? "parcial " : ""}por Factura C ${nroFc}${motivo ? ` · ${motivo}` : ""}`.slice(0, 500);
  const base = {
    operation_id: fc.operation_id || null, client_id: fc.client_id || null, emisor_id: cfg.id, environment: env, punto_venta: Number(cfg?.punto_venta || 1),
    fecha, doc_tipo: fc.doc_tipo, doc_nro: fc.doc_nro || null, receptor_nombre: fc.receptor_nombre, receptor_domicilio: fc.receptor_domicilio,
    receptor_cond_iva: fc.receptor_cond_iva, detalle, importe, tipo_cbte: 13, items: [{ label: detalle, usd: 0, ars: importe }], tc: fc.tc || null, status: "pendiente",
  };
  let ins = await sb(`/invoices`, { method: "POST", body: JSON.stringify({ ...base, anula_id: fc.id }) });
  if (ins.status >= 400 && /anula_id/.test(JSON.stringify(ins.body || ""))) ins = await sb(`/invoices`, { method: "POST", body: JSON.stringify(base) });
  const nc = Array.isArray(ins.body) ? ins.body[0] : null;
  if (!nc?.id) return Response.json({ error: `No se pudo registrar la nota de crédito: ${JSON.stringify(ins.body || "").slice(0, 200)}` }, { status: 500 });
  try {
    const r = await emitirFacturaC({ tipo: 13, docTipo: fc.doc_tipo, docNro: fc.doc_tipo === 99 ? 0 : fc.doc_nro, condIvaReceptor: fc.receptor_cond_iva, importe, fecha, asociado: { tipo: Number(fc.tipo_cbte || 11), ptoVta: fc.punto_venta, nro: fc.numero, fecha: fc.fecha } }, env, cfg);
    await sb(`/invoices?id=eq.${nc.id}`, { method: "PATCH", body: JSON.stringify({ numero: r.numero, cae: r.cae, cae_vto: r.caeVto, status: "emitida" }) });
    return Response.json({ ok: true, id: nc.id, numero: r.numero, cae: r.cae, public_token: nc.public_token, importe });
  } catch (e) {
    await sb(`/invoices?id=eq.${nc.id}`, { method: "PATCH", body: JSON.stringify({ status: "error", error_detalle: String(e.message).slice(0, 500) }) });
    return Response.json({ error: String(e.message) }, { status: 502 });
  }
}

export async function POST(req) {
  if (!(await isAdmin(req))) return Response.json({ error: "unauthorized" }, { status: 401 });
  let body = null; try { body = await req.json(); } catch {}
  if (body?.action === "omitir" || body?.action === "reponer") {
    const id = String(body.operation_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Operación inválida" }, { status: 400 });
    const lista = (await omitidas()).filter((x) => x !== id);
    if (body.action === "omitir") lista.unshift(id);
    await guardarOmitidas(lista);
    // Decidido que no se factura: si la operación estaba esperando eso para cerrarse, se cierra ahora.
    let cerrada = false;
    if (body.action === "omitir") { try { cerrada = (await cerrarEntregadas({ soloId: id })).cerradas.length > 0; } catch (e) { console.error("[facturas] cierre al omitir", e); } }
    return Response.json({ ok: true, omitidas: lista, cerrada });
  }
  // Monotributo: guardar la categoría elegida a mano y lo facturado por fuera del sistema.
  const emIdBody = Number(body?.emisor_id) > 0 ? Number(body.emisor_id) : null;
  // ── Emisores: alta / edición, cuál es el principal, quitar ──
  if (body?.action === "emisor_guardar") {
    const txt = (v, n) => String(v ?? "").trim().slice(0, n) || null;
    const cuit = String(body.cuit || "").replace(/\D/g, "");
    const fila = { nombre: txt(body.nombre, 60), razon_social: txt(body.razon_social, 200), domicilio: txt(body.domicilio, 300), punto_venta: Math.max(1, Math.min(99999, Number(body.punto_venta) || 1)), inicio_actividades: /^\d{4}-\d{2}-\d{2}$/.test(String(body.inicio_actividades || "")) ? body.inicio_actividades : null, updated_at: new Date().toISOString() };
    if (cuit) { if (cuit.length !== 11) return Response.json({ error: "El CUIT tiene que tener 11 dígitos" }, { status: 400 }); fila.cuit = cuit; }
    const todos = await arcaEmisores();
    if (cuit && todos.some((e) => String(e.cuit || "").replace(/\D/g, "") === cuit && e.id !== Number(body.id))) return Response.json({ error: "Ese CUIT ya está cargado" }, { status: 409 });
    if (Number(body.id) > 0) {
      if (!todos.some((e) => e.id === Number(body.id))) return Response.json({ error: "Ese CUIT no existe" }, { status: 404 });
      const r = await sb(`/arca_config?id=eq.${Number(body.id)}`, { method: "PATCH", body: JSON.stringify(fila) });
      if (r.status >= 400) return Response.json({ error: JSON.stringify(r.body || "").slice(0, 200) }, { status: 500 });
    } else {
      if (!cuit) return Response.json({ error: "Falta el CUIT" }, { status: 400 });
      if (!fila.nombre && !fila.razon_social) return Response.json({ error: "Falta el nombre" }, { status: 400 });
      const id = Math.max(0, ...todos.map((e) => Number(e.id) || 0)) + 1;
      const r = await sb(`/arca_config`, { method: "POST", body: JSON.stringify({ ...fila, id, environment: "produccion", principal: todos.length === 0 }) });
      if (r.status >= 400) return Response.json({ error: JSON.stringify(r.body || "").slice(0, 200) }, { status: 500 });
    }
    return Response.json({ ok: true, emisores: (await arcaEmisores()).map(emisorPublico) });
  }
  if (body?.action === "emisor_principal") {
    const todos = await arcaEmisores();
    const e = todos.find((x) => x.id === Number(body.id));
    if (!e) return Response.json({ error: "Ese CUIT no existe" }, { status: 404 });
    if (!e.principal) {
      // Índice único: primero se saca la marca del anterior. Si el segundo paso fallara, se repone.
      const antes = todos.find((x) => x.principal);
      await sb(`/arca_config?principal=is.true`, { method: "PATCH", body: JSON.stringify({ principal: false }) });
      const r = await sb(`/arca_config?id=eq.${e.id}`, { method: "PATCH", body: JSON.stringify({ principal: true, updated_at: new Date().toISOString() }) });
      if (r.status >= 400) { if (antes) await sb(`/arca_config?id=eq.${antes.id}`, { method: "PATCH", body: JSON.stringify({ principal: true }) }); return Response.json({ error: "No se pudo cambiar el principal" }, { status: 500 }); }
    }
    return Response.json({ ok: true, emisores: (await arcaEmisores()).map(emisorPublico) });
  }
  if (body?.action === "emisor_quitar") {
    const id = Number(body.id);
    const e = (await arcaEmisores()).find((x) => x.id === id);
    if (!e) return Response.json({ error: "Ese CUIT no existe" }, { status: 404 });
    if (e.principal || id === 1) return Response.json({ error: "Ese CUIT no se puede quitar" }, { status: 409 });
    const usados = await sb(`/invoices?emisor_id=eq.${id}&select=id&limit=1`);
    if (Array.isArray(usados.body) && usados.body.length) return Response.json({ error: "Ese CUIT ya tiene comprobantes: no se puede quitar" }, { status: 409 });
    await sb(`/arca_config?id=eq.${id}`, { method: "DELETE" });
    await sb(`/cs_settings?key=eq.${monoKey(id)}`, { method: "DELETE" });
    return Response.json({ ok: true, emisores: (await arcaEmisores()).map(emisorPublico) });
  }
  if (body?.action === "monotributo") {
    const cfg = await monoConfig(emIdBody);
    if (body.categoria !== undefined) {
      if (body.categoria && !CATEGORIAS.includes(body.categoria)) return Response.json({ error: "Categoría inválida" }, { status: 400 });
      cfg.categoria = body.categoria || null; cfg.categoria_fuente = body.categoria ? "manual" : null; cfg.categoria_at = new Date().toISOString();
    }
    if (body.externos && typeof body.externos === "object") {
      const ext = {};
      Object.entries(body.externos).forEach(([m, v]) => { const n = Math.round(Number(v) * 100) / 100; if (/^\d{4}-\d{2}$/.test(m) && n > 0) ext[m] = n; });
      cfg.externos = ext;
      // revisado: lo de afuera quedó repasado hasta hoy (los meses sin importe son ceros de verdad).
      if (body.revisado === true) { cfg.externos_al = hoyAR(); cfg.externos_fuente = "manual"; }
    }
    await guardarMonoConfig(cfg, emIdBody);
    return Response.json({ ok: true, ...(await monotributo()) });
  }
  // Descripciones de la mercadería al castellano, para la factura de venta (17/11/2026). No toca ARCA.
  if (body?.action === "traducir") {
    const textos = (Array.isArray(body.textos) ? body.textos : []).slice(0, 60).map((t) => String(t || "").slice(0, 200));
    if (!textos.length) return Response.json({ textos: [] });
    try {
      const out = await callClaudeText({
        model: HAIKU_MODEL, feature: "factura_traducir", max_tokens: 3000,
        system: "Traducís descripciones de productos de una factura comercial al castellano rioplatense neutro, para el detalle de una factura de venta en Argentina. Reglas: una traducción por línea de entrada, en el mismo orden; corta y natural (como la escribiría un comercio); conservá marcas, modelos, medidas y códigos tal cual; primera letra en mayúscula, sin punto final; si ya está en castellano, devolvela igual. Respondé SOLO un array JSON de strings, sin texto extra.",
        user: JSON.stringify(textos),
      });
      const m = String(out || "").match(/\[[\s\S]*\]/);
      const arr = m ? JSON.parse(m[0]) : null;
      if (!Array.isArray(arr) || arr.length !== textos.length) return Response.json({ error: "No se pudo traducir" }, { status: 502 });
      return Response.json({ textos: arr.map((t, i) => String(t || "").trim().slice(0, 120) || textos[i]) });
    } catch (e) { return Response.json({ error: String(e.message || e).slice(0, 160) }, { status: 502 }); }
  }
  if (body?.action === "nota_credito") return notaCredito(body);
  // De acá para abajo todo habla con ARCA en nombre de un emisor: el pedido, o el principal.
  const em = await arcaConfig(emIdBody);
  if (!em) return Response.json({ error: "Ese CUIT no existe" }, { status: 404 });
  if (!arcaReady(em)) return Response.json({ error: sinCert(em) }, { status: 500 });
  // Monotributo: sumar lo facturado en los OTROS puntos de venta consultándolo en ARCA (12/11/2026).
  // Recorre de la última factura hacia atrás (Factura C, Nota de Débito C y Nota de Crédito C) hasta
  // salir de la ventana de 12 meses. Sin pto_vta prueba del 1 al 6, salteando el del sistema.
  if (body?.action === "monotributo_importar") {
    const env = envDe(em);
    const propio = Number(em?.punto_venta || 1);
    const desde = `${ventana12(hoyAR())[0]}-01`;
    const pvs = (body.pto_vta ? [Number(body.pto_vta)] : [1, 2, 4, 5, 6, 3]).filter((x) => x > 0 && x !== propio);
    const t0 = Date.now();
    const cfg = await monoConfig(em.id);
    cfg.arca = cfg.arca || {};
    const informe = [];
    for (const pv of pvs) {
      const meses = {}; let n = 0, completo = true, error = null;
      try {
        for (const [tipo, signo] of [[11, 1], [12, 1], [13, -1]]) {
          let nro = await ultimoComprobante(pv, tipo, env, em);
          let fin = false;
          while (nro > 0 && !fin) {
            if (Date.now() - t0 > 45000) { completo = false; break; }
            const lote = []; for (let k = 0; k < 8 && nro - k > 0; k++) lote.push(nro - k);
            const rs = await Promise.all(lote.map((x) => consultarComprobante(pv, tipo, x, env, em).catch(() => null)));
            rs.forEach((c) => { if (!c) return; if (c.fecha < desde) { fin = true; return; } const m = c.fecha.slice(0, 7); meses[m] = Math.round(((meses[m] || 0) + signo * c.total) * 100) / 100; n++; });
            nro -= lote.length;
          }
        }
      } catch (e) { error = String(e.message).slice(0, 200); }
      if (n > 0 && completo) cfg.arca[String(pv)] = { meses, n, at: new Date().toISOString() };
      informe.push({ pv, comprobantes: n, completo, error, total: Math.round(Object.values(meses).reduce((a, v) => a + v, 0)) });
      if (Date.now() - t0 > 45000) break;
    }
    await guardarMonoConfig(cfg, em.id);
    return Response.json({ ok: true, informe, ...(await monotributo()) });
  }
  // Monotributo: traer la categoría vigente del padrón de ARCA.
  if (body?.action === "monotributo_arca") {
    try {
      const c = await categoriaMonotributoPropia(envDe(em), em);
      if (!c) return Response.json({ error: "El padrón de ARCA no informa la categoría" }, { status: 502 });
      const cfg = await monoConfig(em.id);
      cfg.categoria = c.letra; cfg.categoria_fuente = "arca"; cfg.categoria_at = new Date().toISOString(); cfg.categoria_desc = c.descripcion;
      await guardarMonoConfig(cfg, em.id);
      return Response.json({ ok: true, ...(await monotributo()) });
    } catch (e) { return Response.json({ error: String(e.message) }, { status: 502 }); }
  }
  const docTipo = Number(body?.doc_tipo);
  // Ítems (03/11/2026): detalle, cantidad y precio unitario en ARS (usd/tc solo si vinieron de una op).
  // El total fiscal es la suma de los ítems; sin ítems, el importe directo.
  const itemsIn = Array.isArray(body?.items) && body.items.length > 0 ? body.items.slice(0, 60).map((i) => ({ label: String(i.label || "").slice(0, 120), cantidad: Number(i.cantidad) > 0 ? Number(i.cantidad) : 1, unitario: Number(i.unitario) || 0, usd: Number(i.usd) || 0, ars: Math.round((Number(i.ars) || 0) * 100) / 100 })).filter((i) => i.ars > 0) : null;
  const importe = itemsIn ? Math.round(itemsIn.reduce((s, i) => s + i.ars, 0) * 100) / 100 : Math.round(Number(body?.importe) * 100) / 100;
  const actividadId = Number(body?.actividad_id) > 0 ? Number(body.actividad_id) : null;
  const condIva = Number(body?.receptor_cond_iva);
  if (![80, 96, 99].includes(docTipo)) return Response.json({ error: "doc_tipo inválido (80 CUIT / 96 DNI / 99 consumidor final)" }, { status: 400 });
  if (!(importe > 0)) return Response.json({ error: "Importe inválido" }, { status: 400 });
  if (!condIva) return Response.json({ error: "Falta la condición IVA del receptor" }, { status: 400 });
  const docNro = String(body.doc_nro || "").replace(/\D/g, "");
  if (docTipo !== 99 && docNro.length < 7) return Response.json({ error: "Documento del receptor inválido" }, { status: 400 });

  const cfg = em;
  const env = envDe(em);
  const fecha = body.fecha && /^\d{4}-\d{2}-\d{2}$/.test(body.fecha) ? body.fecha : new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

  // Se guarda primero como pendiente: si ARCA aprueba y el guardado fallara, el
  // comprobante no queda huérfano sin registro local.
  const ins = await sb(`/invoices`, {
    method: "POST",
    body: JSON.stringify({
      operation_id: body.operation_id || null,
      client_id: body.client_id || null,
      emisor_id: em.id,
      environment: env,
      punto_venta: Number(cfg?.punto_venta || 1),
      fecha,
      doc_tipo: docTipo,
      doc_nro: docTipo === 99 ? null : docNro,
      receptor_nombre: String(body.receptor_nombre || "").slice(0, 200) || (docTipo === 99 ? "Consumidor Final" : null),
      receptor_domicilio: String(body.receptor_domicilio || "").slice(0, 300) || null,
      receptor_cond_iva: condIva,
      detalle: String(body.detalle || "Servicios logísticos").slice(0, 500),
      importe,
      // Conceptos con su USD y el TC aplicado — solo presentación del PDF (el total fiscal es importe).
      items: itemsIn,
      tc: Number(body.tc) > 0 ? Number(body.tc) : null,
      actividad_id: actividadId,
      actividad_desc: String(body.actividad_desc || "").slice(0, 200) || null,
      status: "pendiente",
    }),
  });
  const inv = Array.isArray(ins.body) ? ins.body[0] : null;
  if (!inv?.id) return Response.json({ error: "No se pudo registrar la factura" }, { status: 500 });

  try {
    // concepto 1 = venta de mercadería (Productos); el resto sale como Servicios, igual que siempre.
    const r = await emitirFacturaC({ docTipo, docNro: docTipo === 99 ? 0 : docNro, condIvaReceptor: condIva, importe, fecha, actividadId, concepto: Number(body?.concepto) === 1 ? 1 : 2 }, env, em);
    await sb(`/invoices?id=eq.${inv.id}`, { method: "PATCH", body: JSON.stringify({ numero: r.numero, cae: r.cae, cae_vto: r.caeVto, status: "emitida" }) });
    // Facturada: si la operación estaba esperando la factura para cerrarse, se cierra ahora (y sale el mail con los papeles).
    let cerrada = false;
    if (body.operation_id) { try { cerrada = (await cerrarEntregadas({ soloId: body.operation_id })).cerradas.length > 0; } catch (e) { console.error("[facturas] cierre al facturar", e); } }
    return Response.json({ ok: true, id: inv.id, numero: r.numero, cae: r.cae, cae_vto: r.caeVto, environment: env, public_token: inv.public_token, emisor_id: em.id, cerrada });
  } catch (e) {
    await sb(`/invoices?id=eq.${inv.id}`, { method: "PATCH", body: JSON.stringify({ status: "error", error_detalle: String(e.message).slice(0, 500) }) });
    return Response.json({ error: String(e.message) }, { status: 502 });
  }
}
