-- Movimientos de UPS (11/12/2026): cuándo se revisó por última vez el seguimiento del vuelo, pegando
-- movimientos o marcando "No hubo movimientos". Lo usa solo el listado del admin para saber qué vuelos
-- ya se miraron hoy.
alter table flights add column if not exists ups_revisado_at timestamptz;
