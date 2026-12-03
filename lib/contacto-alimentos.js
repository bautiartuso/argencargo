// Contacto con alimentos (02/12/2026): el INAL también interviene los envases, la vajilla y los
// utensilios que tocan comida o bebida, no solo los alimentos. Eso no se saca de la posición sola
// (una botella 3923.30 puede ser de perfume), así que se mira posición + descripción, sin IA.
// Vino por unas botellas blandas para correr (3923.30.90) que el sistema dejó pasar sin aviso.

// Posiciones que son vajilla / utensilios de mesa o cocina por definición.
const SIEMPRE = ["3924.10", "6911.10", "6912.00", "7013.2", "7013.3", "7013.4", "8215", "8211.91", "9617", "4419", "4823.6"];
// Capítulos donde un recipiente o utensilio puede ser para alimentos: ahí decide la descripción.
const CAPITULOS = new Set(["39", "40", "44", "48", "69", "70", "73", "74", "76", "82", "96"]);

const SI = new RegExp("\\b(" + [
  "bottles?", "botellas?", "botellitas?", "soft ?flasks?", "flasks?", "cantimploras?", "caramanolas?",
  "hydration (bladder|reservoir|bag|pack)s?", "water (bladder|reservoir|bag)s?", "bolsas? de hidratacion",
  "cups?", "mugs?", "tazas?", "tazones?", "vasos?", "vasitos?", "tumblers?", "termos?", "thermos", "jarras?", "jarros?", "pitchers?", "jugs?", "decanters?", "copas?",
  "lunch ?box(es)?", "bento", "tuppers?", "tupperware", "fiambreras?", "viandas?",
  "food (containers?|storage|box(es)?|jars?|bags?|wrap)", "food[- ]grade", "contenedor(es)? (de|para) (comida|alimentos)", "recipientes? (de|para) (comida|alimentos|cocina)",
  "dishes", "dish sets?", "dinner plates?", "platos?", "platitos?", "bowls?", "bols?", "cuencos?", "ensaladeras?",
  "straws?", "sorbetes?", "bombillas?", "cutlery", "cubiertos", "spoons?", "forks?", "cucharas?", "cucharitas?", "tenedor(es)?", "chopsticks",
  "shakers?", "mamaderas?", "biberon(es)?", "sippy", "kettles?", "pavas?", "teapots?", "teteras?", "cafeteras?", "french press", "coffee (maker|press|dripper|filter)s?",
  "ollas?", "sarten(es)?", "frying pans?", "cookware", "bakeware", "cacerolas?", "woks?",
  "moldes? (de|para) (horno|reposteria|tortas?|hielo|chocolate|cupcakes?|muffins?|budin(es)?|pan)", "(cake|baking|chocolate|ice|muffin) (cube )?(mold|mould|pan|tray)s?", "baking mats?", "cubeteras?",
  "cutting boards?", "tablas? (de|para) (picar|cortar)", "tableware", "vajilla", "dinnerware", "drinkware", "yerberos?", "azucareras?",
  "sets? (de )?mate", "mates? (de|con) (calabaza|acero|madera|vidrio|silicona|bombilla|ceramica|algarrobo)", "kit matero", "materos?",
].join("|") + ")\\b");

// No es para alimentos aunque nombre un recipiente: cosmética, accesorios del recipiente, mascotas, adornos.
const NO = new RegExp("\\b(" + [
  "perfumes?", "fragrance", "cosmetic[a-z]*", "maquillaje", "makeup", "spray(er)?s?", "atomi[zs](er|ador)[a-z]*", "pulverizador[a-z]*", "dropper", "goteros?",
  "soap", "jabon", "shampoo", "lotion", "locion", "cremas?", "(face|hand|body) cream", "cream jars?", "essential oils?", "aceites? esencial(es)?", "nail", "toiletr[a-z]*", "pump bottles?",
  "holders?", "soportes?", "portabotellas?", "portavasos?", "portacaramanolas?", "cages?", "openers?", "destapador(es)?", "abridor(es)?", "brush(es)?", "cepillos?", "sleeves?",
  "(bottle|cup|flask|mug) (covers?|carriers?|bags?|pouch(es)?|caps? openers?)", "fundas? (de|para) (botellas?|termos?|vasos?|mates?)",
  "suction", "ventosas?", "menstrual", "singing", "tibetan[oa]?s?", "dog", "cat", "perros?", "gatos?", "mascotas?", "bebederos?", "comederos?", "feeders?",
  "keychains?", "llaveros?", "candles?", "velas?", "vases?", "floreros?", "macetas?", "planters?", "stickers?", "labels?", "etiquetas?",
  "hot water", "agua caliente", "ink", "tinta", "glue", "pegamento", "ducha", "trophy", "trofeos?", "resin", "resina", "ornaments?", "adornos?", "rhinestones?", "strass", "beads?", "chains?", "cadenas?",
].join("|") + ")\\b");

const limpio = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// → { types:["INAL"], reason } si la mercadería toca alimentos o bebidas; null si no.
export function contactoAlimentos(ncm, descripcion) {
  const code = String(ncm || "").replace(/\s/g, "");
  if (!code) return null;
  if (SIEMPRE.some((p) => code.startsWith(p))) return { types: ["INAL"], reason: "Vajilla o utensilios de mesa y cocina: tocan alimentos, llevan autorización de INAL" };
  if (!CAPITULOS.has(code.slice(0, 2))) return null;
  const d = limpio(descripcion);
  if (!d || !SI.test(d) || NO.test(d)) return null;
  return { types: ["INAL"], reason: "Recipiente o utensilio en contacto con alimentos o bebidas: lleva autorización de INAL" };
}
