-- Vendedor (08/12/2026): un empleado marcado como vendedor ve su comisión (CRM → Objetivos) y la
-- ganancia en la calculadora. En el resto del panel sigue siendo un empleado (sin costos ni Finanzas).
-- vendedor_desde = desde qué mes le corre la comisión (los meses anteriores le llegan en cero).
alter table public.profiles add column if not exists is_vendedor boolean not null default false;
alter table public.profiles add column if not exists vendedor_desde date;

-- La marca solo la cambia el admin o el servidor: se suma al trigger profiles_bloquear_rol, que ya
-- frena los cambios de rol y de permisos hechos por el propio usuario.
--   if new.is_vendedor is distinct from old.is_vendedor
--      or new.vendedor_desde is distinct from old.vendedor_desde then
--     raise exception 'No autorizado a cambiar permisos' using errcode = '42501';
--   end if;
