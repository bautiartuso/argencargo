"use client";
// Alta de un número de WhatsApp en coexistencia (Embedded Signup de Meta). La usan Conexiones del CRM y
// la ficha de cada vendedor en el admin: desde ahí el número nace a nombre de ese vendedor (extra.vendedor).
import { useEffect, useRef, useState } from "react";
import { api, hora } from "./_comun";

// El SDK de Meta se carga al abrir la pantalla (no al tocar el botón): si se carga recién en el clic,
// Chrome pierde el "gesto del usuario" y bloquea la ventana emergente del alta. Si un bloqueador frena
// connect.facebook.net, acá se avisa en vez de quedarse colgado.
let sdkPromesa = null;
function cargarFb(appId) {
  if (window.FB) return Promise.resolve(window.FB);
  if (sdkPromesa) return sdkPromesa;
  sdkPromesa = new Promise((res, rej) => {
    const timer = setTimeout(() => { sdkPromesa = null; rej(new Error("El script de Meta (connect.facebook.net) tardó demasiado en cargar. ¿Un bloqueador de anuncios o una extensión lo frena?")); }, 15000);
    window.fbAsyncInit = () => { clearTimeout(timer); window.FB.init({ appId, autoLogAppEvents: false, xfbml: false, version: "v26.0" }); res(window.FB); };
    const s = document.createElement("script"); s.src = "https://connect.facebook.net/es_LA/sdk.js"; s.async = true; s.defer = true; s.crossOrigin = "anonymous";
    s.onerror = () => { clearTimeout(timer); sdkPromesa = null; rej(new Error("No se pudo cargar el script de Meta (connect.facebook.net). ¿Un bloqueador de anuncios o una extensión lo frena?")); };
    document.body.appendChild(s);
  });
  return sdkPromesa;
}
export const APP_ID = process.env.NEXT_PUBLIC_META_APP_ID || "";
export const CONFIG_ID = process.env.NEXT_PUBLIC_META_ES_CONFIG_ID || "";

// agregar(texto) recibe cada paso para mostrarlo; alListo(respuesta) corre al terminar; extra viaja al servidor.
export function useAltaWhatsapp({ agregar, alListo, extra }) {
  const [busy, setBusy] = useState(false);
  const datos = useRef({});
  const ref = useRef({}); ref.current = { agregar, alListo, extra };
  useEffect(() => { if (APP_ID) cargarFb(APP_ID).catch(() => {}); }, []);
  // Los ids del número llegan por postMessage mientras el usuario está en la ventana de Meta.
  useEffect(() => {
    const onMsg = (e) => {
      if (!String(e.origin || "").endsWith("facebook.com")) return;
      let d; try { d = JSON.parse(e.data); } catch { return; }
      if (d?.type !== "WA_EMBEDDED_SIGNUP") return;
      ref.current.agregar(`Meta: ${d.event || "?"}${d.data?.current_step ? ` · paso ${d.data.current_step}` : ""}${d.data?.error_message ? ` · ${d.data.error_message}` : ""}${d.data?.error_id ? ` (${d.data.error_id})` : ""}`);
      // En coexistencia el FINISH puede traer solo waba_id (el servidor busca el número después).
      // En v5 la cuenta viene como messaging_account_ids en vez de waba_id.
      const dd = d.data || {};
      if (dd.phone_number_id || dd.waba_id || dd.messaging_account_ids?.length) datos.current = { ...datos.current, phone_number_id: dd.phone_number_id || datos.current.phone_number_id, waba_id: dd.waba_id || dd.messaging_account_ids?.[0] || datos.current.waba_id, business_id: dd.business_id || datos.current.business_id };
    };
    window.addEventListener("message", onMsg); return () => window.removeEventListener("message", onMsg);
  }, []);
  const mostrar = (r) => { for (const p of r.pasos || []) ref.current.agregar(`${p.ok ? "✓" : "✗"} ${p.t}`); if (r.error) ref.current.agregar(`✗ ${r.error}`); };

  const conectar = async () => {
    if (!APP_ID || !CONFIG_ID) { ref.current.agregar("Faltan en Vercel NEXT_PUBLIC_META_APP_ID y/o NEXT_PUBLIC_META_ES_CONFIG_ID."); return; }
    setBusy(true); datos.current = {};
    let FB;
    try { FB = await cargarFb(APP_ID); } catch (e) { ref.current.agregar(`✗ ${e.message}`); setBusy(false); return; }
    ref.current.agregar("Abriendo la ventana de Meta…");
    // Diagnóstico (03/11/2026, la ventana no aparecía): se mira si el script de Meta intentó abrir la
    // ventana y si Chrome la dejó, y cualquier error de consola de esos segundos va al Registro.
    const origOpen = window.open, origErr = console.error, errores = [];
    let ventana = null, contesto = false;
    window.open = function (...a) { const w = origOpen.apply(window, a); ventana = w ? "ok" : "bloqueada"; if (w) ref.current.agregar("Ventana de Meta abierta. Seguí ahí y en el celu."); return w; };
    console.error = (...a) => { errores.push(a.map((x) => x?.message || String(x)).join(" ").slice(0, 300)); origErr(...a); };
    const onErr = (e) => errores.push(String(e?.message || e?.error || e).slice(0, 300));
    window.addEventListener("error", onErr);
    const restaurar = () => { window.open = origOpen; console.error = origErr; window.removeEventListener("error", onErr); };
    setTimeout(() => {
      restaurar();
      if (contesto || ventana === "ok") return;
      if (ventana === "bloqueada") ref.current.agregar("✗ Chrome bloqueó la ventana emergente. Permití las ventanas emergentes de argencargo.com.ar (ícono a la derecha de la barra de dirección, o Configuración → Privacidad → Ventanas emergentes) y volvé a tocar.");
      else ref.current.agregar(`✗ El script de Meta no abrió ninguna ventana.${errores.length ? ` Errores: ${errores.join(" · ")}` : " Sin errores en consola."} Versión del SDK: ${window.FB?.version || "?"}.`);
      setBusy(false);
    }, 6000);
    // El SDK de Meta exige una función común como callback (rechaza las async: "Expression is of
    // type asyncfunction, not function"), por eso el trabajo real va en alTerminar.
    const alTerminar = async (resp) => {
      contesto = true; restaurar();
      const code = resp?.authResponse?.code;
      if (!code) { ref.current.agregar(`Alta cancelada o sin permiso: Meta no devolvió el código${resp?.status ? ` (estado: ${resp.status})` : ""}.`); setBusy(false); return; }
      for (let i = 0; i < 25 && !datos.current.phone_number_id && !datos.current.waba_id; i++) await new Promise((r) => setTimeout(r, 200));
      if (!datos.current.phone_number_id && !datos.current.waba_id) { ref.current.agregar("Meta devolvió el código pero no el id del número ni de la cuenta. ¿Se completó el alta hasta Finalizar?"); setBusy(false); return; }
      ref.current.agregar("Terminando la conexión…");
      const r = await api("/api/crm/conectar", { code, ...datos.current, ...(ref.current.extra || {}) });
      mostrar(r); setBusy(false); ref.current.alListo?.(r);
    };
    try {
      FB.login(function (resp) { alTerminar(resp); }, { config_id: CONFIG_ID, response_type: "code", override_default_response_type: true, extras: { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" } });
    } catch (e) { restaurar(); ref.current.agregar(`✗ El script de Meta falló al abrir la ventana: ${e?.message || e}`); setBusy(false); }
  };
  // El número ya quedó conectado en el celu pero Meta no cerró el alta: el servidor lo busca en la cuenta.
  const buscar = async (wabaId) => {
    setBusy(true); ref.current.agregar("Buscando el número ya conectado en la cuenta de Meta…");
    const r = await api("/api/crm/conectar", { accion: "propia", ...(wabaId ? { waba_id: wabaId } : {}), ...(ref.current.extra || {}) });
    mostrar(r); setBusy(false); ref.current.alListo?.(r);
    return r;
  };
  return { busy, conectar, buscar, mostrar };
}

// Botón de conexión para la ficha de un vendedor (admin). Muestra los pasos debajo, a medida que pasan.
export function ConectarWhatsapp({ vendedor, nombre, alListo }) {
  const [log, setLog] = useState([]);
  const [intento, setIntento] = useState(false);
  const alta = useAltaWhatsapp({ agregar: (t) => setLog((l) => [...l, `${hora(new Date())} · ${t}`]), extra: { vendedor }, alListo: (r) => { if (r?.ok) alListo?.(r); } });
  const boton = { padding: "10px 18px", borderRadius: 10, fontSize: 13.5, fontWeight: 700, fontFamily: "inherit", cursor: alta.busy ? "default" : "pointer", opacity: alta.busy ? 0.55 : 1 };
  return <div>
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      <button type="button" disabled={alta.busy} onClick={() => { setIntento(true); alta.conectar(); }} style={{ ...boton, border: "none", background: "linear-gradient(135deg,#E8D098,#B8956A)", color: "#0A1628" }}>{alta.busy ? "Conectando…" : `Conectar el WhatsApp de ${nombre}`}</button>
      {intento && !alta.busy && <button type="button" onClick={() => alta.buscar()} style={{ ...boton, border: "1px solid rgba(255,255,255,0.14)", background: "transparent", color: "#fff" }}>Ya lo conecté en el celu: buscarlo</button>}
    </div>
    {log.length > 0 && <div style={{ marginTop: 12, fontFamily: "ui-monospace,SFMono-Regular,Menlo,monospace", fontSize: 12, lineHeight: 1.7, color: "rgba(255,255,255,0.6)", whiteSpace: "pre-wrap" }}>{log.join("\n")}</div>}
  </div>;
}
