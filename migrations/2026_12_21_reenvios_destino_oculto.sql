-- Reenvíos: depósitos destino que ya no se ofrecen como atajo (el historial queda).
alter table forward_requests add column if not exists destino_oculto boolean not null default false;
