-- =========================================================
-- 122 — Agendamento: uma visita com vários serviços
-- (plano de simplificação, parte 5)
--
-- Uma visita pode ter várias partes, cada uma com a sua profissional e
-- a sua hora (ex.: manicure às 10:00 com a Joana e corte às 11:00 com a
-- Rita). Cada parte continua a ser uma linha de booking_appointments,
-- ligadas pelo mesmo visit_id. Só a primeira parte (visit_lead) leva os
-- lembretes, para a cliente não receber a mesma mensagem duas vezes.
--
-- Só acrescenta colunas: as marcações que já existem ficam como estão
-- (sem visita = uma parte só, visit_lead = true).
-- Pode correr-se mais do que uma vez.
-- =========================================================

alter table booking_appointments add column if not exists visit_id uuid;
alter table booking_appointments add column if not exists visit_lead boolean not null default true;
alter table booking_appointments add column if not exists team_notes text;

create index if not exists idx_booking_appointments_visit on booking_appointments(visit_id) where visit_id is not null;

comment on column booking_appointments.visit_id is 'Partes da mesma visita partilham este id (null = marcação simples).';
comment on column booking_appointments.visit_lead is 'Primeira parte da visita: é a que leva os lembretes.';
comment on column booking_appointments.team_notes is 'Notas para a equipa (a cliente não as vê).';
