-- Reparto · asignaciones (15/12/2026)
-- La oficina puede darle un envío (o un retiro) a un repartidor en particular desde Admin → Reparto.
-- Lo asignado lo ve solo ese repartidor en su app, arriba de todo y ya tildado; lo que no tiene dueño
-- lo siguen viendo todos, como antes. Una fila por envío: reasignar pisa al repartidor anterior.
-- Se borra sola cuando el envío se entrega.

create table if not exists public.reparto_asignaciones (
  base text not null check (base in ('argencargo', 'mybox', 'retiro')),
  operation_id uuid not null,
  repartidor_id uuid not null references public.repartidores(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (base, operation_id)
);
create index if not exists reparto_asignaciones_repartidor on public.reparto_asignaciones (repartidor_id);

-- Como el resto de las tablas de reparto: sin policies, solo entra el servidor (service_role).
alter table public.reparto_asignaciones enable row level security;
