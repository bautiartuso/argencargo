"use client";
// Reparto dentro del admin de MyBox (17/12/2026). Es la misma pantalla de Admin → Reparto de Argencargo
// (un solo componente, RepartoPanel), sin menú, pensada para ir en un marco adentro del panel de MyBox.
// No tiene login propio: al cargar le avisa al panel que la contiene y este le pasa su sesión de MyBox
// por postMessage (y la vuelve a pasar cada vez que se renueva). El servidor la valida en
// /api/reparto/admin (lib/auth-mybox). Abierta suelta, sin panel que le pase la sesión, no muestra nada.
import { useEffect, useState } from "react";
import RepartoPanel from "../admin/components/RepartoPanel";
import { ToastStack, DialogHost } from "../../lib/ui";
import { AC_THEME_CSS } from "../../lib/admin-tema";

const origenValido = (o) => /^https:\/\/(www\.)?mybox\.ar$/.test(o) || /^http:\/\/localhost(:\d+)?$/.test(o);

export default function RepartoOficina() {
  const [pase, setPase] = useState(null); // { token, tema } que manda el panel de MyBox
  const [suelta, setSuelta] = useState(false);

  useEffect(() => {
    const oir = (e) => {
      if (!origenValido(e.origin)) return;
      const d = e.data;
      if (!d || d.tipo !== "reparto-pase" || typeof d.token !== "string" || d.token.split(".").length !== 3) return;
      setPase({ token: `mybox:${d.token}`, tema: d.tema === "oscuro" ? "oscuro" : "claro" });
    };
    window.addEventListener("message", oir);
    if (window.parent && window.parent !== window) window.parent.postMessage({ tipo: "reparto-listo" }, "*");
    else setSuelta(true);
    return () => window.removeEventListener("message", oir);
  }, []);

  // Modo claro: el mismo recurso del admin (invertir la pantalla y volver a invertir fotos y mapa).
  useEffect(() => {
    const h = document.documentElement;
    h.classList.toggle("ac-claro", pase?.tema === "claro");
    return () => h.classList.remove("ac-claro");
  }, [pase?.tema]);

  return (
    <div className="ac-admin-main" style={{ minHeight: "100vh", fontFamily: "'Inter','Segoe UI','Helvetica Neue',Arial,sans-serif", color: "#fff" }}>
      <style dangerouslySetInnerHTML={{ __html: AC_THEME_CSS }} />
      <style dangerouslySetInnerHTML={{ __html: `
        html,body{background:#0A1628!important}
        html.ac-claro{filter:invert(1) hue-rotate(180deg)}
        html.ac-claro img,html.ac-claro video,html.ac-claro canvas,html.ac-claro .ac-noinv{filter:invert(1) hue-rotate(180deg)}
        html.ac-claro .ac-noinv img{filter:none}
        @media(max-width:900px){.ac-embed-inner{padding:14px 12px 40px!important}}
      ` }} />
      <div className="ac-admin-main-inner ac-embed-inner" style={{ maxWidth: 1500, margin: "0 auto", padding: "22px 26px 48px" }}>
        {pase ? <RepartoPanel token={pase.token} /> : <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 14, margin: 0 }}>{suelta ? "Esta pantalla se abre desde el panel de MyBox." : "Cargando…"}</p>}
      </div>
      <ToastStack />
      <DialogHost />
    </div>
  );
}
