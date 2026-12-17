"use client";
// Reparto dentro del admin de MyBox (17/12/2026). Es la misma pantalla de Admin → Reparto de Argencargo
// (un solo componente, RepartoPanel: lo que se mejore allá aparece acá), pero pintada con el sistema de
// MyBox para que ahí se vea como una sección más: sus variables de color, sus letras, su calendario y
// sus avisos (./tema.js, ./FechaMB.js). RepartoPanel sabe que está acá por la ruta.
// No tiene login propio: al cargar le avisa al panel de MyBox que la contiene y este le pasa su sesión
// por postMessage (y la vuelve a pasar cada vez que se renueva). El servidor la valida en
// /api/reparto/admin (lib/auth-mybox). Abierta suelta, sin panel que le pase la sesión, no muestra nada.
import { useEffect, useState } from "react";
import RepartoPanel from "../admin/components/RepartoPanel";
import { onToast, usarDialogos } from "../../lib/ui";
import FechaMB from "./FechaMB";
import { CSS_MYBOX } from "./tema";

const origenValido = (o) => /^https:\/\/(www\.)?mybox\.ar$/.test(o) || /^http:\/\/localhost(:\d+)?$/.test(o);

function Avisos() {
  const [lista, setLista] = useState([]);
  useEffect(() => onToast((t) => {
    setLista((p) => [...p, t]);
    setTimeout(() => setLista((p) => p.filter((x) => x.id !== t.id)), t.duration);
  }), []);
  return (
    <div className="rpo-avisos" aria-live="polite">
      {lista.map((t) => <button key={t.id} type="button" className={`rpo-aviso ${t.variant}`} onClick={() => setLista((p) => p.filter((x) => x.id !== t.id))}><i aria-hidden="true" />{t.msg}</button>)}
    </div>
  );
}

function Dialogo() {
  const [cola, setCola] = useState([]);
  const d = cola[0] || null;
  useEffect(() => usarDialogos((x) => setCola((p) => [...p, x])), []);
  const cerrar = (r) => { if (!d) return; d.resolve(d.type === "prompt" ? null : r); setCola((p) => p.slice(1)); };
  useEffect(() => {
    if (!d) return;
    const tecla = (e) => { if (e.key === "Escape") { e.preventDefault(); cerrar(d.type !== "confirm"); } };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);
  if (!d) return null;
  const pregunta = d.type === "confirm";
  const rojo = d.danger ?? /borrar|eliminar|anular|deshacer/i.test(`${d.title || ""} ${d.confirmText || ""}`);
  return (
    <div className="rpo-dlg-fondo" onClick={() => cerrar(!pregunta)}>
      <div className="rpo-dlg" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3>{d.title || (pregunta ? "Confirmar" : "Aviso")}</h3>
        <p>{d.message}</p>
        <div className="rpo-dlg-pie">
          {pregunta && <button type="button" className="rpo-b" onClick={() => cerrar(false)}>{d.cancelText || "Cancelar"}</button>}
          <button type="button" autoFocus className={`rpo-b ${rojo ? "rojo" : "si"}`} onClick={() => cerrar(true)}>{d.confirmText || (pregunta ? "Confirmar" : "Entendido")}</button>
        </div>
      </div>
    </div>
  );
}

export default function RepartoOficina() {
  const [token, setToken] = useState(null); // la sesión que manda el panel de MyBox
  const [suelta, setSuelta] = useState(false);

  useEffect(() => {
    const oir = (e) => {
      if (!origenValido(e.origin)) return;
      const d = e.data;
      if (!d || d.tipo !== "reparto-pase" || typeof d.token !== "string" || d.token.split(".").length !== 3) return;
      setToken(`mybox:${d.token}`);
    };
    window.addEventListener("message", oir);
    if (window.parent && window.parent !== window) window.parent.postMessage({ tipo: "reparto-listo" }, "*");
    else setSuelta(true);
    return () => window.removeEventListener("message", oir);
  }, []);

  return (
    <div className="rpo">
      <style dangerouslySetInnerHTML={{ __html: CSS_MYBOX }} />
      <div className="rpo-in">
        <h1 className="rpo-titulo">Reparto</h1>
        {token ? <RepartoPanel token={token} Fecha={FechaMB} /> : <p className="rpo-nota">{suelta ? "Esta pantalla se abre desde el panel de MyBox." : "Cargando…"}</p>}
      </div>
      <Avisos />
      <Dialogo />
    </div>
  );
}
