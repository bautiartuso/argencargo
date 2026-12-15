-- Reparto (15/12/2026): asignar desde el admin arma el viaje del repartidor en el momento, así que el
-- estado intermedio "asignado, esperando que lo cargue" ya no existe. La tabla quedó sin uso (y vacía).
drop table if exists public.reparto_asignaciones;
