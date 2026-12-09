-- Objetivos del vendedor (09/12/2026): nota del dueño sobre una operación que dio pérdida (el motivo).
-- La pérdida cuenta siempre: resta del limpio del mes como cualquier otra operación.
-- Se lee y se escribe solo desde /api/crm/objetivos, con la clave de servicio.
create table if not exists public.comision_ops (
  operation_id uuid primary key references public.operations(id) on delete cascade,
  nota text,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.comision_ops enable row level security;
revoke all on public.comision_ops from anon, authenticated;
-- La primera versión tenía una columna "cuenta" para sacar una pérdida de la comisión: se quitó el mismo día.
alter table public.comision_ops drop column if exists cuenta;
