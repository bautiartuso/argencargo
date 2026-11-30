-- Franquicia del régimen courier para uso personal (30/11/2026).
-- Cuando el envío sale a nombre de una persona con franquicia, los primeros USD 400 de valor FOB no
-- pagan derechos de importación ni tasa de estadística (solo IVA); el excedente tributa normal.
-- Se guarda por operación: null = sin franquicia. La cuenta vive en lib/calc.js (franquiciaDe).
alter table public.operations add column if not exists franquicia_usd numeric;
comment on column public.operations.franquicia_usd is 'Franquicia del régimen courier para uso personal (USD de valor FOB, normalmente 400): esa parte no paga derechos ni tasa de estadística, solo IVA. null = sin franquicia';
-- El portal y los links leen la columna para recalcular el desglose.
grant select (franquicia_usd) on public.operations to authenticated, anon;
