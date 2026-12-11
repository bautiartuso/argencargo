-- Reparto · retiros (11/12/2026)
-- Una parada del flete que no es una operación: la oficina lo manda a una dirección, en un horario, a
-- buscar cajas y/o a dejar plata. El retiro se carga desde Admin → Reparto y le aparece al repartidor
-- junto con los envíos a domicilio; viaja como una parada más (base 'retiro', operation_id = id del retiro).

create table if not exists public.reparto_retiros (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,                      -- a quién o dónde se retira
  direccion text not null,                   -- calle y altura (piso, timbre…)
  localidad text,
  cp text,
  telefono text,
  dia date not null,
  franja text,                               -- "10:00 a 13:00", igual que los envíos
  bultos integer,                            -- cajas que se esperan
  llevar_usd numeric not null default 0,     -- plata que el flete tiene que dejar ahí
  llevar_ars numeric not null default 0,
  notas text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'hecho', 'cancelado')),
  hecho_at timestamptz,
  created_at timestamptz not null default now()
);
-- Como el resto de las tablas de reparto: sin policies, solo entra el servidor (service_role).
alter table public.reparto_retiros enable row level security;
create index if not exists reparto_retiros_pendientes on public.reparto_retiros (dia) where estado = 'pendiente';

-- Lo que pasó en la parada de un retiro: cuántas cajas se trajo y la plata que dejó.
-- (La plata que NO dejó sigue en su poder: va en `cobros` con devuelve = true y entra en lo que tiene para rendir.)
alter table public.reparto_paradas add column if not exists pagos jsonb;
alter table public.reparto_paradas add column if not exists cajas integer;

-- Una parada puede ser de Argencargo, de MyBox o un retiro.
alter table public.reparto_paradas drop constraint if exists reparto_paradas_base_check;
alter table public.reparto_paradas add constraint reparto_paradas_base_check check (base in ('argencargo', 'mybox', 'retiro'));
