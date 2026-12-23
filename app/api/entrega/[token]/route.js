// GET  /api/entrega/[token] → datos de la operación para la pantalla pública de "carga lista"
// POST /api/entrega/[token] → cliente confirma envío/retiro + método de pago

import { fetchDolar } from "../../../../lib/dolar";
import { OFICINA_DESDE, mudanza } from "../../../../lib/oficina";
import { lugarRetiro, enLugar, franjasRetiro, esLclFcl, franjaCorta, consultaRetiroEspecial, mapaRetiroEspecial, claveLugar, esHoraExacta, horarioTxt } from "../../../../lib/retiro-lugar";
import { DELIVERY_CFG_KEYS, matchLocality, matchDireccion, computeDeliveryCostUsd, kgDeBultos } from "../../../../lib/delivery";
import { franquiciaDe, baseConFranquicia, tasaInternos, minKgPropio } from "../../../../lib/calc";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const SB = process.env.SUPABASE_SERVICE_ROLE;
const BASE_URL = process.env.PUBLIC_BASE_URL || "https://www.argencargo.com.ar";

import { diasFeriados, queryFeriadosAr, esDiaReducido } from "../../../../lib/feriados-ar";
const sbFetch = async (path, init = {}) => {
  const r = await fetch(`${SB_URL}/rest/v1${path}`, {
    ...init,
    headers: { apikey: SB, Authorization: `Bearer ${SB}`, "Content-Type": "application/json", Prefer: "return=representation", ...(init.headers || {}) },
  });
  const txt = await r.text();
  let parsed = null; try { parsed = JSON.parse(txt); } catch {}
  return { status: r.status, body: parsed };
};

// collected_amount puede estar cargado en ARS (collection_currency) — convertir a USD antes de
// restar, si no el saldo (y el total) da mal para cualquier cobro que no esté en USD.
function usdCollected(op) {
  if (!op.is_collected) return 0;
  const raw = Number(op.collected_amount || 0);
  if (op.collection_currency === "ARS") {
    const rate = Number(op.collection_exchange_rate || 0);
    return rate > 0 ? raw / rate : 0;
  }
  return raw;
}

// RI con entrega directa por courier al domicilio: el link no coordina nada — es
// detalle + documentos + pago. NULL en ri_entrega_directa = automatico para RI;
// false = excepcion (ese RI usa el flujo normal); true = forzar.
// Solo existe en el aéreo A (courier): un RI en marítimo retira o coordina como cualquiera (07/10/2026).
function esRiDirecta(op) {
  if (op.channel !== "aereo_blanco") return false;
  if (op.ri_entrega_directa === false) return false;
  return op.ri_entrega_directa === true || op.clients?.tax_condition === "responsable_inscripto";
}

function fullAddress(c) {
  const parts = [c.street, c.floor_apt].filter(Boolean).join(", ");
  return [parts, c.city].filter(Boolean).join(", ");
}

// Cobros parciales registrados por op (operation_client_payments) — el link los tiene que
// restar igual que el panel de Entregas, si no le muestra al cliente un saldo inflado.
async function pagosParciales(ids) {
  if (!ids.length) return {};
  const r = await sbFetch(`/operation_client_payments?operation_id=in.(${ids.join(",")})&select=operation_id,amount_usd`);
  const m = {};
  (Array.isArray(r.body) ? r.body : []).forEach((p) => { m[p.operation_id] = (m[p.operation_id] || 0) + Number(p.amount_usd || 0); });
  return m;
}
// Mismo criterio que el panel: los cobros parciales registrados pisan al legacy collected.
function collectedOf(op, pagos) { const p = Number(pagos || 0); return p > 0 ? p : usdCollected(op); }
function saldoOf(op, pagos) {
  return Math.max(0, Number(op.budget_total || 0) + Number(op.debt_applied_usd || 0)
    - Number(op.total_anticipos || 0) - collectedOf(op, pagos)
    - Number(op.credit_applied_usd || 0) - Number(op.discount_applied_usd || 0));
}

const HERMANA_SEL = "id,operation_code,description,channel,created_at,delivery_ready_at,budget_total,credit_applied_usd,debt_applied_usd,total_anticipos,discount_applied_usd,collected_amount,is_collected,collection_currency,collection_exchange_rate,delivery_choice,delivery_cost_usd,delivery_day,delivery_slot,delivery_confirmed_at,delivery_group_id";

// Retiro propio del contenedor (otra dirección, hora a elegir): { [op_id]: esp }. Si la consulta
// falla, nadie tiene retiro propio y todo sigue como siempre.
async function retirosEspeciales(opIds) {
  const ids = (opIds || []).filter(Boolean);
  if (!ids.length) return {};
  const r = await sbFetch(`/${consultaRetiroEspecial(ids)}`).catch(() => null);
  return mapaRetiroEspecial(r?.body);
}

// Otras cargas LISTAS del mismo cliente (avisadas o entregables, sin entregar todavía):
// el link las ofrece para coordinar todo en una sola visita.
async function loadHermanas(op) {
  if (!op.client_id) return [];
  const r = await sbFetch(`/operations?client_id=eq.${op.client_id}&id=neq.${op.id}&delivery_completed_at=is.null&status=not.in.(pendiente,en_deposito_origen,en_preparacion,en_transito,operacion_cerrada,cancelada)&or=(status.eq.entregada,delivery_ready_at.not.is.null)&select=${HERMANA_SEL}&order=created_at.asc`);
  // Solo se pueden coordinar juntas las cargas que se retiran en el mismo lugar (LCL/FCL va por Conesa;
  // un contenedor con retiro propio, por su dirección).
  const todas = Array.isArray(r.body) ? r.body : [];
  const espH = todas.length ? await retirosEspeciales([op.id, ...todas.map((o) => o.id)]) : {};
  const list = todas.filter((o) => claveLugar(o.channel, espH[o.id]) === claveLugar(op.channel, espH[op.id]));
  if (list.length === 0) return [];
  const [pk, pagos] = await Promise.all([
    sbFetch(`/operation_packages?operation_id=in.(${list.map((o) => o.id).join(",")})&select=operation_id,quantity,gross_weight_kg,length_cm,width_cm,height_cm,national_tracking`),
    pagosParciales(list.map((o) => o.id)),
  ]);
  // Por carga: bultos, m³ y kilos facturables (para mostrarlas todas iguales en el link único) y trackings.
  const bm = {}, m3 = {}, kgf = {}, trk = {};
  (Array.isArray(pk.body) ? pk.body : []).forEach((p) => {
    const q = Number(p.quantity || 1), l = Number(p.length_cm || 0), w = Number(p.width_cm || 0), h = Number(p.height_cm || 0);
    bm[p.operation_id] = (bm[p.operation_id] || 0) + q;
    m3[p.operation_id] = (m3[p.operation_id] || 0) + (l && w && h ? (l * w * h / 1e6) * q : 0);
    kgf[p.operation_id] = (kgf[p.operation_id] || 0) + Math.max(Number(p.gross_weight_kg || 0) * q, l && w && h ? (l * w * h / 5000) * q : 0);
    const t = String(p.national_tracking || "").trim();
    if (t && t !== "-" && !/^SEA\s/i.test(t)) (trk[p.operation_id] = trk[p.operation_id] || new Set()).add(t);
  });
  return list.map((o) => ({
    id: o.id,
    operation_code: o.operation_code,
    description: o.description,
    channel: o.channel,
    created_at: o.created_at,
    delivery_ready_at: o.delivery_ready_at,
    bultos: bm[o.id] || 0,
    m3: Math.round((m3[o.id] || 0) * 1e4) / 1e4,
    peso_facturable: Math.round((kgf[o.id] || 0) * 100) / 100,
    tracking: [...(trk[o.id] || [])],
    saldo: Math.round(saldoOf(o, pagos[o.id]) * 100) / 100,
    delivery_day: o.delivery_day,
    delivery_slot: o.delivery_slot,
    delivery_confirmed_at: o.delivery_confirmed_at,
    delivery_group_id: o.delivery_group_id,
  }));
}

async function loadOpData(token) {
  const opRes = await sbFetch(`/operations?delivery_public_token=eq.${encodeURIComponent(token)}&select=*,clients(first_name,last_name,client_code,street,floor_apt,postal_code,city,province,tax_condition,min_kg_aereo,dni,email,whatsapp,account_balance_usd)&limit=1`);
  if (opRes.status >= 400 || !Array.isArray(opRes.body) || opRes.body.length === 0) return null;
  return opRes.body[0];
}


// Peso facturable de los bultos de varias ops (de ahí sale el recargo por volumen del envío a domicilio).
async function kgDeOps(ids) {
  const v = (ids || []).filter(Boolean);
  if (!v.length) return 0;
  const r = await sbFetch(`/operation_packages?operation_id=in.(${v.join(",")})&select=gross_weight_kg,quantity,length_cm,width_cm,height_cm`);
  return kgDeBultos(Array.isArray(r.body) ? r.body : []);
}

// Un envío ya coordinado conserva el precio con el que se coordinó (decisión de Bautista, 11/12/2026):
// si es la misma zona y la operación va sola, vale el costo guardado y no la regla de hoy.
const costoGuardado = (op, match, extras) => (op?.delivery_choice === "propio" && Number(op.delivery_cost_usd || 0) > 0 && match && op.delivery_zone === match.name && !op.delivery_group_id && !(extras > 0) ? Number(op.delivery_cost_usd) : null);

async function loadDeliveryPricing() {
  const [configRes, locRes] = await Promise.all([
    sbFetch(`/calc_config?key=in.(${DELIVERY_CFG_KEYS})&select=key,value`),
    sbFetch(`/delivery_localities?active=eq.true&select=name,keywords,km_from_origin,peaje_ars&order=sort_order.asc`),
  ]);
  const cfg = {};
  (Array.isArray(configRes.body) ? configRes.body : []).forEach(r => { cfg[r.key] = Number(r.value); });
  const localities = Array.isArray(locRes.body) ? locRes.body : [];
  return { cfg, localities };
}

// Excepción por contenedor (maritime_containers.entrega_desde): la carga no se puede coordinar
// para antes de esa fecha aunque el link ya esté mandado. Devuelve "YYYY-MM-DD" o null.
async function entregaDesdeDe(opIds) {
  const ids = (opIds || []).filter(Boolean);
  if (!ids.length) return null;
  const r = await sbFetch(`/maritime_shipments?operation_id=in.(${ids.join(",")})&select=maritime_containers(entrega_desde)`);
  const fechas = (Array.isArray(r.body) ? r.body : []).map((x) => x.maritime_containers?.entrega_desde).filter(Boolean).sort();
  return fechas.length ? fechas[fechas.length - 1] : null;
}

export async function GET(req, { params }) {
  if (!SB) return Response.json({ error: "Server config missing" }, { status: 500 });
  const { token } = await params;
  if (!token) return Response.json({ error: "Token requerido" }, { status: 400 });

  const op = await loadOpData(token);
  if (!op) return Response.json({ error: "No encontramos esta operación o el link expiró" }, { status: 404 });

  // Cotización rápida del envío a domicilio cuando el cliente cambia localidad o CP en el link
  // (?cotizar=1&localidad=&cp=&extra=id,id). Mismo cálculo que al confirmar.
  const qs = new URL(req.url).searchParams;
  if (qs.get("cotizar")) {
    const { cfg, localities } = await loadDeliveryPricing();
    const m = matchDireccion(qs.get("localidad"), qs.get("cp"), localities);
    const extra = String(qs.get("extra") || "").split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    let extraOk = [];
    if (extra.length) {
      const r = await sbFetch(`/operations?id=in.(${extra.join(",")})&client_id=eq.${op.client_id}&status=not.in.(operacion_cerrada,cancelada)&select=id`);
      extraOk = (Array.isArray(r.body) ? r.body : []).map((x) => x.id);
    }
    const kg = await kgDeOps([op.id, ...extraOk]);
    return Response.json({ zone: m ? m.name : null, price: m ? (costoGuardado(op, m, extraOk.length) ?? computeDeliveryCostUsd(m, cfg, kg)) : null });
  }
  // Registro de apertura del link (primera vez, última vez, cantidad) — lo ven Entregas y Argy.
  // En desarrollo no cuenta: si no, probar el link en local marca que el cliente lo abrió.
  if (process.env.NODE_ENV !== "development") sbFetch(`/rpc/link_opened`, { method: "POST", body: JSON.stringify({ p_token: token }) }).catch(() => {});

  const [pkgsRes, settingsRes, itemsRes, { cfg, localities }, hermanas, pagosOp, factRes] = await Promise.all([
    sbFetch(`/operation_packages?operation_id=eq.${op.id}&select=package_number,quantity,gross_weight_kg,length_cm,width_cm,height_cm,national_tracking&order=package_number.asc`),
    sbFetch(`/gi_settings?select=office_address,office_locality,office_hours,office_phone,payment_titular,payment_alias,payment_crypto_wallet&limit=1`),
    sbFetch(`/operation_items?operation_id=eq.${op.id}&select=description,quantity,unit_price_usd,import_duty_rate,statistics_rate,iva_rate,internos_rate,iva_additional_rate,iigg_rate,iibb_rate&order=created_at.asc`),
    loadDeliveryPricing(),
    loadHermanas(op).catch(() => []),
    pagosParciales([op.id]).catch(() => ({})),
    sbFetch(`/invoices?operation_id=eq.${op.id}&status=eq.emitida&select=numero,punto_venta,fecha,importe,public_token&order=created_at.desc`).catch(() => ({ body: [] })),
  ]);

  const pkgs = Array.isArray(pkgsRes.body) ? pkgsRes.body : [];
  // Marítimo (05/10/2026): por cada tracking, sus bultos con medidas y m³ (unitario y total) y el
  // total de la carga. Sale de las cargas del depósito (maritime_shipments + maritime_packages);
  // si la op no tiene, de los bultos de la op.
  let maritimo = null;
  if (String(op.channel || "").startsWith("maritimo")) {
    const m3 = (l, w, h) => (Number(l) * Number(w) * Number(h)) / 1e6;
    const fila = (q, l, w, h) => { const u = m3(l, w, h); return { q: Number(q || 1), l: Number(l), w: Number(w), h: Number(h), m3_u: Math.round(u * 1e4) / 1e4, m3_t: Math.round(u * Number(q || 1) * 1e4) / 1e4 }; };
    const trk = (t) => { const v = String(t || "").trim(); return !v || v === "-" || /^SEA\s/i.test(v) ? null : v; };
    let grupos = [];
    const shRes = await sbFetch(`/maritime_shipments?operation_id=eq.${op.id}&select=id,tracking_number&order=created_at.asc`).catch(() => ({ body: [] }));
    const ships = Array.isArray(shRes.body) ? shRes.body : [];
    if (ships.length) {
      const mpRes = await sbFetch(`/maritime_packages?shipment_id=in.(${ships.map((x) => x.id).join(",")})&select=shipment_id,bulto_number,quantity,length_cm,width_cm,height_cm&order=bulto_number.asc`).catch(() => ({ body: [] }));
      const mp = Array.isArray(mpRes.body) ? mpRes.body : [];
      grupos = ships.map((x) => ({ tracking: trk(x.tracking_number), bultos: mp.filter((p) => p.shipment_id === x.id && p.length_cm && p.width_cm && p.height_cm).map((p) => fila(p.quantity, p.length_cm, p.width_cm, p.height_cm)) }));
    } else {
      const porTrk = {};
      for (const p of pkgs) { if (!(p.length_cm && p.width_cm && p.height_cm)) continue; const k = trk(p.national_tracking) || ""; (porTrk[k] = porTrk[k] || []).push(fila(p.quantity, p.length_cm, p.width_cm, p.height_cm)); }
      grupos = Object.entries(porTrk).map(([k, b]) => ({ tracking: k || null, bultos: b }));
    }
    // Bultos con las mismas medidas van en una sola fila ("2 bultos · 41 × 31 × 21").
    const juntar = (bs) => { const m = new Map(); for (const b of bs) { const k = `${b.l}x${b.w}x${b.h}`; const x = m.get(k); if (x) m.set(k, fila(x.q + b.q, b.l, b.w, b.h)); else m.set(k, b); } return [...m.values()]; };
    grupos = grupos.filter((g) => g.bultos.length).map((g) => { const bultos = juntar(g.bultos); return { ...g, bultos, m3: Math.round(bultos.reduce((a, b) => a + b.m3_t, 0) * 1e4) / 1e4 }; });
    if (grupos.length) maritimo = { grupos, m3_total: Math.round(grupos.reduce((a, g) => a + g.m3, 0) * 1e4) / 1e4, bultos: grupos.reduce((a, g) => a + g.bultos.reduce((x, b) => x + b.q, 0), 0) };
  }
  const bultos = pkgs.reduce((s, p) => s + Number(p.quantity || 1), 0);
  const tracking = pkgs.map(p => p.national_tracking).filter(Boolean);
  let pesoFacturable = 0;
  pkgs.forEach(p => {
    const q = Number(p.quantity || 1);
    const gw = Number(p.gross_weight_kg || 0) * q;
    const l = Number(p.length_cm || 0), w = Number(p.width_cm || 0), h = Number(p.height_cm || 0);
    const vol = l && w && h ? ((l * w * h) / 5000) * q : 0;
    pesoFacturable += Math.max(gw, vol);
  });

  const settings = Array.isArray(settingsRes.body) && settingsRes.body[0] ? settingsRes.body[0] : {};
  const espOp = (await retirosEspeciales([op.id]))[op.id] || null;

  const client = op.clients || {};
  const match = matchLocality(client.city, client.province, localities, client.postal_code);
  // El envío se cotiza con el peso de ESTA op. Si el cliente tilda hermanas para coordinarlas juntas,
  // el link vuelve a cotizar con ?cotizar=1&extra=… (21/10/2026: antes sumaba todas las hermanas de entrada).
  const price = match ? (costoGuardado(op, match, 0) ?? computeDeliveryCostUsd(match, cfg, kgDeBultos(pkgs))) : null;

  // Tarifa preferencial: la op la tiene cuando el flete que se le cobra no sale de la tarifa de
  // lista — sea por descuento manual, por tarifa custom del cliente, por volumen o por lo que sea.
  // Se compara el USD/kg efectivo contra el de lista vigente (effective_to null = version actual).
  // Si no se puede determinar la tarifa de lista, NO se marca: mejor no decir nada que afirmar de
  // mas en algo que ve el cliente.
  // Desglose impositivo POR PRODUCTO para la solapita del link. Misma descomposición que el
  // motor (certificación derivada del seguro guardado, prorrateo por FOB, desaduanaje por tabla).
  // Solo se devuelve si las lineas SUMAN el budget_taxes guardado (±0,05) — si no cuadra
  // (despacho real RI, antidumping, presupuesto manual raro), no se muestra y listo.
  let taxDetail = null;
  // DSI subida (22/10/2026): lo que se pagó en aduana por producto ya está guardado; no se recalcula.
  try {
    const tdD = op.budget_tax_detail && typeof op.budget_tax_detail === "object" ? op.budget_tax_detail : null;
    if (tdD?.confirmado && Array.isArray(tdD.items) && tdD.items.length) {
      const r2 = (v) => Math.round(Number(v || 0) * 100) / 100;
      const productos = tdD.items.map((x) => ({ name: x.description || "Producto", rows: [["Derechos importación", r2(x.derechos)], ["Tasa estadística", r2(x.tasaE)], ["IVA de Importación", r2(x.iva)], ["Impuestos internos", r2(x.internos)]].filter(([, v]) => v > 0.005) }));
      const des = Number(tdD.desembolso || 0), ivaDes = Number(tdD.ivaDesembolso || 0);
      const extras = [["Desaduanaje", r2(des)], ["IVA 21% sobre desaduanaje", r2(ivaDes)]].filter(([, v]) => v > 0.005);
      taxDetail = { productos, extras, confirmado: true };
    }
  } catch (e) { console.error("[GET entrega] taxDetail DSI", e.message); }
  if (!taxDetail) try {
    const items = (Array.isArray(itemsRes.body) ? itemsRes.body : []).filter((it) => Number(it.unit_price_usd) > 0);
    const bTaxes = Number(op.budget_taxes || 0);
    const bSeg = Number(op.budget_seguro || 0);
    const isAereoCh = String(op.channel || "").includes("aereo");
    const totFob = items.reduce((a, it) => a + Number(it.unit_price_usd) * Number(it.quantity || 1), 0);
    const certFl = bSeg * 100 - totFob;
    if (items.length > 0 && bTaxes > 0 && totFob > 0 && certFl > -0.01) {
      const cif = totFob + certFl + bSeg;
      const desembTabla = [[5, 0], [9, 36], [20, 50], [50, 58], [100, 65], [400, 72], [800, 84], [1000, 96], [Infinity, 120]];
      const getDes = (c) => { for (const [mx, amt] of desembTabla) if (c < mx) return amt; return 120; };
      const r2 = (v) => Math.round(v * 100) / 100;
      const pct1 = (v) => String(r2(v)).replace(".", ",");
      let suma = 0, desembTot = 0;
      const franq = franquiciaDe(op);
      const productos = items.map((it) => {
        const fob = Number(it.unit_price_usd) * Number(it.quantity || 1);
        const pct = fob / totFob;
        const iCif = fob + certFl * pct + (fob + certFl * pct) * 0.01;
        const dr = (it.import_duty_rate == null || it.import_duty_rate === "") ? 0 : Number(it.import_duty_rate) / 100;
        const te = (it.statistics_rate == null || it.statistics_rate === "") ? 0 : Number(it.statistics_rate) / 100;
        const ivaR = (it.iva_rate == null || it.iva_rate === "") ? 0.21 : Number(it.iva_rate) / 100;
        // Franquicia courier: esa parte del FOB no paga derechos ni estadística (el IVA va sobre todo).
        const iBase = baseConFranquicia(iCif, pct, franq, totFob);
        const die = iBase * dr, tasa = iBase * te, bi = iCif + die + tasa, iva = bi * ivaR;
        const rows = [];
        const fq = franq > 0 ? ` sobre el excedente de USD ${pct1(Math.min(franq, totFob))}` : "";
        if (die > 0.005) rows.push([`Derechos importación (${pct1(dr * 100)}%${fq})`, r2(die)]);
        if (tasa > 0.005) rows.push([`Tasa estadística (${pct1(te * 100)}%${fq})`, r2(tasa)]);
        if (iva > 0.005) rows.push([`IVA de Importación (${pct1(ivaR * 100)}%)`, r2(iva)]);
        // Impuestos internos (11/12/2026): renglón propio, misma base que el IVA.
        const internos = bi * tasaInternos(it.internos_rate);
        if (internos > 0.005) rows.push(["Impuestos internos", r2(internos)]);
        suma += die + tasa + iva + internos;
        // Desaduanaje cargado a mano en el presupuesto (budget_tax_detail.desembolso_manual) pisa la tabla.
        if (isAereoCh) { desembTot += (op.budget_tax_detail?.desembolso_manual ? Number(op.budget_tax_detail.desembolso || 0) : getDes(cif)) * pct; }
        else {
          const adR = (it.iva_additional_rate == null) ? 0.20 : Number(it.iva_additional_rate) / 100;
          const igR = (it.iigg_rate == null) ? 0.06 : Number(it.iigg_rate) / 100;
          const ibR = (it.iibb_rate == null) ? 0.05 : Number(it.iibb_rate) / 100;
          const ad = bi * adR, ig = bi * igR, ib = bi * ibR;
          if (ad > 0.005) rows.push([`IVA adicional (${pct1(adR * 100)}%)`, r2(ad)]);
          if (ig > 0.005) rows.push([`Ganancias IIGG (${pct1(igR * 100)}%)`, r2(ig)]);
          if (ib > 0.005) rows.push([`Ingresos brutos IIBB (${pct1(ibR * 100)}%)`, r2(ib)]);
          suma += ad + ig + ib;
        }
        return { name: it.description || "Producto", rows };
      });
      const extras = [];
      if (isAereoCh && desembTot > 0) {
        extras.push(["Desaduanaje", r2(desembTot)], ["IVA 21% sobre desaduanaje", r2(desembTot * 0.21)]);
        suma += desembTot + desembTot * 0.21;
      }
      if (Math.abs(suma - bTaxes) <= 0.05) taxDetail = { productos, extras };
    }
  } catch (e) { console.error("[GET entrega] taxDetail", e.message); }
  // Respaldo (02/10/2026): si el recálculo por producto no cuadra (presupuesto manual, piso
  // antidumping del calzado, etc.) se muestra el desglose guardado en budget_tax_detail, en
  // totales. Solo si suma lo que se cobra de impuestos: nunca un desglose que no cierre.
  if (!taxDetail) {
    try {
      const td = op.budget_tax_detail && typeof op.budget_tax_detail === "object" ? op.budget_tax_detail : null;
      const bTaxes = Number(op.budget_taxes || 0);
      if (td && bTaxes > 0 && [td.derechos, td.tasaE, td.iva].some((v) => Number(v) > 0)) {
        const r2 = (v) => Math.round(Number(v || 0) * 100) / 100;
        const des = Number(td.desembolso || 0);
        const ivaDes = td.ivaDesembolso != null ? Number(td.ivaDesembolso) : des * 0.21;
        const filas = [["Derechos de importación", td.derechos], ["Tasa estadística", td.tasaE], ["IVA de importación", td.iva], ["Impuestos internos", td.internos], ["Desaduanaje", des], ["IVA 21% sobre desaduanaje", ivaDes]]
          .map(([l, v]) => [l, r2(v)]).filter(([, v]) => v > 0.005);
        const suma = filas.reduce((a, [, v]) => a + v, 0);
        if (Math.abs(suma - bTaxes) <= 0.05) taxDetail = { productos: [], extras: filas };
      }
    } catch (e) { console.error("[GET entrega] taxDetail respaldo", e.message); }
  }
  // Flete aéreo: valor por kilo × kg facturables (el recargo por baterías va aparte), para que el
  // cliente vea cuánto paga por kilo y no solo el total.
  let fleteDetalle = null;
  {
    const bFl = Number(op.budget_flete || 0);
    const bat = Number(op.budget_tax_detail?.battExtra || 0);
    // Las que vienen de MyBox se cobran por sus kilos reales: sin mínimo.
    const minKg = op.mybox_op_id ? 0 : String(op.origin || "China") === "USA" ? 25 : (minKgPropio(op.clients) ?? 5); // el cliente puede tener un mínimo propio
    if (String(op.channel || "").includes("aereo") && bFl > 0 && pesoFacturable > 0 && pesoFacturable >= minKg) {
      fleteDetalle = { usd_por_kg: Math.round(((bFl - bat) / pesoFacturable) * 100) / 100, kg: Math.round(pesoFacturable * 100) / 100, bateria: Math.round(bat * 100) / 100 };
    }
  }

  let preferential = null;
  try {
    const bFlete = Number(op.budget_flete || 0);
    if (bFlete > 0 && pesoFacturable > 0 && String(op.channel || "").includes("aereo")) {
      const svc = `aereo_a_${String(op.origin || "China").toLowerCase()}`;
      const tarRes = await sbFetch(`/tariffs?service_key=eq.${svc}&type=eq.rate&effective_to=is.null&select=min_qty,max_qty,rate`);
      const tar = Array.isArray(tarRes.body) ? tarRes.body : [];
      const bracket = tar.find((t) => pesoFacturable >= Number(t.min_qty || 0) && (t.max_qty == null || pesoFacturable < Number(t.max_qty)));
      if (bracket) {
        const listaKg = Number(bracket.rate || 0);
        const efectivoKg = (bFlete - Number(op.budget_tax_detail?.battExtra || 0)) / pesoFacturable;
        // Margen del 1% para no marcar como preferencial una diferencia de redondeo.
        if (listaKg > 0 && efectivoKg < listaKg * 0.99) {
          preferential = { usd_por_kg: Math.round(efectivoKg * 100) / 100, lista_usd_por_kg: listaKg };
        }
      }
    }
  } catch (e) { console.error("[GET entrega] preferential", e.message); }

  // Tipo de cambio blue automático (DolarAPI, sin key). Best-effort: si falla, el link
  // simplemente no muestra equivalentes en pesos.
  let tc = null;
  try {
    // Timeout corto: si DolarAPI esta lenta NO puede colgar la carga del link (paso 28/08:
    // 55 segundos de "Cargando..." por este fetch sin limite).
    const tcRes = await fetchDolar({ next: { revalidate: 300 }, signal: AbortSignal.timeout(2500) });
    if (tcRes.ok) {
      const d = await tcRes.json();
      if (Number(d?.venta) > 0) tc = { venta: Number(d.venta), fuente: "Dólar blue (venta)", actualizado: d.fechaActualizacion || null };
    }
  } catch (e) { console.error("[GET entrega] tc", e.message); }

  const deliveryMinDay = await entregaDesdeDe([op.id]).catch(() => null);
  const hoyArIso = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const feriadosAr = await sbFetch(`/${queryFeriadosAr(hoyArIso)}`).then((r) => [...diasFeriados(r.body)]).catch(() => []);
  return Response.json({
    tc,
    delivery_min_day: deliveryMinDay,
    feriados_ar: feriadosAr,
    op: {
      operation_code: op.operation_code,
      created_at: op.created_at,
      delivery_ready_at: op.delivery_ready_at,
      description: op.description,
      channel: op.channel,
      origin: op.origin,
      status: op.status,
      budget_total: Number(op.budget_total || 0),
      delivery_cost_usd: Number(op.delivery_cost_usd || 0),
      budget_flete: Number(op.budget_flete || 0),
      budget_seguro: Number(op.budget_seguro || 0),
      budget_taxes: Number(op.budget_taxes || 0),
      // RI de courier que abona los impuestos directo a la aduana: no se le cobran a Argencargo,
      // asi que el desglose del retiro no debe listarlos (sino no cierra con budget_total).
      taxes_billed_by_argencargo: op.channel !== "aereo_blanco" || !(op.clients?.tax_condition === "responsable_inscripto") || !!op.ri_argencargo_collects_taxes,
      credit_applied_usd: Number(op.credit_applied_usd || 0),
      // Saldo a favor que el cliente todavía no usó: cubre el envío a domicilio si lo elige (ver POST).
      saldo_favor_usd: Math.max(0, Number(op.clients?.account_balance_usd || 0)),
      debt_applied_usd: Number(op.debt_applied_usd || 0),
      total_anticipos: Number(op.total_anticipos || 0),
      // "Cobrado efectivo": cobros parciales registrados (pisan al legacy) + descuento aplicado.
      // El front lo resta tal cual para el saldo — así el link muestra lo mismo que el panel.
      collected_amount: Math.round((collectedOf(op, pagosOp[op.id]) + Number(op.discount_applied_usd || 0)) * 100) / 100,
      delivery_choice: op.delivery_choice,
      delivery_zone: op.delivery_zone,
      delivery_address: op.delivery_address,
      payment_method_chosen: op.payment_method_chosen,
      delivery_confirmed_at: op.delivery_confirmed_at,
      delivery_completed_at: op.delivery_completed_at || null,
      delivery_day: op.delivery_day,
      delivery_slot: op.delivery_slot,
      payment_split: op.payment_split,
      delivery_group_id: op.delivery_group_id,
    },
    // Modo RI: la carga la entrega el courier en el domicilio — el link es solo pago+docs.
    modo_ri: esRiDirecta(op),
    facturas: (Array.isArray(factRes?.body) ? factRes.body : []).map((f) => ({
      numero: `${String(f.punto_venta).padStart(5, "0")}-${String(f.numero).padStart(8, "0")}`,
      fecha: f.fecha, importe: Number(f.importe), url: `/factura/${f.public_token}`,
    })),
    hermanas,
    client: { first_name: client.first_name, last_name: client.last_name, dni: client.dni || "", email: client.email || "", whatsapp: client.whatsapp || "", postal_code: client.postal_code || "", street: client.street || "", floor_apt: client.floor_apt || "", city: client.city || "" },
    tax_detail: taxDetail,
    flete_detalle: fleteDetalle,
    cargo: { bultos: maritimo ? maritimo.bultos : bultos, tracking: maritimo ? [] : tracking, peso_facturable: Math.round(pesoFacturable * 100) / 100, maritimo },
    preferential,
    delivery: {
      inferred_zone: match ? match.name : null,
      price: price,
      default_address: fullAddress(client),
      // Lugar de retiro según el canal: LCL/FCL se retira en el depósito de Conesa (lib/retiro-lugar).
      office_address: lugarRetiro(op.channel, settings, espOp, OFICINA_DESDE).address,
      office_locality: lugarRetiro(op.channel, settings, espOp, OFICINA_DESDE).locality,
      office_hours: lugarRetiro(op.channel, settings, espOp, OFICINA_DESDE).hours,
      lugar_nombre: lugarRetiro(op.channel, settings, espOp, OFICINA_DESDE).nombre,
      lugar_deposito: !!lugarRetiro(op.channel, settings, espOp, OFICINA_DESDE).lclfcl || !!espOp,
      // Mudanza de la oficina: mientras dura, el link muestra la dirección según el día que elige.
      mudanza: !esLclFcl(op.channel) && !espOp ? mudanza() : null,
      franjas_oficina: franjasRetiro(op.channel, "oficina", espOp),
      // Retiro con hora a elegir (no franja): contenedor con retiro propio.
      hora_exacta: !!espOp,
    },
    payment: {
      titular: settings.payment_titular || "",
      alias: settings.payment_alias || "",
      crypto_wallet: settings.payment_crypto_wallet || "",
    },
  });
}

export async function POST(req, { params }) {
  if (!SB) return Response.json({ error: "Server config missing" }, { status: 500 });
  const { token } = await params;
  let body = null; try { body = await req.json(); } catch {}
  if (!body || !body.payment_method || (!body.delivery_choice && !body.modo_ri && !body.solo_pago)) {
    return Response.json({ error: "Faltan datos: delivery_choice y payment_method" }, { status: 400 });
  }
  // ── Modo RI (entrega directa por courier): solo se registra la forma de pago ──
  if (body.modo_ri === true) {
    const opRi = await loadOpData(token);
    if (!opRi) return Response.json({ error: "No encontramos esta operación o el link expiró" }, { status: 404 });
    if (!esRiDirecta(opRi)) return Response.json({ error: "Esta operación no es de entrega directa" }, { status: 400 });
    if (!["efectivo", "transferencia", "crypto"].includes(body.payment_method)) return Response.json({ error: "Método de pago inválido" }, { status: 400 });
    const pagosRi = await pagosParciales([opRi.id]).catch(() => ({}));
    const saldoRi = Math.round(saldoOf(opRi, pagosRi[opRi.id]) * 100) / 100;
    const splitRi = [{ method: body.payment_method, amount: saldoRi }];
    await sbFetch(`/operations?id=eq.${opRi.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        payment_method_chosen: body.payment_method,
        payment_split: splitRi,
        delivery_choice: null, delivery_day: null, delivery_slot: null, delivery_cost_usd: 0,
        delivery_confirmed_at: new Date().toISOString(),
      }),
    });
    const PLri = { efectivo: "Efectivo", transferencia: "Transferencia en pesos", crypto: "Cripto (USDT)" };
    sbFetch(`/op_communications`, { method: "POST", body: JSON.stringify({ operation_id: opRi.id, type: "note", direction: "in", content: `✅ Cliente RI (entrega directa por courier) eligió forma de pago: ${PLri[body.payment_method]}\nSaldo: USD ${saldoRi.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }) }).catch(() => {});
    const [stgRi, tcRi] = await Promise.all([
      sbFetch(`/gi_settings?select=payment_crypto_wallet,payment_alias,payment_titular&limit=1`),
      fetchDolar({ next: { revalidate: 300 }, signal: AbortSignal.timeout(2500) }).then((r) => r.ok ? r.json() : null).catch(() => null),
    ]);
    const stg0 = Array.isArray(stgRi.body) && stgRi.body[0] ? stgRi.body[0] : {};
    return Response.json({
      ok: true, total: saldoRi,
      transfer: body.payment_method === "transferencia" ? { alias: stg0.payment_alias || "", titular: stg0.payment_titular || "" } : null,
      crypto_wallet: body.payment_method === "crypto" ? (stg0.payment_crypto_wallet || "") : null,
      tc_venta: Number(tcRi?.venta) > 0 ? Number(tcRi.venta) : null,
      delivery_choice: null, delivery_day: null, delivery_slot: null,
      payment_method: body.payment_method, payment_methods: splitRi,
      ops_incluidas: [opRi.operation_code],
    });
  }
  // ── Carga ya entregada (22/10/2026): el día y la entrega quedan fijos, solo se cambia la forma de pago ──
  if (body.solo_pago === true) {
    const opE = await loadOpData(token);
    if (!opE) return Response.json({ error: "No encontramos esta operación o el link expiró" }, { status: 404 });
    if (!opE.delivery_completed_at) return Response.json({ error: "Esta carga todavía no se entregó" }, { status: 400 });
    if (!["efectivo", "transferencia", "crypto"].includes(body.payment_method)) return Response.json({ error: "Método de pago inválido" }, { status: 400 });
    if (body.payment_method === "efectivo" && opE.delivery_choice === "carrier") return Response.json({ error: "Efectivo no disponible para envíos con transportista externo" }, { status: 400 });
    // Si se coordinó en grupo, cambia la forma de pago de toda la visita.
    let grupo = [opE];
    if (opE.delivery_group_id) {
      const g = await sbFetch(`/operations?delivery_group_id=eq.${opE.delivery_group_id}&client_id=eq.${opE.client_id}&select=*`);
      if (Array.isArray(g.body) && g.body.length) grupo = g.body;
    }
    const pagosE = await pagosParciales(grupo.map((o) => o.id)).catch(() => ({}));
    const pedido = Array.isArray(body.payment_methods) ? body.payment_methods.find((p) => p && p.method === body.payment_method) : null;
    const extra = body.payment_method === "efectivo" && pedido ? { currency: pedido.currency || "USD", ...(pedido.currency === "mixto" ? { usd_part: Number(pedido.usd_part) || 0, ars_part: Number(pedido.ars_part) || 0 } : {}) } : {};
    let totalE = 0;
    for (const o of grupo) {
      const s = Math.round(saldoOf(o, pagosE[o.id]) * 100) / 100; totalE += s;
      await sbFetch(`/operations?id=eq.${o.id}`, { method: "PATCH", body: JSON.stringify({ payment_method_chosen: body.payment_method, payment_split: [{ method: body.payment_method, amount: s, ...extra }] }) });
    }
    totalE = Math.round(totalE * 100) / 100;
    const PLe = { efectivo: "Efectivo", transferencia: "Transferencia en pesos", crypto: "Cripto (USDT)" };
    sbFetch(`/op_communications`, { method: "POST", body: JSON.stringify({ operation_id: opE.id, type: "note", direction: "in", content: `💳 Cliente cambió la forma de pago (carga ya entregada): ${PLe[body.payment_method]}\nSaldo: USD ${totalE.toFixed(2)}` }) }).catch(() => {});
    const [stgE, tcE] = await Promise.all([
      sbFetch(`/gi_settings?select=payment_crypto_wallet,payment_alias,payment_titular&limit=1`),
      fetchDolar({ next: { revalidate: 300 }, signal: AbortSignal.timeout(2500) }).then((r) => r.ok ? r.json() : null).catch(() => null),
    ]);
    const stE = Array.isArray(stgE.body) && stgE.body[0] ? stgE.body[0] : {};
    return Response.json({
      ok: true, total: totalE,
      transfer: body.payment_method === "transferencia" ? { alias: stE.payment_alias || "", titular: stE.payment_titular || "" } : null,
      crypto_wallet: body.payment_method === "crypto" ? (stE.payment_crypto_wallet || "") : null,
      tc_venta: Number(tcE?.venta) > 0 ? Number(tcE.venta) : null,
      delivery_choice: opE.delivery_choice, delivery_zone: opE.delivery_zone, delivery_day: opE.delivery_day, delivery_slot: opE.delivery_slot,
      payment_method: body.payment_method, payment_methods: [{ method: body.payment_method, amount: totalE, ...extra }],
      ops_incluidas: grupo.map((o) => o.operation_code),
    });
  }
  const { delivery_choice, delivery_address, payment_method, delivery_contact, carrier_mode, delivery_day, delivery_slot, cash_amount, cash_currency } = body;
  if (!["oficina", "propio", "carrier"].includes(delivery_choice)) return Response.json({ error: "Entrega inválida" }, { status: 400 });
  if (!["efectivo", "transferencia", "crypto"].includes(payment_method)) return Response.json({ error: "Método de pago inválido" }, { status: 400 });
  // Pago combinado: hasta 2 métodos con montos. Se valida acá y se recorta contra el total real más abajo.
  const payMethods = Array.isArray(body.payment_methods) ? body.payment_methods.filter((p) => p && ["efectivo", "transferencia", "crypto"].includes(p.method)) : null;
  if (payMethods && (payMethods.length < 1 || payMethods.length > 3)) return Response.json({ error: "Elegí entre una y tres formas de pago" }, { status: 400 });
  if (payMethods && new Set(payMethods.map((p) => p.method)).size !== payMethods.length) return Response.json({ error: "Formas de pago repetidas" }, { status: 400 });
  const usaEfectivo = payMethods ? payMethods.some((p) => p.method === "efectivo") : payment_method === "efectivo";
  if (usaEfectivo && delivery_choice === "carrier") {
    return Response.json({ error: "Efectivo no disponible para envíos con transportista externo" }, { status: 400 });
  }
  // Día y franja: obligatorios para oficina y fletero propio.
  if ((delivery_choice === "oficina" || delivery_choice === "propio")) {
    if (!delivery_day || !/^\d{4}-\d{2}-\d{2}$/.test(String(delivery_day))) return Response.json({ error: "Elegí el día" }, { status: 400 });
    if (!delivery_slot || String(delivery_slot).length > 30) return Response.json({ error: "Elegí la franja horaria" }, { status: 400 });
    const dow = new Date(delivery_day + "T12:00:00Z").getUTCDay();
    if (dow === 0 || dow === 6) return Response.json({ error: "Elegí un día hábil (lunes a viernes)" }, { status: 400 });
  }

  const op = await loadOpData(token);
  if (!op) return Response.json({ error: "No encontramos esta operación o el link expiró" }, { status: 404 });
  if (op.delivery_completed_at) return Response.json({ error: "Esta carga ya fue entregada: solo podés cambiar la forma de pago" }, { status: 400 });
  // Retiro de LCL/FCL: solo las franjas del depósito. Va acá, con la op ya cargada: el 12/11/2026 estuvo unas
  // horas antes de `const op` y toda confirmación con retiro se caía ("Cannot access 'op' before initialization").
  const espOp = (await retirosEspeciales([op.id]))[op.id] || null;
  if (delivery_choice === "oficina" && (esLclFcl(op.channel) || espOp) && !franjasRetiro(op.channel, "oficina", espOp).includes(delivery_slot)) return Response.json({ error: "Elegí uno de los horarios de retiro del depósito" }, { status: 400 });
  // Una carga que todavía viaja no se coordina (29/10/2026: AC-0274 se coordinó desde un link que
  // quedó abierto después de que la op volvió a "en tránsito").
  if (["pendiente", "en_deposito_origen", "en_preparacion", "en_transito", "cancelada"].includes(op.status) || (["arribo_argentina", "en_aduana"].includes(op.status) && !op.delivery_ready_at)) {
    return Response.json({ error: "Esta carga todavía está en camino: te avisamos apenas esté lista para coordinar" }, { status: 400 });
  }

  if ((delivery_choice === "oficina" || delivery_choice === "propio") && delivery_day) {
    const minDia = await entregaDesdeDe([op.id, ...(Array.isArray(body.extra_ops) ? body.extra_ops.filter((x) => typeof x === "string" && /^[0-9a-f-]{36}$/.test(x)) : [])]).catch(() => null);
    if (minDia && String(delivery_day) < minDia) {
      const [y, m, d] = minDia.split("-");
      return Response.json({ error: `Esta carga se puede coordinar a partir del ${d}/${m}/${y}` }, { status: 400 });
    }
    const fer = await sbFetch(`/${queryFeriadosAr(String(delivery_day))}`).then((r) => diasFeriados(r.body)).catch(() => new Set());
    if (fer.has(String(delivery_day))) return Response.json({ error: "Ese día es feriado: elegí otro día" }, { status: 400 });
    // 24/12 y 31/12: horario reducido, solo la primera franja (lib/feriados-ar).
    if (esDiaReducido(String(delivery_day))) {
      const valen = franjasRetiro(op.channel, delivery_choice, espOp, String(delivery_day));
      if (!valen.includes(delivery_slot)) return Response.json({ error: `Ese día atendemos en horario reducido: solo ${valen.map((f) => horarioTxt(f)).join(", ")} hs` }, { status: 400 });
    }
  }

  // Cargas hermanas seleccionadas para coordinar en la misma visita. Solo cuentan ids que
  // realmente sean cargas listas DEL MISMO CLIENTE — cualquier otra cosa se ignora.
  let extraOps = [];
  if (Array.isArray(body.extra_ops) && body.extra_ops.length > 0) {
    const ids = body.extra_ops.filter((x) => typeof x === "string" && /^[0-9a-f-]{36}$/.test(x)).slice(0, 20);
    if (ids.length > 0) {
      const exRes = await sbFetch(`/operations?id=in.(${ids.join(",")})&client_id=eq.${op.client_id}&delivery_completed_at=is.null&status=not.in.(operacion_cerrada,cancelada)&or=(status.eq.entregada,delivery_ready_at.not.is.null)&select=${HERMANA_SEL}`);
      const exList = Array.isArray(exRes.body) ? exRes.body : [];
      const espEx = exList.length ? await retirosEspeciales(exList.map((o) => o.id)) : {};
      extraOps = exList.filter((o) => claveLugar(o.channel, espEx[o.id]) === claveLugar(op.channel, espOp));
    }
  }

  // El costo de envío se calcula server-side a partir de la localidad REGISTRADA del cliente —
  // nunca se confía en una zona/monto mandado por el cliente.
  const { cfg, localities } = await loadDeliveryPricing();
  const client = op.clients || {};
  // Si el cliente corrigió la dirección en el link, el envío se cotiza con ESA localidad/CP.
  const dc = delivery_contact && typeof delivery_contact === "object" ? delivery_contact : null;
  const match = delivery_choice === "propio" && dc && (dc.localidad || dc.cp)
    ? matchDireccion(dc.localidad, dc.cp, localities)
    : matchLocality(client.city, client.province, localities, client.postal_code);
  let deliveryCost = 0, deliveryZone = null;
  if (delivery_choice === "propio") {
    if (!match) return Response.json({ error: "No encontramos una zona de envío propio para tu localidad" }, { status: 400 });
    deliveryCost = costoGuardado(op, match, extraOps.length) ?? computeDeliveryCostUsd(match, cfg, await kgDeOps([op.id, ...extraOps.map((x) => x.id)]));
    deliveryZone = match.name;
  }

  const bt = Number(op.budget_total || 0);
  // Cobros parciales de la op y de las hermanas seleccionadas — mismo saldo que muestra el GET.
  const pagosMap = await pagosParciales([op.id, ...extraOps.map((x) => x.id)]).catch(() => ({}));
  const saldo = saldoOf(op, pagosMap[op.id]);
  // El saldo ya incluye el envío que se había coordinado antes (está en budget_total): se suma solo la
  // diferencia. Antes se sumaba el envío entero y al re-coordinar quedaba contado dos veces (AC-0254).
  const totalSinFavor = Math.round((saldo + deliveryCost - Number(op.delivery_cost_usd || 0)) * 100) / 100;
  // Saldo a favor sin usar (15/12/2026, caso de un envío que quedó «colgando» con el cliente teniendo plata a
  // favor): si acá se suma el envío, la base lo cubre sola al subir el total (trigger
  // trg_aplicar_saldo_al_cambiar_total, solo en cargas listas para retirar). El total que se le informa al
  // cliente y al admin ya sale con eso descontado.
  const sumaEnvio = deliveryCost - Number(op.delivery_cost_usd || 0) > 0.005;
  const favorLibre = sumaEnvio && op.status === "entregada" ? Math.max(0, Number(client.account_balance_usd || 0)) : 0;
  const finalTotal = Math.max(0, Math.round((totalSinFavor - Math.min(favorLibre, Math.max(0, totalSinFavor))) * 100) / 100);
  // Reparto del pago: los montos se recalculan server-side contra el total real (el 2do metodo
  // absorbe el resto) — nunca se confia en montos que sumen otra cosa.
  let splitFinal = null;
  if (payMethods) {
    const cur = (p) => {
      if (p.method !== "efectivo" || !["USD", "ARS", "mixto"].includes(p.currency)) return {};
      const out = { currency: p.currency };
      if (p.currency === "mixto") {
        if (Number(p.usd_part) > 0) out.usd_part = Math.round(Number(p.usd_part) * 100) / 100;
        if (Number(p.ars_part) > 0) out.ars_part = Math.round(Number(p.ars_part));
      }
      return out;
    };
    if (payMethods.length === 1) {
      splitFinal = [{ method: payMethods[0].method, amount: finalTotal, ...cur(payMethods[0]) }];
    } else {
      // Todos menos el último con monto propio (validado); el último absorbe el resto.
      const editables = payMethods.slice(0, -1);
      for (const p of editables) if (!(Number(p.amount) > 0)) return Response.json({ error: "Completá cuánto pagás con cada método" }, { status: 400 });
      let suma = 0;
      splitFinal = editables.map((p) => { const m = Math.round(Number(p.amount) * 100) / 100; suma += m; return { method: p.method, amount: m, ...cur(p) }; });
      const resto = Math.round((finalTotal - suma) * 100) / 100;
      if (!(resto > 0)) return Response.json({ error: "Los montos superan el total a abonar" }, { status: 400 });
      const last = payMethods[payMethods.length - 1];
      splitFinal.push({ method: last.method, amount: resto, ...cur(last) });
    }
  }

  // El costo de envío a domicilio es parte de lo que el cliente debe pagar — se suma al
  // budget_total real de la op (no solo a un total mostrado ad-hoc) para que quede reflejado en
  // Presupuesto y Finanzas, Rentabilidad, cobros, etc.
  // Se trabaja por DIFERENCIA contra lo que ya tenía cargado la op: si el cliente confirmó
  // primero retiro por oficina (costo 0) y después cambió a envío a domicilio desde el mismo
  // link, el envío se suma igual; si vuelve a oficina se resta; si reenvía sin cambiar, delta 0.
  const costoPrevio = Number(op.delivery_cost_usd || 0);
  const deltaEnvio = Math.round((deliveryCost - costoPrevio) * 100) / 100;
  const newBudgetTotal = deltaEnvio !== 0 ? Math.round((bt + deltaEnvio) * 100) / 100 : bt;

  // Grupo de entrega: N ops que se retiran/reciben en la misma visita. El costo de envío va UNA
  // sola vez (en la op del token); cada op guarda su propio split con SU saldo — nada se fusiona.
  const groupId = extraOps.length > 0 ? crypto.randomUUID() : null;
  const extrasCalc = extraOps.map((x) => {
    const saldoX = Math.round(saldoOf(x, pagosMap[x.id]) * 100) / 100;
    const splitX = splitFinal && splitFinal[0]
      ? [{ method: splitFinal[0].method, amount: saldoX, ...(splitFinal[0].currency ? { currency: splitFinal[0].currency } : {}) }]
      : [{ method: payment_method, amount: saldoX }];
    return { op: x, saldo: saldoX, split: splitX };
  });
  const combinedTotal = Math.round((finalTotal + extrasCalc.reduce((a, e) => a + e.saldo, 0)) * 100) / 100;
  const nowIso = new Date().toISOString();
  const extraPatchesP = Promise.all(extrasCalc.map((e) => sbFetch(`/operations?id=eq.${e.op.id}`, {
    method: "PATCH",
    body: JSON.stringify({
      delivery_choice,
      delivery_zone: delivery_choice === "propio" ? deliveryZone : null,
      delivery_address: delivery_choice === "propio" ? (delivery_address || null) : null,
      delivery_cost_usd: 0,
      // Si la hermana ya tenía un envío cargado de una confirmación anterior, se lo quita del presupuesto.
      ...(Number(e.op.delivery_cost_usd || 0) > 0 ? { budget_total: Math.round((Number(e.op.budget_total || 0) - Number(e.op.delivery_cost_usd || 0)) * 100) / 100 } : {}),
      payment_method_chosen: payment_method,
      delivery_contact: (delivery_choice === "carrier" || delivery_choice === "propio") ? (delivery_contact || null) : null,
      carrier_mode: delivery_choice === "carrier" ? (carrier_mode || null) : null,
      delivery_day: (delivery_choice === "oficina" || delivery_choice === "propio") ? delivery_day : null,
      delivery_slot: (delivery_choice === "oficina" || delivery_choice === "propio") ? delivery_slot : null,
      payment_split: e.split,
      delivery_group_id: groupId,
      delivery_confirmed_at: nowIso,
    }),
  }).catch((err) => console.error("[POST entrega] extra patch failed", e.op.operation_code, err.message))));

  const patchP = sbFetch(`/operations?id=eq.${op.id}`, {
    method: "PATCH",
    body: JSON.stringify({
      delivery_group_id: groupId,
      delivery_choice,
      delivery_zone: delivery_choice === "propio" ? deliveryZone : null,
      delivery_address: delivery_choice === "propio" ? (delivery_address || null) : null,
      delivery_cost_usd: deliveryCost,
      budget_total: newBudgetTotal,
      payment_method_chosen: payment_method,
      // Solo para transportista: quien recibe, con el DNI que exige el despacho.
      delivery_contact: (delivery_choice === "carrier" || delivery_choice === "propio") ? (delivery_contact || null) : null,
      carrier_mode: delivery_choice === "carrier" ? (carrier_mode || null) : null,
      delivery_day: (delivery_choice === "oficina" || delivery_choice === "propio") ? delivery_day : null,
      delivery_slot: (delivery_choice === "oficina" || delivery_choice === "propio") ? delivery_slot : null,
      payment_split: splitFinal,
      cash_arrival_amount: usaEfectivo && Number(cash_amount) > 0 ? Number(cash_amount) : null,
      cash_arrival_currency: usaEfectivo && Number(cash_amount) > 0 ? (cash_currency === "ARS" ? "ARS" : "USD") : null,
      delivery_confirmed_at: new Date().toISOString(),
    }),
  });
  // Todo lo que sigue (nota, avisos, settings, TC) corre EN PARALELO con el PATCH para que
  // el "Confirmar" no acumule latencias en serie (la demora que se veia era esta suma).
  const settingsP = sbFetch(`/gi_settings?select=payment_crypto_wallet,payment_alias,payment_titular&limit=1`);
  const tcP = fetchDolar({ next: { revalidate: 300 }, signal: AbortSignal.timeout(2500) }).then((r) => r.ok ? r.json() : null).catch(() => null);

  const deliveryLabel = delivery_choice === "oficina" ? "Retiro por oficina" : delivery_choice === "propio" ? `Envío a domicilio · ${deliveryZone}` : "Envío por Vía Cargo";
  const PL = { efectivo: "Efectivo", transferencia: "Transferencia en pesos", crypto: "Cripto (USDT)" };
  const CUR_LBL = { USD: "en dólares", ARS: "en pesos", mixto: "USD + ARS" };
  const payLabel = splitFinal && splitFinal.length > 1
    ? splitFinal.map((p) => `${PL[p.method]}${p.currency ? ` ${CUR_LBL[p.currency]}` : ""} (USD ${p.amount.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`).join(" + ")
    : splitFinal && splitFinal[0]
      ? `${PL[splitFinal[0].method]}${splitFinal[0].currency ? ` ${CUR_LBL[splitFinal[0].currency]}` : ""}`
      : (PL[payment_method] || payment_method);
  const diaLabel = delivery_day ? new Date(delivery_day + "T12:00:00Z").toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "numeric", timeZone: "UTC" }) : null;
  const opsIncluidas = [op.operation_code, ...extrasCalc.map((e) => e.op.operation_code)];
  const grupoTxt = extrasCalc.length > 0 ? `\n🔗 Se entrega junto con: ${extrasCalc.map((e) => e.op.operation_code).join(", ")} (total del grupo: USD ${combinedTotal.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : "";
  const noteP = (async () => {
    await sbFetch(`/op_communications`, {
      method: "POST",
      body: JSON.stringify({
        operation_id: op.id,
        type: "note",
        direction: "in",
        content: `✅ Cliente confirmó carga lista.\nEntrega: ${deliveryLabel}${diaLabel ? `\nDía y franja: ${diaLabel} · ${delivery_slot}` : ""}${delivery_choice === "propio" ? `\nDirección: ${delivery_address || "(sin especificar)"}` : ""}\nPago: ${payLabel}${usaEfectivo && Number(cash_amount) > 0 ? `\n💵 Llega con ${cash_currency === "ARS" ? "ARS" : "USD"} ${Number(cash_amount).toLocaleString("es-AR")} — tener cambio listo` : ""}\nTotal: USD ${finalTotal.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${grupoTxt}`,
      }),
    });
    await Promise.all(extrasCalc.map((e) => sbFetch(`/op_communications`, {
      method: "POST",
      body: JSON.stringify({
        operation_id: e.op.id,
        type: "note",
        direction: "in",
        content: `🔗 Coordinada junto con ${op.operation_code} (misma visita).\nEntrega: ${deliveryLabel}${diaLabel ? `\nDía y franja: ${diaLabel} · ${delivery_slot}` : ""}\nPago: ${payLabel}\nSaldo de esta op: USD ${e.saldo.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      }),
    }).catch(() => {})));
  })().catch((e) => console.error("[POST entrega] log failed", e.message));

  // Avisar al admin: el cliente completo la info de retiro. Antes esto no notificaba nada, asi que
  // el admin se enteraba solo si entraba a mirar el panel de Entregas. Best-effort: si el aviso
  // falla, la confirmacion del cliente ya quedo guardada arriba.
  const avisosP = (async () => {
    const admins = await sbFetch(`/profiles?role=eq.admin&select=id`);
    const ids = (Array.isArray(admins.body) ? admins.body : []).map((a) => a.id).filter(Boolean);
    const cliCode = client.client_code ? `${client.client_code} · ` : "";
    const title = `🚚 Retiro coordinado · ${opsIncluidas.join(" + ")}`;
    const body2 = `${cliCode}${deliveryLabel} · ${payLabel}${extrasCalc.length > 0 ? ` · ${opsIncluidas.length} ops juntas` : ""}`;
    await Promise.all(ids.flatMap((id) => [
      sbFetch(`/notifications`, { method: "POST", body: JSON.stringify({ user_id: id, portal: "admin", title, body: body2, link: "/admin" }) }).catch(() => {}),
      fetch(`${BASE_URL}/api/push/send`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.CRON_SECRET}` }, body: JSON.stringify({ user_id: id, portal: "admin", title, body: body2, url: "/admin" }) }).catch(() => {}),
    ]));
  })().catch((e) => console.error("[POST entrega] aviso admin failed", e.message));

  const [, , , , settingsRes, tcJson] = await Promise.all([patchP, extraPatchesP, noteP, avisosP, settingsP, tcP]);
  const stg = Array.isArray(settingsRes.body) && settingsRes.body[0] ? settingsRes.body[0] : {};
  const wallet = stg.payment_crypto_wallet || "";
  const tcVenta = Number(tcJson?.venta) > 0 ? Number(tcJson.venta) : 0;

  const anyCrypto = splitFinal ? splitFinal.some((p) => p.method === "crypto") : payment_method === "crypto";
  const anyTransfer = splitFinal ? splitFinal.some((p) => p.method === "transferencia") : payment_method === "transferencia";

  // Confirmación por WhatsApp con el detalle de lo coordinado (plantilla fija, sin IA).
  // Best-effort: si Meta no está configurado o falla, la coordinación ya quedó guardada.
  try {
    const { sendWaTemplate, waConfigured } = await import("../../../../lib/wa");
    if (waConfigured() && client.whatsapp) {
      const combinedTot = Math.round((finalTotal + extrasCalc.reduce((a, e) => a + e.saldo, 0)) * 100) / 100;
      const fmtU = (v) => `USD ${v.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const tcV = Number(tcJson?.venta) > 0 ? Number(tcJson.venta) : 0;
      // LCL/FCL se retira en el depósito: el mensaje dice dónde, para que no vayan a la oficina.
      const lugW = lugarRetiro(op.channel, {}, espOp, delivery_day);
      // Desde la mudanza (22/12/2026) también dice la dirección de la oficina.
      const enDeposito = enLugar(lugW);
      const cuando = (delivery_choice === "carrier")
        ? "Va por transportista — te avisamos apenas se despache"
        : `${delivery_choice === "oficina" ? `Te esperamos${enDeposito}` : "Te la llevamos"} el ${diaLabel} ${esHoraExacta(delivery_slot) ? `a las ${delivery_slot}` : `de ${delivery_slot}`}`;
      const enPesos = payment_method === "transferencia" || (payment_method === "efectivo" && splitFinal?.[0]?.currency === "ARS");
      const totalTxt = enPesos && tcV > 0 ? `ARS ${Math.round(combinedTot * tcV).toLocaleString("es-AR")} (${fmtU(combinedTot)})` : fmtU(combinedTot);
      let pagoTxt;
      if (payment_method === "transferencia") {
        const stg2 = Array.isArray(settingsRes.body) && settingsRes.body[0] ? settingsRes.body[0] : {};
        pagoTxt = `Pagás por transferencia en pesos${stg2.payment_alias ? ` — alias: ${stg2.payment_alias}${stg2.payment_titular ? `, titular: ${stg2.payment_titular}` : ""}` : ""}. Apenas transfieras, mandanos el comprobante por acá 🙏`;
      } else if (payment_method === "crypto") {
        const stg3 = Array.isArray(settingsRes.body) && settingsRes.body[0] ? settingsRes.body[0] : {};
        pagoTxt = `Pagás en USDT — IMPORTANTE: red TRC-20.${stg3.payment_crypto_wallet ? ` Billetera: ${stg3.payment_crypto_wallet}` : " La billetera está en el link de tu carga."}`;
      } else {
        pagoTxt = `Pagás en efectivo${splitFinal?.[0]?.currency === "ARS" ? " en pesos" : splitFinal?.[0]?.currency === "mixto" ? " (USD + ARS)" : " en dólares"} al momento de la entrega${usaEfectivo && Number(cash_amount) > 0 ? ` — te esperamos con el cambio listo` : ""}.`;
      }
      // Una sola carga → con su descripción ("Mazos de cartas (AC-0121)"); grupo → los códigos.
      const cargaTxt = opsIncluidas.length === 1 && op.description ? `${op.description} (${op.operation_code})` : opsIncluidas.join(" + ");
      // Formato nuevo (pedido 04/09): párrafos separados, fecha DD/MM, franja "de 14 a 16 hs", total SOLO
      // en la moneda elegida, y los datos de pago cada uno en su línea. Una plantilla por método;
      // si la nueva todavía no está aprobada (o el split es mixto), cae en la genérica.
      const dd = delivery_day ? `${delivery_day.slice(8, 10)}/${delivery_day.slice(5, 7)}` : "";
      const diaSem = delivery_day ? new Date(delivery_day + "T12:00:00Z").toLocaleDateString("es-AR", { weekday: "long", timeZone: "UTC" }) : "";
      const franja = franjaCorta(delivery_slot);
      const cuando2 = (delivery_choice === "carrier")
        ? "Va por transportista: te avisamos apenas se despache"
        : `${delivery_choice === "oficina" ? `Te esperamos${enDeposito}` : "Te la llevamos"} el ${diaSem} ${dd}${franja ? ` ${horarioTxt(delivery_slot)} hs` : ""}`;
      const totalSolo = enPesos && tcV > 0 ? `ARS ${Math.round(combinedTot * tcV).toLocaleString("es-AR")}` : fmtU(combinedTot);
      const nombre = client.first_name || "Hola";
      let r2 = { ok: false };
      const soloUnMetodo = !splitFinal || splitFinal.length === 1;
      if (soloUnMetodo && payment_method === "transferencia") {
        const stg2 = Array.isArray(settingsRes.body) && settingsRes.body[0] ? settingsRes.body[0] : {};
        const partes = String(stg2.payment_alias || "").split(/\s*[·|,]\s*/).map((x) => x.trim()).filter(Boolean);
        const lineas = [...partes, stg2.payment_titular ? `Titular: ${stg2.payment_titular}` : ""].filter(Boolean);
        while (lineas.length < 3) lineas.push("Argencargo");
        r2 = await sendWaTemplate(client.whatsapp, "coordinacion_transferencia", [nombre, cuando2, totalSolo, lineas[0], lineas[1], lineas[2]]);
      } else if (soloUnMetodo && payment_method === "crypto") {
        const stg3 = Array.isArray(settingsRes.body) && settingsRes.body[0] ? settingsRes.body[0] : {};
        r2 = await sendWaTemplate(client.whatsapp, "coordinacion_cripto", [nombre, cuando2, totalSolo, stg3.payment_crypto_wallet || "la tenés en el link de tu carga"]);
      } else if (soloUnMetodo && payment_method === "efectivo") {
        const cur = splitFinal?.[0]?.currency;
        const det = `${cur === "ARS" ? "en pesos" : cur === "mixto" ? "(USD + ARS)" : "en dólares"} al momento de la entrega${usaEfectivo && Number(cash_amount) > 0 ? `. Te esperamos con el cambio para ${cash_currency === "ARS" ? "ARS" : "USD"} ${Number(cash_amount).toLocaleString("es-AR")}` : ""}${cur === "ARS" ? ". El monto en pesos se ajusta al valor del día" : ""}`;
        r2 = await sendWaTemplate(client.whatsapp, "coordinacion_efectivo", [nombre, cuando2, totalSolo, det]);
      }
      if (!r2?.ok) {
        await sendWaTemplate(client.whatsapp, "coordinacion_confirmada", [nombre, cargaTxt, cuando, totalTxt, pagoTxt]);
      }
    }
  } catch (e) { console.error("[POST entrega] wa confirm failed", e.message); }
  // Para el resumen del cliente: con grupo, el split que se muestra lleva el total COMBINADO
  // (lo que efectivamente paga en la visita) — los splits por op ya quedaron guardados arriba.
  const splitDisplay = splitFinal && splitFinal.length === 1 && extrasCalc.length > 0
    ? [{ ...splitFinal[0], amount: combinedTotal }]
    : splitFinal;
  return Response.json({
    transfer: anyTransfer ? { alias: stg.payment_alias || "", titular: stg.payment_titular || "" } : null,
    tc_venta: tcVenta || null,
    ok: true,
    total: combinedTotal,
    ops_incluidas: opsIncluidas,
    delivery_choice,
    delivery_zone: deliveryZone,
    delivery_day: (delivery_choice === "oficina" || delivery_choice === "propio") ? delivery_day : null,
    delivery_slot: (delivery_choice === "oficina" || delivery_choice === "propio") ? delivery_slot : null,
    payment_method,
    payment_methods: splitDisplay,
    crypto_wallet: anyCrypto ? wallet : null,
  });
}
