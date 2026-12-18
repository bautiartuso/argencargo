-- Cotizaciones del portal (18/12/2026): la policy de update del cliente (migración del 18/10) no estaba
-- en la base, así que al recalcular una cotización guardada el PATCH no tocaba ninguna fila y la base se
-- quedaba con la primera cuenta, sin error. Se crea acotada: el cliente solo actualiza las cotizaciones
-- que hizo él en la calculadora (no las que se le mandaron por link ni las de una importación en curso).
drop policy if exists quotes_client_update on public.quotes;
create policy quotes_client_update on public.quotes for update
  using (client_id = (select current_client_id()) and public_token is null and operation_id is null)
  with check (client_id = (select current_client_id()) and public_token is null and operation_id is null);
