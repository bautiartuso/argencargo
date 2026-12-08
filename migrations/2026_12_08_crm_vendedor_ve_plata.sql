-- 08/12/2026 — El vendedor ve la plata del CRM (decisión de Bautista: "que vea todos los gastos en
-- general"): gasto de las campañas, lo facturado por cliente y los saldos de la ficha. Antes eso lo
-- devolvían las funciones solo al admin. El empleado común sigue sin verlo.
create or replace function public.crm_ve_plata() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.role::text = 'admin' or (p.role::text = 'empleado' and p.is_vendedor)
                     from public.profiles p where p.id = (select auth.uid())), false);
$$;
grant execute on function public.crm_ve_plata() to authenticated;
revoke execute on function public.crm_ve_plata() from public, anon;

-- Las tres funciones que recortaban por "= 'admin'" pasan a preguntar crm_ve_plata(). Se reescribe la
-- definición vigente (no se copia acá entera para no pisar cambios posteriores de cada una).
do $$
declare f record; d text;
begin
  for f in select p.oid from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in ('crm_campanas', 'crm_campana_personas', 'crm_ficha') loop
    d := pg_get_functiondef(f.oid);
    d := replace(d, '(select public.current_user_role()) = ''admin''', '(select public.crm_ve_plata())');
    execute d;
  end loop;
end $$;
