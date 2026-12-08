-- Itinerario del buque (08/12/2026): escalas con hora real de llegada y salida, y las que faltan
-- con su hora estimada, por buque (IMO). El mapa del portal dibuja con esto el recorrido real.
-- Lo llena el cron maritimo-tracking desde el itinerario público de COSCO (fuente 'cosco'). Los
-- buques de navieras sin itinerario gratis se cargan a mano (fuente 'manual': el cron no los pisa).
-- Solo la lee el servidor (service role): RLS prendido y sin políticas.
create table if not exists public.vessel_schedules (
  imo text primary key,
  nombre text,
  cosco_code text,
  fuente text not null default 'cosco',
  escalas jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.vessel_schedules enable row level security;
comment on table public.vessel_schedules is 'Escalas de cada buque (IMO): [{puerto, llega, sale, lr, sr}] con hora local del puerto. fuente: cosco | manual | sin_datos.';
