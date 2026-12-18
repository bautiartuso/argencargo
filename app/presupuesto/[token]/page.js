"use client";
import { useState, useEffect } from "react";
import { INTERNOS_QUE_ES } from "../../../lib/internos";
import { ac } from "../../../lib/sb-client";

// Cotización del admin vista por el cliente, sin login. Compara las alternativas que se le ofrecen
// (aéreo, marítimo LCL/FCL, marítimo integral) con sus tiempos y precios, y elige una. La elección
// queda registrada Y el cliente nos manda el WhatsApp: el aviso automático solo no alcanzaba,
// queremos la conversación abierta con el cliente del otro lado.
//
// Mismo lenguaje visual que el link de retiro: un solo documento continuo (header navy compacto +
// cuerpo crema), no tarjetas sueltas flotando. Los estilos van en una hoja con clases porque la
// mayoría de los clientes lo abre del celular y hacen falta media queries de verdad: con estilos
// inline las tablas obligaban a scrollear de costado.

const LOGO = "https://nhfslvixhlbiyfmedmbr.supabase.co/storage/v1/object/public/assets/logo_argencargo.png";
const WA = "5491125088580";
const LCL = "maritimo_a_china"; // Marítimo Carga LCL/FCL: al avanzar nace la operación

const num = (v) => { const n = Number(String(v ?? "").replace(",", ".")); return isFinite(n) ? n : 0; };
const fmt = (n) => Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = (n) => `USD ${fmt(n)}`;
const fmtKg = (n) => `${fmt(n)} kg`;
// Certificados (09/10/2026): las líneas "INAL (n certificados)" / "Seguridad eléctrica (n
// certificado)" se muestran con un distintivo CERTIFICACIÓN · nombre. Desde el 29/10/2026 llevan un
// "?" que despliega qué es y cómo se cobra (pensado para el celular: se toca, no se pasa el mouse).
const EXPLICA_CERT = {
  inal: "El INAL es el certificado que exige el Estado para importar productos que tocan alimentos, como utensilios de cocina. El certificado cuesta $850.000 y dura 5 años: mientras esté vigente, tus próximas importaciones no lo vuelven a pagar. Además, cada importación paga USD 1.200 fijos por la intervención. Ya está incluido en el total.",
  seg: "La certificación de seguridad eléctrica es obligatoria para importar productos que se enchufan o usan electricidad. Cuesta $1.500.000 por certificado. Ya está incluida en el total.",
};
// Impuestos internos (11/12/2026): renglón propio del desglose, con el mismo "?" desplegable.
const esInternos = (l) => /^impuestos internos/i.test(String(l || ""));
const textoCert = (l) => { if (esInternos(l)) return INTERNOS_QUE_ES; const m = String(l || "").match(/^(.+?)\s*\((\d+)\s*certificados?\)\s*$/i); if (!m) return null; return /inal/i.test(m[1]) ? EXPLICA_CERT.inal : /el[eé]ctric/i.test(m[1]) ? EXPLICA_CERT.seg : null; };
function EtiquetaLinea({ l, abierto, onToggle }) {
  const m = String(l || "").match(/^(.+?)\s*\((\d+)\s*certificados?\)\s*$/i);
  const texto = textoCert(l);
  if (!m) return texto && onToggle
    ? <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>{l}<button type="button" onClick={(e) => { e.stopPropagation(); onToggle(); }} aria-label={`Qué es: ${l}`} aria-expanded={!!abierto} style={{ flex: "none", width: 22, height: 22, minWidth: 22, minHeight: 0, maxHeight: 22, boxSizing: "border-box", alignSelf: "center", borderRadius: "50%", border: "1px solid rgba(26,26,26,0.25)", background: abierto ? "#0A1628" : "#fff", color: abierto ? "#E8D098" : "#1a1a1a", fontSize: 12, fontWeight: 800, lineHeight: "20px", cursor: "pointer", padding: 0, textAlign: "center", fontFamily: "inherit" }}>?</button></span>
    : <span>{l}</span>;
  const n = Number(m[2]);
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 8px", borderRadius: 999, background: "#1F3B2D", color: "#E8F5E9", fontSize: 10.5, fontWeight: 900, letterSpacing: "0.08em", textTransform: "uppercase", lineHeight: 1.5 }}>✓ Certificación</span>
      <span style={{ color: "rgba(26,26,26,0.35)" }}>·</span>
      <span style={{ fontWeight: 700, color: "#1a1a1a" }}>{m[1]}{n > 1 ? ` ×${n}` : ""}</span>
      {texto && onToggle && <button type="button" onClick={onToggle} aria-label="Qué es esta certificación" aria-expanded={!!abierto} style={{ flex: "none", width: 22, height: 22, minWidth: 22, minHeight: 0, maxHeight: 22, boxSizing: "border-box", alignSelf: "center", borderRadius: "50%", border: "1px solid rgba(26,26,26,0.25)", background: abierto ? "#0A1628" : "#fff", color: abierto ? "#E8D098" : "#1a1a1a", fontSize: 12, fontWeight: 800, lineHeight: "20px", cursor: "pointer", padding: 0, textAlign: "center", fontFamily: "inherit" }}>?</button>}
    </span>
  );
}
// Una línea del desglose con su explicación desplegable debajo, a todo el ancho.
function FilaCert({ l, fila }) {
  const [abierto, setAbierto] = useState(false);
  const texto = textoCert(l);
  return <>
    {fila(<EtiquetaLinea l={l} abierto={abierto} onToggle={texto ? () => setAbierto((v) => !v) : null} />)}
    {texto && abierto && <div style={{ display: "block", margin: "2px 0 8px", padding: "10px 12px", borderRadius: 10, background: "#fff", border: "1px solid #eae4d6", fontSize: 12.5, lineHeight: 1.55, color: "rgba(26,26,26,0.8)", fontWeight: 400 }}>{texto}</div>}
  </>;
}
const fmtCbm = (n) => `${Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: 4, maximumFractionDigits: 4 })} m³`;
const fmtDate = (d) => d ? new Date(d).toLocaleDateString("es-AR", { day: "2-digit", month: "long", year: "numeric" }) : "";
const dim = (v) => Number(num(v).toFixed(1)).toLocaleString("es-AR");
const diasRestantes = (d) => { if (!d) return null; const ms = new Date(d) - new Date(); return ms <= 0 ? 0 : Math.ceil(ms / 86400000); };

const esAereo = (a) => String(a.type || a.key || "").includes("aereo");
// El integral se cobra como un servicio único (ya lleva adentro impuestos y recargos), así que la
// línea del desglose no puede llamarse "flete": el cliente ve un número que no cierra con el total.
const esIntegral = (a) => String(a.type || a.key || "").endsWith("_b");
const rotuloServicio = (a) => esIntegral(a)
  ? (esAereo(a) ? "Servicio aéreo de importación completa" : "Servicio marítimo de importación completa")
  : (esAereo(a) ? "Flete aéreo internacional" : "Flete marítimo internacional");

const CSS = `
.pz-wrap{min-height:100vh;background:#0A1628;padding:26px 16px 50px;display:flex;justify-content:center;font-family:'Inter','Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased}
.pz-doc{width:100%;max-width:780px;background:#faf8f3;border-radius:14px;overflow:hidden;box-shadow:0 28px 80px rgba(0,0,0,.5);color:#1a1a1a}
.pz-head{background:#0A1628;padding:18px 26px 16px;position:relative}
.pz-head-top{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap}
.pz-head h1{font-size:19px;font-weight:800;color:#fff;letter-spacing:-.02em;margin:14px 0 0;line-height:1.25}
.pz-head h1 em{font-style:normal;color:#E8D098}
.pz-head p.sub{font-size:12.5px;color:rgba(255,255,255,.55);margin:5px 0 0}
.pz-rule{height:3px;position:absolute;left:0;right:0;bottom:0;background:linear-gradient(90deg,#E8D098,#B8956A,#E8D098)}
.pz-body{padding:0}
.pz-sec{padding:20px 26px;border-bottom:1px solid #eae4d6}
.pz-sec:last-child{border-bottom:none}
.pz-lbl{font-size:9.5px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:rgba(26,26,26,.45);margin:0 0 12px}
.pz-sub{font-size:13px;font-weight:800;margin:0 0 9px;letter-spacing:-.01em}
.pz-hint{font-size:13px;color:rgba(26,26,26,.6);margin:-6px 0 14px;line-height:1.55}

/* Filas de datos: grilla en escritorio, bloque apilado en el celular. */
.pz-row{display:grid;gap:8px;align-items:baseline;padding:10px 0;border-top:1px solid #eae4d6;font-size:13.5px;font-variant-numeric:tabular-nums;color:#1a1a1a}
.pz-row>span:first-child{font-weight:600}
.pz-row.head{border-top:none;padding:0 0 7px;font-size:9.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(26,26,26,.5)}
.pz-row.head>span{font-weight:800!important}
.pz-row.tot{border-top:1.5px solid rgba(26,26,26,.18);font-weight:800}
.pz-prod{grid-template-columns:1fr 92px 44px 96px 104px}
/* Las columnas de bultos dependen del canal: en aereo se factura por peso facturable, en
   maritimo por volumen. Mostrar el peso facturable en una cotizacion maritima es el dato que
   no aplica, y era justo la columna destacada. */
.pz-bul.c6{grid-template-columns:1fr 40px 118px 76px 96px 104px}
/* Con los dos canales entran siete columnas y no alcanza el ancho: un punto menos de letra
   evita que "126×68×130 cm" se parta en dos lineas. */
.pz-bul.c7{grid-template-columns:1fr 36px 118px 72px 90px 84px 96px;font-size:12.5px}
.pz-bul.c7.head{font-size:9px}
.pz-bul.c5{grid-template-columns:1fr 44px 130px 100px 120px}
.pz-bul.c6n{grid-template-columns:1fr 40px 124px 84px 104px 108px}
.pz-volx{color:#b45309 !important;font-weight:800}
.pz-volx sup{color:#d97706;font-size:13px;font-weight:900;margin-left:2px}
.pz-volbox{margin:14px 0 0;border:1px solid #e3ddd0;background:#fff;border-radius:12px;padding:15px 17px}
.pz-volbox h4{margin:0 0 6px;font-size:14px;font-weight:800;color:#1a1a1a;display:flex;align-items:center;gap:7px}
.pz-volbox h4 b{color:#d97706;font-size:17px}
.pz-volbox p{margin:0;font-size:13px;line-height:1.55;color:rgba(26,26,26,.72)}
.pz-volf{display:grid;grid-template-columns:1fr auto 1fr;gap:10px;align-items:center;margin:13px 0 0}
.pz-volf .f{background:#f6f3ec;border:1px solid #e3ddd0;border-radius:10px;padding:10px 12px;text-align:center}
.pz-volf .f span{display:block;font-size:10px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:rgba(26,26,26,.45);margin-bottom:4px}
.pz-volf .f b{font-size:14px;font-weight:800;color:#1a1a1a;font-variant-numeric:tabular-nums}
.pz-volf .o{font-size:11px;font-weight:800;color:rgba(26,26,26,.4);text-transform:uppercase}
.pz-volej{margin:11px 0 0;font-size:12.5px;color:rgba(26,26,26,.65);font-variant-numeric:tabular-nums}
/* nowrap para que, si algo no entra, se vea desbordado en vez de partirse en silencio. */
.pz-bul>span:not(:first-child){white-space:nowrap}
.pz-bul .u{color:rgba(26,26,26,.5)}
.pz-bul em{display:block;font-style:normal;font-size:11px;font-weight:600;color:rgba(26,26,26,.45)}
/* Costo de cada producto puesto en Argentina. La ultima columna es la que importa: va resaltada.
   Los importes van sin "USD" adelante (se aclara una vez arriba): con el prefijo no entraban en
   la columna y los montos de cuatro cifras se partian en dos lineas. */
.pz-land{grid-template-columns:1fr 44px 84px 84px 96px 100px}
.pz-land.sin-imp{grid-template-columns:1fr 44px 96px 108px 112px}
.pz-land>span:not(:first-child){white-space:nowrap}
.pz-land>span:last-child{font-weight:800;color:#8a6a3f}
.pz-landbox{margin-top:13px;padding-top:11px;border-top:1px dashed #eae4d6}
.pz-landbox>p.t{font-size:11.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:rgba(26,26,26,.55);margin:0 0 7px}
.pz-landbox>p.t>small{font-weight:600;letter-spacing:.04em;color:rgba(26,26,26,.42)}
/* Costo por producto: fila-botón que abre la tabla (plegada por defecto) */
.pz-landtg{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:12px 14px;border:1.5px solid #eae4d6;border-radius:10px;background:#fff;font:inherit;color:inherit;cursor:pointer;text-align:left;transition:border-color .16s,background .16s}
.pz-landtg:hover{border-color:rgba(184,149,106,.55);background:#fdfbf6}
.pz-landtg.on{border-color:rgba(184,149,106,.5);background:#f7efe0}
.pz-landtg:focus{outline:none}
.pz-landtg:focus-visible{outline:2px solid #B8956A;outline-offset:2px}
.pz-landtg>span.l{font-size:11.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:rgba(26,26,26,.62)}
.pz-landtg>span.r{flex-shrink:0;display:inline-flex;align-items:center;gap:7px;padding:7px 12px;border-radius:8px;background:#1A3D6E;color:#fff;font-size:12px;font-weight:800;white-space:nowrap}
.pz-landtg.on>span.r{background:rgba(26,61,110,.1);color:#1A3D6E}
.pz-landtg>span.r>i{font-style:normal;font-size:8.5px;line-height:1}
.pz-landtbl{margin-top:12px}
/* Cierre: mercadería e importación una arriba de la otra, el total al costado */
.pz-landsum{display:flex;align-items:stretch;gap:16px;margin-top:12px;padding:14px 16px;border-radius:12px;background:#f7efe0;border:1.5px solid rgba(184,149,106,.45)}
.pz-ls-l{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:9px}
.pz-ls-l>div{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
.pz-ls-l>div>span{font-size:12.5px;font-weight:700;color:#1a1a1a}
.pz-ls-l>div>span>small{display:block;font-size:10.5px;font-weight:500;color:rgba(26,26,26,.5);margin-top:1px}
.pz-ls-l>div>b{font-size:13px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
.pz-ls-r{flex:0 0 auto;display:flex;flex-direction:column;justify-content:center;align-items:flex-end;text-align:right;padding-left:16px;border-left:1.5px solid rgba(184,149,106,.4);min-width:168px}
.pz-ls-r>span{font-size:9.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:rgba(26,26,26,.55);line-height:1.35}
.pz-ls-r>b{font-size:22px;font-weight:800;letter-spacing:-.03em;color:#8a6a3f;white-space:nowrap;margin-top:5px;font-variant-numeric:tabular-nums}
.pz-ls-r>b>i{font-style:normal;font-size:11.5px;font-weight:700;color:rgba(26,26,26,.5);margin-right:4px;letter-spacing:0}
@media(max-width:620px){
  .pz-landsum{flex-direction:column;gap:10px}
  .pz-ls-r{flex-direction:row;justify-content:space-between;align-items:baseline;min-width:0;padding:10px 0 0;border-left:none;border-top:1.5px solid rgba(184,149,106,.4)}
  .pz-ls-r>b{margin-top:0;font-size:19px}
  .pz-landtg{flex-wrap:wrap}
}
@media(max-width:620px){
  .pz-land>span:not(:first-child){white-space:normal}
  .pz-bul.c5,.pz-bul.c6,.pz-bul.c6n,.pz-bul.c7,.pz-land.sin-imp{grid-template-columns:1fr auto}
  .pz-volf{grid-template-columns:1fr}
  .pz-bul.c7{font-size:13.5px}
  .pz-bul>span:not(:first-child){white-space:normal}
}
.pz-row>span:not(:first-child){text-align:right}
.pz-row .k{display:none}
@media(max-width:620px){
  .pz-row.head{display:none}
  .pz-row{grid-template-columns:1fr auto;gap:2px 10px;padding:10px 0}
  .pz-row>span:first-child{grid-column:1/-1;font-weight:700;font-size:13px;margin-bottom:2px}
  .pz-row>span:not(:first-child){grid-column:1/-1;display:flex;justify-content:space-between;text-align:right;color:rgba(26,26,26,.75)}
  .pz-row>span:empty{display:none}
  .pz-row .k{display:inline;color:rgba(26,26,26,.45);font-weight:600}
  .pz-row.tot>span:first-child{font-size:12.5px}
}

/* Opciones */
.pz-opt{display:block;width:100%;text-align:left;padding:0;border-radius:12px;overflow:hidden;font:inherit;color:inherit;background:#fff;border:1.5px solid #eae4d6;cursor:pointer;margin-bottom:10px;transition:border-color .16s,box-shadow .16s}
.pz-opt:last-child{margin-bottom:0}
.pz-opt:focus{outline:none}
.pz-opt:focus-visible{outline:2px solid #B8956A;outline-offset:2px}
.pz-opt.on{border-color:#B8956A;box-shadow:0 8px 24px rgba(184,149,106,.22)}
.pz-opt.off{cursor:default;opacity:.55}
.pz-opt-h{display:flex;align-items:center;gap:11px;padding:12px 14px;border-bottom:1px solid #eae4d6}
.pz-opt.on .pz-opt-h{background:#f7efe0;border-bottom-color:rgba(184,149,106,.28)}
.pz-n{width:24px;height:24px;flex-shrink:0;border-radius:999px;display:flex;align-items:center;justify-content:center;font-size:11.5px;font-weight:800;background:rgba(26,26,26,.07);color:rgba(26,26,26,.5)}
.pz-opt.on .pz-n{background:#B8956A;color:#fff}
.pz-opt-h b{display:block;font-size:14.5px;font-weight:800;letter-spacing:-.015em}
.pz-opt-h small{display:block;font-size:12px;color:rgba(26,26,26,.55);margin-top:2px}
.pz-tag{flex-shrink:0;font-size:8.5px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;padding:4px 8px;border-radius:999px;background:rgba(21,128,61,.1);color:#15803d}
.pz-opt-b{padding:12px 14px 14px}
.pz-price{display:flex;justify-content:space-between;align-items:flex-end;gap:10px}
.pz-price span{font-size:10.5px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:rgba(26,26,26,.5);padding-bottom:3px}
.pz-price b{font-size:23px;font-weight:800;letter-spacing:-.035em;line-height:1;white-space:nowrap}
.pz-price b i{font-style:normal;font-size:12px;font-weight:700;color:rgba(26,26,26,.5);margin-right:4px}
.pz-ver{display:flex;align-items:center;justify-content:center;gap:7px;width:100%;margin-top:12px;padding:10px 12px;border:none;border-radius:9px;background:#1A3D6E;color:#fff;font:inherit;font-size:12.5px;font-weight:800;cursor:pointer}
.pz-ver:hover{background:#14315A}
.pz-ver.on{background:rgba(26,61,110,.1);color:#1A3D6E}
.pz-ver.on:hover{background:rgba(26,61,110,.17)}
.pz-ver span{font-size:8.5px;line-height:1}
.pz-ver:focus{outline:none}
.pz-ver:focus-visible{outline:2px solid #1A3D6E;outline-offset:2px}
.pz-desg{margin-top:12px;padding-top:10px;border-top:1px dashed #eae4d6}
.pz-desg>div{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:4px 0;font-size:12.5px}
.pz-desg>div>span{color:rgba(26,26,26,.6)}
.pz-desg>div>b{font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
.pz-desg>div.t{margin-top:10px;padding:10px 12px;border-top:none;border-radius:9px;background:#f7efe0;border:1.5px solid rgba(184,149,106,.45);font-size:13px}
.pz-desg>div.t>span{color:#1a1a1a;font-weight:800;letter-spacing:.04em;text-transform:uppercase;font-size:11.5px}
.pz-desg>div.t>b{font-size:15px;color:#8a6a3f}
.pz-nota{font-size:11.5px;color:rgba(26,26,26,.55);margin:9px 0 0;line-height:1.5;font-style:italic}

.pz-cta{width:100%;padding:16px;font-size:15.5px;font-weight:800;border-radius:12px;border:none;letter-spacing:-.015em;cursor:pointer;color:#0A1628;background:linear-gradient(135deg,#E8D098,#B8956A);box-shadow:0 8px 22px rgba(184,149,106,.32)}
.pz-cta:disabled{cursor:not-allowed;color:rgba(26,26,26,.4);background:rgba(26,26,26,.07);box-shadow:none}
.pz-vig{margin-top:14px;padding:14px 16px;border-radius:12px;background:rgba(220,38,38,.06);border:1.5px solid rgba(220,38,38,.3);text-align:center}
.pz-vig p.k{font-size:9.5px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#DC2626;margin:0}
.pz-vig p.v{font-size:14.5px;font-weight:800;margin:5px 0 0;letter-spacing:-.01em}
.pz-vig p.d{font-size:12.5px;color:rgba(26,26,26,.6);margin:5px 0 0;line-height:1.5}
.pz-pie{text-align:center;font-size:11.5px;color:rgba(26,26,26,.5);margin:12px 0 0;line-height:1.55}
.pz-portal{display:block;padding:14px;border-radius:12px;background:#0A1628;color:#fff;font-size:14.5px;font-weight:800;text-decoration:none;text-align:center}
.pz-campo{width:100%;box-sizing:border-box;padding:14px;font-size:16px;border-radius:12px;border:1px solid #dcd5c4;background:#fff;color:#0A1628;outline:none;font-family:inherit;margin:0 0 10px}
.pz-campo:focus{border-color:#B8956A;box-shadow:0 0 0 3px rgba(184,149,106,.18)}
.pz-wa{display:block;padding:14px;border-radius:12px;background:#25D366;color:#fff;font-size:14.5px;font-weight:800;text-decoration:none;text-align:center;box-shadow:0 8px 20px rgba(37,211,102,.28)}

.pz-modal{position:fixed;inset:0;background:rgba(10,22,40,.62);display:flex;align-items:center;justify-content:center;padding:18px;z-index:50}
.pz-modal-c{background:#faf8f3;border-radius:18px;max-width:390px;width:100%;padding:24px 21px;text-align:center;box-shadow:0 24px 70px rgba(0,0,0,.4);max-height:calc(100dvh - 36px);overflow-y:auto;box-sizing:border-box}

@media(max-width:620px){
  .pz-wrap{padding:0}
  .pz-doc{border-radius:0;max-width:none;box-shadow:none;min-height:100vh}
  .pz-head{padding:16px 18px 15px}
  .pz-sec{padding:18px}
  .pz-head h1{font-size:18px}
}
`;

// Costo de cada producto puesto en Argentina: mercadería + los impuestos y el flete que le tocan.
// El unitario es el número que sirve para decidir a cuánto venderlo. Viene calculado y guardado
// desde el admin (lib/calc.js · costoPuestoEnArgentina), acá solo se muestra.
//
// En el Integral los impuestos van adentro del precio del servicio, así que no hay columna de
// impuestos que mostrar: se cae a 5 columnas en vez de 6.
// Viene plegado: hay gente que leía el total de "toda la carga puesta en Argentina" como si fuera
// el costo de la importación. Se abre con el botón de la derecha (09/11/2026).
function CostoPorProducto({ alt, abierto, onToggle }) {
  const filas = Array.isArray(alt.landed) ? alt.landed.filter((r) => num(r.fob) > 0) : [];
  if (filas.length === 0) return null;
  const conImp = filas.some((r) => num(r.tax) > 0.005);
  const tot = (c) => filas.reduce((s, r) => s + num(r[c]), 0);
  const cls = `pz-row pz-land${conImp ? "" : " sin-imp"}`;
  return (
    <div className="pz-landbox">
      <button type="button" className={`pz-landtg ${abierto ? "on" : ""}`} aria-expanded={abierto}
        onClick={(e) => { e.stopPropagation(); onToggle(); }}>
        <span className="l">Desglose de costo por producto</span>
        <span className="r">{abierto ? "Ocultar desglose" : "Ver desglose"}<i aria-hidden="true">{abierto ? "▲" : "▼"}</i></span>
      </button>
      {abierto && <div className="pz-landtbl">
      <div className={`${cls} head`}>
        <span>Producto</span><span>Cant.</span><span>Mercadería</span>
        {conImp && <span>Impuestos</span>}
        <span>{conImp ? "Flete y gastos" : "Flete & Aduana"}</span><span>Puesto en Arg.</span>
      </div>
      {filas.map((r, i) => (
        <div className={cls} key={i}>
          {/* En qué bultos viaja solo se aclara si va repartido en varios, que es lo que explica
              que cargue más flete. Si va en uno solo, la tabla de bultos ya lo nombra. */}
          <span>{r.description || "Producto"}{r.bultos?.length > 1 && <em style={{ display: "block", fontStyle: "normal", fontSize: 11, color: "rgba(26,26,26,.45)", fontWeight: 600 }}>Repartido en los bultos {r.bultos.join(", ")}</em>}</span>
          <span><i className="k">Cantidad</i>{r.qty}</span>
          <span><i className="k">Mercadería c/u</i>{fmt(r.fobUnit)}</span>
          {conImp && <span><i className="k">Impuestos c/u</i>{fmt(r.taxUnit)}</span>}
          <span><i className="k">{conImp ? "Flete y gastos" : "Flete & Aduana"} c/u</i>{fmt(r.svcUnit)}</span>
          <span><i className="k">Puesto en Argentina c/u</i>{fmt(r.totalUnit)}</span>
        </div>
      ))}
      {/* Cierre en una línea y no como fila de la tabla: las celdas son unitarias y el total es
          absoluto, ponerlos en la misma columna hacía que no cerrara a la vista. */}
      <div className="pz-landsum">
        {/* La parte de importación se DERIVA del total menos la mercadería, no se suma aparte:
            cada producto va redondeado a dos decimales y sumando las columnas por separado la
            línea se iba un par de centavos de su propio total. */}
        <div className="pz-ls-l">
          <div><span>Mercadería<small>Lo que le pagás al proveedor</small></span><b>{usd(tot("fob"))}</b></div>
          <div><span>Costo de importación<small>Lo que abonás a Argencargo</small></span><b>{usd(tot("total") - tot("fob"))}</b></div>
        </div>
        <div className="pz-ls-r">
          <span>Toda la carga<br/>puesta en Argentina</span>
          <b><i>USD</i>{fmt(tot("total"))}</b>
        </div>
      </div>
      </div>}
    </div>
  );
}

export default function PresupuestoPage({ params }) {
  const token = params?.token;
  const [state, setState] = useState({ loading: true, error: null, data: null });
  const [elegido, setElegido] = useState("");
  // Qué desglose está abierto. Va aparte de `elegido` para que el cliente pueda comparar
  // los desgloses sin comprometerse con una opción.
  const [abierto, setAbierto] = useState("");
  const [prodAbierto, setProdAbierto] = useState(""); // key de la opción con el costo por producto desplegado
  const [enviando, setEnviando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [listo, setListo] = useState(null);
  const [errAceptar, setErrAceptar] = useState("");
  // Marítimo Carga LCL/FCL (15/12/2026): al avanzar nace la operación. `cuenta` dice si la ficha del
  // cliente ya tiene cuenta del portal ("tiene"), si le falta crearla ("falta") o si la creó recién ("lista").
  const [operacion, setOperacion] = useState(null);
  const [cuenta, setCuenta] = useState(null);
  // Cotización sin cliente cargado: antes de abrir la operación se le pide nombre y WhatsApp.
  const [nombre, setNombre] = useState("");
  const [whatsapp, setWhatsapp] = useState("");

  useEffect(() => {
    fetch(`/api/presupuesto/${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((d) => {
        if (!d.ok) return setState({ loading: false, error: d.error || "No encontramos esta cotización", data: null });
        setState({ loading: false, error: null, data: d });
        setOperacion(d.operacion || null); setCuenta(d.cuenta || null);
        if (d.quote.selected) setElegido(d.quote.selected);
        // El número también en la pestaña: con varias cotizaciones abiertas se distinguen.
        if (d.quote.numero) document.title = `${d.quote.numero} · Argencargo`;
      })
      .catch((e) => setState({ loading: false, error: e.message, data: null }));
  }, [token]);

  if (state.loading) return <Centro>Cargando…</Centro>;
  if (state.error) return <Centro>⛔ {state.error}</Centro>;

  const q = state.data.quote;
  const alts = q.alternativas || [];
  const vencida = state.data.vencida;
  const yaAceptada = state.data.aceptada || !!listo;
  // Solo Marítimo Carga LCL/FCL abre la operación al avanzar: es el único caso en que hacen falta los datos.
  const pide = elegido === LCL && state.data.pide ? state.data.pide : null;
  const elegidaFinal = listo || alts.find((a) => a.key === q.selected);
  const dias = diasRestantes(q.expires_at);

  const productos = Array.isArray(q.products) ? q.products : [];
  const bultos = Array.isArray(q.packages) ? q.packages : [];
  const totBultos = bultos.reduce((s, p) => s + (num(p.qty) || 1), 0);
  const totKg = bultos.reduce((s, p) => s + num(p.weight) * (num(p.qty) || 1), 0);
  const cbmDe = (p) => num(p.length) * num(p.width) * num(p.height) / 1e6;
  const totCbm = bultos.reduce((s, p) => s + cbmDe(p) * (num(p.qty) || 1), 0);
  // Peso volumétrico: cm3 / 5.000. El aéreo se cobra por el peso facturable, que es el mayor
  // entre el real y el volumétrico tomado bulto por bulto — mismo criterio que lib/calc.js.
  const kgVolDe = (p) => num(p.length) * num(p.width) * num(p.height) / 5000;
  const totKgFact = bultos.reduce((s, p) => s + Math.max(num(p.weight), kgVolDe(p)) * (num(p.qty) || 1), 0);
  const totFob = productos.reduce((s, p) => s + num(p.unit_price) * (num(p.quantity) || 1), 0) || num(q.total_fob);
  // El aéreo se factura por peso facturable y el marítimo por volumen. Si se cotiza solo
  // marítimo, el peso facturable no aplica y no se muestra: es el dato que no le sirve.
  // Nombre de la mercadería que viaja en cada bulto. Sale del cruce products.package_ids ↔
  // packages.id que marca el admin en la calculadora. Las cotizaciones viejas no lo traen.
  const mercaderiaDe = (p, i) => {
    const pid = p.id != null ? p.id : i;
    return productos
      .filter((pr) => Array.isArray(pr.package_ids) && pr.package_ids.includes(pid))
      .map((pr) => pr.description || pr.name)
      .filter(Boolean);
  };
  const totKgVol = bultos.reduce((s, p) => s + kgVolDe(p) * (num(p.qty) || 1), 0);
  const canalesVisibles = elegidaFinal ? [elegidaFinal] : alts;
  const hayAereo = canalesVisibles.length === 0 || canalesVisibles.some(esAereo);
  const hayMaritimo = canalesVisibles.some((a) => !esAereo(a));
  // Peso volumétrico (01/10/2026): solo se muestra si se cotiza aéreo y manda sobre el peso real.
  // Si pesa más de lo que ocupa (o es solo marítimo) la columna no aporta y se oculta.
  const volManda = hayAereo && totKgVol > totKg + 0.01;
  const colsBul = volManda ? (hayAereo && hayMaritimo ? "c7" : "c6") : (hayAereo && hayMaritimo ? "c6n" : "c5");

  // El mensaje lo manda el cliente desde su WhatsApp: así nos llega la conversación abierta,
  // no solo un aviso interno del sistema.
  const waLink = (a) => {
    const msg = `Hola Argencargo! Vi la cotización y quiero avanzar con *${a.name}* (${usd(a.totalAbonar)}).\n\nQuedo a la espera para coordinar los siguientes pasos.`;
    return `https://wa.me/${WA}?text=${encodeURIComponent(msg)}`;
  };

  const aceptar = async () => {
    const a = alts.find((x) => x.key === elegido);
    if (!a) return;
    if (pide?.nombre && !/[A-Za-zÀ-ÿ]{2}/.test(nombre)) return setErrAceptar("Escribí tu nombre y apellido");
    if (pide?.whatsapp && whatsapp.replace(/\D/g, "").length < 8) return setErrAceptar("Revisá el número de WhatsApp");
    setEnviando(true); setErrAceptar("");
    // Registrar la eleccion ANTES de saltar a WhatsApp. Al reves no funciona: abrir el link de
    // wa.me lanza la app y el navegador congela la pagina, con lo que la peticion queda a medias
    // y la aceptacion nunca llega (paso en produccion: el WhatsApp entro, el sistema no se entero).
    // keepalive ademas la deja completarse aunque la pestana se cierre en el medio.
    try {
      const r = await fetch(`/api/presupuesto/${encodeURIComponent(token)}`, {
        method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel_key: elegido, ...(pide ? { nombre: nombre.trim(), whatsapp: whatsapp.trim() } : {}) }),
      });
      const d = await r.json();
      if (!r.ok) { setErrAceptar(d.error || "No se pudo confirmar. Probá de nuevo."); setEnviando(false); return; }
      setListo(d.elegida || a);
      if (d.operacion) setOperacion(d.operacion);
      if (d.cuenta) setCuenta(d.cuenta);
    } catch { setListo(a); }
    setEnviando(false);
    setConfirmando(false);
    // Y recien ahora WhatsApp. Si el bloqueador de pop-ups corta la pestana nueva, vamos en la
    // misma; y si tampoco, queda la pantalla de confirmado con su boton de WhatsApp.
    const w = window.open(waLink(a), "_blank");
    if (!w) window.location.href = waLink(a);
  };

  const seleccionada = alts.find((a) => a.key === elegido);
  const barata = alts.length > 1 ? Math.min(...alts.map((x) => Number(x.totalAbonar || 0))) : null;

  return (
    <div className="pz-wrap">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="pz-doc">

        <div className="pz-head">
          <div className="pz-head-top">
            <img src={LOGO} alt="Argencargo" style={{ height: 34, width: "auto" }} />
            {/* Número de la cotización (18/12/2026): es con lo que se la busca después en el panel. */}
            <div style={{ textAlign: "right", minWidth: 0 }}>
              {q.numero && <div style={{ fontFamily: "'JetBrains Mono','SF Mono',ui-monospace,monospace", fontSize: 15, fontWeight: 800, letterSpacing: "0.05em", color: "#fff", lineHeight: 1.2 }}>{q.numero}</div>}
              {q.expires_at && !yaAceptada && (
                <span style={{ display: "block", marginTop: q.numero ? 4 : 0, fontSize: 10.5, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: vencida ? "#fca5a5" : "rgba(232,208,152,0.75)" }}>
                  {vencida ? "Vencida" : `Válida hasta ${fmtDate(q.expires_at)}`}
                </span>
              )}
            </div>
          </div>
          <h1>{alts.length > 1 ? <>Tenés <em>{alts.length} formas</em> de traer tu carga</> : "Tu cotización"}</h1>
          <p className="sub">{/[\p{L}\p{N}]/u.test(q.client_name || "") ? `Preparada para ${q.client_name}` : "Cotización preparada a tu medida"}</p>
          <div className="pz-rule" />
        </div>

        <div className="pz-body">

          {yaAceptada && elegidaFinal && (
            <div className="pz-sec" style={{ textAlign: "center" }}>
              <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: "#15803d", margin: 0 }}>
                ✓ Confirmaste esta opción
              </p>
              <p style={{ fontSize: 18, fontWeight: 800, margin: "6px 0 0", letterSpacing: "-0.02em" }}>{elegidaFinal.name}</p>
              <p style={{ fontSize: 13, color: "rgba(26,26,26,0.6)", margin: "9px 0 14px", lineHeight: 1.6 }}>
                Ya casi. Mandanos el mensaje por WhatsApp y arrancamos. Si no se te abrió solo, tocá el botón.
              </p>
              <a className="pz-wa" href={waLink(elegidaFinal)} target="_blank" rel="noopener noreferrer">Escribirnos por WhatsApp</a>
            </div>
          )}

          {yaAceptada && operacion && cuenta === "falta" && <CrearCuenta token={token} operacion={operacion} onLista={() => setCuenta("lista")} />}
          {yaAceptada && operacion && (cuenta === "tiene" || cuenta === "lista") && (
            <div className="pz-sec" style={{ textAlign: "center" }}>
              {cuenta === "lista" && <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: "#15803d", margin: "0 0 6px" }}>✓ Cuenta creada</p>}
              <p style={{ fontSize: 13.5, color: "rgba(26,26,26,0.7)", margin: "0 0 13px", lineHeight: 1.6 }}>
                Tu importación <b style={{ color: "#1a1a1a" }}>{operacion}</b> ya está en tu portal: ahí seguís cada etapa, los pagos y los documentos.
              </p>
              <a className="pz-portal" href="/portal">Ver mi importación</a>
            </div>
          )}

          {!yaAceptada && vencida && (
            <div className="pz-sec" style={{ textAlign: "center" }}>
              <p style={{ fontSize: 15.5, fontWeight: 800, margin: 0, color: "#DC2626" }}>Esta cotización venció</p>
              <p style={{ fontSize: 13, color: "rgba(26,26,26,0.6)", margin: "8px 0 14px", lineHeight: 1.6 }}>
                Los precios valían hasta el {fmtDate(q.expires_at)}. Escribinos y te pasamos una actualizada, sin vueltas.
              </p>
              <a className="pz-wa" href={`https://wa.me/${WA}?text=${encodeURIComponent("Hola! Se me venció una cotización y quiero pedir una actualizada.")}`} target="_blank" rel="noopener noreferrer">
                Pedir cotización actualizada
              </a>
            </div>
          )}

          {/* DETALLE DE LA CARGA */}
          <div className="pz-sec">
            <p className="pz-lbl">Detalle de la carga</p>

            {productos.length > 0 && (
              <div style={{ marginBottom: bultos.length ? 20 : 0 }}>
                <p className="pz-sub">Mercadería</p>
                <div className="pz-row pz-prod head"><span>Descripción</span><span>NCM</span><span>Cant.</span><span>Valor unit.</span><span>Valor total</span></div>
                {productos.map((p, i) => {
                  const c = num(p.quantity) || 1, u = num(p.unit_price);
                  return <div className="pz-row pz-prod" key={i}>
                    <span>{p.description || p.name || "Producto"}</span>
                    <span style={{ fontFamily: "ui-monospace,Menlo,monospace", fontSize: 12 }}><i className="k">NCM</i>{p.ncm?.ncm_code || p.ncm_code || "—"}</span>
                    <span><i className="k">Cantidad</i>{c}</span>
                    <span><i className="k">Valor unitario</i>{usd(u)}</span>
                    <span><i className="k">Valor total</i>{usd(u * c)}</span>
                  </div>;
                })}
                <div className="pz-row pz-prod tot"><span>Total mercadería</span><span /><span /><span /><span>{usd(totFob)}</span></div>
              </div>
            )}

            {bultos.length > 0 && (
              <div>
                <p className="pz-sub">Bultos</p>
                {/* Volumen si se cotiza marítimo, peso facturable si se cotiza aéreo, los dos si
                    se ofrecen ambos: es lo que se factura en cada caso. */}
                <div className={`pz-row pz-bul head ${colsBul}`}>
                  <span>Bulto</span><span>Cant.</span><span>Medidas</span>
                  <span>Peso c/u</span>{volManda && <span>Peso vol. c/u *</span>}
                  {hayMaritimo && <span>Volumen</span>}
                  {hayAereo && <span>Peso facturable</span>}
                </div>
                {bultos.map((p, i) => {
                  const c = num(p.qty) || 1;
                  const kgU = num(p.weight);
                  const kgVolU = kgVolDe(p);
                  const qViaja = mercaderiaDe(p, i);
                  return <div className={`pz-row pz-bul ${colsBul}`} key={i}>
                    {/* El número queda abajo en chico: el encabezado, el total y la tabla de
                        costos hablan de "Bulto 1, 2", y sin el número se pierde la referencia. */}
                    <span>{qViaja.length > 0 ? <>{qViaja.join(" · ")}<em>Bulto #{i + 1}</em></> : `Bulto #${i + 1}`}</span>
                    <span><i className="k">Cantidad</i>{c}</span>
                    <span><i className="k">Medidas</i>{num(p.m3) > 0 ? `${num(p.m3).toLocaleString("es-AR", { maximumFractionDigits: 4 })} m³` : <>{dim(p.length)}×{dim(p.width)}×{dim(p.height)} cm</>}</span>
                    <span className="u"><i className="k">Peso c/u</i>{fmtKg(kgU)}</span>
                    {volManda && <span className={kgVolU > kgU + 0.01 ? "pz-volx" : "u"}><i className="k">Peso volumétrico c/u</i>{fmtKg(kgVolU)}{kgVolU > kgU + 0.01 && <sup>*</sup>}</span>}
                    {hayMaritimo && <span><i className="k">Volumen</i>{fmtCbm(cbmDe(p) * c)}</span>}
                    {hayAereo && <span><i className="k">Peso facturable</i>{fmtKg(Math.max(kgU, kgVolU) * c)}</span>}
                  </div>;
                })}
                <div className={`pz-row pz-bul tot ${colsBul}`}>
                  <span>{totBultos} {totBultos === 1 ? "bulto" : "bultos"}</span><span /><span />
                  <span className="u"><i className="k">Peso total</i>{fmtKg(totKg)}</span>
                  {volManda && <span className="pz-volx"><i className="k">Peso volumétrico total</i>{fmtKg(totKgVol)}<sup>*</sup></span>}
                  {hayMaritimo && <span><i className="k">Volumen total</i>{fmtCbm(totCbm)}</span>}
                  {hayAereo && <span><i className="k">Peso facturable</i>{fmtKg(totKgFact)}</span>}
                </div>
                {/* Solo en aéreo, y solo si el volumétrico de verdad manda: en marítimo se factura
                    por volumen y el peso volumétrico no existe. */}
                {volManda && (
                  <div className="pz-volbox">
                    <h4><b>*</b> El peso volumétrico es mayor al peso bruto</h4>
                    <p>En los envíos aéreos cada bulto tiene dos pesos: el que marca la balanza (peso bruto) y el que sale de sus medidas (peso volumétrico). Siempre se toma el más alto de los dos, y en tu carga es el volumétrico.</p>
                    <div className="pz-volf">
                      <div className="f"><span>Con las medidas</span><b>Largo × Ancho × Alto (cm) ÷ 5.000</b></div>
                      <div className="o">o</div>
                      <div className="f"><span>Con el volumen</span><b>Volumen (m³) × 200</b></div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {q.origin && (
              <div style={{ display: "flex", alignItems: "center", gap: 9, marginTop: 16, paddingTop: 13, borderTop: "1px solid #eae4d6" }}>
                <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", textTransform: "uppercase", color: "rgba(26,26,26,0.45)" }}>Origen</span>
                <span style={{ flex: 1, height: 1, background: "#eae4d6" }} />
                <span style={{ fontSize: 13, fontWeight: 700 }}>{q.origin}</span>
              </div>
            )}

            {/* Con la opción ya confirmada, el detalle de la carga cierra con el costo de la
                importación (impuestos + flete + seguro, SIN la mercadería) — el mismo desglose
                que el cliente vio al elegir. Pedido 15/08. */}
            {yaAceptada && elegidaFinal && (
              <div style={{ marginTop: 16, paddingTop: 13, borderTop: "1px solid #eae4d6" }}>
                <p style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", textTransform: "uppercase", color: "rgba(26,26,26,0.45)", margin: "0 0 8px" }}>Costo de importación · {elegidaFinal.name}</p>
                {(Array.isArray(elegidaFinal.detail) && elegidaFinal.detail.length > 0
                  ? elegidaFinal.detail
                  : [
                      Number(elegidaFinal.totalTax || 0) > 0 && ["Impuestos", elegidaFinal.totalTax],
                      [Number(elegidaFinal.totalTax || 0) > 0 ? "Flete internacional" : "Servicio Integral de importación", elegidaFinal.flete],
                      Number(elegidaFinal.overweight || 0) > 0 && ["Recargo por sobrepeso", elegidaFinal.overweight],
                      Number(elegidaFinal.seguro || 0) > 0 && ["Seguro", elegidaFinal.seguro],
                    ].filter(Boolean)
                ).map(([l, v], k) => (
                  <FilaCert key={k} l={l} fila={(etq) => <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", fontSize: 13 }}>
                    <span style={{ color: "rgba(26,26,26,0.6)" }}>{etq}</span><span style={{ fontWeight: 600 }}>USD {fmt(v)}</span>
                  </div>} />
                ))}
                {Number(elegidaFinal.shipCost || 0) > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", fontSize: 13 }}>
                    <span style={{ color: "rgba(26,26,26,0.6)" }}>Envío a domicilio</span><span style={{ fontWeight: 600 }}>USD {fmt(elegidaFinal.shipCost)}</span>
                  </div>
                )}
                <div style={{ display: "flex", justifyContent: "space-between", padding: "9px 0 0", marginTop: 5, borderTop: "1px solid #eae4d6" }}>
                  <span style={{ fontSize: 13, fontWeight: 800 }}>Total de importación</span>
                  <span style={{ fontSize: 15, fontWeight: 800 }}>USD {fmt(elegidaFinal.totalAbonar)}</span>
                </div>
                <p style={{ fontSize: 11, color: "rgba(26,26,26,0.45)", margin: "7px 0 0" }}>No incluye el valor de la mercadería.</p>
                <CostoPorProducto alt={elegidaFinal} />
              </div>
            )}
          </div>

          {/* OPCIONES */}
          {!yaAceptada && (
            <div className="pz-sec">
              <p className="pz-lbl">{alts.length > 1 ? "Elegí cómo querés hacer la importación" : "Tu opción"}</p>
              {alts.length > 1 && <p className="pz-hint">Es la misma carga en todos los casos: cambian el tiempo de tránsito y el costo final. Mirá el desglose de cada una y tocá la que preferís.</p>}

              {alts.map((a, i) => {
                const sel = elegido === a.key;
                const esBarata = barata != null && Number(a.totalAbonar || 0) === barata;
                // Cotizaciones nuevas traen `detail`: el desglose línea por línea (derechos, tasa,
                // IVA, etc.) igual al de la card interna del admin. Las viejas caen al resumen.
                const comps = (Array.isArray(a.detail) && a.detail.length > 0)
                  ? [...a.detail.map(([l, v]) => [l, usd(v)]), a.shipCost > 0 && ["Envío a domicilio", usd(a.shipCost)]].filter(Boolean)
                  : [
                      a.flete > 0 && [rotuloServicio(a), usd(a.flete)],
                      Number(a.overweight || 0) > 0 && ["Recargo por sobrepeso", usd(a.overweight)],
                      a.seguro > 0 && ["Seguro", usd(a.seguro)],
                      a.totalTax > 0 && ["Impuestos y gastos de aduana", usd(a.totalTax)],
                      a.shipCost > 0 && ["Envío a domicilio", usd(a.shipCost)],
                    ].filter(Boolean);
                const abierta = abierto === a.key;
                // Tocar la tarjeta elige la opción y abre su desglose (como venía).
                const elegir = () => { if (!vencida) { setElegido(a.key); setAbierto(a.key); } };
                return (
                  <div key={a.key} role="button" tabIndex={vencida ? -1 : 0}
                    onClick={elegir}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); elegir(); } }}
                    className={`pz-opt ${sel ? "on" : ""} ${vencida ? "off" : ""}`}>
                    <div className="pz-opt-h">
                      <span className="pz-n">{i + 1}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <b>{esAereo(a) ? "✈" : "🚢"} {a.name}</b>
                        {a.info && <small>Llega en {a.info}</small>}
                      </div>
                      {esBarata && <span className="pz-tag">Más económica</span>}
                    </div>
                    <div className="pz-opt-b">
                      <div className="pz-price">
                        <span>Costo de importación total<small style={{ display: "block", fontSize: 10, fontWeight: 500, textTransform: "none", letterSpacing: 0, color: "rgba(26,26,26,0.45)", marginTop: 2 }}>Sin gastos adicionales · no incluye el valor de la mercadería</small></span>
                        <b><i>USD</i>{fmt(a.totalAbonar)}</b>
                      </div>
                      {comps.length > 0 && (
                        <button type="button" className={`pz-ver ${abierta ? "on" : ""}`}
                          onClick={(e) => { e.stopPropagation(); setAbierto(abierta ? "" : a.key); }}>
                          {abierta ? "Ocultar desglose" : "Ver desglose"}
                          <span aria-hidden="true">{abierta ? "▲" : "▼"}</span>
                        </button>
                      )}
                      {abierta && comps.length > 0 && (
                        <div className="pz-desg">
                          {comps.map(([l, v], k) => <FilaCert key={k} l={l} fila={(etq) => <div><span>{etq}</span><b>{v}</b></div>} />)}
                          {comps.length > 1 && <div className="t"><span>Total</span><b>{usd(a.totalAbonar)}</b></div>}
                          {esIntegral(a) && <p className="pz-nota">Tarifa ALL IN: ese número es todo lo que pagás por la importación. No hay costos adicionales ni sorpresas al llegar.</p>}
                        </div>
                      )}
                      {abierta && <CostoPorProducto alt={a} abierto={prodAbierto === a.key} onToggle={() => setProdAbierto(prodAbierto === a.key ? "" : a.key)} />}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {q.notes && (
            <div className="pz-sec">
              <p className="pz-lbl">Notas</p>
              <p style={{ fontSize: 13, color: "rgba(26,26,26,0.65)", margin: 0, lineHeight: 1.65, whiteSpace: "pre-wrap" }}>{q.notes}</p>
            </div>
          )}

          {!yaAceptada && !vencida && (
            <div className="pz-sec">
              <button className="pz-cta" onClick={() => elegido && setConfirmando(true)} disabled={!elegido}>
                {seleccionada ? `Avanzar con ${seleccionada.name}` : "Elegí una opción para continuar"}
              </button>

              {/* La vigencia va acá abajo y en rojo: es el dato que lo apura a decidir. */}
              {q.expires_at && (
                <div className="pz-vig">
                  <p className="k">Vigencia de la cotización</p>
                  <p className="v">Válida hasta el {fmtDate(q.expires_at)}</p>
                  <p className="d">{dias === 0 ? "Vence hoy." : dias === 1 ? "Te queda 1 día para aceptarla." : `Te quedan ${dias} días para aceptarla.`} Pasada esa fecha los precios pueden cambiar.</p>
                </div>
              )}

              <p className="pz-pie">Al confirmar se abre WhatsApp con el mensaje listo para enviarnos.</p>
            </div>
          )}
        </div>
      </div>

      {confirmando && seleccionada && (
        <div className="pz-modal" onClick={() => { if (!enviando) { setConfirmando(false); setErrAceptar(""); } }}>
          <div className="pz-modal-c" onClick={(e) => e.stopPropagation()}>
            <div style={{ width: 46, height: 46, borderRadius: 999, background: "rgba(220,38,38,0.09)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto", fontSize: 22 }}>⚠️</div>
            <p style={{ fontSize: 17.5, fontWeight: 800, margin: "13px 0 0", letterSpacing: "-0.02em" }}>Antes de confirmar</p>
            <p style={{ fontSize: 13.5, color: "rgba(26,26,26,0.6)", margin: "10px 0 0", lineHeight: 1.65 }}>
              Vas a avanzar con <b style={{ color: "#1a1a1a" }}>{seleccionada.name}</b> por <b style={{ color: "#1a1a1a" }}>{usd(seleccionada.totalAbonar)}</b>.
            </p>
            <div style={{ marginTop: 14, padding: "12px 14px", borderRadius: 11, background: "rgba(26,26,26,0.04)", textAlign: "left" }}>
              <p style={{ fontSize: 12.5, color: "rgba(26,26,26,0.6)", margin: 0, lineHeight: 1.6 }}>
                Los valores son estimados sobre los datos declarados. Si cambian la mercadería, las medidas o el peso, el total se recalcula.
              </p>
            </div>
            {pide && (
              <div style={{ marginTop: 16, textAlign: "left" }}>
                <p style={{ fontSize: 13, fontWeight: 800, margin: "0 0 9px", textAlign: "center" }}>¿A nombre de quién abrimos la importación?</p>
                {pide.nombre && <input className="pz-campo" autoComplete="name" autoCapitalize="words" placeholder="Nombre y apellido" value={nombre} onChange={(e) => setNombre(e.target.value)} />}
                {pide.whatsapp && <input className="pz-campo" style={{ marginBottom: 0 }} type="tel" inputMode="tel" autoComplete="tel" placeholder="Tu WhatsApp" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />}
              </div>
            )}
            {errAceptar && <p style={{ fontSize: 13, fontWeight: 700, color: "#DC2626", margin: "13px 0 0", lineHeight: 1.5 }}>{errAceptar}</p>}
            <button onClick={aceptar} disabled={enviando} className="pz-cta" style={{ marginTop: 17 }}>
              {enviando ? "Confirmando…" : "Sí, avanzar y mandar el WhatsApp"}
            </button>
            <button onClick={() => { setConfirmando(false); setErrAceptar(""); }} disabled={enviando}
              style={{ width: "100%", marginTop: 9, padding: "12px", fontSize: 13.5, fontWeight: 700, borderRadius: 12, border: "1px solid #eae4d6", background: "transparent", color: "rgba(26,26,26,0.55)", cursor: "pointer" }}>
              Volver
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Cuenta del portal para el que avanzó sin ser cliente todavía (15/12/2026): la operación ya existe y
// queda atada a su ficha; con la cuenta entra al portal y la sigue. Al crearla queda con la sesión abierta
// (misma clave "ac_s" que usa el portal), así «Ver mi importación» entra directo.
function CrearCuenta({ token, operacion, onLista }) {
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [ver, setVer] = useState(false);
  const [err, setErr] = useState("");
  const [yendo, setYendo] = useState(false);
  const crear = async (e) => {
    e.preventDefault();
    if (yendo) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setErr("Revisá el email");
    if (pass.length < 6) return setErr("La contraseña tiene que tener al menos 6 caracteres");
    setYendo(true); setErr("");
    try {
      const r = await fetch(`/api/presupuesto/${encodeURIComponent(token)}/cuenta`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim(), password: pass }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok && !d.tiene_cuenta) { setErr(d.error || "No se pudo crear la cuenta"); setYendo(false); return; }
      // Si ya la tenía (la creó en otra pestaña), se intenta entrar igual con lo que escribió.
      const s = await ac("token?grant_type=password", { email: email.trim(), password: pass }).catch(() => null);
      if (s?.access_token) { try { localStorage.setItem("ac_s", JSON.stringify({ token: s.access_token, refresh_token: s.refresh_token, user: s.user })); } catch {} }
      else if (!r.ok) { setErr(d.error || "Ya tenés cuenta. Entrá al portal."); setYendo(false); return; }
      onLista();
    } catch { setErr("No se pudo crear la cuenta. Revisá la conexión y probá de nuevo."); setYendo(false); }
  };
  return (
    <form className="pz-sec" onSubmit={crear}>
      <p style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: "#8b6f4a", margin: 0, textAlign: "center" }}>Último paso</p>
      <p style={{ fontSize: 18, fontWeight: 800, margin: "6px 0 0", letterSpacing: "-0.02em", textAlign: "center" }}>Creá tu cuenta</p>
      <p style={{ fontSize: 13, color: "rgba(26,26,26,0.6)", margin: "9px 0 15px", lineHeight: 1.6, textAlign: "center" }}>
        Ya abrimos tu importación <b style={{ color: "#1a1a1a" }}>{operacion}</b>. Con tu cuenta seguís cada etapa, los pagos y los documentos.
      </p>
      <input className="pz-campo" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" placeholder="Tu email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <div style={{ position: "relative" }}>
        <input className="pz-campo" style={{ paddingRight: 84 }} type={ver ? "text" : "password"} autoComplete="new-password" autoCapitalize="none" placeholder="Elegí una contraseña" value={pass} onChange={(e) => setPass(e.target.value)} />
        <button type="button" onClick={() => setVer((v) => !v)} style={{ position: "absolute", right: 6, top: 6, height: 38, padding: "0 12px", border: "none", background: "transparent", color: "#8b6f4a", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>{ver ? "Ocultar" : "Mostrar"}</button>
      </div>
      {err && <p style={{ fontSize: 13, fontWeight: 700, color: "#DC2626", margin: "2px 0 10px", lineHeight: 1.5 }}>{err}</p>}
      <button type="submit" className="pz-cta" disabled={yendo}>{yendo ? "Creando…" : "Crear mi cuenta"}</button>
    </form>
  );
}

function Centro({ children }) {
  return <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#0A1628", color: "rgba(255,255,255,0.6)", fontFamily: "'Inter',system-ui,sans-serif", fontSize: 14, padding: 20, textAlign: "center" }}>{children}</div>;
}
