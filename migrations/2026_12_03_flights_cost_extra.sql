-- Otro recargo suelto que cobra el agente en un vuelo (fuera de baterías, marca y sobrepeso).
alter table flights add column if not exists cost_extra_usd numeric not null default 0;
