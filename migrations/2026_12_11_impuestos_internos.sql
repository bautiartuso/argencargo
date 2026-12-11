-- Impuestos internos (11/12/2026).
-- Impuesto nacional que la Aduana cobra al importar ciertos electrónicos: en la DSI es el concepto 417
-- y en la factura del courier figura como "Imp.Int.". No es IVA y no se calcula IVA encima.
-- Posiciones: planilla anexa al art. 70 de la Ley de Impuestos Internos. Tasas: art. 70 (19 %) y
-- Decreto 333/2025 (9,5 % para celulares, monitores, televisores, decodificadores y aires).
-- La tasa que se guarda es la nominal; la cuenta es (valor en aduana + derechos + estadística) × 1,30 × t/(1−t).

create table if not exists public.impuestos_internos_ncm (
  id bigint generated always as identity primary key,
  ncm_prefix text not null unique,
  producto text not null,
  tasa numeric not null,
  nota text,
  -- true = solo avisa (no se suma al presupuesto): posiciones donde la Aduana no siempre lo liquida.
  solo_aviso boolean not null default false,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.impuestos_internos_ncm enable row level security;
drop policy if exists internos_select_all on public.impuestos_internos_ncm;
create policy internos_select_all on public.impuestos_internos_ncm for select using (true);
drop policy if exists internos_write_admin on public.impuestos_internos_ncm;
create policy internos_write_admin on public.impuestos_internos_ncm for all
  using ((select current_user_role()) = any (array['admin'::text, 'empleado'::text]))
  with check ((select current_user_role()) = any (array['admin'::text, 'empleado'::text]));
revoke all on public.impuestos_internos_ncm from anon;
grant select on public.impuestos_internos_ncm to anon, authenticated;
grant insert, update, delete on public.impuestos_internos_ncm to authenticated;

insert into public.impuestos_internos_ncm (ncm_prefix, producto, tasa, nota, solo_aviso) values
  ('8516.50.00', 'Hornos de microondas', 19, null, false),
  ('8519.81.90', 'Grabadores y reproductores de sonido', 19, null, false),
  ('8521.90.90', 'Grabadores y reproductores de video', 19, null, false),
  ('8521.90.00', 'Grabadores y reproductores de video', 19, 'En la ley figura como 8521.90.90.', false),
  ('8527.13.90', 'Radios portátiles con grabador o reproductor de sonido', 19, null, false),
  ('8527.13.00', 'Radios portátiles con grabador o reproductor de sonido', 19, 'En la ley figura como 8527.13.90.', false),
  ('8527.21.10', 'Autoestéreos con reproductor de sonido', 19, null, false),
  ('8527.21.90', 'Autoestéreos con reproductor de sonido', 19, null, false),
  ('8527.21.00', 'Autoestéreos con reproductor de sonido', 19, 'En la ley figura como 8527.21.10 y 8527.21.90.', false),
  ('8527.29.00', 'Radios para vehículos', 19, null, false),
  ('8527.91.90', 'Equipos de audio con radio y reproductor de sonido', 19, null, false),
  ('8527.91.00', 'Equipos de audio con radio y reproductor de sonido', 19, 'En la ley figura como 8527.91.90.', false),
  ('8517.13.00', 'Teléfonos celulares inteligentes', 9.5, null, false),
  ('8517.14.31', 'Teléfonos celulares', 9.5, null, false),
  ('8517.14.90', 'Terminales de radio troncalizado y demás teléfonos inalámbricos', 9.5, null, false),
  ('8528.52.00', 'Monitores color para computadora', 9.5, 'Solo los policromáticos.', false),
  ('8528.59.00', 'Los demás monitores color', 9.5, 'No siempre lo liquidan: en noviembre de 2026 tres despachos con esta posición no lo pagaron.', true),
  ('8528.72.00', 'Televisores color', 9.5, null, false),
  ('8528.71.11', 'Decodificadores de televisión', 9.5, null, false),
  ('8528.71.19', 'Decodificadores de televisión', 9.5, null, false),
  ('8415.10.11', 'Aire acondicionado', 9.5, 'Solo equipos de hasta 6.000 frigorías/h.', false),
  ('8415.10.19', 'Aire acondicionado', 9.5, 'Solo equipos de hasta 6.000 frigorías/h.', false),
  ('8415.81.10', 'Aire acondicionado', 9.5, 'Solo equipos de hasta 6.000 frigorías/h.', false),
  ('8415.82.10', 'Aire acondicionado', 9.5, 'Solo equipos de hasta 6.000 frigorías/h.', false),
  ('8415.90.10', 'Unidades de aire acondicionado split', 9.5, 'Solo equipos de hasta 6.000 frigorías/h.', false),
  ('8415.90.20', 'Unidades de aire acondicionado split', 9.5, 'Solo equipos de hasta 6.000 frigorías/h.', false),
  ('8418.69.40', 'Grupos frigoríficos para aire acondicionado', 9.5, 'Solo equipos de hasta 6.000 frigorías/h.', false)
on conflict (ncm_prefix) do nothing;

-- Tasa nominal de impuestos internos de cada producto (19, 9,5…). Vacía = no lleva.
alter table public.operation_items add column if not exists internos_rate numeric;
grant select (internos_rate) on public.operation_items to anon, authenticated;

-- La tasa sale de la tabla cuando entra el producto o cuando le cambian la posición. Si en el mismo
-- guardado alguien la puso a mano, se respeta.
create or replace function public.fill_internos_rate()
returns trigger language plpgsql as $$
declare d text; t numeric;
begin
  if tg_op = 'UPDATE' then
    if new.ncm_code is not distinct from old.ncm_code then return new; end if;
    if new.internos_rate is distinct from old.internos_rate then return new; end if;
  elsif new.internos_rate is not null then
    return new;
  end if;
  if new.ncm_code is null or btrim(new.ncm_code) = '' then new.internos_rate := null; return new; end if;
  d := regexp_replace(new.ncm_code, '[^0-9]', '', 'g');
  select a.tasa into t from public.impuestos_internos_ncm a
   where a.activo and not a.solo_aviso and d like regexp_replace(a.ncm_prefix, '[^0-9]', '', 'g') || '%'
   order by length(regexp_replace(a.ncm_prefix, '[^0-9]', '', 'g')) desc limit 1;
  new.internos_rate := t;
  return new;
end $$;

drop trigger if exists trg_fill_internos_rate on public.operation_items;
create trigger trg_fill_internos_rate before insert or update of ncm_code, internos_rate
  on public.operation_items for each row execute function public.fill_internos_rate();
