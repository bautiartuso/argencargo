-- Etiquetado LCL (15/12/2026): las etiquetas de caja de los marítimos LCL/FCL. Ya aplicada en producción.
--
-- lcl_etiquetas: una fila por operación con lo que va en las etiquetas (productos → cajas) y el PDF de
--   dirección de envío elegido. generated_at = ya se generó el zip; descartada_at = «No lleva».
-- lcl_sku_seq + lcl_tomar_skus(n): el SKU es por producto y correlativo (AC-00001, AC-00002…); se numera
--   recién al generar. Solo el servidor (clave de servicio): sin políticas ni permisos para el portal.
-- Bucket privado «etiquetado»: los PDF de dirección de envío (traen nombre y teléfono del depósito).

create sequence if not exists public.lcl_sku_seq start 1;

create table if not exists public.lcl_etiquetas (
  id uuid primary key default gen_random_uuid(),
  operation_id uuid not null unique references public.operations(id) on delete cascade,
  productos jsonb not null default '[]'::jsonb,   -- [{ sku, descripcion, cajas: [{ n, qty, largo, ancho, alto, peso }] }]
  direccion text,                                 -- nombre del PDF en etiquetado/direcciones/
  generated_at timestamptz,
  generated_by uuid,
  descartada_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.lcl_etiquetas enable row level security;
revoke all on public.lcl_etiquetas from anon, authenticated;

create or replace function public.lcl_tomar_skus(cuantos integer)
returns text[] language sql security definer set search_path to 'public' as $$
  select coalesce(array_agg('AC-' || lpad(nextval('public.lcl_sku_seq')::text, 5, '0') order by g), '{}'::text[])
  from generate_series(1, greatest(0, least(cuantos, 200))) g;
$$;
revoke all on function public.lcl_tomar_skus(integer) from public, anon, authenticated;
grant execute on function public.lcl_tomar_skus(integer) to service_role;

insert into storage.buckets (id, name, public) values ('etiquetado', 'etiquetado', false) on conflict (id) do nothing;
