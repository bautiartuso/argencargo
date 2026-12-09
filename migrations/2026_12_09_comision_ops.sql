-- Objetivos del vendedor (09/12/2026): nota del dueño sobre una operación que dio pérdida y si esa
-- pérdida descuenta o no de la comisión (cuenta = false: se muestra pero no resta del limpio).
-- Se lee y se escribe solo desde /api/crm/objetivos, con la clave de servicio.
create table if not exists public.comision_ops (
  operation_id uuid primary key references public.operations(id) on delete cascade,
  nota text,
  cuenta boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.comision_ops enable row level security;
revoke all on public.comision_ops from anon, authenticated;
