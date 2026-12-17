// Reparto para abrir desde el admin de MyBox (17/12/2026): la misma pantalla de Admin → Reparto, sola y
// pintada con el sistema de MyBox. Carga sus dos letras (Barlow y Barlow Condensed) y aplica el modo
// claro u oscuro antes de pintar (viene en ?tema=), así no parpadea.
import { Barlow, Barlow_Condensed } from "next/font/google";

const sans = Barlow({ subsets: ["latin"], variable: "--font-sans", display: "swap", weight: ["400", "500", "600", "700"] });
const serif = Barlow_Condensed({ subsets: ["latin"], variable: "--font-serif", display: "swap", weight: ["500", "600", "700"] });

export const metadata = { title: "Reparto", robots: { index: false, follow: false } };

const TEMA = `try{if(new URLSearchParams(location.search).get("tema")==="oscuro")document.documentElement.setAttribute("data-tema","oscuro")}catch(_){}`;

export default function RepartoOficinaLayout({ children }) {
  return (
    <div className={`${sans.variable} ${serif.variable}`} style={{ display: "contents" }}>
      <script dangerouslySetInnerHTML={{ __html: TEMA }} />
      {children}
    </div>
  );
}
