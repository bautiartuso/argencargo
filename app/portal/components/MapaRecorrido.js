"use client";
// Recorrido del viaje, dibujo fijo (08/12/2026): un SVG con el contorno de los continentes (13 KB
// comprimido), la ruta y el buque. Sin librería de mapas ni mosaicos, así que no pesa nada.
//   mini → la vista previa que va adentro de la tarjeta de la carga (se toca y abre el mapa grande).
//   sin mini → reemplazo del mapa grande cuando el navegador no puede dibujar el interactivo.
// Lo navegado va en dorado lleno; lo que falta, punteado. El cálculo sale de lib/ruta-maritima.js.
import { useEffect, useMemo, useRef, useState } from "react";
import { MAPA, TIERRA } from "../../../lib/mapa-tierra";
import { armarViaje, nombrePuerto, DESTINO } from "../../../lib/ruta-maritima";
import { useT } from "../../../lib/i18n-portal";

const ORO = "#E8D098", MAR = "#0A1730";
const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const K = MAPA.ancho / (((MAPA.lon1 - MAPA.lon0) * Math.PI) / 180);
const px = ([lon, lat]) => [((lon - MAPA.lon0) * Math.PI / 180) * K, (merc(MAPA.lat1) - merc(lat)) * K];
const linea = (pts) => pts.map((p, i) => { const [x, y] = px(p); return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`; }).join("");

// viaje: { puerto, zarpo, eta, transbordo, escalas }
export default function MapaRecorrido({ viaje, mini = false }) {
  const { t, lang } = useT();
  const caja = useRef(null);
  const [ancho, setAncho] = useState(0);
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    // El dibujo entra entero: si la caja es más ancha que el mapa, quedan franjas de mar a los costados.
    const medir = () => setAncho(Math.min(el.clientWidth, (el.clientHeight * MAPA.ancho) / MAPA.alto));
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const u = ancho > 0 ? MAPA.ancho / ancho : 1; // unidades del dibujo por píxel: los trazos no engordan en pantallas chicas

  const v = useMemo(() => armarViaje(viaje), [viaje.puerto, viaje.zarpo, viaje.eta, viaje.transbordo?.dias, viaje.escalas]);
  const c = useMemo(() => ({
    hecho: linea(v.hecho), falta: linea(v.falta), nave: px(v.nave),
    paradas: v.paradas.map((p) => ({ ...p, xy: px(p.c) })),
    escala: v.escala ? { ...v.escala, xy: px(v.escala.c) } : null,
  }), [v]);
  const salida = c.paradas[0], llegada = c.paradas[c.paradas.length - 1];
  const rotulo = { fontSize: 13 * u, fontWeight: 800, fill: "#fff", paintOrder: "stroke", stroke: "rgba(4,10,22,0.85)", strokeWidth: 3.5 * u, strokeLinejoin: "round", letterSpacing: "0.01em", fontFamily: "inherit" };

  return <div ref={caja} style={{ position: "relative", width: "100%", aspectRatio: `${MAPA.ancho} / ${MAPA.alto}`, maxHeight: mini ? 300 : "none", background: MAR, overflow: "hidden", flexShrink: 0 }}>
    <style>{`
      .mr-halo{transform-box:fill-box;transform-origin:center;animation:mrLate 2.6s ease-out infinite}
      @keyframes mrLate{0%{transform:scale(.55);opacity:.55}70%{transform:scale(1.25);opacity:0}100%{transform:scale(1.25);opacity:0}}
      @media (prefers-reduced-motion:reduce){.mr-halo{animation:none;opacity:.3}}
    `}</style>
    <svg viewBox={`0 0 ${MAPA.ancho} ${MAPA.alto}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }}>
      <defs>
        <linearGradient id="mr-izq" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor={MAR} /><stop offset="1" stopColor={MAR} stopOpacity="0" /></linearGradient>
        <linearGradient id="mr-der" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor={MAR} stopOpacity="0" /><stop offset="1" stopColor={MAR} /></linearGradient>
      </defs>
      <path d={TIERRA} fill="#1C2F50" stroke="rgba(255,255,255,0.17)" strokeWidth={0.6 * u} strokeLinejoin="round" />
      {/* Los bordes del dibujo se funden con el mar: si la caja es más ancha, no se nota dónde termina. */}
      <rect x="0" y="0" width="90" height={MAPA.alto} fill="url(#mr-izq)" />
      <rect x={MAPA.ancho - 60} y="0" width="60" height={MAPA.alto} fill="url(#mr-der)" />
      <path d={c.falta} fill="none" stroke="rgba(232,208,152,0.8)" strokeWidth={2 * u} strokeDasharray={`${0.1 * u} ${5.5 * u}`} strokeLinecap="round" strokeLinejoin="round" />
      <path d={c.hecho} fill="none" stroke="rgba(232,208,152,0.2)" strokeWidth={8 * u} strokeLinecap="round" strokeLinejoin="round" />
      <path d={c.hecho} fill="none" stroke={ORO} strokeWidth={2.5 * u} strokeLinecap="round" strokeLinejoin="round" />
      {c.paradas.slice(1, -1).map((p, i) => <circle key={i} cx={p.xy[0]} cy={p.xy[1]} r={2.6 * u} fill={p.pasada ? ORO : MAR} stroke={ORO} strokeWidth={1.3 * u} />)}
      {c.escala && <rect x={c.escala.xy[0] - 4.5 * u} y={c.escala.xy[1] - 4.5 * u} width={9 * u} height={9 * u} fill={MAR} stroke={ORO} strokeWidth={2 * u} transform={`rotate(45 ${c.escala.xy[0]} ${c.escala.xy[1]})`} />}
      <circle cx={salida.xy[0]} cy={salida.xy[1]} r={5.3 * u} fill={MAR} stroke={ORO} strokeWidth={2.5 * u} />
      <circle cx={llegada.xy[0]} cy={llegada.xy[1]} r={5.3 * u} fill="#fff" stroke={ORO} strokeWidth={2.5 * u} />
      <circle className="mr-halo" cx={c.nave[0]} cy={c.nave[1]} r={17 * u} fill={ORO} />
      <circle cx={c.nave[0]} cy={c.nave[1]} r={11 * u} fill="rgba(232,208,152,0.28)" />
      <circle cx={c.nave[0]} cy={c.nave[1]} r={6.5 * u} fill={ORO} stroke={MAR} strokeWidth={1.5 * u} />
      {!mini && <>
        <text x={salida.xy[0] - 12 * u} y={salida.xy[1]} textAnchor="end" dominantBaseline="middle" style={rotulo}>{v.conocido ? nombrePuerto(v.origen, lang) : t("origin.china")}</text>
        <text x={llegada.xy[0]} y={llegada.xy[1] + 22 * u} textAnchor="middle" style={rotulo}>{nombrePuerto(DESTINO, lang)}</text>
      </>}
    </svg>
  </div>;
}
