-- 03/12/2026 · Transferencia a courier asignada a un vuelo. La CC financiera guarda a qué vuelo
-- corresponde el egreso; el costo real sigue saliendo de los impuestos del vuelo / de cada operación,
-- no de este movimiento. Aplicado en producción.
alter table cc_solfin_movements add column if not exists flight_id uuid references flights(id) on delete set null;
create index if not exists cc_solfin_movements_flight_id_idx on cc_solfin_movements(flight_id) where flight_id is not null;
