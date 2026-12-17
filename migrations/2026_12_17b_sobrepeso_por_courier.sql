-- Sobrepeso / sobretamaño por courier (17/12/2026). Hasta acá el vuelo sumaba USD 35 fijos por pieza
-- sin importar el courier. Ahora el agente carga el importe por bulto de cada courier en sus tarifas y,
-- al despachar, cuántos bultos lo pagaron y a cuánto.
--   flights.cost_overweight_usd_pieza: importe por bulto de ese vuelo (null = los 35 de antes).
--   operations.sobrepeso_real_usd: lo que el courier cobró de sobrepeso por esa operación; el
--   presupuesto del cliente lo traslada tal cual (nunca menos que lo ya estimado).
alter table public.flights add column if not exists cost_overweight_usd_pieza numeric;
alter table public.operations add column if not exists sobrepeso_real_usd numeric;
comment on column public.flights.cost_overweight_usd_pieza is 'Sobrepeso/sobretamaño: USD por bulto que cobró el courier en este vuelo (null = 35, la regla anterior).';
comment on column public.operations.sobrepeso_real_usd is 'Sobrepeso/sobretamaño que el courier cobró por esta operación (parte del total del vuelo). El presupuesto lo traslada al cliente.';
grant select (sobrepeso_real_usd) on public.operations to authenticated, anon;
