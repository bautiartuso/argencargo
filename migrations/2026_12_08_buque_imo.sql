-- Mapa del buque (08/12/2026): número IMO del buque que lleva el contenedor, para mostrar su
-- posición en el mapa de VesselFinder (gratis). Se carga una vez desde el admin; si la naviera
-- informa otro buque (transbordo), el cron lo vacía para que se vuelva a cargar.
alter table public.maritime_containers add column if not exists vessel_imo text;
alter table public.operation_containers add column if not exists vessel_imo text;
comment on column public.maritime_containers.vessel_imo is 'IMO del buque (7 dígitos) para el mapa de posición. Null = sin cargar.';
comment on column public.operation_containers.vessel_imo is 'IMO del buque (7 dígitos) para el mapa de posición. Null = sin cargar.';
