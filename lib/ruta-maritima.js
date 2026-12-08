// Ruta marítima China → Buenos Aires (08/12/2026): el camino de los buques (costa de China, Singapur,
// estrecho de la Sonda, Índico, Cabo de Buena Esperanza, Atlántico Sur, Brasil, Río de la Plata) para
// dibujar el viaje en el portal del cliente.
//
// Dos formas de armar el viaje (armarViaje):
//   · Con escalas reales: la naviera publica por dónde pasó el buque y cuándo (llegada y salida de
//     cada puerto) y lo que le falta. La línea pasa por esos puertos y el buque se ubica entre la
//     última escala real y la próxima, según la hora.
//   · Sin escalas: la ruta habitual y el punto ESTIMADO con la fecha de zarpe y la de llegada.
// La posición exacta al minuto (AIS) es paga en todos lados; la da el mapa en vivo de VesselFinder.
//
// Coordenadas [longitud, latitud]. Sin dependencias: lo usan el portal, la API y el cron.

// Tronco: por dónde van los buques, de norte a sur y después al oeste. Los puertos se cuelgan de él.
export const TRONCO = [
  [118.2, 38.75], [119.6, 38.55], [121.3, 38.25], [122.95, 37.6], // Bohai y punta de Shandong
  [123.2, 36.0], [123.3, 33.0], [123.1, 31.0], // Mar Amarillo, frente a Shanghái
  [122.9, 29.5], [121.2, 26.5], [120.2, 25.0], [119.3, 23.6], // frente a Ningbo, estrecho de Taiwán
  [117.8, 22.3], [116.0, 21.4], [114.6, 21.6], // frente a Hong Kong y Shenzhen
  [113.9, 19.3], [112.5, 15.0], [110.8, 11.5], [108.5, 7.5], [106.0, 4.0], [104.95, 2.3], [104.7, 1.45], // Mar de China Meridional → Singapur
  [105.3, 0.5], [106.0, -0.6], [106.9, -1.5], [107.3, -2.85], [107.2, -3.6], [106.6, -4.7], [106.25, -5.45], // estrecho de Gaspar, Mar de Java
  [105.92, -5.88], [105.6, -6.25], [104.95, -6.35], [104.2, -7.2], // estrecho de la Sonda
  [97.0, -11.0], [88.0, -15.0], [78.0, -19.5], [68.0, -23.5], [58.0, -27.0], [48.0, -30.0], [40.0, -32.0], // Índico
  [33.0, -33.5], [27.0, -34.6], [22.0, -35.4], [20.0, -35.6], [18.0, -35.2], [15.0, -34.6], // Cabo de Buena Esperanza
  [5.0, -33.6], [-5.0, -32.3], [-15.0, -30.8], [-25.0, -29.0], [-33.0, -27.0], [-39.5, -24.9], [-42.3, -23.9], // Atlántico Sur
  [-43.15, -23.35], [-44.5, -23.75], [-45.6, -24.25], [-46.25, -24.25], // frente a Río de Janeiro y Santos
  [-47.2, -25.05], [-48.1, -25.75], [-48.35, -26.15], [-48.45, -26.9], [-48.25, -27.2], [-48.2, -27.7], // Paraná y Santa Catarina
  [-48.4, -28.6], [-49.5, -30.4], [-51.5, -32.6], [-53.0, -34.4], [-54.6, -35.2], // Rio Grande do Sul y Uruguay
  [-56.2, -35.05], [-57.3, -34.9], // Río de la Plata
];
const SINGAPUR = [104.7, 1.45], SANTOS = [-46.25, -24.25];

// Puertos. c = el muelle · u = dónde se une al tronco (en) y por dónde sale del puerto (acc) ·
// un / us = lo mismo, distinto según venga del norte o siga al sur · utc = hora local.
// El orden importa para reconocer textos: Shekou antes que Yantian ("Shenzhen" a secas es Yantian).
const DEF = {
  tianjin: { n: "Tianjin", zh: "天津", ru: "Тяньцзинь", claves: ["tianjin", "xingang"], c: [117.78, 38.97], utc: 8, u: { en: [118.2, 38.75] } },
  dalian: { n: "Dalian", zh: "大连", ru: "Далянь", claves: ["dalian"], c: [121.68, 38.92], utc: 8, u: { en: [121.3, 38.25], acc: [[121.9, 38.8]] } },
  qingdao: { n: "Qingdao", zh: "青岛", ru: "Циндао", claves: ["qingdao"], c: [120.32, 36.05], utc: 8, un: { en: [123.2, 36.0], acc: [[120.75, 35.85], [122.0, 35.9]] }, us: { en: [123.3, 33.0], acc: [[120.75, 35.85], [122.3, 34.2]] } },
  lianyungang: { n: "Lianyungang", zh: "连云港", ru: "Ляньюньган", claves: ["lianyungang"], c: [119.45, 34.75], utc: 8, u: { en: [123.3, 33.0], acc: [[121.0, 34.3]] } },
  shanghai: { n: "Shanghái", en: "Shanghai", zh: "上海", ru: "Шанхай", claves: ["shanghai", "yangshan", "waigaoqiao"], c: [122.07, 30.62], utc: 8, un: { en: [123.1, 31.0], acc: [[122.6, 30.75]] }, us: { en: [122.9, 29.5], acc: [[122.6, 30.25]] } },
  ningbo: { n: "Ningbo", zh: "宁波", ru: "Нинбо", claves: ["ningbo", "zhoushan", "beilun", "meishan"], c: [121.95, 29.93], utc: 8, u: { en: [122.9, 29.5], acc: [[122.45, 29.7]] } },
  fuzhou: { n: "Fuzhou", zh: "福州", ru: "Фучжоу", claves: ["fuzhou", "fuqing"], c: [119.45, 26.0], utc: 8, u: { en: [120.2, 25.0], acc: [[119.95, 25.8]] } },
  xiamen: { n: "Xiamen", zh: "厦门", ru: "Сямынь", claves: ["xiamen"], c: [118.07, 24.45], utc: 8, u: { en: [119.3, 23.6], acc: [[118.2, 24.3], [118.7, 23.95]] } },
  shantou: { n: "Shantou", zh: "汕头", ru: "Шаньтоу", claves: ["shantou"], c: [116.75, 23.35], utc: 8, u: { en: [117.8, 22.3], acc: [[117.0, 23.1]] } },
  kaohsiung: { n: "Kaohsiung", zh: "高雄", ru: "Гаосюн", claves: ["kaohsiung"], c: [120.27, 22.6], utc: 8, u: { en: [117.8, 22.3], acc: [[119.8, 22.4]] } },
  shekou: { n: "Shekou", zh: "蛇口", ru: "Шэкоу", claves: ["shekou", "chiwan", "dachan", "mawan"], c: [113.9, 22.46], utc: 8, u: { en: [114.6, 21.6], acc: [[113.78, 22.3], [113.78, 22.05]] } },
  guangzhou: { n: "Guangzhou", zh: "广州", ru: "Гуанчжоу", claves: ["guangzhou", "nansha", "huangpu"], c: [113.67, 22.65], utc: 8, u: { en: [114.6, 21.6], acc: [[113.72, 22.4], [113.78, 22.05]] } },
  hongkong: { n: "Hong Kong", zh: "香港", ru: "Гонконг", claves: ["hong kong", "hongkong"], c: [114.16, 22.29], utc: 8, u: { en: [114.6, 21.6], acc: [[114.28, 22.2]] } },
  yantian: { n: "Yantian", zh: "盐田", ru: "Яньтянь", claves: ["yantian", "shenzhen"], c: [114.28, 22.57], utc: 8, u: { en: [114.6, 21.6], acc: [[114.5, 22.35]] } },
  tanjungpelepas: { n: "Tanjung Pelepas", zh: "丹戎帕拉帕斯", ru: "Танджунг-Пелепас", claves: ["tanjung pelepas", "pelepas"], c: [103.55, 1.36], utc: 8, u: { en: [104.7, 1.45], acc: [[103.6, 1.22], [103.9, 1.17], [104.2, 1.27]] } },
  singapore: { n: "Singapur", en: "Singapore", zh: "新加坡", ru: "Сингапур", claves: ["singapore", "singapur"], c: [103.78, 1.26], utc: 8, u: { en: [104.7, 1.45], acc: [[103.9, 1.17], [104.2, 1.27]] } },
  durban: { n: "Durban", zh: "德班", ru: "Дурбан", claves: ["durban"], c: [31.05, -29.88], utc: 2, u: { en: [33.0, -33.5] } },
  coega: { n: "Coega", zh: "库哈", ru: "Коэга", claves: ["coega", "ngqura", "port elizabeth"], c: [25.7, -33.8], utc: 2, u: { en: [27.0, -34.6] } },
  capetown: { n: "Ciudad del Cabo", en: "Cape Town", zh: "开普敦", ru: "Кейптаун", claves: ["cape town", "capetown"], c: [18.43, -33.9], utc: 2, u: { en: [18.0, -35.2], acc: [[18.2, -33.9], [18.1, -34.5]] } },
  rio: { n: "Río de Janeiro", en: "Rio de Janeiro", zh: "里约热内卢", ru: "Рио-де-Жанейро", claves: ["rio de janeiro"], c: [-43.17, -22.92], utc: -3, u: { en: [-43.15, -23.35], acc: [[-43.14, -23.05]] } },
  itaguai: { n: "Itaguaí", en: "Itaguai", zh: "伊塔瓜伊", ru: "Итагуаи", claves: ["itaguai", "sepetiba"], c: [-43.84, -22.93], utc: -3, u: { en: [-44.5, -23.75], acc: [[-44.03, -23.02], [-44.05, -23.3]] } },
  santos: { n: "Santos", zh: "桑托斯", ru: "Сантус", claves: ["santos"], c: [-46.31, -23.96], utc: -3, u: { en: [-46.25, -24.25] } },
  paranagua: { n: "Paranaguá", en: "Paranagua", zh: "巴拉那瓜", ru: "Паранагуа", claves: ["paranagua"], c: [-48.51, -25.5], utc: -3, u: { en: [-48.1, -25.75], acc: [[-48.35, -25.57], [-48.25, -25.62]] } },
  itapoa: { n: "Itapoá", en: "Itapoa", zh: "伊塔波阿", ru: "Итапоа", claves: ["itapoa"], c: [-48.6, -26.12], utc: -3, u: { en: [-48.35, -26.15], acc: [[-48.52, -26.16]] } },
  navegantes: { n: "Navegantes", zh: "纳韦甘蒂斯", ru: "Навегантис", claves: ["navegantes"], c: [-48.65, -26.9], utc: -3, u: { en: [-48.45, -26.9] } },
  itajai: { n: "Itajaí", en: "Itajai", zh: "伊塔雅伊", ru: "Итажаи", claves: ["itajai"], c: [-48.66, -26.91], utc: -3, u: { en: [-48.45, -26.9] } },
  riogrande: { n: "Rio Grande", zh: "里奥格兰德", ru: "Риу-Гранди", claves: ["rio grande"], c: [-52.09, -32.08], utc: -3, u: { en: [-51.5, -32.6], acc: [[-52.07, -32.2]] } },
  montevideo: { n: "Montevideo", zh: "蒙得维的亚", ru: "Монтевидео", claves: ["montevideo"], c: [-56.21, -34.9], utc: -3, u: { en: [-56.2, -35.05] } },
  buenosaires: { n: "Buenos Aires", zh: "布宜诺斯艾利斯", ru: "Буэнос-Айрес", claves: ["buenos aires"], c: [-58.36, -34.59], utc: -3, u: { en: [-57.3, -34.9], acc: [[-57.85, -34.7]] } },
};
const enTronco = (p) => {
  const i = TRONCO.findIndex((q) => q[0] === p[0] && q[1] === p[1]);
  if (i < 0) throw new Error(`ruta-maritima: ${p} no está en el tronco`);
  return i;
};
const lado = (x) => ({ i: enTronco(x.en), acc: x.acc || [] });
export const PUERTOS = Object.fromEntries(Object.entries(DEF).map(([k, p]) => [k, { ...p, N: lado(p.un || p.u), S: lado(p.us || p.u) }]));
export const DESTINO = "buenosaires";
// Sin puerto conocido: sale "de China" desde la zona de Shanghái / Ningbo, que es de donde sale casi todo.
const PUERTO_GENERICO = "shanghai";
const I_SINGAPUR = enTronco(SINGAPUR), I_SANTOS = enTronco(SANTOS);

export const BUENOS_AIRES = PUERTOS.buenosaires;
export const nombreLugar = (o, lang) => (o && (o[lang] || o.n)) || "";
export const nombrePuerto = (clave, lang) => nombreLugar(PUERTOS[clave], lang);

// "Shanghai Shengdong (I), Yangshan,Shanghai,Shanghai,China" → "shanghai". Null si no se reconoce.
export const puertoDe = (texto) => {
  const s = String(texto || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (!s) return null;
  return Object.keys(PUERTOS).find((k) => PUERTOS[k].claves.some((c) => s.includes(c))) || null;
};

const RAD = Math.PI / 180;
const millas = (a, b) => {
  const h = Math.sin(((b[1] - a[1]) * RAD) / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(((b[0] - a[0]) * RAD) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.sqrt(h));
};

// Camino por mar de un puerto a otro: sale del muelle, toma el tronco y entra al otro puerto.
const tramo = (a, b) => {
  const A = PUERTOS[a], B = PUERTOS[b];
  if (a === b) return [A.c, B.c];
  if (A.S.i <= B.N.i) { // b queda más adelante en la ruta
    const medio = A.S.i === B.N.i ? [] : TRONCO.slice(A.S.i, B.N.i + 1);
    return [A.c, ...A.S.acc, ...medio, ...[...B.N.acc].reverse(), B.c];
  }
  if (A.N.i >= B.S.i) { // vuelve hacia atrás
    const medio = A.N.i === B.S.i ? [] : TRONCO.slice(B.S.i, A.N.i + 1).reverse();
    return [A.c, ...A.N.acc, ...medio, ...[...B.S.acc].reverse(), B.c];
  }
  return [A.c, ...A.S.acc, ...[...B.N.acc].reverse(), B.c];
};

// Dónde va el buque cuando NO hay escalas, estimado. El tiempo no rinde parejo: los primeros días
// hace escalas en China y Singapur, cruza los océanos de corrido y al final vuelve a hacer escalas en
// Brasil y Uruguay. Con reparto parejo, faltando una semana el buque aparecería en el medio del
// Atlántico cuando en verdad ya está sobre la costa de Brasil.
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

const DIA = 86400000;
// "2026-11-04" → mediodía de ese día en el puerto, en milisegundos UTC.
const mediodia = (fecha, clave) => Date.UTC(+fecha.slice(0, 4), +fecha.slice(5, 7) - 1, +fecha.slice(8, 10), 12) - (PUERTOS[clave]?.utc || 0) * 3600e3;
// Para mostrar una fecha con el día que era EN el puerto: formatear lo que devuelve con timeZone "UTC".
export const horaPuerto = (ms, clave) => new Date(ms + (PUERTOS[clave]?.utc || 0) * 3600e3);
// "2026-11-02 17:59" (hora del puerto) → ISO en UTC. Null si no es una fecha.
const aUtc = (local, clave) => {
  const m = String(local || "").match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - (PUERTOS[clave]?.utc || 0) * 3600e3).toISOString();
};

// Del itinerario completo del buque (todas sus escalas, como las publica la naviera) saca el tramo
// de ESTE contenedor: desde el puerto donde se cargó hasta Buenos Aires.
//   crudas: [{ puerto, llega, sale, lr, sr }] con horas locales; lr / sr = ya ocurrió (no es estimada)
// Devuelve [{ p, l, s, lr, sr }] con horas en UTC, o null si el itinerario no sirve para este viaje.
export const escalasDelViaje = (crudas, { puerto, zarpo }) => {
  if (!Array.isArray(crudas) || !zarpo) return null;
  const lista = crudas.map((e) => { const p = puertoDe(e?.puerto); return p ? { p, l: aUtc(e.llega, p), s: aUtc(e.sale, p), lr: !!e.lr, sr: !!e.sr } : null; }).filter((e) => e && (e.l || e.s));
  const origen = PUERTOS[puerto] ? puerto : null;
  const z = mediodia(zarpo, origen || PUERTO_GENERICO);
  const t = (e) => new Date(e.l || e.s).getTime();
  const iFin = lista.findIndex((e) => e.p === DESTINO && e.l && t(e) > z);
  if (iFin < 0) return null; // ese buque no llega a Buenos Aires: hay transbordo o falta el dato
  let iIni = -1;
  if (origen) { for (let i = iFin - 1; i >= 0; i--) if (lista[i].p === origen) { iIni = i; break; } }
  else { // sin puerto de salida: la escala donde estaba cuando zarpó
    let mejor = 4 * DIA;
    for (let i = 0; i < iFin; i++) { const d = Math.abs(new Date(lista[i].s || lista[i].l).getTime() - z); if (d < mejor) { mejor = d; iIni = i; } }
  }
  let viaje;
  if (iIni >= 0) viaje = lista.slice(iIni, iFin + 1);
  else { // el puerto de carga quedó afuera de lo que publica la naviera: sale de ahí el día del zarpe
    const o = origen || PUERTO_GENERICO;
    viaje = [{ p: o, l: null, s: new Date(z).toISOString(), lr: false, sr: true }, ...lista.slice(0, iFin + 1).filter((e) => t(e) > z && e.p !== o)];
  }
  if (viaje.length < 2 || viaje[0].p === DESTINO) return null;
  const dias = (t(viaje[viaje.length - 1]) - new Date(viaje[0].s || viaje[0].l).getTime()) / DIA;
  return dias > 10 && dias < 120 ? viaje : null;
};

// Arma el viaje para dibujar: el camino, por dónde va el buque y las paradas.
//   viaje: { puerto, zarpo, eta, transbordo: {dias, lugar} | null, escalas: [{p,l,s,lr,sr}] | null }
// Devuelve { real, conocido, origen, pts, hecho, falta, nave, paradas, estado, salio, llega, escala }.
//   estado: { tipo: "puerto", en } | { tipo: "mar", de, a } | { tipo: "estimado" | "transbordo" }
export const armarViaje = (viaje, ahora = Date.now()) => {
  const origen = PUERTOS[viaje.puerto] ? viaje.puerto : PUERTO_GENERICO;
  const esc = Array.isArray(viaje.escalas) ? viaje.escalas.filter((e) => e && PUERTOS[e.p]) : [];
  const real = esc.length >= 2 && esc[esc.length - 1].p === DESTINO;
  const ms = (iso) => (iso ? new Date(iso).getTime() : null);
  const paradas = real
    ? esc.map((e) => ({ clave: e.p, llega: ms(e.l), sale: ms(e.s), lr: !!e.lr, sr: !!e.sr }))
    : [{ clave: origen, llega: null, sale: mediodia(viaje.zarpo, origen), lr: true, sr: true }, { clave: DESTINO, llega: mediodia(viaje.eta, DESTINO), sale: null, lr: false, sr: false }];

  // Camino completo y en qué punto queda cada parada.
  const pts = [PUERTOS[paradas[0].clave].c], iPar = [0];
  for (let k = 1; k < paradas.length; k++) { pts.push(...tramo(paradas[k - 1].clave, paradas[k].clave).slice(1)); iPar.push(pts.length - 1); }
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + millas(pts[i - 1], pts[i]));
  const total = dist[dist.length - 1];

  // Distancia recorrida.
  let d = 0, estado;
  const n = paradas.length;
  if (real) {
    const sale = (k) => paradas[k].sale ?? (paradas[k].llega != null ? paradas[k].llega + DIA / 2 : null);
    let k = 0;
    for (; k < n - 1; k++) {
      const s = sale(k), l = paradas[k + 1].llega ?? s;
      if (ahora < s) { d = dist[iPar[k]]; estado = { tipo: "puerto", en: paradas[k].clave }; break; }
      if (ahora < l) { d = dist[iPar[k]] + ((ahora - s) / Math.max(1, l - s)) * (dist[iPar[k + 1]] - dist[iPar[k]]); estado = { tipo: "mar", de: paradas[k].clave, a: paradas[k + 1].clave }; break; }
    }
    if (k === n - 1) { d = total; estado = { tipo: "puerto", en: DESTINO }; }
  } else {
    const iSingapur = pts.indexOf(TRONCO[I_SINGAPUR]), iSantos = pts.indexOf(TRONCO[I_SANTOS]);
    const a = paradas[0].sale, b = paradas[1].llega;
    const dias = Math.round((b - a) / DIA), van = Math.round((ahora - a) / DIA);
    const av = avanceEstimado({ dist, total, iSingapur: Math.max(0, iSingapur), iSantos: Math.max(0, iSantos) }, van, dias, viaje.transbordo?.dias || 0);
    d = av.f * total;
    estado = { tipo: av.enTransbordo ? "transbordo" : "estimado" };
  }
  d = Math.max(0, Math.min(total, d));
  let i = 1;
  while (i < dist.length - 1 && dist[i] < d) i++;
  const p0 = pts[i - 1], p1 = pts[i], largo = dist[i] - dist[i - 1], kf = largo > 0 ? (d - dist[i - 1]) / largo : 0;
  const nave = [p0[0] + (p1[0] - p0[0]) * kf, p0[1] + (p1[1] - p0[1]) * kf];

  return {
    real, origen, conocido: real || origen === viaje.puerto, pts, nave, estado,
    hecho: [...pts.slice(0, i), nave], falta: [nave, ...pts.slice(i)],
    paradas: paradas.map((p, k) => ({ ...p, c: PUERTOS[p.clave].c, pasada: dist[iPar[k]] <= d + 0.01 })),
    salio: paradas[0].sale ?? paradas[0].llega, llega: paradas[n - 1].llega,
    // Transbordo anotado a mano (solo sin escalas reales): se marca en Brasil.
    escala: !real && viaje.transbordo ? { c: PUERTOS.santos.c, pasada: d >= dist[Math.max(0, pts.indexOf(TRONCO[I_SANTOS]))] } : null,
  };
};
