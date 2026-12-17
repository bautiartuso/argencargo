// El sistema visual del panel de MyBox, para la pantalla de Reparto que se abre desde ahí. Son las mismas
// variables que define ~/mybox/app/admin/admin.css (claro y oscuro): si allá cambia un color, se copia acá.
// RepartoPanel no tiene colores fijos en este modo: todo sale de estas variables.
export const CSS_MYBOX = `
html:has(.rpo){color-scheme:light;--ink-rgb:11,36,48;--ink:#0b2430;--ground:#f4f5f3;--paper:#ffffff;--wash:#f8f9f7;--sel:#f1fbe6;--pop:#ffffff;--hundido:#f5f6f4;
--line:rgba(var(--ink-rgb),0.1);--line-strong:rgba(var(--ink-rgb),0.18);--txt-2:rgba(var(--ink-rgb),0.7);--txt-3:rgba(var(--ink-rgb),0.5);--ink-4:rgba(var(--ink-rgb),0.3);
--strong:#0f3d4c;--on-strong:#ffffff;--lime:#8BEA3A;--lime-rgb:104,196,28;--lime-ink:#2f7a12;--lime-edge:#62bd1c;--lime-wash:#eefbe3;--lime-deep:#6fd11f;
--danger:#c2261c;--warn:#a8650a;--ok:#1c7a4c;--info:#0b62a0;--c-green:#1b7f4b;--c-red:#c2261c;--c-blue:#1463b8;--c-amber:#a05f05;--c-orange:#b9510c;--c-violet:#6a3fc9;--c-pink:#b83263;--c-teal:#0e7a70;
--sh-rgb:62,78,86;--scrim:rgba(11,30,38,0.45);--sombra-card:0 1px 2px rgba(0,0,0,0.04),0 10px 30px -18px rgba(0,0,0,0.2);--sombra-pop:0 2px 6px rgba(0,0,0,0.08),0 28px 60px -20px rgba(0,0,0,0.35);
--foco:0 0 0 3px rgba(var(--ink-rgb),0.1);--field:var(--paper);--seg-on:var(--paper);--tab-on:#0f3d4c;--tab-on-ink:#ffffff;--tab-n:var(--lime);--tab-n-ink:#0b2a12;--danger-wash:#fbecec;
--btn-2:var(--paper);--rp-borde-punto:#0b2430;--rp-sobre-tono:#ffffff;background:var(--ground)}
html[data-tema="oscuro"]:has(.rpo){color-scheme:dark;--ink-rgb:255,255,255;--ink:#ffffff;--ground:#06161c;--paper:#0c222b;--wash:#102b36;--sel:rgba(139,234,58,0.09);--pop:#123240;--hundido:rgba(2,12,16,0.5);
--strong:#ffffff;--on-strong:#0c222b;--lime-rgb:139,234,58;--lime-ink:#8bea3a;--lime-edge:#8bea3a;--lime-wash:rgba(139,234,58,0.13);--lime-deep:#6fd11f;
--danger:#ff7676;--warn:#ffc95c;--ok:#56d49a;--info:#6cb8ff;--c-green:#4ade80;--c-red:#f87171;--c-blue:#60a5fa;--c-amber:#fbbf24;--c-orange:#fb923c;--c-violet:#b9a5fb;--c-pink:#f08aa6;--c-teal:#5eead4;
--sh-rgb:0,0,0;--scrim:rgba(2,8,12,0.66);--sombra-card:0 1px 2px rgba(0,0,0,0.3),0 14px 34px -18px rgba(0,0,0,0.7);--sombra-pop:0 2px 8px rgba(0,0,0,0.4),0 30px 70px -20px rgba(0,0,0,0.85);
--field:var(--hundido);--seg-on:rgba(255,255,255,0.14);--tab-on:var(--lime);--tab-on-ink:#0b2a12;--tab-n:#0b2a12;--tab-n-ink:var(--lime);--danger-wash:rgba(248,113,113,0.14);
--btn-2:rgba(255,255,255,0.05);--rp-borde-punto:#06161c;--rp-sobre-tono:#06161c}
html:has(.rpo),body:has(.rpo){background:var(--ground)!important;margin:0}
html:has(.rpo) ::-webkit-scrollbar{width:10px;height:10px}
html:has(.rpo) ::-webkit-scrollbar-track{background:transparent}
html:has(.rpo) ::-webkit-scrollbar-thumb{background:rgba(var(--ink-rgb),0.18);background-clip:content-box;border:2px solid transparent;border-radius:99px}
html:has(.rpo) ::-webkit-scrollbar-thumb:hover{background:rgba(var(--ink-rgb),0.3);background-clip:content-box}
html:has(.rpo) ::selection{background:rgba(var(--lime-rgb),0.3);color:inherit}
.rpo{--sans:var(--font-sans),"Barlow",system-ui,-apple-system,"Segoe UI",sans-serif;--serif:var(--font-serif),"Barlow Condensed","Arial Narrow",sans-serif;
min-height:100vh;box-sizing:border-box;padding:34px 40px 80px;background:var(--ground);color:var(--ink);font-family:var(--sans);font-size:14px;line-height:1.45;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
.rpo-in{max-width:1408px}
.rpo-titulo{margin:0 0 22px;font-family:var(--serif);font-weight:700;text-transform:uppercase;letter-spacing:0.07em;font-size:34px;line-height:1.05;color:var(--ink)}
.rpo-nota{margin:0;color:var(--txt-2);font-size:14px}
.rpo button,.rpo input,.rpo a{font-family:inherit;-webkit-tap-highlight-color:transparent}
.rpo button{transition:background 140ms,border-color 140ms,box-shadow 140ms,color 140ms,opacity 140ms,transform 80ms}
.rpo button:active:not(:disabled){transform:translateY(1px)}
.rpo button:disabled{opacity:0.45;cursor:not-allowed!important}
.rpo button:focus-visible,.rpo a:focus-visible{outline:2px solid var(--lime-edge);outline-offset:2px}
.rpo input{transition:border-color 140ms,box-shadow 140ms}
.rpo input:hover:not(:focus){border-color:var(--ink-4)!important}
.rpo input:focus{border-color:var(--ink)!important;box-shadow:var(--foco)}
.rpo input::placeholder{color:var(--ink-4)}
.rpo [role="menuitem"]:hover:not(:disabled){background:rgba(var(--ink-rgb),0.05)!important}
.rpo [role="menu"]{animation:rpo-pop 140ms ease}
@keyframes rpo-pop{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}
@keyframes rpo-sube{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes rpo-fondo{from{opacity:0}to{opacity:1}}
/* Calendario: el mismo de MyBox */
.dp{position:relative;display:block;min-width:0}
.dp-trigger{display:flex;align-items:center;gap:8px;width:100%;height:42px;padding:0 12px;box-sizing:border-box;cursor:pointer;white-space:nowrap;text-align:left;font-size:14px;font-weight:500;background:var(--field);border:1px solid var(--line-strong);border-radius:8px;color:var(--ink);overflow:hidden;text-overflow:ellipsis}
.dp-trigger:hover{border-color:var(--ink-4)}
.dp-trigger.dp-vacio{color:var(--ink-4)}
.dp-icono{width:15px;height:15px;flex-shrink:0;opacity:0.6}
.dp-pop{position:absolute;top:calc(100% + 6px);left:0;z-index:50;background:var(--pop);border:1px solid var(--line-strong);border-radius:18px;padding:14px;box-shadow:var(--sombra-pop);width:300px;max-width:calc(100vw - 28px);box-sizing:border-box;animation:rpo-pop 140ms ease}
.dp-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
.dp-mes{font-family:var(--serif);text-transform:uppercase;letter-spacing:0.1em;font-size:14px;font-weight:700}
.dp-navs{display:flex;gap:4px}
.dp-nav{width:30px;height:30px;border:none;border-radius:999px;background:transparent;color:var(--txt-2);font-size:15px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.dp-nav:hover{background:rgba(var(--ink-rgb),0.07);color:var(--ink)}
.dp-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px}
.dp-dow{text-align:center;font-family:var(--serif);text-transform:uppercase;font-size:11.5px;font-weight:600;color:var(--txt-3);padding:6px 0}
.dp-dia{position:relative;height:36px;border:none;border-radius:10px;background:transparent;color:var(--ink);font-size:14px;font-variant-numeric:tabular-nums;cursor:pointer}
.dp-dia:hover{background:rgba(var(--ink-rgb),0.07)}
.dp-dia.hoy{box-shadow:inset 0 0 0 1.5px var(--line-strong);font-weight:600}
.dp-dia.sel{background:var(--lime);color:#0b2a12;font-weight:600;box-shadow:none}
.dp-foot{display:flex;justify-content:space-between;margin-top:10px;padding-top:10px;border-top:1px solid var(--line)}
.dp-accion{background:none;border:none;padding:0;cursor:pointer;font-family:var(--serif);text-transform:uppercase;letter-spacing:0.09em;font-size:12px;font-weight:600;color:var(--txt-2)}
.dp-accion:hover{color:var(--ink)}
/* Avisos y confirmaciones */
.rpo-avisos{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:9999;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none;width:max-content;max-width:calc(100vw - 28px)}
.rpo-aviso{pointer-events:auto;display:flex;align-items:center;gap:10px;max-width:460px;padding:11px 18px 11px 14px;border-radius:999px;border:1px solid var(--line-strong);background:var(--pop);color:var(--ink);box-shadow:var(--sombra-pop);font-size:13.5px;font-weight:500;line-height:1.35;text-align:left;cursor:pointer;animation:rpo-sube 200ms ease}
.rpo-aviso i{width:8px;height:8px;border-radius:99px;flex-shrink:0;background:var(--lime-edge)}
.rpo-aviso.error i{background:var(--danger)}
.rpo-aviso.warn i{background:var(--warn)}
.rpo-aviso.info i{background:var(--info)}
.rpo-dlg-fondo{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:20px;background:var(--scrim);animation:rpo-fondo 140ms ease}
.rpo-dlg{width:100%;max-width:440px;box-sizing:border-box;padding:24px 26px 22px;border-radius:18px;background:var(--pop);border:1px solid var(--line-strong);box-shadow:var(--sombra-pop);animation:rpo-sube 180ms ease}
.rpo-dlg h3{margin:0 0 10px;font-family:var(--serif);text-transform:uppercase;letter-spacing:0.08em;font-size:17px;font-weight:700;color:var(--ink)}
.rpo-dlg p{margin:0;font-size:14px;line-height:1.55;color:var(--txt-2);white-space:pre-wrap;word-break:break-word}
.rpo-dlg-pie{display:flex;justify-content:flex-end;gap:10px;margin-top:22px}
.rpo-b{height:40px;padding:0 20px;border-radius:999px;border:1px solid var(--line-strong);background:var(--btn-2);color:var(--ink);font-family:var(--serif)!important;text-transform:uppercase;letter-spacing:0.09em;font-size:13.5px;font-weight:600;cursor:pointer;white-space:nowrap}
.rpo-b:hover{border-color:var(--ink-4)}
.rpo-b.si{background:linear-gradient(180deg,#a4f35f 0%,var(--lime) 45%,#78d927 100%);border-color:var(--lime-deep);color:#0b2a12;box-shadow:inset 0 1px 0 rgba(255,255,255,0.45),0 6px 16px -8px rgba(104,196,28,0.85)}
.rpo-b.rojo{background:var(--danger-wash);border-color:color-mix(in srgb,var(--danger) 40%,transparent);color:var(--danger);box-shadow:none}
@media(max-width:900px){.rpo{padding:18px 18px 40px}.rpo-titulo{font-size:26px;margin-bottom:16px}.rpo input,.dp-trigger{font-size:16px!important}}
@media(prefers-reduced-motion:reduce){.rpo *,.rpo-dlg-fondo,.rpo-dlg{animation:none!important;transition:none!important}}
`;
