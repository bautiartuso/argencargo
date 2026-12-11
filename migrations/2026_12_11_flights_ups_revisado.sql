-- Movimientos de UPS (11/12/2026): cuándo se revisó por última vez el seguimiento del vuelo, pegando
-- movimientos o marcando "No hubo movimientos". Lo usa solo el listado del admin para saber qué vuelos
-- ya se miraron hoy.
alter table flights add column if not exists ups_revisado_at timestamptz;

-- La marca se toca todos los días en cada vuelo y no es un cambio que haya que auditar: queda afuera
-- del registro, igual que updated_at.
create or replace function public.audit_diff_jsonb(old_row jsonb, new_row jsonb)
 returns jsonb
 language plpgsql
 immutable
 set search_path to 'public'
as $function$
declare
  diff jsonb := '{}'::jsonb;
  k text;
  ignore_keys text[] := array['updated_at','created_at','id','ups_revisado_at'];
begin
  if old_row is null then return new_row; end if;
  if new_row is null then return old_row; end if;
  for k in select jsonb_object_keys(new_row) loop
    if k = any(ignore_keys) then continue; end if;
    if (old_row->k) is distinct from (new_row->k) then
      diff := diff || jsonb_build_object(k, jsonb_build_object('from', old_row->k, 'to', new_row->k));
    end if;
  end loop;
  return diff;
end;
$function$;
