// Recordatorio de pago por el bot (01/12/2026): qué plantilla va y con qué datos.
//
// Regla de Bautista: al cliente nunca se le avisa que el total en pesos bajó. Si el dólar bajó (o quedó
// igual) desde el último total en pesos que se le pasó, el recordatorio va SIN monto (plantilla
// recordatorio_pago): sigue valiendo el número que ya tiene y la diferencia queda a favor de Argencargo.
// Si el dólar subió, va con el total actualizado y la cuenta (plantilla ri_saldo_pendiente), y ese pasa a
// ser el último total informado. Si nunca se le pasó un total en pesos, también va con el total.
//
//   op:     { operation_code, description, sent_notifications, clients: { first_name } }
//   saldo:  saldo en USD · tc: dólar del momento · lineas: [cvu, alias, titular]
export const PLANTILLA_SIN_MONTO = "recordatorio_pago";
export const PLANTILLA_CON_MONTO = "ri_saldo_pendiente";
export const PLANTILLAS_RECORDATORIO = [PLANTILLA_SIN_MONTO, PLANTILLA_CON_MONTO];

export function armarRecordatorioPago({ op, saldo, tc, lineas }) {
  const sn = op.sent_notifications || {};
  const ars = Math.round(Number(saldo || 0) * Number(tc || 0));
  // Último total en pesos que recibió el cliente: el de un recordatorio anterior o el del aviso de cobro.
  const informado = Number(sn.wa_pago_ars || sn.wa_ri_cobro_ars || 0);
  const nombre = op.clients?.first_name || "Hola";
  const carga = op.description ? `${op.description} (${op.operation_code})` : op.operation_code;
  if (informado > 0 && ars <= informado) return { plantilla: PLANTILLA_SIN_MONTO, params: [nombre, carga], ars, informado, conMonto: false };
  const l = [...(lineas || [])]; while (l.length < 3) l.push("Argencargo");
  return { plantilla: PLANTILLA_CON_MONTO, params: [nombre, carga, `$ ${ars.toLocaleString("es-AR")}`, l[0], l[1], l[2]], ars, informado, conMonto: true };
}

// Las tres líneas de la cuenta para transferir, como las arma el aviso de cobro.
export const lineasCuenta = (cuenta) => {
  const l = [...String(cuenta?.payment_alias || "").split(/\s*[·|,]\s*/).map((x) => x.trim()).filter(Boolean), cuenta?.payment_titular ? `Titular: ${cuenta.payment_titular}` : ""].filter(Boolean);
  while (l.length < 3) l.push("Argencargo");
  return l;
};
