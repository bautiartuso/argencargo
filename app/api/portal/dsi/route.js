// GET /api/portal/dsi?op_id=…[&formato=html][&ver=1][&s=firma]
// Destinación simplificada de Argencargo (27/10/2026) para monotributistas y consumidores finales:
// formato de la de DHL con los datos reales de la DSI de ARCA y solo la mercadería del cliente.
// 16/12/2026: a monotributistas y consumidores finales ya no les sale esa destinación sino la
// "Liquidación de la operación" de Argencargo (lib/dsi-argencargo.js, armarLiquidacionOp): la
// mercadería y los importes de la operación, con los datos de identificación de la guía. Desde el
// 17/12/2026 el PDF trae antes una hoja aparte, la "Constancia de ingreso": los datos del registro
// (guía, viaje, manifiesto, particular, liquidación, courier, importador), sin importes. Para un
// responsable inscripto sigue saliendo el documento con los datos de la DSI.
// Acceso: el cliente dueño de la op, admin/empleado, o un link firmado (?s=) que genera el equipo
// con &firmar=1 para poder mandarlo o abrirlo sin sesión.
import { quienLlama, firmaLink } from "../../../../lib/auth-server";
import { leerDsiPdf } from "../../../../lib/dsi-server";
import { armarDsiArgencargo, dsiArgencargoHtml, condicionDgi, armarLiquidacionOp, liquidacionOpHtml, armarConstancia } from "../../../../lib/dsi-argencargo";
import { nombreArchivo, BASE_URL } from "../../../../lib/legajo-server";
import { launchBrowser } from "../../../../lib/chromium";
import { arcaReady, arcaConfig, consultarPadron } from "../../../../lib/arca";
import { minKgAereoDe } from "../../../../lib/calc";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const SB = process.env.SUPABASE_SERVICE_ROLE;
const UUID = /^[0-9a-f-]{36}$/i;
async function svc(path, init = {}) {
  const r = await fetch(`${SB_URL}${path}`, { ...init, cache: "no-store", headers: { apikey: SB, Authorization: `Bearer ${SB}`, "Content-Type": "application/json", ...(init.headers || {}) } });
  const t = await r.text(); let d = null; try { d = JSON.parse(t); } catch {}
  return Array.isArray(d) ? d : d;
}
const lista = (x) => (Array.isArray(x) ? x : []);
const json = (d, status = 200) => Response.json(d, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req) {
  const q = new URL(req.url).searchParams;
  const opId = q.get("op_id") || "";
  if (!UUID.test(opId)) return json({ error: "op_invalida" }, 400);
  const firmado = q.get("s") && q.get("s") === firmaLink(`dsi:${opId}`);

  const [op] = lista(await svc(`/rest/v1/operations?id=eq.${opId}&select=id,operation_code,channel,origin,created_at,client_id,budget_taxes,budget_tax_detail,clients(auth_user_id,tax_condition,min_kg_aereo,first_name,last_name,street,floor_apt,city,province,postal_code)&limit=1`));
  if (!op) return json({ error: "no_encontrada" }, 404);
  let quien = null;
  if (!firmado) {
    quien = await quienLlama(req);
    const esDueno = quien?.id && op.clients?.auth_user_id === quien.id;
    if (!quien?.staff && !esDueno) return json({ error: "no_autorizado" }, 401);
  }
  // El equipo pide el link firmado para abrirlo o compartirlo.
  if (q.get("firmar") === "1") {
    if (!quien?.staff) return json({ error: "no_autorizado" }, 401);
    return json({ url: `${BASE_URL}/api/portal/dsi?op_id=${opId}&s=${firmaLink(`dsi:${opId}`)}&ver=1` });
  }

  const [docs, fos, bultosR, fii, cfgR, itemsOpR] = await Promise.all([
    svc(`/rest/v1/legajo_docs?operation_id=eq.${opId}&tipo=eq.dsi&borrado_at=is.null&storage_path=not.is.null&select=id,storage_path,datos,flight_id,uploaded_at&order=uploaded_at.desc`),
    svc(`/rest/v1/flight_operations?operation_id=eq.${opId}&select=flight_id,flights(id,flight_code,international_carrier,international_tracking,dest_name,dest_tax_id,dest_address,received_at)`),
    svc(`/rest/v1/operation_packages?operation_id=eq.${opId}&select=quantity,gross_weight_kg,length_cm,width_cm,height_cm`),
    svc(`/rest/v1/flight_invoice_items?operation_id=eq.${opId}&select=flight_id,description,quantity,unit_price_declared_usd,hs_code,sort_order&order=sort_order.asc`),
    svc(`/rest/v1/calc_config?key=eq.cert_flete_aereo_ficticio&select=value`),
    svc(`/rest/v1/operation_items?operation_id=eq.${opId}&select=description,quantity,unit_price_usd,ncm_code,import_duty_rate,statistics_rate,iva_rate&order=created_at.asc`),
  ]);
  const doc = lista(docs)[0];
  if (!doc) return json({ error: "sin_dsi", mensaje: "La operación todavía no tiene la DSI cargada en el legajo." }, 404);
  const fo = lista(fos).find((x) => x.flight_id === doc.flight_id) || lista(fos)[0];
  const flight = fo?.flights || null;

  // Cabecera completa: si la DSI se cargó antes de que el lector la sacara, se lee del PDF y se guarda.
  let datos = doc.datos || {};
  if (!datos.cab?.idLiquidacion || datos.cab.idViaje === undefined) { // idViaje: lo que se leyó antes del 17/12 no lo traía
    const r = await fetch(`${SB_URL}/storage/v1/object/legajos/${doc.storage_path}`, { headers: { apikey: SB, Authorization: `Bearer ${SB}` } });
    if (r.ok) {
      try {
        const leido = await leerDsiPdf(await r.arrayBuffer());
        if (leido?.cab?.idLiquidacion || leido?.lines?.length) {
          datos = { ...datos, ...leido, cab: { ...(datos.cab || {}), ...leido.cab } };
          await svc(`/rest/v1/legajo_docs?storage_path=eq.${encodeURIComponent(doc.storage_path)}&tipo=eq.dsi`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ datos }) });
        }
      } catch (e) { console.error("[portal/dsi] lectura", e?.message); }
    }
  }
  // Condición ante ARCA de quien figura como destinatario de la guía (se consulta una vez y se guarda).
  const cuitDest = String(datos.cab?.destinatarioCuit || datos.destinatario?.cuit || flight?.dest_tax_id || "").replace(/\D/g, "");
  if (cuitDest.length === 11 && datos.cab && datos.cab.destinatarioCondIva === undefined && arcaReady()) {
    try {
      const cfg = await arcaConfig();
      const p = await consultarPadron(cuitDest, cfg?.environment === "produccion" ? "produccion" : "homologacion");
      datos = { ...datos, cab: { ...datos.cab, destinatarioCondIva: p?.cond_iva ?? 5 } };
      await svc(`/rest/v1/legajo_docs?storage_path=eq.${encodeURIComponent(doc.storage_path)}&tipo=eq.dsi`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ datos }) });
    } catch (e) { console.error("[portal/dsi] padrón", e?.message); }
  }

  const opsEnGuia = flight?.id ? lista(await svc(`/rest/v1/flight_operations?flight_id=eq.${flight.id}&select=operation_id`)).length : 1;
  const items = lista(fii).filter((i) => !flight?.id || i.flight_id === flight.id);
  const bultos = lista(bultosR).reduce((a, p) => a + Number(p.quantity || 1), 0) || 1;
  // Flete declarado para monotributo/CF: el ficticio por kg facturable, con el mismo
  // mínimo y el mismo volumétrico (÷5000) que la calculadora.
  const pf = lista(bultosR).reduce((a, p) => { const q = Number(p.quantity || 1); const b = Number(p.gross_weight_kg || 0) * q; const l = Number(p.length_cm || 0), w = Number(p.width_cm || 0), h = Number(p.height_cm || 0); const v = l && w && h ? (l * w * h / 5000) * q : 0; return a + Math.max(b, v); }, 0);
  // El mismo flete aéreo ficticio que usa la calculadora (calc_config.cert_flete_aereo_ficticio).
  const tasaFlete = Number(lista(cfgR)[0]?.value) || 3.25;
  const kg = pf > 0 ? Math.max(pf, minKgAereoDe(op.origin, op.created_at ? Date.parse(op.created_at) : Date.now(), op.clients)) : 0;
  const fleteDeclarado = kg > 0 ? Math.round(kg * tasaFlete * 100) / 100 : null;
  // Monotributistas y consumidores finales: el contacto y el destinatario son el cliente, con su
  // domicilio cargado en el sistema. CUIT, condición y el resto quedan como en la guía.
  const cl = op.clients || {};
  const mayus = (t) => String(t || "").replace(/\s+/g, " ").trim().toUpperCase();
  const cliente = cl.tax_condition !== "responsable_inscripto" && mayus(`${cl.first_name || ""} ${cl.last_name || ""}`)
    ? { nombre: mayus(`${cl.first_name || ""} ${cl.last_name || ""}`), domicilio: [mayus(`${cl.street || ""} ${cl.floor_apt || ""}`), mayus(cl.city), mayus(cl.province)].filter(Boolean).join(" ") }
    : null;
  const d = armarDsiArgencargo({ dsi: datos, flight, op, items, bultos, condicion: condicionDgi(datos.cab?.destinatarioCondIva), unica: opsEnGuia === 1, fleteDeclarado, cliente });
  // Monotributo y consumidor final: la liquidación de la operación (no la destinación).
  const esLiquidacion = !!cliente && lista(itemsOpR).length > 0;
  // La constancia sale solo si se pudieron leer los números del registro: sin ellos sería una hoja vacía.
  const conRegistro = !!(datos.cab?.idManifiesto || datos.cab?.idParticular || datos.cab?.idLiquidacion);
  const html = esLiquidacion
    ? liquidacionOpHtml(armarLiquidacionOp({ cabecera: { guia: d.guia, solicitud: d.solicitud, remitente: d.remitente, pfDgi: d.pfDgi, contenido: d.contenido, tipoEnvio: d.tipoEnvio, contacto: d.contacto, destinatario: d.destinatario, domicilio: d.domicilio, fechaLlegada: d.fechaLlegada, piezas: d.piezas, importador: d.importador, cuit: d.cuit }, items: lista(itemsOpR), td: op.budget_tax_detail, impuestos: op.budget_taxes }), conRegistro ? armarConstancia(d, datos.cab || {}, opsEnGuia === 1) : null)
    : dsiArgencargoHtml(d);
  if (q.get("formato") === "html") return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });

  let browser = null;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle0", timeout: 30000 });
    const pdf = await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
    const nombre = nombreArchivo(`${esLiquidacion ? "Constancia y liquidacion" : "Destinacion simplificada"} ${op.operation_code}.pdf`);
    return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${q.get("ver") === "1" ? "inline" : "attachment"}; filename="${nombre}"`, "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[portal/dsi] pdf", e?.message);
    return json({ error: "pdf" }, 500);
  } finally { if (browser) await browser.close().catch(() => {}); }
}
