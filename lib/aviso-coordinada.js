// Aviso «quedó coordinada tu entrega» cuando el retiro o el envío se coordina a mano desde la operación
// (17/12/2026). Antes solo salía cuando el cliente coordinaba por el link (/api/entrega/[token]): si
// Bautista arreglaba por WhatsApp y lo dejaba coordinado en el panel, al cliente no le llegaba nada.
// Mismas plantillas y mismo armado que el link. Con simular = true devuelve el mensaje sin mandarlo.
import { sendWaTemplate, waConfigured, waTemplateText } from "./wa";
import { fetchDolar } from "./dolar";
import { lugarRetiro, consultaRetiroEspecial, mapaRetiroEspecial, horarioTxt } from "./retiro-lugar";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const leer = async (path) => {
  const k = process.env.SUPABASE_SERVICE_ROLE;
  const r = await fetch(`${SB_URL}/rest/v1${path}`, { headers: { apikey: k, Authorization: `Bearer ${k}` }, cache: "no-store" });
  const j = await r.json().catch(() => null);
  return Array.isArray(j) ? j : [];
};
const SEL = "id,operation_code,description,channel,client_id,delivery_choice,delivery_day,delivery_slot,delivery_confirmed_at,delivery_completed_at,delivery_group_id,payment_method_chosen,budget_total,debt_applied_usd,total_anticipos,credit_applied_usd,discount_applied_usd,is_collected,collected_amount,collection_currency,collection_exchange_rate,sent_notifications";
const cobrado = (op) => { if (!op.is_collected) return 0; const raw = Number(op.collected_amount || 0); if (op.collection_currency === "ARS") { const tc = Number(op.collection_exchange_rate || 0); return tc > 0 ? raw / tc : 0; } return raw; };
const usd = (v) => `USD ${Number(v || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export async function avisarCoordinada(opId, { simular = false } = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(String(opId || ""))) return { ok: false, error: "Falta la operación" };
  const op = (await leer(`/operations?id=eq.${opId}&select=${SEL}`))[0];
  if (!op) return { ok: false, error: "Operación inexistente" };
  if (!op.delivery_confirmed_at) return { ok: false, error: "La entrega no está coordinada" };
  if (op.delivery_completed_at) return { ok: false, motivo: "ya entregada" };
  if (op.sent_notifications?.silenciada) return { ok: false, motivo: "silenciada" };
  if (!op.delivery_choice || (op.delivery_choice !== "carrier" && !(op.delivery_day && op.delivery_slot))) return { ok: false, error: "Falta cómo se entrega, el día o la franja" };
  const cl = op.client_id ? (await leer(`/clients?id=eq.${op.client_id}&select=first_name,whatsapp`))[0] : null;
  if (!cl?.whatsapp) return { ok: false, motivo: "sin WhatsApp" };
  if (!simular && !waConfigured()) return { ok: false, motivo: "WhatsApp sin configurar" };

  // La visita puede juntar varias operaciones (mismo grupo): el total es el de todas.
  const grupo = op.delivery_group_id ? (await leer(`/operations?delivery_group_id=eq.${op.delivery_group_id}&delivery_completed_at=is.null&select=${SEL}`)) : [];
  const ops = [op, ...grupo.filter((o) => o.id !== op.id)];
  const [pagos, esp, stgR, tcJson] = await Promise.all([
    leer(`/operation_client_payments?operation_id=in.(${ops.map((o) => o.id).join(",")})&select=operation_id,amount_usd`),
    leer(`/${consultaRetiroEspecial([op.id])}`),
    leer(`/gi_settings?select=payment_crypto_wallet,payment_alias,payment_titular&limit=1`),
    fetchDolar({ next: { revalidate: 300 }, signal: AbortSignal.timeout(2500) }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  const pagado = {}; for (const p of pagos) pagado[p.operation_id] = (pagado[p.operation_id] || 0) + Number(p.amount_usd || 0);
  const saldo = (o) => Math.max(0, Number(o.budget_total || 0) + Number(o.debt_applied_usd || 0) - Number(o.total_anticipos || 0) - (pagado[o.id] > 0 ? pagado[o.id] : cobrado(o)) - Number(o.credit_applied_usd || 0) - Number(o.discount_applied_usd || 0));
  const total = Math.round(ops.reduce((a, o) => a + saldo(o), 0) * 100) / 100;
  const stg = stgR[0] || {};
  const tc = Number(tcJson?.venta) > 0 ? Number(tcJson.venta) : 0;

  const lug = lugarRetiro(op.channel, {}, mapaRetiroEspecial(esp)[op.id] || null);
  const enDeposito = lug.lclfcl || lug.especial ? ` en ${lug.address}${lug.locality ? `, ${lug.locality.split(",")[0]}` : ""},` : "";
  const dd = op.delivery_day ? `${op.delivery_day.slice(8, 10)}/${op.delivery_day.slice(5, 7)}` : "";
  const diaSem = op.delivery_day ? new Date(op.delivery_day + "T12:00:00Z").toLocaleDateString("es-AR", { weekday: "long", timeZone: "UTC" }) : "";
  const cuando = op.delivery_choice === "carrier"
    ? "Va por transportista: te avisamos apenas se despache"
    : `${op.delivery_choice === "oficina" ? `Te esperamos${enDeposito}` : "Te la llevamos"} el ${diaSem} ${dd}${op.delivery_slot ? ` ${horarioTxt(op.delivery_slot)} hs` : ""}`;
  const nombre = cl.first_name || "Hola";
  const metodo = op.payment_method_chosen || "efectivo";
  // Una descripción larga (pegada del sitio del proveedor) no va al mensaje: queda el código solo.
  const desc = String(op.description || "").trim();
  const carga = ops.length === 1 && desc && desc.length <= 60 ? `${desc} (${op.operation_code})` : ops.map((o) => o.operation_code).join(" + ");

  let plantilla, params;
  if (total < 0.01) {
    // Ya está paga: no se le piden datos de pago.
    plantilla = "coordinacion_confirmada"; params = [nombre, carga, cuando, usd(0), "No tenés nada pendiente de pago."];
  } else if (metodo === "transferencia") {
    const partes = String(stg.payment_alias || "").split(/\s*[·|,]\s*/).map((x) => x.trim()).filter(Boolean);
    const lineas = [...partes, stg.payment_titular ? `Titular: ${stg.payment_titular}` : ""].filter(Boolean);
    while (lineas.length < 3) lineas.push("Argencargo");
    plantilla = "coordinacion_transferencia"; params = [nombre, cuando, tc > 0 ? `ARS ${Math.round(total * tc).toLocaleString("es-AR")}` : usd(total), lineas[0], lineas[1], lineas[2]];
  } else if (metodo === "crypto") {
    plantilla = "coordinacion_cripto"; params = [nombre, cuando, usd(total), stg.payment_crypto_wallet || "la tenés en el link de tu carga"];
  } else {
    plantilla = "coordinacion_efectivo"; params = [nombre, cuando, usd(total), op.delivery_choice === "oficina" ? "al momento del retiro" : "al momento de la entrega"];
  }
  if (simular) return { ok: true, simulado: true, plantilla, texto: waTemplateText(plantilla, params) };
  let r = await sendWaTemplate(cl.whatsapp, plantilla, params);
  // Si Meta rechaza la plantilla del método, va la genérica (igual que en el link).
  if (!r?.ok && plantilla !== "coordinacion_confirmada") {
    const pago = metodo === "transferencia" ? "Pagás por transferencia en pesos." : metodo === "crypto" ? "Pagás en USDT por red TRC-20." : "Pagás en efectivo.";
    r = await sendWaTemplate(cl.whatsapp, "coordinacion_confirmada", [nombre, carga, cuando, params[2], pago]);
  }
  return r?.ok ? { ok: true, nombre: cl.first_name || "" } : { ok: false, error: r?.error || "WhatsApp no aceptó el mensaje" };
}
