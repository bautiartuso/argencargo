// POST /api/admin/vendedores/informe { vendedor } — informe de la IA sobre cómo vende un vendedor
// (16/12/2026). Lee una muestra de sus chats de WhatsApp de los últimos 14 días (los que más movió,
// con los mensajes de los dos lados) y devuelve: qué manda, cómo habla, fortalezas, qué mejorar, qué
// le dicen los clientes y chats puntuales donde hay algo para hacer. Se guarda en vendedor_informes;
// la pantalla muestra el último. Solo el dueño.
import { usuarioConRol } from "../../../../../lib/auth-server";
import { callClaudeText, limpiarJson } from "../../../../../lib/anthropic";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const sb = (p, o = {}) => { const k = process.env.SUPABASE_SERVICE_ROLE; return fetch(`${SB_URL}/rest/v1${p}`, { ...o, cache: "no-store", headers: { apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json", ...(o.headers || {}) } }); };
const DIAS = 14;
const lista = { type: "array", items: { type: "string" } };
const SCHEMA = { type: "object", additionalProperties: false, required: ["resumen", "nota", "que_manda", "como_habla", "fortalezas", "a_mejorar", "clientes_dicen", "para_hacer"],
  properties: { resumen: { type: "string" }, nota: { type: "integer" }, que_manda: lista, como_habla: { type: "string" }, fortalezas: lista, a_mejorar: lista, clientes_dicen: lista,
    para_hacer: { type: "array", items: { type: "object", additionalProperties: false, required: ["persona", "que_paso", "que_hacer"], properties: { persona: { type: "string" }, que_paso: { type: "string" }, que_hacer: { type: "string" } } } } } };

const SISTEMA = `Sos el gerente comercial de Argencargo, una empresa argentina que importa mercadería de China y Estados Unidos para sus clientes (courier aéreo y marítimo). Te paso chats de WhatsApp de un vendedor de la empresa con sus clientes de los últimos ${DIAS} días. En cada chat, "V" es el vendedor y "C" el cliente. El dueño quiere saber cómo vende esta persona.

Devolvé un informe honesto, concreto y útil, en español rioplatense, sin relleno:
- resumen: 2 o 3 oraciones con lo más importante de cómo está vendiendo.
- nota: del 1 al 10, qué tan bien atiende y vende según lo que se ve.
- que_manda: qué tipo de mensajes manda (cotizaciones, seguimiento, audios, respuestas cortas, explicaciones…), de 3 a 5 puntos.
- como_habla: un párrafo corto sobre su tono, largo de los mensajes, claridad y trato.
- fortalezas: de 3 a 5, cada una apoyada en algo que se ve en los chats.
- a_mejorar: de 3 a 5, cada una con qué hacer distinto. Buscá: consultas sin contestar o contestadas tarde, cotizaciones sin seguimiento, respuestas que no cierran con un próximo paso, objeciones de precio o plazo sin trabajar, datos que no pidió.
- clientes_dicen: de 3 a 6 cosas que le dicen o le reclaman los clientes (dudas que se repiten, objeciones, quejas, elogios).
- para_hacer: hasta 6 chats puntuales donde hay plata o un cliente en juego: persona (el nombre como viene), que_paso (una oración) y que_hacer (una oración).

Reglas: basate solo en lo que está en los chats; si algo no se ve, no lo inventes. No copies mensajes enteros. Cada punto, una oración. Nombrá a las personas por su nombre, nunca por el número de chat. Los mensajes entre corchetes son archivos sin texto ([audio], [image]…): contalos como tales, no supongas qué decían.`;

export async function POST(req) {
  const u = await usuarioConRol(req, ["admin"]);
  if (!u) return Response.json({ error: "Sin permiso" }, { status: 403 });
  try {
    const b = await req.json().catch(() => ({}));
    const id = String(b.vendedor || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Falta el vendedor" }, { status: 400 });
    const chats = await sb("/rpc/vendedor_muestra_chats", { method: "POST", body: JSON.stringify({ p_vendedor: id, p_dias: DIAS, p_chats: 45, p_msgs: 28 }) }).then((r) => r.json()).catch(() => null);
    if (!Array.isArray(chats)) return Response.json({ error: "No se pudieron leer los chats" }, { status: 500 });
    const nMsj = chats.reduce((s, c) => s + (c.mensajes || []).length, 0);
    if (chats.length < 3 || nMsj < 30) return Response.json({ error: "Todavía no tiene suficientes chats propios para armar un informe" }, { status: 400 });
    const texto = chats.map((c, i) => `### Chat ${i + 1} — ${c.persona} (etapa: ${c.etapa || "—"})\n${(c.mensajes || []).map((m) => `${m.h} ${m.de}: ${String(m.t || "").replace(/\s+/g, " ")}`).join("\n")}`).join("\n\n").slice(0, 170000);
    const out = await callClaudeText({ system: SISTEMA, user: `Estos son ${chats.length} chats del vendedor:\n\n${texto}`, max_tokens: 2600, json_schema: SCHEMA, feature: "vendedor-informe" });
    let inf = null; try { inf = JSON.parse(limpiarJson(out)); } catch {}
    if (!inf || !inf.resumen) return Response.json({ error: "La IA no devolvió un informe" }, { status: 502 });
    const hasta = new Date(); const desde = new Date(hasta.getTime() - DIAS * 864e5);
    const fila = { vendedor_id: id, desde: desde.toISOString(), hasta: hasta.toISOString(), n_chats: chats.length, n_mensajes: nMsj, informe: inf };
    const g = await sb("/vendedor_informes", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(fila) });
    const d = await g.json().catch(() => null);
    return Response.json({ ok: true, informe: Array.isArray(d) && d[0] ? d[0] : { ...fila, created_at: hasta.toISOString() } });
  } catch (e) {
    console.error("[vendedores/informe]", e.message);
    return Response.json({ error: "No se pudo armar el informe" }, { status: 500 });
  }
}
