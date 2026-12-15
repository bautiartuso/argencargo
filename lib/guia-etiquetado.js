// Guía para el proveedor (15/12/2026, pedido de Bautista): una hoja A4 en chino, con el inglés debajo, que
// va en el zip junto a las etiquetas. Le dice al proveedor cómo imprimirlas y, sobre todo, qué etiqueta va
// en qué caja: la tabla cruza cada SKU con su producto, lo que trae cada caja y los números de bulto
// (C/NO) que le tocan. Los números salen de gruposDe, lo mismo que usan las etiquetas: coinciden siempre.
//
// El chino va SIN incrustar una fuente: el PDF nombra la fuente china estándar de Adobe (STSong-Light, con
// la tabla UniGB-UCS2-H) y cada visor pone la suya. Así no hay que sumar un archivo de fuente de varios MB
// ni dependencias, y el PDF pesa un par de KB. Lo escriben bien Chrome, Vista Previa de Mac, WPS y los
// visores de celular; un Acrobat sin el paquete de idiomas asiáticos lo pide al abrir. Por si algún visor no
// lo mostrara, cada renglón en chino lleva su versión en inglés, que va con Helvetica.
import { PDFDocument, StandardFonts, PDFString, PDFHexString, PDFNumber, PDFOperator, PDFOperatorNames as Ops, rgb } from "pdf-lib";
import { gruposDe, logoAc } from "./etiqueta-lcl";

const ANCHO = 595.28, ALTO = 841.89, M = 42;
const gris = (g) => rgb(g, g, g);
const NEGRO = 0, SUAVE = 0.4;

// Lo que es chino va con la fuente china; el resto, con Helvetica. Lo que no sabe escribir ninguna de las dos se saca.
const esChino = (ch) => { const c = ch.charCodeAt(0); return (c >= 0x2e80 && c < 0xd800) || (c >= 0xf900 && c <= 0xffef); };
const LATINO = /[\x20-\x7e¡-ÿ–—‘’“”•…]/;
const limpio = (t) => [...String(t ?? "").normalize("NFC").replace(/\s+/g, " ")].filter((ch) => ch.length === 1 && (esChino(ch) || LATINO.test(ch))).join("").trim();
const tramos = (t) => { const out = []; for (const ch of t) { const zh = esChino(ch); const u = out[out.length - 1]; if (u && u.zh === zh) u.s += ch; else out.push({ zh, s: ch }); } return out; };
const CIERRE = "，。、；：！？》）";   // signos que no pueden quedar empezando un renglón
const hex = (s) => PDFHexString.of([...s].map((ch) => ch.charCodeAt(0).toString(16).padStart(4, "0")).join(""));

// Fuente china sin incrustar. La negrita es la misma con «,Bold»: el visor la engrosa.
function fuenteChina(doc, negrita) {
  const ctx = doc.context, nombre = negrita ? "STSong-Light,Bold" : "STSong-Light";
  const desc = ctx.register(ctx.obj({ Type: "FontDescriptor", FontName: nombre, Flags: negrita ? 262148 : 4, FontBBox: [-25, -254, 1000, 880], ItalicAngle: 0, Ascent: 880, Descent: -120, CapHeight: 737, StemV: negrita ? 120 : 58 }));
  const hijo = ctx.register(ctx.obj({ Type: "Font", Subtype: "CIDFontType0", BaseFont: nombre, CIDSystemInfo: ctx.obj({ Registry: PDFString.of("Adobe"), Ordering: PDFString.of("GB1"), Supplement: 2 }), FontDescriptor: desc, DW: 1000 }));
  return ctx.register(ctx.obj({ Type: "Font", Subtype: "Type0", BaseFont: nombre, Encoding: "UniGB-UCS2-H", DescendantFonts: [hijo] }));
}

// productos: [{ sku, descripcion, zh, cajas: [...] }] · direccion: nombre del PDF de dirección que va en el zip.
export async function guiaPdf({ cliente = "", operacion = "", productos = [], direccion = "" } = {}) {
  const doc = await PDFDocument.create();
  doc.setTitle("贴标说明 Labeling instructions"); doc.setCreator("Argencargo");
  const f = { n: await doc.embedFont(StandardFonts.Helvetica), b: await doc.embedFont(StandardFonts.HelveticaBold), zn: fuenteChina(doc, false), zb: fuenteChina(doc, true) };
  const logo = await doc.embedPng(logoAc());
  const grupos = gruposDe(productos);
  const total = grupos.length ? grupos[grupos.length - 1].hasta : 0;
  const skus = new Set(grupos.map((g) => g.sku).filter(Boolean)).size;
  const cod = limpio(cliente).toUpperCase(), op = limpio(operacion);

  // ── Escritura mezclada (chino + latino) ──
  const ancho = (t, size, negrita) => tramos(t).reduce((s, tr) => s + (tr.zh ? tr.s.length * size : (negrita ? f.b : f.n).widthOfTextAtSize(tr.s, size)), 0);
  const escribir = (pg, t, x, y, size, { negrita = false, tono = NEGRO, alinear = "izq" } = {}) => {
    const txt = limpio(t); if (!txt) return 0;
    const w = ancho(txt, size, negrita);
    let cx = alinear === "der" ? x - w : alinear === "centro" ? x - w / 2 : x;
    for (const tr of tramos(txt)) {
      if (tr.zh) {
        pg.page.pushOperators(
          PDFOperator.of(Ops.PushGraphicsState), PDFOperator.of(Ops.NonStrokingColorGray, [PDFNumber.of(tono)]), PDFOperator.of(Ops.BeginText),
          PDFOperator.of(Ops.SetFontAndSize, [negrita ? pg.zb : pg.zn, PDFNumber.of(size)]),
          PDFOperator.of(Ops.SetTextMatrix, [1, 0, 0, 1, cx, y].map((n) => PDFNumber.of(n))),
          PDFOperator.of(Ops.ShowText, [hex(tr.s)]), PDFOperator.of(Ops.EndText), PDFOperator.of(Ops.PopGraphicsState));
        cx += tr.s.length * size;
      } else {
        const font = negrita ? f.b : f.n;
        pg.page.drawText(tr.s, { x: cx, y, size, font, color: gris(tono) });
        cx += font.widthOfTextAtSize(tr.s, size);
      }
    }
    return w;
  };
  // Corta en renglones: el chino se puede cortar en cualquier carácter; lo latino, entre palabras.
  const partir = (t, max, size, negrita) => {
    const us = []; let w = "";
    for (const ch of limpio(t)) { if (esChino(ch)) { if (w) { us.push(w); w = ""; } us.push(ch); } else { w += ch; if (ch === " ") { us.push(w); w = ""; } } }
    if (w) us.push(w);
    const out = []; let l = "";
    for (const u of us) { if (l.trim() && !CIERRE.includes(u) && ancho((l + u).trimEnd(), size, negrita) > max) { out.push(l.trimEnd()); l = u.trimStart(); } else l += u; }
    if (l.trim()) out.push(l.trimEnd());
    return out;
  };
  const raya = (pg, y, grosor = 0.6, tono = 0.78, x1 = M, x2 = ANCHO - M) => pg.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: grosor, color: gris(tono) });

  // ── Hojas ──
  const hojas = [];
  const hoja = () => {
    const page = doc.addPage([ANCHO, ALTO]);
    const pg = { page, zn: page.node.newFontDictionary("ZH", f.zn), zb: page.node.newFontDictionary("ZHB", f.zb) };
    hojas.push(pg);
    return pg;
  };

  // ── Tabla ──
  const COLS = [
    { k: "sku", w: 62, zh: "SKU", en: "" },
    { k: "nombre", w: 0, zh: "品名", en: "Product" },
    { k: "qty", w: 58, zh: "每箱数量", en: "QTY / CTN", centro: true },
    { k: "size", w: 92, zh: "外箱尺寸", en: "Size (cm)", centro: true },
    { k: "peso", w: 50, zh: "毛重", en: "G.W. (kg)", centro: true },
    { k: "n", w: 40, zh: "箱数", en: "CTNS", centro: true },
    { k: "rango", w: 64, zh: "箱号", en: "C/NO", centro: true },
  ];
  COLS[1].w = ANCHO - 2 * M - COLS.reduce((s, c) => s + c.w, 0);
  let acum = M; for (const c of COLS) { c.x = acum; acum += c.w; }
  const PAD = 6;
  const celda = (pg, c, t, y, size, o = {}) => (c.centro ? escribir(pg, t, c.x + c.w / 2, y, size, { ...o, alinear: "centro" }) : escribir(pg, t, c.x + PAD, y, size, o));
  const cabecera = (pg, y) => {
    pg.page.drawRectangle({ x: M, y: y - 30, width: ANCHO - 2 * M, height: 30, color: gris(0.93) });
    for (const c of COLS) { celda(pg, c, c.zh, y - (c.en ? 13 : 19), 9.5, { negrita: true }); if (c.en) celda(pg, c, c.en, y - 24, 7.5, { tono: SUAVE }); }
    return y - 30;
  };

  // ── Primera hoja: encabezado y pasos ──
  let pg = hoja();
  let y = ALTO - M;
  const lw = 46, lh = (lw * logo.height) / logo.width;
  pg.page.drawImage(logo, { x: M, y: y - lh, width: lw, height: lh });
  escribir(pg, cod, ANCHO - M, y - 22, 26, { negrita: true, alinear: "der" });
  if (op) escribir(pg, `Ref. ${op}`, ANCHO - M, y - 37, 10, { tono: SUAVE, alinear: "der" });
  y -= lh + 40;
  escribir(pg, "外箱贴标说明", M, y, 21, { negrita: true });
  y -= 15;
  escribir(pg, "Outer carton labeling instructions", M, y, 10.5, { tono: SUAVE });
  y -= 11;
  raya(pg, y, 1.4, 0);
  y -= 23;

  const pasos = [
    [`请用 100 × 150 mm 标签纸打印《Outside labels.pdf》，共 ${total} 张，每箱一张。`, `Print "Outside labels.pdf" on 100 × 150 mm label paper: ${total} label${total === 1 ? "" : "s"}, one per carton.`],
    ["标签上的 SKU 对应下表中的产品，请把每张标签贴在对应产品的外箱上。", "The SKU on each label matches a product in the table below: stick each label on a carton of that product."],
    [`C/NO 是箱号，例如 ${Math.min(3, total)} / ${total} 表示共 ${total} 箱中的第 ${Math.min(3, total)} 箱。每个箱号只贴一箱。`, `C/NO is the carton number: ${Math.min(3, total)} / ${total} means carton ${Math.min(3, total)} of ${total}. Each number goes on one carton only.`],
    ["请确认每箱的数量、尺寸和重量与标签一致；如有不同，请在发货前告诉我们。", "Check that the quantity, size and weight of each carton match its label. If anything differs, tell us before shipping."],
    ["标签请贴在外箱侧面显眼的位置，不要被打包带或缠绕膜遮住。", "Place the label on a visible side of the carton, not covered by straps or stretch film."],
    ...(direccion ? [[`收货地址见《${limpio(direccion)}》。`, `Deliver to the address in "${limpio(direccion)}".`]] : []),
  ];
  const anchoPaso = ANCHO - 2 * M - 18;
  pasos.forEach(([zh, en], i) => {
    escribir(pg, `${i + 1}.`, M, y, 11, { negrita: true });
    for (const l of partir(zh, anchoPaso, 11, false)) { escribir(pg, l, M + 18, y, 11); y -= 15; }
    y += 2;
    for (const l of partir(en, anchoPaso, 8.8, false)) { escribir(pg, l, M + 18, y, 8.8, { tono: SUAVE }); y -= 11.5; }
    y -= 8;
  });
  y -= 6;

  // ── Tabla: un renglón por producto y medida de caja ──
  y = cabecera(pg, y);
  const col = Object.fromEntries(COLS.map((c) => [c.k, c]));
  const anchoNombre = col.nombre.w - 2 * PAD;
  for (const g of grupos) {
    const zh = limpio(g.zh), nombre = limpio(g.descripcion);
    const lzh = zh ? partir(zh, anchoNombre, 10, false).slice(0, 2) : [];
    const lno = nombre && nombre !== zh ? partir(nombre, anchoNombre, zh ? 8 : 9.5, false).slice(0, 3) : [];
    const alto = Math.max(27, 9 + lzh.length * 13 + lno.length * (zh ? 10 : 12) + 6);
    if (y - alto < M + 46) { pg = hoja(); y = ALTO - M; escribir(pg, `${cod}${op ? ` · ${op}` : ""} · 外箱贴标说明`, M, y - 10, 9.5, { tono: SUAVE }); y = cabecera(pg, y - 20); }
    const base = y - 17;
    celda(pg, col.sku, g.sku, base, 10, { negrita: true });
    let ny = base;
    for (const l of lzh) { escribir(pg, l, col.nombre.x + PAD, ny, 10); ny -= 13; }
    for (const l of lno) { escribir(pg, l, col.nombre.x + PAD, zh ? ny + 1 : ny, zh ? 8 : 9.5, { tono: zh ? SUAVE : NEGRO }); ny -= zh ? 10 : 12; }
    celda(pg, col.qty, g.qty || "-", base, 10);
    celda(pg, col.size, g.size ? g.size.replace(/ cm$/, "") : "-", base, 10);
    celda(pg, col.peso, g.weight ? g.weight.replace(/ kg$/, "") : "-", base, 10);
    celda(pg, col.n, String(g.n), base, 10);
    celda(pg, col.rango, g.desde === g.hasta ? String(g.desde) : `${g.desde} – ${g.hasta}`, base, 10, { negrita: true });
    y -= alto;
    raya(pg, y);
  }
  // Total
  if (y - 28 < M + 30) { pg = hoja(); y = ALTO - M; }
  escribir(pg, "合计 Total", col.nombre.x + PAD, y - 18, 10, { negrita: true });
  if (skus) celda(pg, col.sku, `${skus} SKU`, y - 18, 10, { negrita: true });
  celda(pg, col.n, String(total), y - 18, 10, { negrita: true });
  if (total) celda(pg, col.rango, total === 1 ? "1" : `1 – ${total}`, y - 18, 10, { negrita: true });
  raya(pg, y - 28, 1.2, 0);

  // Pie de cada hoja
  hojas.forEach((h, i) => {
    escribir(h, `${cod}${op ? ` · ${op}` : ""}`, M, M - 14, 8, { tono: SUAVE });
    if (hojas.length > 1) escribir(h, `${i + 1} / ${hojas.length}`, ANCHO - M, M - 14, 8, { tono: SUAVE, alinear: "der" });
  });
  return doc.save();
}
