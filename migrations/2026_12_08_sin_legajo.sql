-- 08/12/2026: "Va sin legajo", marcado a mano por operación. La op no exige DSI ni factura del courier
-- para cerrarse y sale de Pendiente de documentación (Entregas) y de la documentación del vuelo.
alter table public.operations add column if not exists sin_legajo_at timestamptz;
comment on column public.operations.sin_legajo_at is 'Va sin legajo (08/12/2026): marcado a mano desde el admin. La operación no exige DSI ni factura del courier para cerrarse y sale de Pendiente de documentación.';
-- operations tiene SELECT por columna para clientes y agentes: toda columna nueva lleva su grant.
grant select (sin_legajo_at) on public.operations to authenticated, anon;
