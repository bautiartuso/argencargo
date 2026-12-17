"use client";
// Conexiones del CRM (solo admin). Es lo último que se hace: el sistema funciona vacío hasta que
// Bautista conecta las claves acá. Tres piezas:
//   · WhatsApp: el número comercial por Embedded Signup de Meta (coexistencia) + envío desde el sistema
//   · Meta Ads: lectura de la cuenta publicitaria para Campañas (token + id de cuenta en Vercel)
//   · Claude: la clave ya cargada para el bot sirve para los resúmenes de chats
import { useState, useEffect, useCallback } from "react";
import { C, MONO, Btn, Pill, Caja, Titulo, Cargando, hace } from "../gi/_base";
import { api, hora } from "./_comun";
import { useAltaWhatsapp } from "./_alta-wa";

const ESTADO = { conectado: ["Conectado", "#22c55e"], desconectado: ["Desconectado", "#f87171"], reconectando: ["Reconectando", "#E8D098"] };

const Dato = ({ k, v, mal }) => <div><p style={{ margin: 0, fontSize: 10.5, fontWeight: 800, color: C.mute, textTransform: "uppercase", letterSpacing: "0.08em" }}>{k}</p><p style={{ margin: "3px 0 0", fontSize: 13.5, fontWeight: 700, color: mal ? C.red : C.txt }}>{v}</p></div>;
const Fila = ({ children }) => <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", alignItems: "center", padding: "10px 0", borderTop: `1px solid ${C.line}` }}>{children}</div>;

// El saludo automático de la IA a los contactos fríos (23/11/2026). Apagado por defecto: lo enciende
// Bautista acá. Meta cobra cada saludo (va por plantilla aprobada, fuera de las 24 h), por eso el tope por día.
const PLANTILLA = { APPROVED: ["Aprobada por Meta", "#22c55e"], PENDING: ["Meta la está revisando", "#E8D098"], REJECTED: ["Rechazada por Meta", "#f87171"], PAUSED: ["Pausada por Meta", "#f87171"], DISABLED: ["Deshabilitada por Meta", "#f87171"] };
const TOPES = [5, 10, 15, 20, 30];
function SeguimientoIa({ agregar }) {
  const [ia, setIa] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api("/api/crm/ia").then(setIa); }, []);
  const mandar = async (body, ok) => { setBusy(true); const r = await api("/api/crm/ia", body); setBusy(false); if (r.error) { agregar(`✗ IA: ${r.error}`); return; } setIa(r); agregar(`✓ ${ok}`); };
  if (!ia) return <Caja title="Seguimiento con IA"><Cargando /></Caja>;
  if (ia.error || !ia.conectado) return <Caja title="Seguimiento con IA"><Dato k="Estado" v={ia.error || "Primero hay que conectar el WhatsApp"} mal /></Caja>;
  const pl = ia.plantilla ? PLANTILLA[ia.plantilla] || [ia.plantilla, C.sub] : ["Sin crear", C.sub];
  return <Caja title="Seguimiento con IA" right={<div style={{ display: "flex", gap: 6, alignItems: "center" }}>
    <Pill c={ia.activa ? "#22c55e" : C.sub}>{ia.activa ? "Encendida" : "Apagada"}</Pill>
    {!ia.plantilla && <Btn small v="gold" onClick={() => mandar({ accion: "plantilla" }, "Plantilla del saludo enviada a Meta para aprobar")} disabled={busy}>Crear plantilla en Meta</Btn>}
    {(ia.activa || ia.plantilla === "APPROVED") && <Btn small v={ia.activa ? undefined : "gold"} onClick={() => mandar({ accion: "config", activa: !ia.activa }, ia.activa ? "La IA dejó de escribir" : "La IA empieza a escribir")} disabled={busy}>{ia.activa ? "Apagar" : "Encender"}</Btn>}
  </div>}>
    <p style={{ margin: "0 0 12px", padding: "10px 14px", borderRadius: 12, background: "rgba(255,255,255,0.04)", border: `1px solid ${C.line}`, fontSize: 14, color: C.txt }}>{ia.texto}</p>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10 }}>
      <div><p style={{ margin: 0, fontSize: 10.5, fontWeight: 800, color: C.mute, textTransform: "uppercase", letterSpacing: "0.08em" }}>Plantilla</p><p style={{ margin: "3px 0 0", fontSize: 13.5, fontWeight: 700, color: pl[1] }}>{pl[0]}</p></div>
      <Dato k="Hoy" v={`${ia.hoy} de ${ia.por_dia}`} />
      <Dato k="En la fila" v={Number(ia.en_fila || 0).toLocaleString("es-AR")} />
      <Dato k="Saludos · contestaron" v={`${ia.enviados} · ${ia.respondieron}`} />
    </div>
    <Fila>
      <span style={{ fontSize: 13, fontWeight: 700 }}>Saludos por día</span>
      <div style={{ display: "flex", gap: 4 }}>{TOPES.map((n) => { const on = Number(ia.por_dia) === n; return <button key={n} type="button" disabled={busy} onClick={() => !on && mandar({ accion: "config", por_dia: n }, `Tope de ${n} saludos por día`)} style={{ minWidth: 38, height: 30, padding: "0 10px", borderRadius: 999, border: `1px solid ${on ? C.goldHi : C.line}`, background: on ? "rgba(184,149,106,0.16)" : "transparent", color: on ? C.goldHi : C.sub, fontSize: 12.5, fontWeight: 800, cursor: on ? "default" : "pointer", fontFamily: "inherit" }}>{n}</button>; })}</div>
    </Fila>
  </Caja>;
}

export default function Conexiones() {
  const [st, setSt] = useState(null);
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(false);
  const [ads, setAds] = useState(null);
  // Si la búsqueda automática no encuentra la cuenta, se puede pasar su identificador a mano
  // (Configuración del negocio → Cuentas de mensajes).
  const [idCuenta, setIdCuenta] = useState(""); const [pedirId, setPedirId] = useState(false);
  const agregar = (t) => setLog((l) => [...l, `${hora(new Date())} · ${t}`]);
  const cargar = useCallback(async () => setSt(await api("/api/crm/conectar")), []);
  useEffect(() => { cargar(); }, [cargar]);
  const alta = useAltaWhatsapp({ agregar, alListo: cargar });
  const mostrar = (r) => { for (const p of r.pasos || []) agregar(`${p.ok ? "✓" : "✗"} ${p.t}`); if (r.error) agregar(`✗ ${r.error}`); };

  const accion = async (body, antes) => { setBusy(true); if (antes) agregar(antes); mostrar(await api("/api/crm/conectar", body)); setBusy(false); cargar(); };
  const buscarConectado = async () => {
    setBusy(true); agregar("Buscando el número ya conectado en la cuenta de Meta…");
    const id = idCuenta.replace(/\D/g, "");
    const r = await api("/api/crm/conectar", { accion: "propia", ...(id ? { waba_id: id } : {}) });
    mostrar(r); if (!r.ok) setPedirId(true);
    setBusy(false); cargar();
  };
  const probarAds = async () => { setBusy(true); const r = await api("/api/crm/conectar", { accion: "probar_ads" }); setAds(r); agregar(r.ok ? `✓ Meta Ads: cuenta "${r.nombre}" en ${r.moneda}` : `✗ Meta Ads: ${r.error}`); setBusy(false); };
  const traerGasto = async () => { setBusy(true); agregar("Trayendo los últimos 30 días de gasto…"); const r = await api("/api/cron/crm-ads", { dias: 30 }); agregar(r.ok ? `✓ ${r.filas} filas de gasto · ${r.nombrados} leads con nombre de campaña` : `✗ ${r.error || r.motivo}`); setBusy(false); };

  const nums = st?.numeros || [];
  return <div style={{ maxWidth: 820 }}>
    <Titulo eyebrow="Ajustes" sub="Lo último: el sistema anda vacío hasta que conectás cada cosa.">Conexiones</Titulo>
    {st === null ? <Cargando /> : st.error ? <Caja title="No se pudo leer el estado" right={<Btn small onClick={() => { setSt(null); cargar(); }}>Reintentar</Btn>}>
      <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: C.red }}>{st.error}</p>
    </Caja> : <>
      <Caja title="WhatsApp" right={<div style={{ display: "flex", gap: 6 }}>
        {/* El número se conectó en el celu pero Meta no cerró el alta porque la cuenta está en el mismo
            portfolio que la app (23/11/2026): el servidor lo busca con el token permanente. */}
        {pedirId && <input value={idCuenta} onChange={(e) => setIdCuenta(e.target.value)} placeholder="Identificador de la cuenta" inputMode="numeric" style={{ width: 190, height: 32, padding: "0 10px", borderRadius: 8, border: `1px solid ${C.line}`, background: "rgba(0,0,0,0.25)", color: C.txt, fontFamily: MONO, fontSize: 12.5, outline: "none" }} />}
        <Btn small onClick={buscarConectado} disabled={busy || alta.busy}>Buscar número conectado</Btn>
        <Btn v="gold" small onClick={alta.conectar} disabled={busy || alta.busy}>{nums.length ? "Conectar otro número" : "Conectar WhatsApp"}</Btn>
      </div>}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginBottom: nums.length ? 6 : 0 }}>
          <Dato k="App de Meta" v={st.env?.app_id ? "cargada" : "falta NEXT_PUBLIC_META_APP_ID"} mal={!st.env?.app_id} />
          <Dato k="Configuración del alta" v={st.env?.config_id ? "cargada" : "falta NEXT_PUBLIC_META_ES_CONFIG_ID"} mal={!st.env?.config_id} />
          <Dato k="Clave secreta" v={st.env?.secreto ? "cargada" : "falta"} mal={!st.env?.secreto} />
          {st.campos && <Dato k="Campos del webhook" v={st.campos.error ? st.campos.error : st.campos.faltan?.length ? `faltan ${st.campos.faltan.join(", ")}` : "completos"} mal={!!(st.campos.error || st.campos.faltan?.length)} />}
          <Dato k="Chats · mensajes" v={`${st.contactos} · ${st.mensajes}`} />
        </div>
        {nums.map((n) => { const e = ESTADO[n.status] || ESTADO.conectado; const mes = new Date().toISOString().slice(0, 7); const usados = n.send_month === mes ? n.send_count : 0; return <div key={n.phone_number_id}>
          <Fila>
            <span style={{ fontSize: 15, fontWeight: 800, fontFamily: MONO }}>{n.display_phone ? `+${n.display_phone.replace(/\D/g, "")}` : n.phone_number_id}</span>
            <Pill c={e[1]}>{e[0]}</Pill>
            <span style={{ fontSize: 12, color: C.sub }}>desde {hace(n.connected_at)}</span>
            {n.is_on_biz_app === false && <Pill c={C.red}>Ya no está en la app del celu</Pill>}
            {n.token_permanente ? <Pill c="#22c55e">Token permanente</Pill> : <Pill c="#E8D098">Token del alta · falta el permanente</Pill>}
            {n.disconnect_reason && <span style={{ fontSize: 12, color: C.red }}>{n.disconnect_reason}</span>}
            <span style={{ fontSize: 12, color: C.sub }}>Historial: {n.history_progress == null ? (n.sync_history_at ? "pedido, esperando" : "no pedido") : n.history_progress < 0 ? "el celu no lo compartió" : `${n.history_progress}%`}</span>
            <Btn small onClick={() => accion({ accion: "reintentar", phone_number_id: n.phone_number_id }, `Revisando la conexión de ${n.display_phone || n.phone_number_id}…`)} disabled={busy}>Revisar conexión</Btn>
          </Fila>
          <Fila>
            <span style={{ fontSize: 13, fontWeight: 700 }}>Responder desde el sistema</span>
            <Pill c={n.send_enabled ? "#22c55e" : C.sub}>{n.send_enabled ? "Encendido" : "Apagado"}</Pill>
            <span style={{ fontSize: 12, color: C.sub }}>{usados} de {n.send_cap} este mes · solo dentro de las 24 h del último mensaje del cliente</span>
            <Btn small onClick={() => accion({ accion: "envio", phone_number_id: n.phone_number_id, enabled: !n.send_enabled })} disabled={busy}>{n.send_enabled ? "Apagar" : "Encender"}</Btn>
          </Fila>
        </div>; })}
      </Caja>
      <div style={{ height: 12 }} />
      <SeguimientoIa agregar={agregar} />
      <div style={{ height: 12 }} />
      <Caja title="Meta Ads" right={<div style={{ display: "flex", gap: 6 }}><Btn small onClick={probarAds} disabled={busy || !st.env?.ads}>Probar</Btn><Btn small v="gold" onClick={traerGasto} disabled={busy || !st.env?.ads}>Traer últimos 30 días</Btn></div>}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10 }}>
          <Dato k="Cuenta publicitaria" v={st.env?.ads ? "cargada" : "faltan META_ADS_TOKEN y META_AD_ACCOUNT_ID"} mal={!st.env?.ads} />
          {ads && <Dato k="Prueba" v={ads.ok ? `${ads.nombre} · ${ads.moneda}` : ads.error} mal={!ads.ok} />}
        </div>
      </Caja>
      <div style={{ height: 12 }} />
      <Caja title="Claude (resúmenes de chats)">
        <Dato k="Clave" v={st.env?.anthropic ? "cargada" : "falta ANTHROPIC_API_KEY"} mal={!st.env?.anthropic} />
      </Caja>
      {log.length > 0 && <><div style={{ height: 12 }} /><Caja title="Registro"><div style={{ fontFamily: MONO, fontSize: 12, lineHeight: 1.7, color: C.sub, whiteSpace: "pre-wrap" }}>{log.join("\n")}</div></Caja></>}
    </>}
  </div>;
}
