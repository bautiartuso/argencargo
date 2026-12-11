-- 11/12/2026: mínimo de kilos facturables propio del cliente, para el aéreo desde China.
-- La regla general es 10 kg (lib/calc.js → minKgAereoDe). Con esta columna un cliente puede tener otro:
--   null = regla general · 0 = sin mínimo (se le cobra lo que pesa la carga).
-- No cambia los mínimos de Estados Unidos ni de Pakistán/Bangladesh. Se carga en Admin → Clientes →
-- ficha del cliente → Tarifas. Ya aplicado en producción.
alter table public.clients add column if not exists min_kg_aereo numeric;
alter table public.clients drop constraint if exists clients_min_kg_aereo_check;
alter table public.clients add constraint clients_min_kg_aereo_check check (min_kg_aereo is null or min_kg_aereo >= 0);
comment on column public.clients.min_kg_aereo is 'Mínimo de kilos facturables propio del cliente en aéreo desde China. null = regla general; 0 = sin mínimo';

-- El portal lee esta columna para que su calculadora y sus presupuestos den lo mismo que el admin.
-- clients tiene SELECT por columna: sin este grant PostgREST rechaza la consulta entera.
grant select (min_kg_aereo) on public.clients to authenticated, anon;

-- Solo la oficina (admin y empleado) la puede cargar o cambiar. Un cliente puede editar su propia ficha
-- (clients_update_own) y crearla al registrarse (clients_insert_self): acá se le impide tocar su mínimo.
create or replace function public.clients_min_kg_solo_oficina()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare rol text;
begin
  if public.es_interno() then return new; end if;
  select role::text into rol from profiles where id = auth.uid();
  if rol in ('admin', 'empleado') then return new; end if;
  if tg_op = 'INSERT' then
    new.min_kg_aereo := null;
  elsif new.min_kg_aereo is distinct from old.min_kg_aereo then
    raise exception 'No autorizado a cambiar ese dato' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists clients_min_kg_solo_oficina on public.clients;
create trigger clients_min_kg_solo_oficina
  before insert or update of min_kg_aereo on public.clients
  for each row execute function public.clients_min_kg_solo_oficina();
