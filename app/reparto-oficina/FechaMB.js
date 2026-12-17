"use client";
// Calendario del panel de MyBox (copia de ~/mybox/app/admin/DatePicker.js, sin lo que acá no se usa).
// Los estilos (.dp-…) están en ./tema.js.
import { useEffect, useRef, useState } from "react";

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const DIAS = ["L", "M", "M", "J", "V", "S", "D"];
const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const hoyISO = () => { const n = new Date(); return iso(n.getFullYear(), n.getMonth(), n.getDate()); };

export default function FechaMB({ value, onChange, placeholder = "Fecha" }) {
  const [open, setOpen] = useState(false);
  const [vista, setVista] = useState(() => { const b = value ? new Date(value + "T00:00:00") : new Date(); return { y: b.getFullYear(), m: b.getMonth() }; });
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const fuera = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const tecla = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", tecla); };
  }, [open]);
  useEffect(() => { if (value) { const d = new Date(value + "T00:00:00"); setVista({ y: d.getFullYear(), m: d.getMonth() }); } }, [value, open]);

  const label = value ? (() => { const [y, m, d] = value.split("-"); return `${d}/${m}/${y}`; })() : null;
  const offset = (new Date(vista.y, vista.m, 1).getDay() + 6) % 7, diasEnMes = new Date(vista.y, vista.m + 1, 0).getDate();
  const celdas = [...Array(offset).fill(null), ...Array.from({ length: diasEnMes }, (_, i) => i + 1)];
  const hoy = hoyISO();
  const mover = (delta) => setVista((v) => { const m = v.m + delta; return m < 0 ? { y: v.y - 1, m: 11 } : m > 11 ? { y: v.y + 1, m: 0 } : { ...v, m }; });

  return (
    <div className="dp" ref={ref}>
      <button type="button" className={`dp-trigger${value ? "" : " dp-vacio"}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="dp-icono" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>
        {label || placeholder}
      </button>
      {open && (
        <div className="dp-pop" role="dialog" aria-label="Elegir fecha">
          <div className="dp-head">
            <span className="dp-mes">{MESES[vista.m]} {vista.y}</span>
            <span className="dp-navs">
              <button type="button" className="dp-nav" aria-label="Mes anterior" onClick={() => mover(-1)}>‹</button>
              <button type="button" className="dp-nav" aria-label="Mes siguiente" onClick={() => mover(1)}>›</button>
            </span>
          </div>
          <div className="dp-grid">
            {DIAS.map((d, i) => <span key={`d${i}`} className="dp-dow">{d}</span>)}
            {celdas.map((d, i) => {
              if (d === null) return <span key={`v${i}`} />;
              const k = iso(vista.y, vista.m, d);
              return <button type="button" key={d} className={`dp-dia${value === k ? " sel" : ""}${hoy === k ? " hoy" : ""}`} onClick={() => { onChange(k); setOpen(false); }}>{d}</button>;
            })}
          </div>
          <div className="dp-foot"><button type="button" className="dp-accion" onClick={() => { onChange(hoy); setOpen(false); }}>Hoy</button></div>
        </div>
      )}
    </div>
  );
}
