// Variables usadas y nunca declaradas. La sintaxis está bien (esbuild no se queja) y recién rompe
// al ejecutarse esa línea: en una pantalla del cliente es el cartel "Application error".
// Uso:  node scripts/check-undef.cjs                      → toda la app
//       node scripts/check-undef.cjs app/portal/page.js   → solo esos archivos
const fs = require("fs"), os = require("os"), path = require("path");
const { execFileSync } = require("child_process");
const acorn = require("acorn");
const scope = require("eslint-scope");

const GLOBALES = new Set(("window document navigator console fetch localStorage sessionStorage setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame Promise Math JSON Date Object Array String Number Boolean RegExp Error TypeError RangeError SyntaxError Map Set WeakMap WeakSet Symbol Intl URL URLSearchParams FormData Blob File FileReader Image Audio alert confirm prompt escape unescape atob btoa encodeURIComponent decodeURIComponent encodeURI decodeURI parseInt parseFloat isNaN isFinite undefined NaN Infinity process Buffer require module exports __dirname globalThis location history crypto performance AbortController AbortSignal Headers Request Response TextEncoder TextDecoder Uint8Array Uint16Array Uint32Array Int32Array Float32Array Float64Array ArrayBuffer DataView IntersectionObserver ResizeObserver MutationObserver CustomEvent Event KeyboardEvent MouseEvent HTMLElement HTMLInputElement HTMLTextAreaElement Element Node getComputedStyle matchMedia structuredClone queueMicrotask Notification BroadcastChannel WebSocket Worker XMLHttpRequest DOMParser screen innerWidth innerHeight scrollTo scrollY addEventListener removeEventListener dispatchEvent BigInt Reflect Proxy OffscreenCanvas createImageBitmap ClipboardItem EventSource ReadableStream WritableStream TransformStream CompressionStream DecompressionStream speechSynthesis SpeechSynthesisUtterance visualViewport devicePixelRatio Path2D DOMException self caches indexedDB chrome arguments Function WebAssembly getSelection PointerEvent TouchEvent DataTransfer HTMLCanvasElement HTMLImageElement CSS setImmediate clearImmediate AggregateError WeakRef Uint8ClampedArray Int8Array Int16Array ImageData MediaRecorder MediaStream PerformanceObserver reportError").split(/\s+/));

const lista = (patrones) => execFileSync("git", ["ls-files", ...patrones], { encoding: "utf8" }).split("\n").filter(Boolean);
const archivos = process.argv.length > 2 ? process.argv.slice(2) : lista(["app/**/*.js", "app/*.js", "lib/**/*.js"]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "undef-"));
// esbuild saca el JSX; lo que queda es JavaScript que acorn puede leer.
execFileSync("npx", ["--yes", "esbuild", ...archivos, "--loader:.js=jsx", "--jsx=automatic", "--format=esm", "--target=esnext", `--outdir=${tmp}`, "--outbase=.", "--log-level=error"], { stdio: ["ignore", "ignore", "inherit"] });

let total = 0;
for (const f of archivos) {
  const salida = path.join(tmp, f);
  if (!fs.existsSync(salida)) continue;
  const codigo = fs.readFileSync(salida, "utf8");
  const ast = acorn.parse(codigo, { ecmaVersion: "latest", sourceType: "module", locations: true, ranges: true });
  const sm = scope.analyze(ast, { ecmaVersion: 2022, sourceType: "module" });
  const vistos = new Map();
  for (const r of sm.globalScope.through) {
    const n = r.identifier.name;
    if (GLOBALES.has(n)) continue;
    // la función con nombre que lo contiene, para ubicarlo en el archivo original
    let sc = r.from, fn = "";
    while (sc) { const b = sc.block; if (b && b.type === "FunctionDeclaration" && b.id) { fn = b.id.name; break; } sc = sc.upper; }
    const k = `${n}${fn ? ` (en ${fn})` : ""}`;
    vistos.set(k, (vistos.get(k) || 0) + 1);
  }
  if (vistos.size) { total += vistos.size; console.log(`${f}: ${[...vistos].map(([n, c]) => `${n} ×${c}`).join(", ")}`); }
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(total ? `\n${total} sin declarar` : `OK · ${archivos.length} archivos, nada sin declarar`);
process.exit(total ? 1 : 0);
