"use client";
// CRM → Comercial → Mails (08/12/2026): la secuencia de mails a la base de clientes.
// Una sola pantalla: cuántos salieron hoy, los mails de la secuencia (se editan acá), quién respondió
// y los últimos envíos. La manejan el admin y el vendedor; el tope por día lo cambia el admin.
// Nace pausada: no sale nada hasta que la activan.
import { useState, useEffect, useCallback } from "react";
import { C, Btn, Titulo, Cargando, Campo, inp, Interruptor, hace } from "../gi/_base";
import { api, fmtTel } from "./_comun";
import { toast, confirmDialog } from "../../lib/ui";

const num = (n) => Number(n || 0).toLocaleString("es-AR");
const nombreDe = (c) => `${c?.first_name || ""} ${c?.last_name || ""}`.trim() || "—";
const VACIO = { asunto: "", cuerpo: "", espera_dias: 3, activo: true };

export default function Mails({ ctx }) {
  const { movil, ir } = ctx;
  const esAdmin = ctx.perfil?.role === "admin";
  const [d, setD] = useState(null);
  const [borr, setBorr] = useState(null); // el mail abierto, en edición
  const [ocupado, setOcupado] = useState("");
  const [tope, setTope] = useState("");

  const recibir = (r) => { setD(r); setTope(String(r.ajustes?.tope ?? "")); };
  const cargar = useCallback(async () => { const r = await api("/api/crm/mails"); if (r.error) { toast(r.error, "error"); setD((x) => x || { error: r.error }); } else recibir(r); }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const hacer = async (body, listo) => {
    setOcupado(body.accion + (body.orden || body.client_id || ""));
    const r = await api("/api/crm/mails", body);
    setOcupado("");
    if (r.error) { toast(r.error, "error"); return null; }
    if (r.pasos) recibir(r);
    if (listo) toast(listo, "success");
    return r;
  };

  if (!d) return <><Titulo>Mails</Titulo><Cargando /></>;
  if (d.error) return <><Titulo>Mails</Titulo><p style={{ color: C.sub, fontSize: 14 }}>{d.error}</p></>;

  const { ajustes, numeros: n, pasos, respondieron, ultimos } = d;
  const activa = !!ajustes.activa;
  const alternar = async () => {
    if (!activa && !(await confirmDialog(`¿Activar la secuencia? Empiezan a salir hasta ${num(ajustes.tope)} mails por día hábil.`))) return;
    hacer({ accion: "activar", activa: !activa }, activa ? "Secuencia pausada" : "Secuencia activa");
  };
  const guardarTope = () => { const t = Math.round(Number(tope)); if (!(t >= 0) || t === ajustes.tope) { setTope(String(ajustes.tope)); return; } hacer({ accion: "tope", tope: t }, "Tope guardado"); };
  const abrir = (p) => setBorr(borr?.orden === p.orden ? null : { ...p, espera_dias: String(p.espera_dias) });
  const guardar = async () => { const r = await hacer({ accion: "paso", ...borr, espera_dias: Number(borr.espera_dias) || 0 }, "Mail guardado"); if (r) setBorr(null); };
  const probar = async () => {
    const orig = pasos.find((p) => p.orden === borr.orden);
    if (!orig || orig.asunto !== borr.asunto.trim() || orig.cuerpo !== borr.cuerpo.trim()) { const r = await hacer({ accion: "paso", ...borr, espera_dias: Number(borr.espera_dias) || 0 }); if (!r) return; setBorr((b) => (b ? { ...b, nuevo: false } : b)); }
    const r = await hacer({ accion: "prueba", orden: borr.orden });
    if (r) toast(`Prueba enviada a ${r.a}`, "success");
  };
  const quitar = async () => { if (!(await confirmDialog(`¿Quitar el mail ${borr.orden} de la secuencia?`))) return; const r = await hacer({ accion: "quitar_paso", orden: borr.orden }, "Mail quitado"); if (r) setBorr(null); };
  const nuevo = () => { const orden = (pasos[pasos.length - 1]?.orden || 0) + 1; setBorr({ orden, ...VACIO, espera_dias: "3", nuevo: true }); };
  const baja = async (p) => { if (!(await confirmDialog(`¿Dar de baja a ${nombreDe(p.clients)}? No recibe más mails de novedades.`))) return; hacer({ accion: "baja", client_id: p.client_id }, "Dado de baja"); };

  // Día en que sale cada mail, contado desde el primero (los apagados se saltean y no suman espera).
  let acum = 0, primero = true;
  const dias = Object.fromEntries(pasos.map((p) => { if (!p.activo) return [p.orden, null]; acum += primero ? 0 : Number(p.espera_dias) || 0; primero = false; return [p.orden, acum]; }));
  const ultimoOrden = pasos[pasos.length - 1]?.orden || 0;
  const linea = { borderTop: `1px solid ${C.line}` };
  const rotulo = { fontSize: 10.5, fontWeight: 800, color: C.mute, textTransform: "uppercase", letterSpacing: "0.12em", margin: "34px 0 4px" };
  const dato = (v, l) => <span style={{ whiteSpace: "nowrap" }}><b style={{ color: C.txt, fontWeight: 700 }}>{num(v)}</b> {l}</span>;

  const editor = borr && <div style={{ padding: movil ? "14px 0 18px" : "16px 0 22px 46px" }}>
    <Campo label="Asunto"><input style={inp} value={borr.asunto} onChange={(e) => setBorr({ ...borr, asunto: e.target.value })} /></Campo>
    <Campo label="Texto"><textarea style={{ ...inp, minHeight: 230, lineHeight: 1.55, resize: "vertical" }} value={borr.cuerpo} onChange={(e) => setBorr({ ...borr, cuerpo: e.target.value })} data-enter-libre="" /></Campo>
    <div style={{ display: "flex", alignItems: "flex-end", gap: 18, flexWrap: "wrap" }}>
      {borr.orden > 1 && <Campo label="Días después del anterior" style={{ width: 190, marginBottom: 0 }}><input style={inp} inputMode="numeric" value={borr.espera_dias} onChange={(e) => setBorr({ ...borr, espera_dias: e.target.value.replace(/\D/g, "").slice(0, 2) })} /></Campo>}
      <label style={{ display: "inline-flex", alignItems: "center", gap: 9, fontSize: 13, color: C.sub, paddingBottom: 9 }}><Interruptor on={borr.activo !== false} onChange={(v) => setBorr({ ...borr, activo: v })} label="Se envía" />Se envía</label>
    </div>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 16 }}>
      <Btn v="gold" onClick={guardar} disabled={!!ocupado || !borr.asunto.trim() || !borr.cuerpo.trim()}>Guardar</Btn>
      <Btn onClick={probar} disabled={!!ocupado || !borr.asunto.trim() || !borr.cuerpo.trim()}>{ocupado === "prueba" + borr.orden ? "Enviando…" : "Mandarme una prueba"}</Btn>
      <Btn v="ghost" onClick={() => setBorr(null)}>Cancelar</Btn>
      {!borr.nuevo && borr.orden === ultimoOrden && !(n.por_paso?.[borr.orden] > 0) && <Btn v="red" onClick={quitar} disabled={!!ocupado} style={{ marginLeft: "auto" }}>Quitar</Btn>}
    </div>
  </div>;

  return <>
    <Titulo right={<div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12.5, fontWeight: 700, color: activa ? C.green : C.sub }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: activa ? C.green : C.mute }} />{activa ? "Activa" : "Pausada"}</span>
      {activa && <Btn small onClick={() => hacer({ accion: "tanda" }).then((r) => r && toast(r.tanda?.enviados ? `Salieron ${r.tanda.enviados} mails` : r.tanda?.motivo === "tope del día" ? "Ya salió el tope de hoy" : r.tanda?.motivo === "cupo de la cuenta" ? "No queda cupo de envío por hoy" : "No había a quién mandarle hoy", "success"))} disabled={!!ocupado}>{ocupado === "tanda" ? "Enviando…" : "Mandar ahora"}</Btn>}
      <Btn v={activa ? "sec" : "gold"} onClick={alternar} disabled={!!ocupado}>{activa ? "Pausar" : "Activar"}</Btn>
    </div>}>Mails</Titulo>

    <div style={{ display: "flex", alignItems: "baseline", gap: movil ? 12 : 22, flexWrap: "wrap", paddingBottom: 18 }}>
      <p style={{ margin: 0, fontSize: 40, fontWeight: 800, letterSpacing: "-0.03em", color: C.txt, lineHeight: 1 }}>{num(n.hoy)}<span style={{ fontSize: 15, fontWeight: 600, color: C.mute, letterSpacing: 0, marginLeft: 8 }}>de {num(ajustes.tope)} hoy</span></p>
      <p style={{ margin: 0, fontSize: 13.5, color: C.sub, display: "flex", gap: "4px 16px", flexWrap: "wrap" }}>
        {dato(n.sin_empezar, "sin empezar")}{dato(n.en_curso, "en la secuencia")}{dato(n.completaron, "la terminaron")}{dato(n.respondieron, "respondieron")}{dato(n.bajas, "bajas")}
      </p>
      {esAdmin && <label style={{ marginLeft: movil ? 0 : "auto", display: "inline-flex", alignItems: "center", gap: 9, fontSize: 12.5, color: C.sub }}>Mails por día
        <input style={{ ...inp, width: 74, padding: "7px 10px", textAlign: "center" }} inputMode="numeric" value={tope} onChange={(e) => setTope(e.target.value.replace(/\D/g, "").slice(0, 4))} onBlur={guardarTope} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      </label>}
    </div>

    <p style={{ ...rotulo, marginTop: 14 }}>La secuencia</p>
    <div>
      {pasos.map((p) => { const on = borr?.orden === p.orden; return <div key={p.orden} style={linea}>
        <button onClick={() => abrir(p)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 14, padding: "14px 0", background: "none", border: "none", cursor: "pointer", fontFamily: "inherit", textAlign: "left", opacity: p.activo ? 1 : 0.45 }}>
          <span style={{ width: 32, height: 32, flexShrink: 0, borderRadius: "50%", border: `1px solid ${on ? C.gold : C.lineHi}`, color: on ? C.goldHi : C.sub, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 800 }}>{p.orden}</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontSize: 14.5, fontWeight: 700, color: C.txt, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.asunto || "Sin asunto"}</span>
            <span style={{ display: "block", fontSize: 12, color: C.mute, marginTop: 2 }}>{!p.activo ? "Apagado" : dias[p.orden] === 0 ? "Primer mail" : `Día ${dias[p.orden]}`}</span>
          </span>
          <span style={{ fontSize: 12.5, color: C.sub, whiteSpace: "nowrap" }}>{num(n.por_paso?.[p.orden])} enviados</span>
          <svg width="12" height="12" viewBox="0 0 12 12" style={{ flexShrink: 0, transform: on ? "rotate(180deg)" : "none", transition: "transform 160ms", opacity: 0.5 }}><path d="M2.5 4.5 6 8l3.5-3.5" stroke="#fff" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        {on && editor}
      </div>; })}
      {borr?.nuevo && <div style={linea}><p style={{ margin: 0, padding: "14px 0 0", fontSize: 14.5, fontWeight: 700, color: C.goldHi }}>Mail {borr.orden}</p>{editor}</div>}
      {!borr?.nuevo && pasos.length < 12 && <div style={{ ...linea, paddingTop: 14 }}><Btn small onClick={nuevo}>+ Agregar mail</Btn></div>}
    </div>

    {respondieron.length > 0 && <>
      <p style={rotulo}>Respondieron</p>
      {respondieron.map((p) => <div key={p.client_id} style={{ ...linea, padding: "13px 0", display: "flex", alignItems: movil ? "stretch" : "center", flexDirection: movil ? "column" : "row", gap: movil ? 10 : 16 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 14.5, fontWeight: 700, color: C.txt }}>{nombreDe(p.clients)}{p.motivo === "baja" && <span style={{ marginLeft: 9, fontSize: 10.5, fontWeight: 800, color: C.red, letterSpacing: "0.08em" }}>BAJA</span>}<span style={{ marginLeft: 10, fontSize: 12, fontWeight: 500, color: C.mute }}>mail {p.ultimo_paso} · {hace(p.respondio_at)}</span></p>
          {p.respuesta && <p style={{ margin: "4px 0 0", fontSize: 13.5, color: C.sub, lineHeight: 1.45, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{p.respuesta}</p>}
          <p style={{ margin: "4px 0 0", fontSize: 12, color: C.mute }}>{[p.clients?.email, p.clients?.whatsapp ? fmtTel(p.clients.whatsapp) : null].filter(Boolean).join(" · ")}</p>
        </div>
        <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
          {p.contact_id && <Btn small v="gold" onClick={() => ir("chats", { id: p.contact_id })}>Abrir chat</Btn>}
          {p.motivo !== "baja" && <Btn small onClick={() => hacer({ accion: "seguir", client_id: p.client_id }, "Vuelve a la secuencia")} disabled={!!ocupado}>Seguir mandando</Btn>}
          {p.motivo !== "baja" && <Btn small v="red" onClick={() => baja(p)} disabled={!!ocupado}>Dar de baja</Btn>}
        </div>
      </div>)}
    </>}

    {ultimos.length > 0 && <>
      <p style={rotulo}>Últimos envíos</p>
      {ultimos.map((e) => <div key={`${e.client_id}-${e.paso}`} style={{ ...linea, padding: "10px 0", display: "flex", alignItems: "center", gap: 14, fontSize: 13.5 }}>
        <span style={{ flex: 1, minWidth: 0, color: C.txt, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nombreDe(e.clients)}<span style={{ marginLeft: 10, fontWeight: 400, color: C.mute }}>{e.email}</span></span>
        <span style={{ color: e.ok ? C.sub : C.red, whiteSpace: "nowrap" }}>{e.ok ? `Mail ${e.paso}` : "No salió"}</span>
        <span style={{ width: 92, textAlign: "right", color: C.mute, whiteSpace: "nowrap" }}>{hace(e.enviado_at)}</span>
      </div>)}
    </>}
  </>;
}
