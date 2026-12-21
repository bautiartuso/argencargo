-- Intervención por posición (21/12/2026). La regla vivía solo en /api/ncm: los caminos que guardan la
-- posición sin pasar por ahí (carga a mano, cotización que pasa a operación, portal) dejaban el producto
-- sin el aviso de ANMAT / INAL / ENACOM. Ahora la base lo marca sola al guardar la posición.
-- La lista es la misma que NCM_INTERVENTION_RULES de app/api/ncm/route.js: si cambia una, cambiar la otra.
create table if not exists public.ncm_intervenciones (
  prefijo text primary key,
  tipos text[] not null,
  motivo text not null
);
alter table public.ncm_intervenciones enable row level security;

insert into public.ncm_intervenciones (prefijo, tipos, motivo) values
  ('9004.10', '{ANMAT}', 'Anteojos de sol — inscripción y autorización de importación de ANMAT (Disp. 562/2019)'),
  ('9004.90.10', '{ANMAT}', 'Anteojos correctores o pregraduados — producto médico, ANMAT (Disp. 2318/02)'),
  ('9001.30', '{ANMAT}', 'Lentes de contacto — producto médico, ANMAT (Disp. 2318/02)'),
  ('9001.40', '{ANMAT}', 'Lentes para anteojos — producto médico, ANMAT (Disp. 2318/02)'),
  ('9001.50', '{ANMAT}', 'Lentes para anteojos — producto médico, ANMAT (Disp. 2318/02)'),
  ('9018', '{ANMAT}', 'Instrumental médico-quirúrgico (Cap. 9018) — registro ANMAT obligatorio (Disp. 2318/02)'),
  ('9019', '{ANMAT}', 'Aparatos de mecanoterapia / masaje / respiración médica (Cap. 9019) — registro ANMAT obligatorio'),
  ('9020', '{ANMAT}', 'Aparatos respiratorios y máscaras (Cap. 9020) — registro ANMAT obligatorio'),
  ('9021', '{ANMAT}', 'Ortopedia / prótesis / audífonos / fajas médicas (Cap. 9021) — registro ANMAT obligatorio (Disp. 2318/02)'),
  ('9022', '{ANMAT}', 'Aparatos de rayos X / radiaciones (Cap. 9022) — registro ANMAT obligatorio'),
  ('3003', '{ANMAT}', 'Medicamentos no acondicionados para venta minorista — ANMAT'),
  ('3004', '{ANMAT}', 'Medicamentos acondicionados para venta minorista — ANMAT'),
  ('3005', '{ANMAT}', 'Guatas, gasas, vendas y artículos análogos acondicionados para uso médico — ANMAT'),
  ('3006', '{ANMAT}', 'Preparaciones y artículos farmacéuticos diversos — ANMAT'),
  ('3303', '{ANMAT}', 'Perfumes y aguas de tocador — ANMAT cosmético'),
  ('3304', '{ANMAT}', 'Preparaciones de belleza/maquillaje/cuidado de piel — ANMAT cosmético'),
  ('3305', '{ANMAT}', 'Preparaciones capilares — ANMAT cosmético'),
  ('3306', '{ANMAT}', 'Higiene bucodental — ANMAT cosmético'),
  ('3307', '{ANMAT}', 'Preparaciones de afeitar / desodorantes / sales de baño — ANMAT cosmético'),
  ('04', '{INAL}', 'Productos lácteos / huevos / miel (Cap. 04) — INAL'),
  ('07', '{INAL}', 'Hortalizas comestibles (Cap. 07) — INAL'),
  ('08', '{INAL}', 'Frutas comestibles (Cap. 08) — INAL'),
  ('09', '{INAL}', 'Café / té / yerba / especias (Cap. 09) — INAL'),
  ('11', '{INAL}', 'Productos de molinería / harinas / almidones (Cap. 11) — INAL'),
  ('15', '{INAL}', 'Grasas y aceites comestibles (Cap. 15) — INAL'),
  ('16', '{INAL}', 'Preparaciones de carne / pescado (Cap. 16) — INAL'),
  ('17', '{INAL}', 'Azúcares y artículos de confitería (Cap. 17) — INAL'),
  ('18', '{INAL}', 'Cacao y sus preparaciones (Cap. 18) — INAL'),
  ('19', '{INAL}', 'Preparaciones a base de cereales / harina / leche (Cap. 19) — INAL'),
  ('20', '{INAL}', 'Preparaciones de hortalizas / frutas (Cap. 20) — INAL'),
  ('21', '{INAL}', 'Preparaciones alimenticias diversas (Cap. 21) — INAL'),
  ('22', '{INAL}', 'Bebidas, líquidos alcohólicos y vinagre (Cap. 22) — INAL'),
  ('8517.13', '{ENACOM}', 'Teléfonos móviles — homologación ENACOM'),
  ('8517.14', '{ENACOM}', 'Teléfonos móviles — homologación ENACOM'),
  ('8517.62', '{ENACOM}', 'Equipos de transmisión/recepción inalámbricos — homologación ENACOM'),
  ('8525.50', '{ENACOM}', 'Aparatos transmisores — homologación ENACOM'),
  ('8525.60', '{ENACOM}', 'Aparatos transmisores con receptor incorporado — homologación ENACOM')
on conflict (prefijo) do nothing;

-- La intervención que le toca a una posición, sumada a la que ya tuviera el producto. null = no cambia nada.
create or replace function public.intervencion_de_ncm(p_ncm text, p_actual jsonb)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare r record; cod text; prev text[]; motivo_prev text;
begin
  cod := regexp_replace(coalesce(p_ncm, ''), '\s', '', 'g');
  if cod !~ '^\d{2}' then return null; end if;
  select tipos, motivo into r from ncm_intervenciones where cod like prefijo || '%' order by length(prefijo) desc limit 1;
  if not found then return null; end if;
  prev := coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(p_actual->'types') = 'array' then p_actual->'types' else '[]'::jsonb end)), '{}');
  if prev @> r.tipos and (p_actual->>'required') = 'true' then return null; end if;
  motivo_prev := nullif(btrim(coalesce(p_actual->>'reason', '')), '');
  return jsonb_build_object(
    'required', true,
    'types', to_jsonb(array(select distinct t from unnest(prev || r.tipos) t)),
    'reason', case when motivo_prev is null or position(r.motivo in motivo_prev) > 0 then coalesce(motivo_prev, r.motivo) else r.motivo || ' · ' || motivo_prev end);
end $$;
revoke all on function public.intervencion_de_ncm(text, jsonb) from public, anon, authenticated;

create or replace function public.flag_intervencion() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare iv jsonb;
begin
  iv := intervencion_de_ncm(new.ncm_code, new.intervention);
  if iv is not null then new.intervention := iv; end if;
  return new;
end $$;

drop trigger if exists trg_flag_intervencion on public.operation_items;
create trigger trg_flag_intervencion before insert or update of ncm_code, intervention on public.operation_items
  for each row execute function public.flag_intervencion();
