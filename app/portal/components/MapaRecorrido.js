"use client";
// Recorrido del viaje (08/12/2026): mapa propio con la ruta marítima de China a Buenos Aires. Lo que
// el buque ya navegó va en dorado lleno; lo que falta, punteado. Pedido de Bautista: "una línea de
// todo el recorrido, desde el puerto de salida de China hasta donde está ahora".
//
// El rastro real de un buque es pago en todos lados, así que la línea es la RUTA y el punto del buque
// es ESTIMADO con las fechas de zarpe y llegada (lib/ruta-maritima.js). Por eso la leyenda lo dice, y
// la posición real se mira en la otra solapa (mapa en vivo).
//
// Liviano: un SVG con el contorno de los continentes (13 KB comprimido), sin librería de mapas ni
// mosaicos. Se baja recién al abrir la ventana.
import { useEffect, useMemo, useRef, useState } from "react";
import { MAPA, TIERRA } from "../../../lib/mapa-tierra";
import { rutaDesde, avanceEstimado, puntoEn, PUERTOS, BUENOS_AIRES, nombreLugar } from "../../../lib/ruta-maritima";
import { useT } from "../../../lib/i18n-portal";

const ORO = "#E8D098", MAR = "#0A1730", SUB = "rgba(255,255,255,0.62)";
const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const K = MAPA.ancho / (((MAPA.lon1 - MAPA.lon0) * Math.PI) / 180);
const px = ([lon, lat]) => [((lon - MAPA.lon0) * Math.PI / 180) * K, (merc(MAPA.lat1) - merc(lat)) * K];
const linea = (pts) => pts.map((p, i) => { const [x, y] = px(p); return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`; }).join("");
const DIA = 86400000;

// Los tres dibujos, iguales en el mapa y en la leyenda.
const Salida = () => <span style={{ width: 13, height: 13, borderRadius: 999, border: `2.5px solid ${ORO}`, background: MAR, boxSizing: "border-box", display: "block" }} />;
const Nave = () => <span style={{ width: 15, height: 15, borderRadius: 999, background: ORO, boxShadow: "0 0 0 5px rgba(232,208,152,0.28), 0 0 14px rgba(232,208,152,0.7)", display: "block" }} />;
const Llegada = () => <span style={{ width: 13, height: 13, borderRadius: 999, background: "#fff", border: `2.5px solid ${ORO}`, boxSizing: "border-box", display: "block" }} />;
const Escala = () => <span style={{ width: 10, height: 10, background: MAR, border: `2px solid ${ORO}`, boxSizing: "border-box", transform: "rotate(45deg)", display: "block" }} />;

// viaje: { puerto, zarpo, eta, transbordo: {dias, lugar} | null, textoDia }
export default function MapaRecorrido({ viaje, celu }) {
  const { t, lang } = useT();
  const loc = lang === "zh" ? "zh-CN" : lang === "en" ? "en-US" : lang === "ru" ? "ru-RU" : "es-AR";
  const fecha = (d) => new Date(d + "T12:00:00").toLocaleDateString(loc, { day: "numeric", month: "short" });
  const caja = useRef(null);
  const [ancho, setAncho] = useState(0);
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    setAncho(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setAncho(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const u = ancho > 0 ? MAPA.ancho / ancho : 1; // unidades del dibujo por píxel: los trazos no engordan en pantallas chicas

  const tb = viaje.transbordo?.dias || 0;
  const c = useMemo(() => {
    const ruta = rutaDesde(viaje.puerto);
    const a = new Date(viaje.zarpo + "T12:00:00"), b = new Date(viaje.eta + "T12:00:00"), hoy = new Date();
    hoy.setHours(12, 0, 0, 0);
    const total = Math.max(1, Math.round((b - a) / DIA)), dias = Math.max(0, Math.min(total, Math.round((hoy - a) / DIA)));
    const av = avanceEstimado(ruta, dias, total, tb);
    const nave = puntoEn(ruta, av.f);
    const pct = ([x, y]) => ({ left: `${(x / MAPA.ancho) * 100}%`, top: `${(y / MAPA.alto) * 100}%` });
    return {
      ruta, av,
      hecho: linea([...ruta.pts.slice(0, nave.i), nave.p]),
      falta: linea([nave.p, ...ruta.pts.slice(nave.i)]),
      salida: pct(px(ruta.pts[0])), llegada: pct(px(ruta.pts[ruta.pts.length - 1])), nave: pct(px(nave.p)), escala: pct(px(ruta.pts[ruta.iSantos])),
      pasoEscala: av.f > ruta.dist[ruta.iSantos] / ruta.total,
    };
  }, [viaje.puerto, viaje.zarpo, viaje.eta, tb]);

  const origen = c.ruta.conocido ? nombreLugar(PUERTOS[c.ruta.clave], lang) : t("origin.china");
  const destino = nombreLugar(BUENOS_AIRES, lang);
  const marca = { position: "absolute", transform: "translate(-50%,-50%)", pointerEvents: "none" };
  const rotulo = { position: "absolute", fontSize: celu ? 11 : 13, fontWeight: 800, color: "#fff", whiteSpace: "nowrap", textShadow: "0 1px 3px rgba(0,0,0,0.95), 0 0 8px rgba(0,0,0,0.7)", pointerEvents: "none", letterSpacing: "0.01em" };

  const pasos = [
    { k: "salida", ico: <Salida />, titulo: origen, sub: t("mar2.mapLeftOn", { fecha: fecha(viaje.zarpo) }) },
    { k: "nave", ico: <Nave />, titulo: viaje.textoDia || t("mar2.stageSea"), sub: c.av.enTransbordo ? t("mar2.mapWaitingTs") : t("mar2.mapEstimated"), fuerte: true },
    viaje.transbordo ? { k: "escala", ico: <Escala />, titulo: t("mar2.tsTitle", { lugar: viaje.transbordo.lugar }), sub: t("mar2.plusDays", { dias: viaje.transbordo.dias }) } : null,
    { k: "llegada", ico: <Llegada />, titulo: destino, sub: t("mar2.mapArrivesOn", { fecha: fecha(viaje.eta) }) },
  ].filter(Boolean);
  // El transbordo va antes o después del buque según ya haya pasado por ahí.
  if (viaje.transbordo && c.pasoEscala) { const i = pasos.findIndex((p) => p.k === "escala"), j = pasos.findIndex((p) => p.k === "nave"); [pasos[i], pasos[j]] = [pasos[j], pasos[i]]; }

  return <div style={{ display: "flex", flexDirection: "column", width: "100%", minHeight: "100%" }}>
    <style>{`
      .mr-hecho{stroke-dasharray:1;stroke-dashoffset:1;animation:mrTrazo 1.5s cubic-bezier(.4,0,.2,1) .2s forwards}
      .mr-luego{opacity:0;animation:mrLuego .45s ease-out 1.5s forwards}
      @keyframes mrTrazo{to{stroke-dashoffset:0}}
      @keyframes mrLuego{to{opacity:1}}
      @media (prefers-reduced-motion:reduce){.mr-hecho{animation:none;stroke-dashoffset:0}.mr-luego{animation:none;opacity:1}}
    `}</style>
    <div ref={caja} style={{ position: "relative", width: "100%", aspectRatio: `${MAPA.ancho} / ${MAPA.alto}`, background: MAR, overflow: "hidden", flexShrink: 0 }}>
      <svg viewBox={`0 0 ${MAPA.ancho} ${MAPA.alto}`} aria-hidden="true" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }}>
        <path d={TIERRA} fill="#1C2F50" stroke="rgba(255,255,255,0.17)" strokeWidth={0.6 * u} strokeLinejoin="round" />
        <path d={c.falta} fill="none" stroke="rgba(232,208,152,0.8)" strokeWidth={2 * u} strokeDasharray={`${0.1 * u} ${5.5 * u}`} strokeLinecap="round" strokeLinejoin="round" />
        <path className="mr-luego" d={c.hecho} fill="none" stroke="rgba(232,208,152,0.2)" strokeWidth={8 * u} strokeLinecap="round" strokeLinejoin="round" />
        <path className="mr-hecho" d={c.hecho} pathLength="1" fill="none" stroke={ORO} strokeWidth={2.5 * u} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {viaje.transbordo && <span style={{ ...marca, ...c.escala }}><Escala /></span>}
      <span style={{ ...marca, ...c.salida }}><Salida /></span>
      <span style={{ ...marca, ...c.llegada }}><Llegada /></span>
      <span className="mr-luego" style={{ ...marca, ...c.nave }}><Nave /></span>
      <span style={{ ...rotulo, right: `calc(${100 - parseFloat(c.salida.left)}% + 13px)`, top: c.salida.top, transform: "translateY(-50%)" }}>{origen}</span>
      <span style={{ ...rotulo, left: c.llegada.left, top: `calc(${c.llegada.top} + 11px)`, transform: "translateX(-32%)" }}>{destino}</span>
    </div>
    <div style={celu
      ? { display: "flex", flexDirection: "column", padding: "6px 18px calc(env(safe-area-inset-bottom, 0px) + 18px)" }
      : { flex: 1, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 18, padding: "20px 26px 22px" }}>
      {pasos.map((p, i) => <div key={p.k} style={{ display: "flex", alignItems: "center", gap: celu ? 14 : 12, minWidth: 0, padding: celu ? "13px 0" : 0, borderTop: celu && i ? "1px solid rgba(255,255,255,0.08)" : "none" }}>
        <span style={{ width: 26, height: 26, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>{p.ico}</span>
        <div style={{ minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: celu ? 15.5 : 15, fontWeight: 800, color: p.fuerte ? ORO : "#fff", lineHeight: 1.25 }}>{p.titulo}</p>
          <p style={{ margin: "2px 0 0", fontSize: 13, color: SUB, lineHeight: 1.3 }}>{p.sub}</p>
        </div>
      </div>)}
    </div>
  </div>;
}
