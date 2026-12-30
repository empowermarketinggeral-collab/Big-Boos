-- =========================================================
-- 119 - Workshop "Ninguém percebe o que vendes" passa para 16/2/2027
-- =========================================================
-- Corre depois da 118. Pode correr-se mais do que uma vez.
-- A hora individual (Agendamento da marca Bia Melo) passa a abrir a
-- 17/2/2027, o dia a seguir ao workshop. As datas dos emails estão na
-- função workshop-npov. O cron da 117 pode desligar-se depois de 24/2/2027:
--   select cron.unschedule('workshop-npov');
-- SQL simples, sem bloco do nem variáveis: o SQL Editor do Supabase
-- falhou com a primeira versão ("relation v_staff does not exist").
-- =========================================================

-- 1. O bloqueio da 118 passa a durar até ao dia a seguir ao workshop.
update booking_time_off t
set ends_at = '2027-02-17T00:00:00Z', reason = 'Antes do workshop de 16/2'
from booking_staff s
where t.staff_id = s.id
  and s.brand_id = 'dfd749c2-73ab-4e0d-a68e-8b63388fa72f'
  and s.name = 'Bia Melo'
  and s.status = 'active'
  and t.reason in ('Antes do workshop de 2/2', 'Antes do workshop de 16/2');

-- 2. Se não havia bloqueio, cria-o.
insert into booking_time_off (brand_id, staff_id, starts_at, ends_at, reason)
select s.brand_id, s.id, '2026-12-01T00:00:00Z', '2027-02-17T00:00:00Z', 'Antes do workshop de 16/2'
from booking_staff s
where s.brand_id = 'dfd749c2-73ab-4e0d-a68e-8b63388fa72f'
  and s.name = 'Bia Melo'
  and s.status = 'active'
  and not exists (
    select 1 from booking_time_off t
    where t.staff_id = s.id and t.reason = 'Antes do workshop de 16/2'
  )
limit 1;

-- 3. A página de marcação só mostra dias a partir de 17/2.
update brands
set booking_style = coalesce(booking_style, '{}'::jsonb) || '{"bookingFrom":"2027-02-17"}'::jsonb
where id = 'dfd749c2-73ab-4e0d-a68e-8b63388fa72f';

-- 4. Confirmação: tem de mostrar profissional = 1, fechado_ate = 2027-02-17
--    e hora_individual_a_partir_de = 2027-02-17. Com profissional = 0, falta correr a 118.
select
  (select count(*) from booking_staff s
    where s.brand_id = b.id and s.name = 'Bia Melo' and s.status = 'active') as profissional,
  (select max(t.ends_at) from booking_time_off t
    join booking_staff s on s.id = t.staff_id
    where s.brand_id = b.id and t.reason = 'Antes do workshop de 16/2') as fechado_ate,
  b.booking_style ->> 'bookingFrom' as hora_individual_a_partir_de
from brands b
where b.id = 'dfd749c2-73ab-4e0d-a68e-8b63388fa72f';
