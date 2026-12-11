// Mapa propio del reparto: recorta de la base abierta de Protomaps (datos de OpenStreetMap) solo la
// zona donde se reparte y deja únicamente lo que el mapa dibuja: calles, nombres de barrios y
// localidades, y parques. Sin agua (el río no se dibuja), sin edificios ni comercios.
//
// Salida: mapa-v1.bin (teselas vectoriales, una detrás de otra; la app pide cada una por rango) y
// mapa-v1.json (índice z/x/y → [desde, largo], límites y contorno de la zona).
// Uso:  npm i --no-save pmtiles  &&  node scripts/mapa-reparto.mjs <AAAAMMDD de build.protomaps.com> <carpeta de salida>
import { PMTiles } from "pmtiles";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const req = createRequire(path.resolve(process.cwd(), "package.json"));
const { VectorTile } = req("@mapbox/vector-tile");
const Pbf = req("pbf");
const vtpbf = req("vt-pbf");

const BUILD = process.argv[2];
const SALIDA = process.argv[3] || ".";
const VERSION = "v1";
const ZMIN = 8, ZMAX = 14;

// Hasta dónde llegan los envíos: CABA y el conurbano, de Escobar y Pilar a La Plata. [lon, lat]
export const AREA = [
  [-59.10, -34.40], [-58.92, -34.27], [-58.70, -34.26], [-58.52, -34.35], [-58.47, -34.44], [-58.42, -34.52],
  [-58.33, -34.57], [-58.29, -34.63], [-58.19, -34.69], [-58.08, -34.74], [-57.93, -34.79], [-57.80, -34.85],
  [-57.80, -35.02], [-58.02, -35.06], [-58.30, -34.97], [-58.62, -35.00], [-58.80, -34.90], [-58.98, -34.76],
  [-59.12, -34.56],
];
const dentro = (lon, lat) => { let d = false; for (let i = 0, j = AREA.length - 1; i < AREA.length; j = i++) { const [xi, yi] = AREA[i], [xj, yj] = AREA[j]; if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) d = !d; } return d; };
const lonDe = (x, z) => (x / 2 ** z) * 360 - 180;
const latDe = (y, z) => { const n = Math.PI - (2 * Math.PI * y) / 2 ** z; return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); };
const xDe = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const yDe = (lat, z) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z); };
const tocaArea = (z, x, y) => {
  const w = lonDe(x, z), e = lonDe(x + 1, z), n = latDe(y, z), s = latDe(y + 1, z);
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) if (dentro(w + ((e - w) * i) / 4, s + ((n - s) * j) / 4)) return true;
  return AREA.some(([lo, la]) => lo >= w && lo <= e && la >= s && la <= n);
};
const W = Math.min(...AREA.map((p) => p[0])), E = Math.max(...AREA.map((p) => p[0])), S = Math.min(...AREA.map((p) => p[1])), N = Math.max(...AREA.map((p) => p[1]));

// Los nombres quedan en letras latinas: la app trae una sola tipografía con dos rangos (0-255 y 256-511).
const limpio = (t) => String(t || "").replace(/[\u2018\u2019\u00B4`]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/[^\u0020-\u017F]/g, "").trim();
// Qué se guarda de cada capa
const CALLES = new Set(["highway", "major_road", "minor_road"]);
const VERDE = new Set(["park", "nature_reserve", "forest", "wood", "golf_course", "cemetery"]);
const filtros = {
  roads: (p, z) => {
    if (p.kind === "other" && p.kind_detail === "living_street") return p.name ? { kind: "minor_road", kind_detail: "residential", name: limpio(p.name) } : { kind: "minor_road", kind_detail: "residential" };
    if (!CALLES.has(p.kind) || p.kind_detail === "service") return null;
    const o = { kind: p.kind, kind_detail: String(p.kind_detail || "").replace(/_link$/, "") };
    if (/_link$/.test(p.kind_detail || "")) o.link = 1;
    if (p.name && limpio(p.name)) o.name = limpio(p.name);
    if (p.ref && p.kind === "highway") o.ref = p.ref;
    return o;
  },
  places: (p) => {
    if (p.kind !== "locality" && p.kind !== "neighbourhood") return null;
    const name = limpio(p["name:es"] || p.name);
    if (!name) return null;
    return { kind: p.kind, kind_detail: p.kind_detail, name, rank: p.population_rank || 0, min_zoom: p.min_zoom || 0 };
  },
  landuse: (p, z) => (z >= 10 && VERDE.has(p.kind) ? { kind: "park" } : null),
};
function capaFiltrada(capa, filtro, z) {
  const fs_ = [];
  for (let i = 0; i < capa.length; i++) { const f = capa.feature(i); const props = filtro(f.properties, z); if (props) fs_.push({ type: f.type, properties: props, loadGeometry: () => f.loadGeometry() }); }
  return { name: capa.name, version: capa.version, extent: capa.extent, length: fs_.length, feature: (i) => fs_[i] };
}

const origen = new PMTiles(`https://build.protomaps.com/${BUILD}.pmtiles`);
const lista = [];
for (let z = ZMIN; z <= ZMAX; z++) for (let x = xDe(W, z); x <= xDe(E, z); x++) for (let y = yDe(N, z); y <= yDe(S, z); y++) if (tocaArea(z, x, y)) lista.push([z, x, y]);
console.log("teselas a bajar:", lista.length, Object.entries(lista.reduce((a, [z]) => ((a[z] = (a[z] || 0) + 1), a), {})).map(([z, n]) => `z${z}:${n}`).join(" "));

const partes = []; const indice = {}; let pos = 0, hechas = 0;
const resultados = new Array(lista.length);
async function una(i) {
  const [z, x, y] = lista[i];
  let r;
  for (let intento = 0; ; intento++) { try { r = await origen.getZxy(z, x, y); break; } catch (e) { if (intento >= 4) throw e; await new Promise((ok) => setTimeout(ok, 800 * (intento + 1))); } }
  if (r?.data) {
    const vt = new VectorTile(new Pbf(new Uint8Array(r.data)));
    const capas = {};
    for (const nombre of Object.keys(filtros)) { if (!vt.layers[nombre]) continue; const c = capaFiltrada(vt.layers[nombre], filtros[nombre], z); if (c.length) capas[nombre] = c; }
    if (Object.keys(capas).length) { const buf = Buffer.from(vtpbf.fromVectorTileJs({ layers: capas })); resultados[i] = buf; }
  }
  if (++hechas % 250 === 0) console.log(`  ${hechas}/${lista.length}`);
}
let sig = 0;
await Promise.all(Array.from({ length: 10 }, async () => { while (sig < lista.length) await una(sig++); }));
lista.forEach(([z, x, y], i) => { const b = resultados[i]; if (!b) return; indice[`${z}/${x}/${y}`] = [pos, b.length]; partes.push(b); pos += b.length; });

fs.mkdirSync(SALIDA, { recursive: true });
fs.writeFileSync(path.join(SALIDA, `mapa-${VERSION}.bin`), Buffer.concat(partes));
fs.writeFileSync(path.join(SALIDA, `mapa-${VERSION}.json`), JSON.stringify({ v: VERSION, datos: BUILD, minzoom: ZMIN, maxzoom: ZMAX, limites: [W, S, E, N], area: AREA, teselas: indice }));
console.log(`listo: ${Object.keys(indice).length} teselas · ${(pos / 1048576).toFixed(1)} MB · índice ${(fs.statSync(path.join(SALIDA, `mapa-${VERSION}.json`)).size / 1024).toFixed(0)} KB`);
