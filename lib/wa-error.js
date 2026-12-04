// Traduce el motivo con el que Meta rechaza un WhatsApp del bot a algo que se entienda.
export function motivoWaFallo(error) {
  const e = String(error || "").toLowerCase();
  if (!e) return "";
  if (e.includes("payment")) return "Meta no pudo cobrar: hay un pago atrasado en la cuenta de WhatsApp";
  if (e.includes("undeliverable")) return "el número no tiene WhatsApp o no lo puede recibir";
  if (e.includes("re-engagement")) return "pasaron más de 24 h desde su último mensaje";
  if (e.includes("experiment")) return "Meta no lo entregó a este número";
  if (e.includes("healthy ecosystem") || e.includes("marketing")) return "Meta limitó los mensajes a este número";
  return String(error).slice(0, 120);
}
export const waFalloEsPago = (error) => String(error || "").toLowerCase().includes("payment");
