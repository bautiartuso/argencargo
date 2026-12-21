-- Peajes en el envío a domicilio (21/12/2026). Cada zona lleva lo que se paga de peaje en un viaje de
-- ida y vuelta desde la oficina, en pesos; se suma a los km antes de pasar a dólares (lib/delivery.js).
-- Valores por pasada usados: Acceso Norte y Oeste $ 2.400 (pago sin TelePASE en hora pico, Res. DNV
-- 297/2026) · Illia $ 2.938 (hora pico, desde 01/12/2026) · Riccheri / Ezeiza–Cañuelas $ 1.500 ·
-- Buenos Aires–La Plata según sentido. Si cambia un tarifario, se actualiza esta columna.
alter table public.delivery_localities add column if not exists peaje_ars numeric not null default 0;

update public.delivery_localities set peaje_ars = v.p from (values
  ('San Isidro / Beccar / Acassuso', 4800), ('San Fernando', 4800),
  ('Tigre', 9600), ('Nordelta', 9600), ('San Miguel / José C. Paz / Malvinas Argentinas', 9600),
  ('Pilar', 9600), ('Escobar', 9600), ('Campana', 9600), ('Zárate', 9600),
  ('Capilla del Señor / Exaltación de la Cruz', 9600),
  ('Morón / Haedo', 4800), ('Ituzaingó / Hurlingham', 4800), ('Merlo', 4800), ('Moreno', 4800),
  ('Luján / Gral. Rodríguez / Gral. Las Heras', 9600),
  ('Avellaneda', 5900), ('Lanús', 5900),
  ('Quilmes', 10000), ('Berazategui', 10000), ('Florencio Varela', 10000),
  ('La Plata / Berisso / Ensenada', 11000), ('Coronel Brandsen', 11000),
  ('Monte Grande (Esteban Echeverría)', 3000), ('Ezeiza', 3000), ('San Vicente / Presidente Perón', 3000),
  ('Cañuelas / Marcos Paz', 6000)
) as v(n, p) where delivery_localities.name = v.n;
