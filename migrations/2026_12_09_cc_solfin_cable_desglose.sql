-- Cable China cargado a mano en la CC de la financiera: se guarda el desglose (monto girado, % y gasto
-- fijo) para poder corregirlo después. Los cables de una gestión de pago siguen leyendo el desglose
-- de payment_management.
alter table cc_solfin_movements
  add column if not exists cable_monto_usd numeric,
  add column if not exists cable_pct numeric,
  add column if not exists cable_fijo_usd numeric;
