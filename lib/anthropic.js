// lib/anthropic.js
// Helper compartido para llamar a Claude API (texto + visión).
// Con FALLBACK automático a OpenAI si Claude devuelve "credit balance" / billing error.
// Usado por /api/ncm, /api/parse-invoice-pdf, /api/ocr-tracking, /api/compress-items.

import Anthropic from "@anthropic-ai/sdk";
import { logUso, costoClaude, reportarErrorApi } from "./telegram";

let _client = null;
function getClient() {
  if (_client) return _client;
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY not configured");
  _client = new Anthropic({ apiKey: key });
  return _client;
}

const MODEL = "claude-opus-4-8";
// Modelo barato para tareas mecánicas (OCR, extracción, compresión): 10× más económico.
// NCM NO lo usa: una clasificación mal hecha es un problema en aduana.
export const HAIKU_MODEL = process.env.CHEAP_MODEL || "claude-haiku-4-5";

// Errores transitorios de la API (overload/capacidad/5xx) → conviene reintentar.
function isTransient(e) {
  const s = e?.status;
  if (s === 429 || s === 500 || s === 502 || s === 503 || s === 529) return true;
  const t = String(e?.error?.error?.type || e?.error?.type || "");
  return /overloaded|^api_error$/i.test(t);
}
// messages.create con reintentos + backoff. Los 529/overload vuelven rápido, así
// que aún con 3 intentos la latencia agregada es baja y entra en el timeout.
async function createWithRetry(client, params, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await client.messages.create(params);
    } catch (e) {
      lastErr = e;
      if (!isTransient(e) || i === attempts - 1) throw e;
      await new Promise(r => setTimeout(r, i === 0 ? 500 : 1500));
    }
  }
  throw lastErr;
}

// Decidir si conviene fallback a OpenAI (problemas de cuenta Anthropic, no de prompt)
function shouldFallback(error) {
  const msg = String(error?.message || "").toLowerCase();
  if (msg.includes("credit balance")) return true;
  if (msg.includes("billing")) return true;
  if (msg.includes("api key not configured") && process.env.OPENAI_API_KEY) return true;
  if (error?.status === 402) return true;
  return false;
}

// ---------- OpenAI fallback ----------
// Cuando quien llama pidió JSON con esquema (24/11/2026): Claude lo garantiza, OpenAI no. Sin esto el
// respaldo devolvía el JSON envuelto en ```json y todas las rutas que hacen JSON.parse fallaban con
// "Unexpected token '`'" (pasó cuando la cuenta de Claude se quedó sin saldo). Se le exige JSON, se le
// pasa la forma esperada y se limpian las vallas por las dudas.
const pideJson = (system, schema) => `${system || ""}\n\nRespondé SOLO con un objeto JSON válido, sin texto antes ni después y sin \`\`\`. Tiene que cumplir este esquema JSON: ${JSON.stringify(schema)}`;
export const limpiarJson = (txt) => { const s = String(txt || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim(); const i = s.search(/[\[{]/); const j = Math.max(s.lastIndexOf("}"), s.lastIndexOf("]")); return i >= 0 && j > i ? s.slice(i, j + 1) : s; };

async function callOpenAIText({ system, user, max_tokens = 4096, json_schema = null }) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY not configured (and Claude unavailable)");
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      max_tokens,
      ...(json_schema ? { response_format: { type: "json_object" } } : {}),
      messages: [
        { role: "system", content: json_schema ? pideJson(system, json_schema) : system },
        { role: "user", content: typeof user === "string" ? user : user },
      ],
    }),
  });
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const data = await r.json();
  const txt = data.choices?.[0]?.message?.content?.trim() || "";
  return json_schema ? limpiarJson(txt) : txt;
}

async function callOpenAIVision({ system, prompt, images, max_tokens = 4096, json_schema = null }) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY not configured (and Claude unavailable)");
  const content = [
    { type: "text", text: prompt },
    ...images.map(img => ({
      type: "image_url",
      image_url: { url: img.startsWith("data:") ? img : `data:image/png;base64,${img}` },
    })),
  ];
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      max_tokens,
      ...(json_schema ? { response_format: { type: "json_object" } } : {}),
      messages: [
        { role: "system", content: json_schema ? pideJson(system, json_schema) : system },
        { role: "user", content },
      ],
    }),
  });
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const data = await r.json();
  const txt = data.choices?.[0]?.message?.content?.trim() || "";
  return json_schema ? limpiarJson(txt) : txt;
}

// ---------- Claude (con fallback automático) ----------
// sin_respaldo: si Claude no está disponible (sin saldo), tira el error en vez de contestar con OpenAI.
// Para tareas donde un modelo más flojo sirve menos que esperar (el análisis comercial del CRM).
export const esSinSaldo = (e) => shouldFallback(e);
export async function callClaudeText({ system, user, max_tokens = 4096, json_schema = null, thinking = "disabled", model = MODEL, feature = "api", sin_respaldo = false }) {
  try {
    const client = getClient();
    const params = {
      model,
      max_tokens,
      system,
      messages: [{ role: "user", content: typeof user === "string" ? user : user }],
    };
    if (thinking && thinking !== "disabled") params.thinking = { type: thinking };
    if (json_schema) {
      params.output_config = { format: { type: "json_schema", schema: json_schema } };
    }
    let response;
    try { response = await createWithRetry(client, params); }
    catch (e) { if (params.model !== MODEL && (e?.status === 400 || e?.status === 404)) { console.warn("[lib/anthropic] modelo barato falló, reintento con el principal:", e.message?.slice(0, 80)); response = await createWithRetry(client, { ...params, model: MODEL }); } else throw e; }
    // Con caché de prompt (system en bloques con cache_control) lo guardado y lo leído vienen aparte:
    // escribir cuesta 1,25× la entrada y leer 0,1×. Sin caché los dos son 0 y la cuenta queda igual.
    try { const u = response.usage || {}; const esc = u.cache_creation_input_tokens || 0, lei = u.cache_read_input_tokens || 0; logUso({ provider: "claude", model: response.model || params.model, feature, input_tokens: (u.input_tokens || 0) + esc + lei, output_tokens: u.output_tokens || 0, cost_usd: costoClaude(response.model || params.model, (u.input_tokens || 0) + esc * 1.25 + lei * 0.1, u.output_tokens || 0) }); } catch {}
    const textBlock = response.content.find(b => b.type === "text");
    return textBlock?.text || "";
  } catch (e) {
    if (shouldFallback(e)) {
      reportarErrorApi("claude", e);
      if (sin_respaldo) throw e;
      console.warn("[lib/anthropic] Claude unavailable → fallback OpenAI:", e.message?.slice(0, 80));
      return await callOpenAIText({ system: Array.isArray(system) ? system.map((b) => b?.text || "").join("\n\n") : system, user, max_tokens, json_schema });
    }
    throw e;
  }
}

export async function callClaudeVision({ system, prompt, images, max_tokens = 4096, json_schema = null, media_type = "image/png", thinking = "disabled", model = MODEL, feature = "api" }) {
  try {
    const client = getClient();
    const content = [
      { type: "text", text: prompt },
      ...images.map(img => {
        const data = img.startsWith("data:") ? img.replace(/^data:[^;]+;base64,/, "") : img;
        let mt = media_type;
        if (img.startsWith("data:")) {
          const m = img.match(/^data:([^;]+);/);
          if (m) mt = m[1];
        }
        return { type: "image", source: { type: "base64", media_type: mt, data } };
      }),
    ];
    const params = {
      model,
      max_tokens,
      system,
      messages: [{ role: "user", content }],
    };
    if (thinking && thinking !== "disabled") params.thinking = { type: thinking };
    if (json_schema) {
      params.output_config = { format: { type: "json_schema", schema: json_schema } };
    }
    let response;
    try { response = await createWithRetry(client, params); }
    catch (e) { if (params.model !== MODEL && (e?.status === 400 || e?.status === 404)) { console.warn("[lib/anthropic] modelo barato falló, reintento con el principal:", e.message?.slice(0, 80)); response = await createWithRetry(client, { ...params, model: MODEL }); } else throw e; }
    try { const u = response.usage || {}; logUso({ provider: "claude", model: response.model || params.model, feature, input_tokens: u.input_tokens || 0, output_tokens: u.output_tokens || 0, cost_usd: costoClaude(response.model || params.model, u.input_tokens || 0, u.output_tokens || 0) }); } catch {}
    const textBlock = response.content.find(b => b.type === "text");
    return textBlock?.text || "";
  } catch (e) {
    if (shouldFallback(e)) {
      reportarErrorApi("claude", e);
      console.warn("[lib/anthropic] Claude vision unavailable → fallback OpenAI:", e.message?.slice(0, 80));
      return await callOpenAIVision({ system, prompt, images, max_tokens, json_schema });
    }
    throw e;
  }
}

export { MODEL as CLAUDE_MODEL };
