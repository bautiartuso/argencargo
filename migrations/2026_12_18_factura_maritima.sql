-- Factura del importador en el marítimo LCL/FCL (18/12/2026): se sube desde el panel LCL/FCL y se
-- guarda con el logo de Argencargo. Usa la tabla y el bucket del legajo con un tipo propio.
alter table public.legajo_docs drop constraint if exists legajo_docs_tipo_check;
alter table public.legajo_docs add constraint legajo_docs_tipo_check
  check (tipo = any (array['dsi', 'factura_courier', 'guia_aerea', 'factura_comercial', 'factura_maritima']));
