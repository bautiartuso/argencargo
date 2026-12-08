// Ruta marítima China → Buenos Aires (08/12/2026): el camino habitual de los buques (Mar de China,
// Singapur, estrecho de la Sonda, Índico, Cabo de Buena Esperanza, Atlántico Sur, Brasil, Río de la
// Plata) para dibujar el recorrido del viaje en el portal del cliente.
//
// NO es el rastro real del buque: ese historial es pago en todos lados. Es la ruta, y el punto donde
// va el buque se ESTIMA con la fecha de zarpe y la de llegada. La posición real la da el mapa en vivo.
//
// Coordenadas [longitud, latitud]. Sin dependencias: lo usan el portal (cliente) y, si hace falta, el admin.

// Puertos de salida. `ruta` = del muelle hasta el tronco común, de norte a sur.
const MAR_ESTE = [[122.9, 29.5], [121.2, 26.5], [120.2, 25.0], [119.3, 23.6], [117.8, 22.3], [116.0, 21.0]];
export const PUERTOS = {
  tianjin: { n: "Tianjin", zh: "天津", ru: "Тяньцзинь", claves: ["tianjin", "xingang"], ruta: [[117.9, 38.9], [119.5, 38.6], [121.3, 38.25], [122.95, 37.6], [123.3, 36.0], [123.3, 33.0], [123.1, 31.0], ...MAR_ESTE] },
  qingdao: { n: "Qingdao", zh: "青岛", ru: "Циндао", claves: ["qingdao"], ruta: [[120.4, 36.0], [121.4, 35.4], [122.8, 33.5], [123.1, 31.0], ...MAR_ESTE] },
  shanghai: { n: "Shanghái", en: "Shanghai", zh: "上海", ru: "Шанхай", claves: ["shanghai", "yangshan", "waigaoqiao"], ruta: [[122.07, 30.62], [122.6, 30.25], ...MAR_ESTE] },
  ningbo: { n: "Ningbo", zh: "宁波", ru: "Нинбо", claves: ["ningbo", "zhoushan", "beilun", "meishan"], ruta: [[121.95, 29.93], [122.45, 29.7], ...MAR_ESTE] },
  xiamen: { n: "Xiamen", zh: "厦门", ru: "Сямынь", claves: ["xiamen"], ruta: [[118.1, 24.4], [118.45, 24.1], [118.4, 23.2], [117.8, 22.3], [116.0, 21.0]] },
  shenzhen: { n: "Shenzhen", zh: "深圳", ru: "Шэньчжэнь", claves: ["shenzhen", "yantian", "shekou", "chiwan", "dachan"], ruta: [[114.3, 22.55], [114.5, 22.2], [114.55, 21.2]] },
  hongkong: { n: "Hong Kong", zh: "香港", ru: "Гонконг", claves: ["hong kong", "hongkong"], ruta: [[114.15, 22.28], [114.25, 22.0], [114.45, 21.2]] },
  guangzhou: { n: "Guangzhou", zh: "广州", ru: "Гуанчжоу", claves: ["guangzhou", "nansha", "huangpu"], ruta: [[113.65, 22.65], [113.75, 22.2], [113.9, 21.6], [114.2, 20.8]] },
};
// Sin puerto conocido: sale "de China" desde la zona de Shanghái / Ningbo, que es de donde sale casi todo.
const PUERTO_GENERICO = "shanghai";

// Tronco común: Mar de China Meridional → Singapur → Sonda → Índico → Cabo → Atlántico Sur → Santos.
const A_SINGAPUR = [[114.5, 19.5], [112.5, 15.0], [110.8, 11.5], [108.5, 7.5], [106.0, 4.0], [104.9, 2.2], [104.45, 1.4]];
const A_SANTOS = [
  [105.3, 0.0], [106.3, -1.6], [107.15, -2.6], [107.2, -3.5], [106.5, -4.8], [105.85, -5.92], [105.2, -6.5], [104.0, -7.5],
  [97.0, -11.0], [88.0, -15.0], [78.0, -19.5], [68.0, -23.5], [58.0, -27.0], [48.0, -30.0], [40.0, -32.0], [33.0, -33.5],
  [27.0, -34.6], [22.0, -35.4], [20.0, -35.6], [18.0, -35.2],
  [15.0, -34.6], [5.0, -33.6], [-5.0, -32.3], [-15.0, -30.8], [-25.0, -29.0], [-35.0, -26.8], [-42.0, -25.3], [-45.9, -24.35], [-46.3, -24.05],
];
// Santos → Buenos Aires, por afuera de la costa de Brasil y Uruguay.
const A_BUENOS_AIRES = [[-46.7, -24.8], [-47.6, -26.2], [-48.0, -28.2], [-49.5, -30.5], [-51.5, -32.8], [-53.0, -34.4], [-54.6, -35.2], [-56.2, -35.05], [-57.3, -34.85], [-58.35, -34.6]];

export const BUENOS_AIRES = { n: "Buenos Aires", zh: "布宜诺斯艾利斯", ru: "Буэнос-Айрес" };
export const nombreLugar = (o, lang) => (o && (o[lang] || o.n)) || "";

// "Shanghai Shengdong (I), Yangshan,Shanghai,Shanghai,China" → "shanghai". Null si no se reconoce.
export const puertoDe = (texto) => {
  const s = String(texto || "").toLowerCase();
  if (!s) return null;
  return Object.keys(PUERTOS).find((k) => PUERTOS[k].claves.some((c) => s.includes(c))) || null;
};

const RAD = Math.PI / 180;
const millas = (a, b) => {
  const h = Math.sin(((b[1] - a[1]) * RAD) / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(((b[0] - a[0]) * RAD) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.sqrt(h));
};

// Ruta completa desde un puerto. Devuelve los puntos, la distancia acumulada de cada uno (millas
// náuticas) y dónde quedan Singapur y Santos, que parten el viaje en sus tres tramos.
export const rutaDesde = (puerto) => {
  const clave = PUERTOS[puerto] ? puerto : PUERTO_GENERICO;
  const pts = [...PUERTOS[clave].ruta, ...A_SINGAPUR];
  const iSingapur = pts.length - 1;
  pts.push(...A_SANTOS);
  const iSantos = pts.length - 1;
  pts.push(...A_BUENOS_AIRES);
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + millas(pts[i - 1], pts[i]));
  return { clave, conocido: clave === puerto, pts, dist, iSingapur, iSantos, total: dist[dist.length - 1] };
};

// Dónde va el buque, estimado. El tiempo no rinde parejo: los primeros días hace escalas en China y
// Singapur, cruza los océanos de corrido y al final vuelve a hacer escalas en Brasil y Uruguay. Con
// reparto parejo, faltando una semana el buque aparecería en el medio del Atlántico cuando en verdad
// ya está sobre la costa de Brasil.
//   dias: los que lleva navegando · total: zarpe → llegada · transbordoDias: espera en Brasil, si hay
// Devuelve la fracción de la distancia recorrida (0 a 1) y si está esperando el transbordo.
export const avanceEstimado = (ruta, dias, total, transbordoDias = 0) => {
  if (!(total > 0)) return { f: 0, enTransbordo: false };
  const t = Math.max(0, Math.min(total, dias));
  const fSing = ruta.dist[ruta.iSingapur] / ruta.total, fSan = ruta.dist[ruta.iSantos] / ruta.total;
  const tb = Math.max(0, Math.min(Number(transbordoDias) || 0, total * 0.5));
  const viaje = total - tb; // días navegando de verdad
  const inicio = Math.min(8, viaje * 0.2); // del puerto de salida a Singapur
  const fin = Math.min(tb > 0 ? 5 : 8, viaje * 0.2); // de Santos a Buenos Aires
  const tSantos = total - fin - tb; // llega a Brasil
  let f;
  if (t <= inicio) f = inicio > 0 ? (t / inicio) * fSing : 0;
  else if (t <= tSantos) f = fSing + ((t - inicio) / Math.max(0.01, tSantos - inicio)) * (fSan - fSing);
  else if (t <= tSantos + tb) return { f: fSan, enTransbordo: true };
  else f = fSan + ((t - tSantos - tb) / Math.max(0.01, fin)) * (1 - fSan);
  return { f: Math.max(0, Math.min(1, f)), enTransbordo: false };
};

// Punto [lon, lat] a una fracción de la distancia, y el índice del tramo donde cae.
export const puntoEn = (ruta, f) => {
  const d = Math.max(0, Math.min(1, f)) * ruta.total;
  let i = 1;
  while (i < ruta.dist.length - 1 && ruta.dist[i] < d) i++;
  const a = ruta.pts[i - 1], b = ruta.pts[i], tramo = ruta.dist[i] - ruta.dist[i - 1];
  const k = tramo > 0 ? (d - ruta.dist[i - 1]) / tramo : 0;
  return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], i };
};
