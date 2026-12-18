// Título de la pestaña del CRM (25/11/2026): antes heredaba el del sitio público ("Argencargo — Importá desde China").
// Desde el 18/12/2026 el CRM se instala como app propia (ícono navy con la etiqueta CRM), igual que el admin.
export const metadata = {
  title: { absolute: "ARGENCARGO | CRM" },
  robots: { index: false, follow: false },
  manifest: "/manifest-crm.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "AC CRM",
  },
  icons: {
    icon: [{ url: "/crm-icon.png", type: "image/png", sizes: "512x512" }],
    apple: [{ url: "/crm-icon.png", type: "image/png", sizes: "512x512" }],
    shortcut: "/crm-icon.png",
  },
};

export const viewport = {
  themeColor: "#0A1628",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function CrmLayout({ children }) {
  return children;
}
