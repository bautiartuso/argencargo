-- Marítimo LCL/FCL: etapa «En depósito» y papeles del proveedor (18/12/2026).
-- 1) La factura y el packing list del proveedor se adjuntan a la operación (legajo_docs, bucket legajos).
-- 2) El panel del admin lee si la operación ya tiene las etiquetas generadas (solo esas tres columnas).

alter table public.legajo_docs drop constraint if exists legajo_docs_tipo_check;
alter table public.legajo_docs add constraint legajo_docs_tipo_check
  check (tipo = any (array['dsi','factura_courier','guia_aerea','factura_comercial','factura_maritima','factura_proveedor','packing_proveedor']));

-- El packing suele venir en Excel: el bucket del legajo aceptaba solo PDF e imágenes.
update storage.buckets
   set allowed_mime_types = array['application/pdf','image/png','image/jpeg','image/webp',
     'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-excel']
 where id = 'legajos';

grant select (operation_id, generated_at, descartada_at) on public.lcl_etiquetas to authenticated;
drop policy if exists lcl_etiquetas_staff_lee on public.lcl_etiquetas;
create policy lcl_etiquetas_staff_lee on public.lcl_etiquetas for select to authenticated using ((select public.es_staff()));
