-- Vuelo extraviado por el courier (09/12/2026): no llega nunca, así que no puede quedar "en tránsito"
-- ni pasar a "recibido". Con la fecha cargada sale de las listas de vuelos en curso y se muestra como
-- extraviado en el historial.
alter table flights add column if not exists extraviado_at timestamptz;
