-- Antidumping: la tabla se pone al día con la planilla "Medidas vigentes" de la CNCE al 09/12/2026
-- (https://www.argentina.gob.ar/cnce/investigaciones/medidasvigentes), origen China.
--
-- 1. Columna solo_si: hay medidas que caen en posiciones genéricas (3926.90.90 "las demás manufacturas
--    de plástico" para las placas de metacrilato, 9503.00.99 "los demás juguetes" para los globos…).
--    Avisar por la posición sola marcaría con antidumping cualquier llavero de acrílico. Con solo_si
--    (expresión regular, sin distinguir mayúsculas) la fila solo aplica si la descripción del producto
--    nombra la mercadería de la medida. Vacía = aplica a toda la posición.
-- 2. ad_nota / flag_antidumping: respetan solo_si, se vuelven a evaluar cuando cambia la descripción y
--    guardan "producto · medida" (el aviso por Telegram y el portal ya esperaban ese formato).
-- 3. Datos: salen de vigencia las que ya no figuran en la planilla y entran las que faltaban.

alter table public.antidumping_ncm add column if not exists solo_si text;
comment on column public.antidumping_ncm.solo_si is 'Expresión regular (sin distinguir mayúsculas): la medida solo aplica si la descripción del producto coincide. Vacía = toda la posición.';

-- Un patrón mal escrito no puede frenar la carga de productos: ante la duda, avisa.
create or replace function public.ad_coincide(patron text, texto text)
returns boolean language plpgsql immutable set search_path = public as $$
begin
  if patron is null or btrim(patron) = '' then return true; end if;
  return coalesce(texto, '') ~* patron;
exception when others then return true;
end $$;

-- La nota "producto · medida" sale de una sola función: la usa el disparador y sirve para refrescar.
create or replace function public.ad_nota(p_ncm text, p_desc text)
returns text language plpgsql stable set search_path = public as $$
declare d text; r record; txt text; n text; u text;
begin
  if p_ncm is null then return null; end if;
  d := regexp_replace(p_ncm, '[^0-9]', '', 'g');
  if d = '' then return null; end if;
  select producto, medida_tipo, valor, unidad into r
    from antidumping_ncm a
   where a.activo
     and regexp_replace(a.ncm_prefix, '[^0-9]', '', 'g') <> ''
     and d like regexp_replace(a.ncm_prefix, '[^0-9]', '', 'g') || '%'
     and ad_coincide(a.solo_si, p_desc)
   order by length(regexp_replace(a.ncm_prefix, '[^0-9]', '', 'g')) desc
   limit 1;
  if not found then return null; end if;
  txt := r.producto;
  if r.valor is not null then
    n := replace(to_char(r.valor, 'FM999999990.00'), '.', ',');
    u := coalesce(r.unidad, '');
    txt := txt || ' · '
      || case when u = '%' then n || '%' when u like 'USD%' then 'USD ' || n || substr(u, 4) else btrim(n || ' ' || u) end
      || case r.medida_tipo when 'derecho_especifico' then ' (derecho específico)' when 'valor_criterio' then ' (valor criterio)' when 'ad_valorem' then ' (ad valorem)' else '' end;
  end if;
  return txt;
end $$;

create or replace function public.flag_antidumping()
returns trigger language plpgsql set search_path = public as $$
declare txt text;
begin
  txt := ad_nota(new.ncm_code, new.description);
  if txt is not null and new.antidumping_note is distinct from txt then new.antidumping_alerted_at := null; end if;
  new.antidumping_note := txt;
  return new;
end $$;

create or replace trigger trg_flag_antidumping before insert or update of ncm_code, description on public.operation_items
  for each row execute function public.flag_antidumping();

-- ── Datos ────────────────────────────────────────────────────────────────────────────────────────
-- Ya no figuran en la planilla del 09/12/2026: dejan de avisar (quedan en la tabla, sin medida).
update public.antidumping_ncm set activo = false,
       nota = 'No figura en las medidas vigentes de la CNCE al 09/12/2026 (venció el ' || to_char(vigencia_hasta, 'DD/MM/YYYY') || ').'
 where activo and ncm_prefix in ('6911', '6912', '8516.40', '8712', '8509.40');

-- El denim no es todo el 5209: son las posiciones de la medida.
update public.antidumping_ncm set ncm_prefix = '5209.42' where ncm_prefix = '5209';

with vigentes (ncm_prefix, producto, medida_tipo, valor, unidad, resolucion, vigencia_hasta, nota, solo_si) as (values
  ('8516.10.00', 'Calentadores eléctricos',              'ad_valorem',         131::numeric,    '%',     'Res. 40/2022 MDP',     '2027-02-04', '131 % sobre FOB. Hay compromiso de precios para Wuhu Midea y Guangdong Vanward.', null),
  ('8509.40.50', 'Multiprocesadoras',                    'ad_valorem',         202.79,          '%',     'Res. 90/2022 MDP',     '2027-02-25', '202,79 % para China (Brasil 24 %).', null),
  ('5208.43.00', 'Tejidos de denim',                     'valor_criterio',     3.93,            'USD/m', 'Res. 326/2022 MDP',    '2027-04-27', 'Denim tradicional. FOB mínimo por metro lineal.', null),
  ('5209.42',    'Tejidos de denim',                     'valor_criterio',     3.93,            'USD/m', 'Res. 326/2022 MDP',    '2027-04-27', 'Denim tradicional. FOB mínimo por metro lineal.', null),
  ('5210.49.10', 'Tejidos de denim',                     'valor_criterio',     3.93,            'USD/m', 'Res. 326/2022 MDP',    '2027-04-27', 'Denim tradicional. FOB mínimo por metro lineal.', null),
  ('5211.42',    'Tejidos de denim',                     'valor_criterio',     3.93,            'USD/m', 'Res. 326/2022 MDP',    '2027-04-27', 'Denim tradicional. FOB mínimo por metro lineal.', null),
  ('7308.30.00', 'Puertas de acero',                     'ad_valorem',         116,             '%',     'Res. 465/2022 MDP',    '2027-05-31', 'Solo puertas de acero: la posición también tiene ventanas y marcos.', 'puerta|door|门'),
  ('8414.90.20', 'Rejillas metálicas para ventiladores', 'ad_valorem',         79,              '%',     'Res. 533/2022 MDP',    '2027-07-04', '79 % para China (Taipéi Chino 31 %). Solo rejillas: la posición tiene otras partes de ventilador.', 'rejilla|grill|guard|grid|protector|网罩'),
  ('8415.10.11', 'Equipos de aire acondicionado',        'valor_criterio',     110.49,          'USD/u', 'Res. 543/2022 MDP',    '2027-07-06', 'FOB mínimo según tipo de equipo y frigorías: de USD 110,49 a USD 332,42 por unidad. El valor cargado es el más bajo.', null),
  ('8415.10.19', 'Equipos de aire acondicionado',        'valor_criterio',     110.49,          'USD/u', 'Res. 543/2022 MDP',    '2027-07-06', 'FOB mínimo según tipo de equipo y frigorías: de USD 110,49 a USD 332,42 por unidad. El valor cargado es el más bajo.', null),
  ('8415.90.10', 'Equipos de aire acondicionado',        'valor_criterio',     110.49,          'USD/u', 'Res. 543/2022 MDP',    '2027-07-06', 'FOB mínimo según tipo de equipo y frigorías: de USD 110,49 a USD 332,42 por unidad. El valor cargado es el más bajo.', null),
  ('8415.90.20', 'Equipos de aire acondicionado',        'valor_criterio',     110.49,          'USD/u', 'Res. 543/2022 MDP',    '2027-07-06', 'FOB mínimo según tipo de equipo y frigorías: de USD 110,49 a USD 332,42 por unidad. El valor cargado es el más bajo.', null),
  ('9017.80.10', 'Cintas métricas',                      'derecho_especifico', 0.57,            'USD/m', 'Res. 542/2022 MDP',    '2027-07-06', 'USD 0,57 por metro lineal de cinta.', null),
  ('8708.91.00', 'Radiadores',                           'ad_valorem',         187.47,          '%',     'Res. 589/2022 MDP',    '2027-07-29', 'Solo radiadores: la posición también tiene sus partes.', 'radiador|radiator|散热器|水箱'),
  ('9019.20.20', 'Nebulizadores',                        null,                 null,            null,    'Res. 658/2022 MECON',  '2027-09-30', 'La planilla de la CNCE solo informa el valor para Taipéi Chino (FOB mínimo USD 24,97 por unidad): verificar el de China en la resolución.', null),
  ('2916.31.21', 'Benzoato de sodio',                    'ad_valorem',         2.42,            '%',     'Res. 764 MECON',       '2027-10-28', '2,42 % para China (Países Bajos 32,28 %). La planilla de la CNCE la cita como Res. 764/2020.', null),
  ('9607',       'Cierres de cremallera',                'valor_criterio',     13.5,            'USD/kg', 'Res. 1280/2024 MECON', '2027-11-29', 'Cierres de poliéster USD 13,5/kg · de metal 28,7 · de plástico 12,8. Cintas con dientes: bronce o aluminio 12,5 · nailon o poliéster 7,5 · plástico 6,6 · las demás 15,4.', null),
  ('3920.51.00', 'Placas de metacrilato',                'ad_valorem',         55,              '%',     'Res. 1079/2022 MECON', '2027-12-23', null, null),
  ('3926.90.90', 'Placas de metacrilato',                'ad_valorem',         55,              '%',     'Res. 1079/2022 MECON', '2027-12-23', 'Solo placas de metacrilato (acrílico): la posición es genérica de plásticos.', '(?=.*(acr[yií]lic|pmma|metacrilat|plexigl|亚克力))(?=.*(sheet|plate|board|panel|placa|plancha|l[aá]mina|板))'),
  ('7307.19.10', 'Accesorios de tubería',                'ad_valorem',         295,             '%',     'Res. 1078/2022 MECON', '2027-12-23', '295 % para China (Brasil 143 %).', null),
  ('7307.19.90', 'Accesorios de tubería',                'ad_valorem',         295,             '%',     'Res. 1078/2022 MECON', '2027-12-23', '295 % para China (Brasil 143 %).', null),
  ('8516.79.90', 'Pavas eléctricas',                     'valor_criterio',     12.46,           'USD/u', 'Res. 4/2023 MECON',    '2028-01-05', 'FOB mínimo por unidad. Solo pavas eléctricas: la posición es genérica.', 'pava|kettle|hervidor|jarra el[eé]ctrica|水壶'),
  ('8708.70.90', 'Ruedas de acero',                      'ad_valorem',         41.78,           '%',     'Res. 241/2026 MECON',  '2028-03-09', 'Solo ruedas de acero: la posición tiene todas las ruedas y sus partes.', '(?=.*(rueda|llanta|wheel|rim|轮))(?=.*(acero|steel|钢|铁))'),
  ('8716.90.90', 'Ruedas de acero',                      'ad_valorem',         41.78,           '%',     'Res. 241/2026 MECON',  '2028-03-09', 'Solo ruedas de acero: la posición es genérica de partes de remolques.', '(?=.*(rueda|llanta|wheel|rim|轮))(?=.*(acero|steel|钢|铁))'),
  ('8202.91.00', 'Hojas de sierra de acero rápido',      'derecho_especifico', 0.46,            'USD/u', 'Res. 331/2023 MECON',  '2028-03-23', 'USD 0,46 por hoja.', null),
  ('8202.99.90', 'Hojas de sierra de acero rápido',      'derecho_especifico', 0.46,            'USD/u', 'Res. 331/2023 MECON',  '2028-03-23', 'USD 0,46 por hoja.', null),
  ('8516.29.00', 'Calefactores eléctricos',              'ad_valorem',         378,             '%',     'Res. 907/2023 MECON',  '2028-07-03', '378 % sobre FOB.', null),
  ('9503.00.99', 'Globos',                               'ad_valorem',         97,              '%',     'Res. 923/2023 MECON',  '2028-07-06', 'Solo globos: la posición es genérica de juguetes.', 'globo|balloon|ballon|气球'),
  ('9505.90.00', 'Globos',                               'ad_valorem',         97,              '%',     'Res. 923/2023 MECON',  '2028-07-06', 'Solo globos: la posición es genérica de artículos para fiestas.', 'globo|balloon|ballon|气球'),
  ('8414.51',    'Ventiladores de mesa, pie y pared',    'ad_valorem',         164,             '%',     'Res. 978/2023 MECON',  '2028-07-13', '164 % sobre FOB.', null),
  ('8414.59.90', 'Ventiladores de mesa, pie y pared',    'ad_valorem',         164,             '%',     'Res. 978/2023 MECON',  '2028-07-13', '164 % sobre FOB. Posición de «los demás ventiladores»: verificar que sea del tipo alcanzado.', null),
  ('7321.81.00', 'Estufas garraferas',                   'ad_valorem',         43.47,           '%',     'Res. 1487/2023 MECON', '2028-09-29', '43,47 % sobre FOB.', null)
), actualizadas as (
  update public.antidumping_ncm a
     set producto = v.producto, medida_tipo = v.medida_tipo, valor = v.valor, unidad = v.unidad, resolucion = v.resolucion,
         vigencia_hasta = v.vigencia_hasta::date, nota = v.nota, solo_si = v.solo_si, activo = true
    from vigentes v
   where a.ncm_prefix = v.ncm_prefix
  returning a.ncm_prefix
)
insert into public.antidumping_ncm (ncm_prefix, producto, medida_tipo, valor, unidad, resolucion, vigencia_hasta, nota, solo_si, activo, origen)
select v.ncm_prefix, v.producto, v.medida_tipo, v.valor, v.unidad, v.resolucion, v.vigencia_hasta::date, v.nota, v.solo_si, true, 'China'
  from vigentes v
 where not exists (select 1 from actualizadas x where x.ncm_prefix = v.ncm_prefix);

-- Productos de operaciones abiertas: la nota queda con la tabla nueva. Solo toca antidumping_note,
-- así que no vuelve a avisar por los que ya estaban avisados; los que entran ahora sí avisan.
update public.operation_items i
   set antidumping_note = public.ad_nota(i.ncm_code, i.description)
  from public.operations o
 where o.id = i.operation_id
   and o.status not in ('operacion_cerrada', 'cancelada')
   and i.ncm_code is not null
   and i.antidumping_note is distinct from public.ad_nota(i.ncm_code, i.description);
