-- Los juguetes sexuales van por 9019.10.00 pero no son producto médico: no llevan ANMAT (21/12/2026).
-- Los masajeadores y el resto de la 9019 sí. La excepción se decide por la descripción del producto.
-- Es la misma expresión que SEXUAL en app/api/ncm/route.js.
alter table public.ncm_intervenciones add column if not exists excepto text;
update public.ncm_intervenciones set excepto = '(vibrador|vibrator|sex ?toy|juguetes? sexual|dildo|consolador|love egg|\manal\M|butt plug|succionador|sucking|licking|bomba peneana|penis|peneano|masturba|clitor|g[- ]?spot|er[oó]tic|adult toy)' where prefijo = '9019';

drop trigger if exists trg_flag_intervencion on public.operation_items;
drop function if exists public.intervencion_de_ncm(text, jsonb);

create or replace function public.intervencion_de_ncm(p_ncm text, p_actual jsonb, p_desc text)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare r record; cod text; prev text[]; motivo_prev text;
begin
  cod := regexp_replace(coalesce(p_ncm, ''), '\s', '', 'g');
  if cod !~ '^\d{2}' then return null; end if;
  select tipos, motivo, excepto into r from ncm_intervenciones where cod like prefijo || '%' order by length(prefijo) desc limit 1;
  if not found then return null; end if;
  if r.excepto is not null and coalesce(p_desc, '') ~* r.excepto then return null; end if;
  prev := coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(p_actual->'types') = 'array' then p_actual->'types' else '[]'::jsonb end)), '{}');
  if prev @> r.tipos and (p_actual->>'required') = 'true' then return null; end if;
  motivo_prev := nullif(btrim(coalesce(p_actual->>'reason', '')), '');
  return jsonb_build_object(
    'required', true,
    'types', to_jsonb(array(select distinct t from unnest(prev || r.tipos) t)),
    'reason', case when motivo_prev is null or position(r.motivo in motivo_prev) > 0 then coalesce(motivo_prev, r.motivo) else r.motivo || ' · ' || motivo_prev end);
end $$;
revoke all on function public.intervencion_de_ncm(text, jsonb, text) from public, anon, authenticated;

create or replace function public.flag_intervencion() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare iv jsonb;
begin
  iv := intervencion_de_ncm(new.ncm_code, new.intervention, new.description);
  if iv is not null then new.intervention := iv; end if;
  return new;
end $$;

create trigger trg_flag_intervencion before insert or update of ncm_code, intervention, description on public.operation_items
  for each row execute function public.flag_intervencion();
