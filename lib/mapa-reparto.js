// Mapa propio del reparto (11/12/2026, pedido de Bautista): solo la zona donde se reparte —sin río ni
// Uruguay—, liviano y con estética tipo Waze: calles gruesas y redondeadas, avenidas amarillas,
// autopistas naranjas y pocos nombres.
//
// Las calles salen de un archivo propio (public/reparto/mapa, generado con scripts/mapa-reparto.mjs
// a partir de OpenStreetMap): un índice chico y un .bin con las teselas vectoriales una detrás de
// otra. La app pide por rango solo las que está mirando, así que no depende de ningún servidor de
// mapas ajeno. Lo dibuja MapLibre (el mismo motor del mapa del buque en el portal).
const BASE = "/reparto/mapa";
const VERSION = "v1";

let cargado = null;
// Devuelve { ml, idx }. Rechaza si el teléfono no puede dibujarlo (sin WebGL, sin el archivo…):
// quien llama cae al mapa anterior.
export function cargarMapa() {
  if (cargado) return cargado;
  cargado = (async () => {
    const lienzo = document.createElement("canvas");
    if (!(lienzo.getContext("webgl2") || lienzo.getContext("webgl"))) throw new Error("sin webgl");
    const [m, idx] = await Promise.all([
      import("maplibre-gl"),
      fetch(`${BASE}/mapa-${VERSION}.json`).then((r) => { if (!r.ok) throw new Error("sin índice"); return r.json(); }),
    ]);
    const ml = m.default?.Map ? m.default : m;
    let entero = null; // si el servidor no respeta el rango, el archivo se baja una sola vez
    ml.addProtocol("reparto", async (pedido, corte) => {
      const t = idx.teselas[pedido.url.slice("reparto://".length)];
      if (!t) return { data: new Uint8Array() };
      if (entero) return { data: (await entero).slice(t[0], t[0] + t[1]) };
      const r = await fetch(`${BASE}/mapa-${VERSION}.bin`, { headers: { Range: `bytes=${t[0]}-${t[0] + t[1] - 1}` }, signal: corte?.signal });
      if (r.status === 206) return { data: await r.arrayBuffer() };
      if (!r.ok) throw new Error("sin tesela");
      entero = r.arrayBuffer();
      return { data: (await entero).slice(t[0], t[0] + t[1]) };
    });
    return { ml, idx };
  })();
  cargado.catch(() => { cargado = null; });
  return cargado;
}

const CLARO = {
  fondo: "#E9EEF2", parque: "#C5E8BD", fuera: "#D3DAE1", limite: "#9AA7B5",
  calle: "#FFFFFF", calleBorde: "#D3DBE3", principal: "#FFE59A", principalBorde: "#E6C35C", autopista: "#FBAE3C", autopistaBorde: "#D98B1A",
  texto: "#1F2937", textoBarrio: "#6B7787", textoCalle: "#55616F", halo: "#FFFFFF", ruta: "#2563EB", rutaBorde: "#FFFFFF",
};
const OSCURO = {
  fondo: "#18202E", parque: "#1D3A33", fuera: "#0B1220", limite: "#4B5B73",
  calle: "#35415A", calleBorde: "#101724", principal: "#857539", principalBorde: "#101724", autopista: "#C48A2C", autopistaBorde: "#101724",
  texto: "#EEF2F8", textoBarrio: "#93A0B8", textoCalle: "#B7C1D4", halo: "#101724", ruta: "#60A5FA", rutaBorde: "#0B1220",
};

const ancho = (pares) => ["interpolate", ["exponential", 1.5], ["zoom"], ...pares.flat()];
const conBorde = (pares) => pares.map(([z, a]) => [z, a + (z >= 14 ? 2.4 : z >= 12 ? 1.6 : 1)]);
const ES = {
  menor: ["==", ["get", "kind"], "minor_road"],
  media: ["all", ["==", ["get", "kind"], "major_road"], ["in", ["get", "kind_detail"], ["literal", ["secondary", "tertiary"]]]],
  principal: ["all", ["==", ["get", "kind"], "major_road"], ["in", ["get", "kind_detail"], ["literal", ["primary", "trunk"]]]],
  autopista: ["==", ["get", "kind"], "highway"],
};
const ANCHO = {
  menor: [[12, 0.5], [14, 2.6], [16, 9], [18, 24]],
  media: [[10, 0.5], [12, 1.7], [14, 5], [16, 13], [18, 30]],
  principal: [[8, 0.7], [11, 2.1], [14, 7], [16, 16], [18, 34]],
  autopista: [[8, 1.3], [11, 3], [14, 8.5], [16, 19], [18, 38]],
};
const DESDE = { menor: 12, media: 10, principal: 8, autopista: 8 };

// ruta: Feature LineString en [lng, lat] (o null). Va adentro del estilo para que sobreviva al cambio de tema.
// paleta: colores que pisan los de arriba (el panel de MyBox pinta el mapa con los suyos).
export function estiloMapa(idx, oscuro, ruta, paleta) {
  const c = paleta ? { ...(oscuro ? OSCURO : CLARO), ...paleta } : oscuro ? OSCURO : CLARO;
  const [w, s, e, n] = idx.limites;
  const anillo = [...idx.area, idx.area[0]];
  const tramo = (id, clase, color, pares) => ({ id, type: "line", source: "m", "source-layer": "roads", minzoom: DESDE[clase], filter: ES[clase], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": color, "line-width": ancho(pares) } });
  const nombreCalle = (id, filtro, minzoom, tam) => ({
    id, type: "symbol", source: "m", "source-layer": "roads", minzoom, filter: ["all", ["has", "name"], filtro],
    layout: { "symbol-placement": "line", "text-field": ["get", "name"], "text-font": ["medium"], "text-size": tam, "symbol-spacing": 220, "text-max-angle": 30, "text-padding": 3 },
    paint: { "text-color": c.textoCalle, "text-halo-color": c.halo, "text-halo-width": 1.6 },
  });
  const lugar = (id, clase, minzoom, maxzoom, tam, extra) => ({
    id, type: "symbol", source: "m", "source-layer": "places", minzoom, maxzoom,
    filter: ["all", ["==", ["get", "kind"], clase], ["<=", ["get", "min_zoom"], ["+", ["zoom"], 1]]],
    layout: { "text-field": ["get", "name"], "text-font": ["medium"], "text-size": tam, "text-max-width": 7, "text-padding": 8, "symbol-sort-key": ["-", 20, ["get", "rank"]], ...extra },
    paint: { "text-color": clase === "locality" ? c.texto : c.textoBarrio, "text-halo-color": c.halo, "text-halo-width": 1.8 },
  });
  return {
    version: 8,
    glyphs: `${BASE}/fuentes/{fontstack}/{range}.pbf`,
    sources: {
      m: { type: "vector", tiles: ["reparto://{z}/{x}/{y}"], minzoom: idx.minzoom, maxzoom: idx.maxzoom, bounds: idx.limites },
      // Todo lo que queda fuera de la zona de reparto se apaga.
      fuera: { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[w - 4, s - 4], [e + 4, s - 4], [e + 4, n + 4], [w - 4, n + 4], [w - 4, s - 4]], anillo] } } },
      limite: { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: anillo } } },
      ruta: { type: "geojson", data: ruta || { type: "FeatureCollection", features: [] } },
    },
    layers: [
      { id: "fondo", type: "background", paint: { "background-color": c.fondo } },
      { id: "parques", type: "fill", source: "m", "source-layer": "landuse", minzoom: 10, paint: { "fill-color": c.parque } },
      tramo("b-menor", "menor", c.calleBorde, conBorde(ANCHO.menor)),
      tramo("b-media", "media", c.calleBorde, conBorde(ANCHO.media)),
      tramo("b-principal", "principal", c.principalBorde, conBorde(ANCHO.principal)),
      tramo("b-autopista", "autopista", c.autopistaBorde, conBorde(ANCHO.autopista)),
      tramo("c-menor", "menor", c.calle, ANCHO.menor),
      tramo("c-media", "media", c.calle, ANCHO.media),
      tramo("c-principal", "principal", c.principal, ANCHO.principal),
      tramo("c-autopista", "autopista", c.autopista, ANCHO.autopista),
      { id: "fuera", type: "fill", source: "fuera", paint: { "fill-color": c.fuera, "fill-opacity": 0.82 } },
      { id: "limite", type: "line", source: "limite", layout: { "line-join": "round" }, paint: { "line-color": c.limite, "line-width": 1.6, "line-dasharray": [2, 2.5], "line-opacity": 0.8 } },
      { id: "ruta-borde", type: "line", source: "ruta", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.rutaBorde, "line-width": 8.5, "line-opacity": 0.95 } },
      { id: "ruta", type: "line", source: "ruta", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.ruta, "line-width": 5 } },
      nombreCalle("n-principales", ["any", ES.principal, ES.autopista], 12, ["interpolate", ["linear"], ["zoom"], 12, 10.5, 16, 13.5]),
      nombreCalle("n-medias", ES.media, 13.3, ["interpolate", ["linear"], ["zoom"], 13, 10.5, 17, 12.5]),
      nombreCalle("n-menores", ES.menor, 14.4, ["interpolate", ["linear"], ["zoom"], 14, 10, 18, 12]),
      lugar("n-barrios", "neighbourhood", 12, 16.5, ["interpolate", ["linear"], ["zoom"], 12, 10.5, 15, 13], { "text-transform": "uppercase", "text-letter-spacing": 0.07 }),
      lugar("n-localidades", "locality", 8, 14, ["interpolate", ["linear"], ["zoom"], 8, ["step", ["get", "rank"], 10.5, 10, 12, 12, 14], 13, ["step", ["get", "rank"], 13, 10, 15, 12, 17]]),
    ],
  };
}
