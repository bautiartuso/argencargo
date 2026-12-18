// Factura del importador (marítimo LCL/FCL, 18/12/2026): la factura que emite el importador a nombre
// del cliente se guarda con el logo de Argencargo en lugar del logo comercial del emisor. Solo cambia
// la imagen del encabezado: razón social, CUIT, CAE, QR, importes y todo el texto quedan como vienen.
// El logo anterior se saca del archivo (el dibujo y la imagen), no se tapa.
// Corre en el navegador (pdf-lib se carga recién cuando hace falta) y en Node.

// Recorre un content stream de PDF: devuelve cada imagen/forma dibujada (operador Do) con su matriz, y
// los textos en el orden en que se dibujan. Saltea strings, comentarios e imágenes en línea.
export function leerContenido(src) {
  const dos = [], textos = [];
  const pila = []; let ctm = [1, 0, 0, 1, 0, 0];
  let ops = []; // operandos pendientes: { v, i } (i = dónde empieza)
  const n = src.length; let i = 0;
  const blanco = (c) => c === " " || c === "\n" || c === "\r" || c === "\t" || c === "\f" || c === "\0";
  const delim = (c) => "()<>[]{}/%".includes(c);
  const mult = (m, c) => [m[0] * c[0] + m[1] * c[2], m[0] * c[1] + m[1] * c[3], m[2] * c[0] + m[3] * c[2], m[2] * c[1] + m[3] * c[3], m[4] * c[0] + m[5] * c[2] + c[4], m[4] * c[1] + m[5] * c[3] + c[5]];
  while (i < n) {
    const c = src[i];
    if (blanco(c)) { i++; continue; }
    if (c === "%") { while (i < n && src[i] !== "\n" && src[i] !== "\r") i++; continue; }
    if (c === "(") { // string literal, con paréntesis anidados y escapes
      const ini = i; let prof = 1, s = ""; i++;
      while (i < n && prof > 0) {
        const d = src[i];
        if (d === "\\") {
          const e = src[i + 1];
          if (e >= "0" && e <= "7") { let o = ""; let k = i + 1; while (k < n && o.length < 3 && src[k] >= "0" && src[k] <= "7") o += src[k++]; s += String.fromCharCode(parseInt(o, 8) & 255); i = k; continue; }
          s += e === "n" ? "\n" : e === "r" ? "\r" : e === "t" ? "\t" : e === "\n" || e === "\r" ? "" : (e || ""); i += 2; continue;
        }
        if (d === "(") prof++; else if (d === ")") { prof--; if (prof === 0) { i++; break; } }
        s += d; i++;
      }
      ops.push({ v: s, i: ini, str: true }); continue;
    }
    if (c === "<" && src[i + 1] !== "<") { const ini = i; while (i < n && src[i] !== ">") i++; i++; ops.push({ v: "", i: ini }); continue; }
    if (c === "<" || c === ">") { i += 2; continue; }
    if (c === "[" || c === "]" || c === "{" || c === "}") { if (c === "[") ops.push({ v: "[", i }); i++; continue; }
    const ini = i; i++;
    while (i < n && !blanco(src[i]) && !delim(src[i])) i++;
    const tok = src.slice(ini, i);
    if (tok[0] === "/" || /^[+-]?(\d+\.?\d*|\.\d+)$/.test(tok)) { ops.push({ v: tok, i: ini }); continue; }
    // operador
    if (tok === "q") pila.push(ctm);
    else if (tok === "Q") ctm = pila.pop() || [1, 0, 0, 1, 0, 0];
    else if (tok === "cm") { const m = ops.slice(-6).map((o) => Number(o.v)); if (m.length === 6 && m.every(Number.isFinite)) ctm = mult(m, ctm); }
    else if (tok === "Do") { const o = ops[ops.length - 1]; if (o && String(o.v)[0] === "/") dos.push({ nombre: o.v.slice(1), ctm, ini: o.i, fin: i }); }
    else if (tok === "Tj" || tok === "'" || tok === '"' || tok === "TJ") { const t = ops.filter((o) => o.str).map((o) => o.v).join(""); if (t) textos.push(t); }
    else if (tok === "ID") { const f = src.indexOf("EI", i); i = f < 0 ? n : f + 2; }
    ops = [];
  }
  return { dos, textos };
}

// Caja (x, y, ancho, alto) de una imagen dibujada con esa matriz (cuadrado unitario transformado).
const caja = (m) => {
  const xs = [m[4], m[4] + m[0], m[4] + m[2], m[4] + m[0] + m[2]], ys = [m[5], m[5] + m[1], m[5] + m[3], m[5] + m[1] + m[3]];
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};

// Datos de la factura sacados del texto (sirve para el formato del importador; si no se reconoce
// algo, queda vacío y no pasa nada).
export function datosFactura(textos) {
  const t = textos.map((s) => s.trim()).filter(Boolean);
  const todo = t.join(" | ");
  const num = /FACTURA\s+([A-CM])\s+(\d{4,5})\s*-\s*(\d{8})/i.exec(todo) || [];
  const despues = (re, patron) => { const i = t.findIndex((s) => re.test(s)); if (i < 0) return null; for (let k = i; k < Math.min(t.length, i + 4); k++) { const m = patron.exec(k === i ? t[k].replace(re, "") : t[k]); if (m) return m[0]; } return null; };
  const fecha = despues(/Fecha de emisi/i, /\d{2}\/\d{2}\/\d{4}/);
  const total = despues(/Importe total/i, /\d[\d.]*,\d{2}/);
  const iRec = t.findIndex((s) => /Apellido y nombre|Raz[oó]n social/i.test(s));
  let cuit = null;
  for (let k = iRec - 1; k >= 0 && k >= iRec - 4 && !cuit; k--) { const m = /\b\d{2}-?\d{8}-?\d\b/.exec(t[k]); if (m) cuit = m[0].replace(/\D/g, ""); }
  const receptor = iRec >= 0 ? (t[iRec].replace(/.*(social|nombre)\s*:?/i, "").trim() || (t[iRec + 1] || "").trim()) : null;
  return {
    letra: num[1] ? num[1].toUpperCase() : null,
    numero: num[2] ? `${num[2]}-${num[3]}` : null,
    fecha: fecha ? fecha.split("/").reverse().join("-") : null,
    total_ars: total ? Number(total.replace(/\./g, "").replace(",", ".")) : null,
    cuit_receptor: cuit, receptor: receptor || null,
  };
}

// Alto del logo nuevo, como parte del alto que ocupaba el anterior.
const ALTO_LOGO = 0.6;

// bytes del PDF + bytes del logo (PNG) → { bytes, cambiado, datos }. cambiado=false si no se encontró
// un logo en el encabezado (el archivo vuelve sin tocar).
export async function cambiarLogoFactura(pdfBytes, logoBytes) {
  const { PDFDocument, PDFName, PDFArray, PDFRef, decodePDFRawStream } = await import("pdf-lib");
  const doc = await PDFDocument.load(pdfBytes);
  const ctx = doc.context;
  const XO = PDFName.of("XObject");
  const aTexto = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return s; };
  const aBytes = (s) => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
  const paginas = doc.getPages();
  const quitados = []; // { ref de la imagen } para borrar del archivo si nadie más la usa
  const usados = new Set(); // refs de imágenes que siguen dibujadas
  const poner = []; // { pagina, caja }
  let textos = [];
  for (const pagina of paginas) {
    const { width: W, height: H } = pagina.getSize();
    const cont = pagina.node.Contents();
    const streams = cont instanceof PDFArray ? cont.asArray().map((r) => ctx.lookup(r)) : cont ? [cont] : [];
    let src = "";
    for (const s of streams) src += aTexto(decodePDFRawStream(s).decode()) + "\n";
    const { dos, textos: tx } = leerContenido(src);
    if (pagina === paginas[0]) textos = tx;
    const rec = pagina.node.Resources();
    const xo = rec ? rec.lookup(XO) : null;
    const refDe = (nombre) => (xo ? xo.get(PDFName.of(nombre)) : null);
    const esImagen = (nombre) => { const r = refDe(nombre); const o = r ? ctx.lookup(r) : null; return !!o?.dict && String(o.dict.get(PDFName.of("Subtype"))) === "/Image"; };
    // El logo: una imagen en el encabezado (cuarto de arriba de la hoja) y del lado izquierdo.
    const cand = dos.filter((d) => esImagen(d.nombre)).map((d) => ({ ...d, c: caja(d.ctm) })).filter((d) => d.c.y + d.c.h / 2 > H * 0.72 && d.c.x + d.c.w / 2 < W * 0.55 && d.c.w > 20 && d.c.h > 20);
    const logo = cand.sort((a, b) => b.c.w * b.c.h - a.c.w * a.c.h)[0];
    for (const d of dos) if (d !== logo && !(logo && d.ini === logo.ini)) { const r = refDe(d.nombre); if (r instanceof PDFRef) usados.add(r.toString()); }
    if (!logo) continue;
    const nuevo = src.slice(0, logo.ini) + src.slice(logo.fin);
    const ref = ctx.register(ctx.flateStream(aBytes(nuevo)));
    pagina.node.set(PDFName.of("Contents"), ref);
    for (const r of cont instanceof PDFArray ? cont.asArray() : []) if (r instanceof PDFRef) ctx.delete(r);
    const rImg = refDe(logo.nombre);
    if (rImg instanceof PDFRef) quitados.push({ ref: rImg, xo, nombre: logo.nombre });
    poner.push({ pagina, c: logo.c });
  }
  if (!poner.length) return { bytes: pdfBytes, cambiado: false, datos: datosFactura(textos) };
  // La imagen del logo viejo (y su máscara) sale del archivo si ya no se dibuja en ningún lado.
  for (const q of quitados) {
    if (usados.has(q.ref.toString())) continue;
    const o = ctx.lookup(q.ref);
    const sm = o?.dict?.get(PDFName.of("SMask"));
    if (sm instanceof PDFRef) ctx.delete(sm);
    ctx.delete(q.ref);
    if (q.xo) q.xo.delete(PDFName.of(q.nombre));
  }
  const img = await doc.embedPng(logoBytes);
  for (const { pagina, c } of poner) {
    // Mismo lugar que el logo anterior, centrado en su caja y más chico (pedido del 18/12/2026: que se
    // vea natural, no un logo grande); el ancho sale de la proporción.
    const prop = img.width / img.height;
    const h = c.h * ALTO_LOGO, ancho = h * prop;
    pagina.drawImage(img, { x: c.x + c.w / 2 - ancho / 2, y: c.y + (c.h - h) / 2, width: ancho, height: h });
  }
  const bytes = await doc.save();
  return { bytes, cambiado: true, datos: datosFactura(textos) };
}
