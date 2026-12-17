"use client";
import { useEffect, useState } from "react";

// ═══════════════════════════════════════════════════════════════════
// Toast system — pubsub module-level + <ToastStack/> component
// ═══════════════════════════════════════════════════════════════════
let nextId = 0;
const listeners = new Set();

export function toast(msg, variant = "success", opts = {}) {
  const t = {
    id: ++nextId,
    msg,
    variant,
    duration: opts.duration ?? (variant === "error" ? 5000 : 3500),
  };
  listeners.forEach((l) => l(t));
  return t.id;
}
toast.success = (m, o) => toast(m, "success", o);
toast.error = (m, o) => toast(m, "error", o);
toast.info = (m, o) => toast(m, "info", o);
toast.warn = (m, o) => toast(m, "warn", o);

// Para una pantalla que dibuja sus propios avisos (Reparto abierto desde MyBox): recibe cada toast
// { id, msg, variant, duration }. Devuelve cómo dejar de escuchar.
export function onToast(cb) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export function ToastStack() {
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    const cb = (t) => {
      setToasts((prev) => [...prev, t]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((x) => x.id !== t.id));
      }, t.duration);
    };
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  }, []);

  const variants = {
    success: { border: "rgba(34,197,94,0.45)", bar: "#22c55e", bg: "rgba(34,197,94,0.12)", icon: "✓" },
    error:   { border: "rgba(239,68,68,0.45)", bar: "#ef4444", bg: "rgba(239,68,68,0.12)", icon: "✕" },
    warn:    { border: "rgba(251,191,36,0.45)", bar: "#fbbf24", bg: "rgba(251,191,36,0.14)", icon: "!" },
    info:    { border: "rgba(184,149,106,0.45)", bar: "#E8D098", bg: "rgba(184,149,106,0.12)", icon: "●" },
  };

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes ac_toast_in {
          from { opacity: 0; transform: translateY(16px) scale(0.96); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
      ` }} />
      <div
        style={{
          position: "fixed",
          bottom: 94, /* arriba del WA fab (56px + 20px padding + 18px gap) */
          right: 20,
          zIndex: 9999,
          display: "flex",
          flexDirection: "column",
          gap: 10,
          pointerEvents: "none",
          maxWidth: "calc(100vw - 40px)",
        }}
      >
        {toasts.map((t) => {
          const v = variants[t.variant] || variants.success;
          return (
            <div
              key={t.id}
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              style={{
                pointerEvents: "auto",
                cursor: "pointer",
                background: "linear-gradient(160deg, rgba(26,40,70,0.88), rgba(12,22,40,0.92))",
                backdropFilter: "blur(22px) saturate(150%)",
                WebkitBackdropFilter: "blur(22px) saturate(150%)",
                border: `1px solid ${v.border}`,
                borderLeft: `3px solid ${v.bar}`,
                borderRadius: 14,
                padding: "13px 18px 13px 14px",
                color: "#fff",
                fontSize: 13,
                fontWeight: 500,
                minWidth: 280,
                maxWidth: 420,
                display: "flex",
                alignItems: "center",
                gap: 12,
                boxShadow: "0 12px 32px rgba(0,0,0,0.4)",
                animation: "ac_toast_in 260ms cubic-bezier(0.34, 1.56, 0.64, 1)",
                letterSpacing: "0.005em",
                lineHeight: 1.4,
              }}
            >
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  color: v.bar,
                  width: 22,
                  height: 22,
                  borderRadius: "50%",
                  background: v.bg,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                {v.icon}
              </span>
              <span style={{ flex: 1 }}>{t.msg}</span>
            </div>
          );
        })}
      </div>
    </>
  );
}

// ═══════════════════════════════════════════════════════════════════
// Skeleton (shimmer animation)
// ═══════════════════════════════════════════════════════════════════
export function Skeleton({ w = "100%", h = 14, br = 6, style = {} }) {
  return (
    <span
      style={{
        display: "inline-block",
        width: typeof w === "number" ? `${w}px` : w,
        height: typeof h === "number" ? `${h}px` : h,
        borderRadius: br,
        background:
          "linear-gradient(90deg, rgba(255,255,255,0.03) 0%, rgba(184,149,106,0.08) 50%, rgba(255,255,255,0.03) 100%)",
        backgroundSize: "200% 100%",
        animation: "ac_shimmer 1.4s infinite linear",
        ...style,
      }}
    />
  );
}

export function SkeletonTable({ rows = 6, cols = 5, hideHeader = false }) {
  return (
    <div
      style={{
        background: "rgba(255,255,255,0.02)",
        borderRadius: 14,
        border: "1px solid rgba(255,255,255,0.06)",
        overflow: "hidden",
      }}
    >
      {!hideHeader && (
        <div
          style={{
            display: "flex",
            gap: 16,
            padding: "14px 16px",
            borderBottom: "1px solid rgba(255,255,255,0.06)",
            background: "rgba(0,0,0,0.25)",
          }}
        >
          {Array.from({ length: cols }).map((_, i) => (
            <div key={i} style={{ flex: 1 }}>
              <Skeleton w={`${40 + (i * 13) % 30}%`} h={10} br={4} />
            </div>
          ))}
        </div>
      )}
      {Array.from({ length: rows }).map((_, r) => (
        <div
          key={r}
          style={{
            display: "flex",
            gap: 16,
            padding: "14px 16px",
            borderBottom: r < rows - 1 ? "1px solid rgba(255,255,255,0.04)" : "none",
            alignItems: "center",
          }}
        >
          {Array.from({ length: cols }).map((_, c) => (
            <div key={c} style={{ flex: 1 }}>
              <Skeleton w={`${55 + ((r * 7 + c * 11) % 35)}%`} h={13} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function SkeletonCard({ h = 120 }) {
  return (
    <div
      style={{
        background: "rgba(255,255,255,0.025)",
        borderRadius: 16,
        border: "1px solid rgba(255,255,255,0.06)",
        padding: "1.5rem 1.75rem",
        marginBottom: 14,
      }}
    >
      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 14 }}>
        <Skeleton w={100} h={14} />
        <Skeleton w={120} h={18} br={999} />
      </div>
      <Skeleton w="60%" h={20} style={{ marginBottom: 18 }} />
      <div style={{ display: "flex", gap: 24 }}>
        <Skeleton w={80} h={34} />
        <Skeleton w={80} h={34} />
        <Skeleton w={120} h={34} />
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// WhatsApp floating widget
// ═══════════════════════════════════════════════════════════════════
export function WhatsAppFab({ phone = "5491125088580", message = "Hola Argencargo! 👋 Tengo una consulta." }) {
  const [hover, setHover] = useState(false);
  const href = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes ac_wa_pulse {
          0%   { box-shadow: 0 0 0 0 rgba(37,211,102,0.5), 0 8px 24px rgba(0,0,0,0.3); }
          70%  { box-shadow: 0 0 0 14px rgba(37,211,102,0), 0 8px 24px rgba(0,0,0,0.3); }
          100% { box-shadow: 0 0 0 0 rgba(37,211,102,0), 0 8px 24px rgba(0,0,0,0.3); }
        }
        .ac-wa-fab { bottom: 20px; right: 20px; }
        /* En mobile hay barra de navegación inferior: subir el FAB para no taparla. */
        @media (max-width: 768px) { .ac-wa-fab { bottom: 80px; right: 16px; } }
      `}} />
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Contactar por WhatsApp"
        className="ac-wa-fab"
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        style={{
          position: "fixed",
          zIndex: 9998,
          width: 56,
          height: 56,
          borderRadius: "50%",
          background: "linear-gradient(135deg, #25D366 0%, #128C7E 100%)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#fff",
          textDecoration: "none",
          animation: "ac_wa_pulse 2.2s infinite",
          transform: hover ? "scale(1.08)" : "scale(1)",
          transition: "transform 180ms cubic-bezier(0.34, 1.56, 0.64, 1)",
          cursor: "pointer",
        }}
      >
        <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/>
        </svg>
      </a>
    </>
  );
}

// ═══════════════════════════════════════════════════════════════════
// Empty states
// ═══════════════════════════════════════════════════════════════════
const emptyIcons = {
  box: (
    <>
      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
      <path d="M3.27 6.96 12 12.01l8.73-5.05" />
      <path d="M12 22.08V12" />
    </>
  ),
  users: (
    <>
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  inbox: (
    <>
      <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
      <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </>
  ),
  document: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </>
  ),
};

export function EmptyState({ icon = "box", title, description, cta, ctaOnClick }) {
  const paths = emptyIcons[icon] || emptyIcons.box;
  return (
    <div
      style={{
        padding: "3rem 1.5rem",
        textAlign: "center",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 4,
      }}
    >
      <div
        style={{
          width: 64,
          height: 64,
          borderRadius: "50%",
          background:
            "linear-gradient(135deg, rgba(184,149,106,0.1) 0%, rgba(184,149,106,0.02) 100%)",
          border: "1px solid rgba(184,149,106,0.18)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          marginBottom: 18,
        }}
      >
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#E8D098"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {paths}
        </svg>
      </div>
      <p
        style={{
          fontSize: 15,
          fontWeight: 600,
          color: "rgba(255,255,255,0.85)",
          margin: 0,
          letterSpacing: "-0.01em",
        }}
      >
        {title}
      </p>
      {description && (
        <p
          style={{
            fontSize: 12.5,
            color: "rgba(255,255,255,0.45)",
            margin: "4px 0 0",
            maxWidth: 380,
            lineHeight: 1.5,
          }}
        >
          {description}
        </p>
      )}
      {cta && ctaOnClick && (
        <button
          onClick={ctaOnClick}
          style={{
            marginTop: 18,
            padding: "9px 18px",
            fontSize: 13,
            fontWeight: 700,
            borderRadius: 10,
            cursor: "pointer",
            background: "linear-gradient(135deg, #B8956A 0%, #E8D098 50%, #B8956A 100%)",
            color: "#0A1628",
            border: "1px solid #A68456",
            boxShadow: "0 0 20px rgba(184,149,106,0.25)",
            letterSpacing: "0.02em",
            transition: "transform 150ms",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = "translateY(-1px)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = "none";
          }}
        >
          {cta}
        </button>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// Dialog system — confirmDialog / alertDialog promise-based.
// Reemplaza los confirm()/alert() nativos del navegador por modales
// con el estilo de la app (navy + dorado). Montar <DialogHost/> una
// vez (junto a <ToastStack/>); si no está montado, cae al nativo.
// ═══════════════════════════════════════════════════════════════════
let dialogPush = null;

export function confirmDialog(message, opts = {}) {
  return new Promise((resolve) => {
    if (!dialogPush) { resolve(typeof window !== "undefined" ? window.confirm(message) : false); return; }
    dialogPush({ type: "confirm", message: String(message ?? ""), resolve, ...opts });
  });
}

export function alertDialog(message, opts = {}) {
  return new Promise((resolve) => {
    if (!dialogPush) { if (typeof window !== "undefined") window.alert(message); resolve(true); return; }
    dialogPush({ type: "alert", message: String(message ?? ""), resolve, ...opts });
  });
}

// Pide un texto. Devuelve el string, o null si se cancela — misma semantica que prompt().
export function promptDialog(message, { defaultValue = "", ...opts } = {}) {
  return new Promise((resolve) => {
    if (!dialogPush) { resolve(typeof window !== "undefined" ? window.prompt(message, defaultValue) : null); return; }
    dialogPush({ type: "prompt", message: String(message ?? ""), defaultValue, resolve, ...opts });
  });
}

// Lo mismo con los diálogos: quien se registra recibe cada pedido { type, message, title, confirmText,
// cancelText, resolve } y lo muestra a su manera. Reemplaza a <DialogHost/> en esa pantalla.
export function usarDialogos(fn) {
  dialogPush = fn;
  return () => { if (dialogPush === fn) dialogPush = null; };
}

export function DialogHost() {
  const [queue, setQueue] = useState([]);
  const [texto, setTexto] = useState("");
  const dlg = queue[0] || null;

  useEffect(() => {
    dialogPush = (d) => setQueue((p) => [...p, d]);
    return () => { dialogPush = null; };
  }, []);

  const close = (result) => {
    if (!dlg) return;
    dlg.resolve(result);
    setQueue((p) => p.slice(1));
  };

  // El input arranca con el valor sugerido cada vez que aparece un prompt nuevo.
  useEffect(() => { if (dlg?.type === "prompt") setTexto(dlg.defaultValue || ""); }, [dlg]);

  useEffect(() => {
    if (!dlg) return;
    // Enter lo maneja el botón con autoFocus (evita doble-fire keydown + click).
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); close(dlg.type !== "confirm"); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dlg]);

  if (!dlg) return null;

  const isPrompt = dlg.type === "prompt";
  const cerrarPrompt = (ok) => close(ok ? texto : null);
  const isConfirm = dlg.type === "confirm" || isPrompt;
  // Heurística: si el mensaje habla de eliminar/borrar/revocar, el CTA va en rojo.
  const danger = dlg.danger ?? /eliminar|borrar|revocar|rechazar/i.test(dlg.message.slice(0, 60));
  const GOLD_GRAD = "linear-gradient(135deg, #B8956A 0%, #E8D098 50%, #B8956A 100%)";
  const title = dlg.title || (isPrompt ? "" : isConfirm ? (danger ? "Confirmar acción" : "Confirmar") : "Aviso");

  return (
    <div
      onClick={() => close(!isConfirm)}
      style={{ position: "fixed", inset: 0, background: "rgba(4,10,22,0.72)", backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)", zIndex: 10000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, animation: "ac_dlg_bg_in 150ms ease-out" }}
    >
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes ac_dlg_bg_in { from { opacity: 0; } to { opacity: 1; } }
        @keyframes ac_dlg_in { from { opacity: 0; transform: translateY(14px) scale(0.97); } to { opacity: 1; transform: translateY(0) scale(1); } }
      ` }} />
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ background: "linear-gradient(165deg, rgba(26,40,70,0.9), rgba(12,22,40,0.94))", backdropFilter: "blur(26px) saturate(150%)", WebkitBackdropFilter: "blur(26px) saturate(150%)", border: `1px solid ${danger ? "rgba(239,68,68,0.4)" : "rgba(255,255,255,0.16)"}`, borderRadius: 18, padding: "22px 24px", maxWidth: 480, width: "100%", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.16), 0 30px 80px rgba(0,0,0,0.65)", animation: "ac_dlg_in 180ms cubic-bezier(0.16,1,0.3,1)", fontFamily: "'Inter',system-ui,sans-serif" }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
          <div style={{ width: 34, height: 34, borderRadius: 10, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, background: danger ? "rgba(239,68,68,0.12)" : "rgba(184,149,106,0.12)", border: `1px solid ${danger ? "rgba(239,68,68,0.3)" : "rgba(184,149,106,0.3)"}` }}>
            {danger ? "🗑" : isPrompt ? "✏️" : isConfirm ? "❓" : "💬"}
          </div>
          <h3 style={{ fontSize: 15.5, fontWeight: 700, color: "#fff", margin: 0, letterSpacing: "-0.01em" }}>{title || dlg.message}</h3>
        </div>
        {!(isPrompt && !dlg.title) && (
          <div style={{ fontSize: 13.5, color: "rgba(255,255,255,0.78)", lineHeight: 1.6, whiteSpace: "pre-wrap", maxHeight: "55vh", overflowY: "auto", wordBreak: "break-word" }}>
            {dlg.message}
          </div>
        )}
        {isPrompt && (
          <input
            autoFocus
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); cerrarPrompt(true); } }}
            placeholder={dlg.placeholder || ""}
            style={{ width: "100%", marginTop: 14, padding: "11px 13px", fontSize: 13.5, boxSizing: "border-box", borderRadius: 10, border: "1px solid rgba(184,149,106,0.4)", background: "rgba(0,0,0,0.28)", color: "#fff", outline: "none", fontFamily: "inherit" }}
          />
        )}
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 20 }}>
          {isConfirm && (
            <button
              onClick={() => (isPrompt ? cerrarPrompt(false) : close(false))}
              style={{ padding: "10px 18px", fontSize: 13, fontWeight: 600, borderRadius: 10, border: "1px solid rgba(255,255,255,0.12)", background: "transparent", color: "rgba(255,255,255,0.75)", cursor: "pointer", fontFamily: "inherit" }}
            >
              {dlg.cancelText || "Cancelar"}
            </button>
          )}
          <button
            autoFocus={!isPrompt}
            onClick={() => (isPrompt ? cerrarPrompt(true) : close(true))}
            style={{ padding: "10px 22px", fontSize: 13, fontWeight: 700, borderRadius: 10, cursor: "pointer", fontFamily: "inherit", letterSpacing: "0.02em", border: danger ? "1px solid rgba(239,68,68,0.5)" : "1px solid #A68456", background: danger ? "linear-gradient(135deg, rgba(239,68,68,0.9), rgba(220,38,38,0.9))" : GOLD_GRAD, color: danger ? "#fff" : "#0A1628", boxShadow: danger ? "0 0 20px rgba(239,68,68,0.25)" : "0 0 20px rgba(184,149,106,0.25)" }}
          >
            {dlg.confirmText || (isPrompt ? "Enviar" : isConfirm ? "Aceptar" : "Entendido")}
          </button>
        </div>
      </div>
    </div>
  );
}
