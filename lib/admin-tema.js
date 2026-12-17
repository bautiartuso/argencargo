// Tema del panel de Argencargo (vidrio oscuro, campos, tablas). Vivía en app/admin/page.js; se separó el
// 17/12/2026 para que la pantalla de Reparto que se abre desde MyBox (app/reparto-oficina) use el mismo.
export const AC_THEME_CSS=`:root{--vh100:100vh;--vw100:100vw}
html.ac-z90{--vh100:calc(100vh / .9);--vw100:calc(100vw / .9)}
/* El panel mide ventana ÷ 0,9 y se escala al 90 % con transform (no con zoom: bajo zoom los
   position:fixed de los modales y el propio panel quedaban al 90 % de la ventana y asomaba una
   franja). Los fixed de adentro toman el panel como referencia, o sea la ventana entera. */
html.ac-z90 .ac-admin-root{transform:scale(.9);transform-origin:0 0}
html.ac-z90,html.ac-z90 body,body:has(.ac-admin-root){background:#0A1628;overflow:hidden}
/* fill-mode backwards, no both: con "both" Chrome deja el transform final como matriz identidad (no
   "none") y el elemento pasa a ser el marco de los position:fixed de adentro: los modales se
   centraban en el medio del contenido en vez de la ventana (CC Financiera, 26/10/2026). */
@keyframes ac-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes ac-glow{0%,100%{transform:translate(0,0)}50%{transform:translate(30px,-24px)}}
.ac-in{animation:ac-in .5s cubic-bezier(.2,.8,.2,1) backwards}
.ac-glass{background:linear-gradient(160deg,rgba(255,255,255,0.085),rgba(255,255,255,0.028));border:1px solid rgba(255,255,255,0.13);box-shadow:inset 0 1px 0 rgba(255,255,255,0.15),0 18px 44px rgba(0,0,0,0.3);border-radius:20px;transition:border-color .25s,box-shadow .25s}
.ac-glass:hover{border-color:rgba(255,255,255,0.19)}
.ac-glass-in{background:linear-gradient(160deg,rgba(255,255,255,0.06),rgba(255,255,255,0.02));border:1px solid rgba(255,255,255,0.1);box-shadow:inset 0 1px 0 rgba(255,255,255,0.08)}
/* Sin backdrop-filter en tarjetas ni paneles: un contenedor con blur pasa a ser el marco de los
   position:fixed que tiene adentro y los modales quedaban recortados (Costos del contenedor,
   26/10/2026). El blur queda solo para la caja de un modal o desplegable (hijo directo del overlay). */
/* Fondo del área de trabajo: dos resplandores suaves (dorado y azul) */
.ac-admin-main{background:radial-gradient(900px 520px at 88% -8%,rgba(232,208,152,0.075),transparent 60%),radial-gradient(760px 520px at -6% 70%,rgba(96,165,250,0.06),transparent 55%)}
/* Entrada de cada pantalla: los bloques aparecen en cascada */
.ac-admin-main-inner>*{animation:ac-in .5s cubic-bezier(.2,.8,.2,1) backwards}
.ac-admin-main-inner>*:nth-child(2){animation-delay:50ms}.ac-admin-main-inner>*:nth-child(3){animation-delay:100ms}.ac-admin-main-inner>*:nth-child(4){animation-delay:150ms}.ac-admin-main-inner>*:nth-child(5){animation-delay:200ms}.ac-admin-main-inner>*:nth-child(n+6){animation-delay:240ms}
.ac-admin-main-inner>div>*{animation:ac-in .5s cubic-bezier(.2,.8,.2,1) backwards}
.ac-admin-main-inner>div>*:nth-child(2){animation-delay:60ms}.ac-admin-main-inner>div>*:nth-child(3){animation-delay:120ms}.ac-admin-main-inner>div>*:nth-child(4){animation-delay:180ms}.ac-admin-main-inner>div>*:nth-child(5){animation-delay:240ms}.ac-admin-main-inner>div>*:nth-child(n+6){animation-delay:280ms}
/* Paneles armados con estilos en línea: el mismo vidrio (sin blur, por rendimiento). El navegador
   serializa los estilos con espacios: rgba(255, 255, 255, 0.028). */
.ac-admin-main div[style*="background: rgba(255, 255, 255, 0.02"],.ac-admin-main div[style*="background: rgba(255, 255, 255, 0.03"],.ac-admin-main div[style*="background: rgba(255, 255, 255, 0.04"][style*="border-radius: 1"],.ac-admin-main div[style*="background: rgba(255, 255, 255, 0.05"][style*="border-radius: 1"],.ac-admin-main section[style*="background: rgba(255, 255, 255, 0.0"],.ac-admin-main div[style*="background: linear-gradient(rgba(255, 255, 255, 0.05)"],.ac-admin-main div[style*="background: linear-gradient(rgba(255, 255, 255, 0.04)"],.ac-admin-main div[style*="background: linear-gradient(rgba(255, 255, 255, 0.03)"]{background:linear-gradient(160deg,rgba(255,255,255,0.08),rgba(255,255,255,0.028))!important;border-color:rgba(255,255,255,0.13)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,0.1)}
.ac-admin-main div[style*="background: rgba(0, 0, 0, 0.1"],.ac-admin-main div[style*="background: rgba(0, 0, 0, 0.2"],.ac-admin-main div[style*="background: rgba(0, 0, 0, 0.3"]{box-shadow:inset 0 1px 0 rgba(255,255,255,0.05),inset 0 0 0 1px rgba(255,255,255,0.02)}
/* Filas de listas: resaltado al pasar */
.ac-admin-main div[style*="cursor: pointer"][style*="border-bottom"],.ac-admin-main div[style*="cursor: pointer"][style*="border-top"],.ac-admin-main div[role="button"]{transition:background .15s,border-color .15s}
.ac-admin-main div[style*="cursor: pointer"][style*="border-bottom"]:hover,.ac-admin-main div[style*="cursor: pointer"][style*="border-top"]:hover,.ac-admin-main div[role="button"]:hover{background:rgba(255,255,255,0.05)!important}
/* Modales y menúes desplegables: vidrio oscuro. El blur solo cuando la caja cuelga directo de un
   overlay fixed (si lo tuviera un panel común, recortaría los modales que abre adentro). */
div[style*="linear-gradient(rgb(20, 32, 56), rgb(15, 26, 45))"],div[style*="linear-gradient(rgb(20, 32, 56) 0%, rgb(15, 26, 45)"]{background:linear-gradient(165deg,rgba(26,40,70,0.96),rgba(12,22,40,0.98))!important;box-shadow:inset 0 1px 0 rgba(255,255,255,0.16),0 30px 80px rgba(0,0,0,0.6)!important;animation:ac-in .22s cubic-bezier(.2,.8,.2,1) backwards}
div[style*="background: rgb(20, 32, 56)"],div[style*="background: rgb(15, 26, 45)"],div[style*="background: rgb(22, 36, 58)"]{background:rgba(20,32,56,0.96)!important;border-color:rgba(255,255,255,0.15)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,0.12),0 20px 50px rgba(0,0,0,0.5)!important;animation:ac-in .18s cubic-bezier(.2,.8,.2,1) backwards}
div[style*="position: fixed"]>div[style*="linear-gradient(rgb(20, 32, 56)"],div[style*="position: fixed"]>div[style*="background: rgb(20, 32, 56)"],div[style*="position: fixed"]>div[style*="background: rgb(15, 26, 45)"],div[style*="position: fixed"]>div[style*="background: rgb(22, 36, 58)"]{background:rgba(20,32,56,0.86)!important;backdrop-filter:blur(22px) saturate(140%);-webkit-backdrop-filter:blur(22px) saturate(140%)}
/* Tablas y listas */
.ac-admin-main table{border-collapse:separate!important;border-spacing:0}
.ac-admin-main thead th{font-size:10px!important;letter-spacing:.08em!important;text-transform:uppercase!important;font-weight:800!important;color:rgba(255,255,255,0.42)!important}
.ac-admin-main tbody tr{transition:background .15s}
.ac-admin-main tbody tr:hover{background:rgba(255,255,255,0.045)!important}
/* Campos de texto y búsquedas */
.ac-admin-main input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=color]):not([style*="background: transparent"]):not([style*="background: #fff"]):not([style*="background: white"]):not([style*="color: #0"]):not([style*="color: #1"]):not([style*="#ff6b6b"]):not([style*="#f87171"]):not([style*="#ef4444"]),.ac-admin-main textarea:not([style*="background: #fff"]),.ac-admin-main select{background:rgba(0,0,0,0.24)!important;border:1px solid rgba(255,255,255,0.12)!important;border-radius:10px!important;box-shadow:inset 0 1px 3px rgba(0,0,0,0.35);transition:border-color .15s,box-shadow .15s,background .15s}
.ac-admin-main input:focus,.ac-admin-main textarea:focus,.ac-admin-main select:focus{border-color:rgba(232,208,152,0.6)!important;box-shadow:0 0 0 3px rgba(232,208,152,0.14),inset 0 1px 3px rgba(0,0,0,0.35)!important;outline:none!important}
.ac-admin-main input::placeholder,.ac-admin-main textarea::placeholder{color:rgba(255,255,255,0.35)}
/* Botones: respuesta al toque */
.ac-admin-main button{transition:transform .12s,box-shadow .2s,background .15s,border-color .15s,color .15s,opacity .15s}
.ac-admin-main button:active:not(:disabled){transform:scale(.97)}
/* Barras de scroll finas */
.ac-admin-main *::-webkit-scrollbar{width:8px;height:8px}
.ac-admin-main *::-webkit-scrollbar-thumb{background:rgba(255,255,255,0.14);border-radius:99px;border:2px solid transparent;background-clip:padding-box}
.ac-admin-main *::-webkit-scrollbar-thumb:hover{background:rgba(255,255,255,0.24);background-clip:padding-box}
.ac-admin-main *::-webkit-scrollbar-track{background:transparent}
@media(prefers-reduced-motion:reduce){.ac-in,.ac-admin-main-inner>*{animation:none!important}}
`;
