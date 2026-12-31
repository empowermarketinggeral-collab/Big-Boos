-- =========================================================
-- 126 — Automações em quadro branco
--
-- Só acrescenta; as automações que já existem continuam a correr igual.
--   1. Decisões "sim ou não": um passo do tipo 'condition' pode ter um
--      caminho "Se sim" (passos com parent_step_id = a decisão). Quem
--      responde "não" continua pela linha principal. Os passos de sempre
--      ficam na linha principal (parent_step_id vazio).
--   2. automation_step_log: por onde passou cada pessoa (feito, saltado,
--      falhou, sim, não). Escrito só pelo motor (service role); dá os
--      números de cada bloco do quadro.
--   3. automation_runs.repeat_current: o motor volta ao mesmo passo
--      (ex.: email adiado para o horário de envio) sem depender do passo
--      anterior, o que funciona também dentro de um caminho "Se sim".
--      Bloco novo "Pergunta com botões" (ask_question): cada botão é um
--      caminho (passos com config.path = id do botão; "timeout" = sem
--      resposta).
--   4. email_sends ganha opened_at e clicked_at: a abertura e o clique
--      passam a contar por envio (decisão "Abriu o email?").
--   5. automation_stats(automação): os números do quadro, lidos com a RLS
--      de quem pergunta.
--   6. Um passo com histórico (emails enviados, execuções terminadas) já
--      se pode apagar: o histórico fica, sem apontar para o passo.
-- Pode correr-se mais de uma vez. Depois de a correr, atualizar as funções
-- automations-run e email-click.
-- =========================================================

-- 1. CAMINHO "SE SIM" --------------------------------------------------------
alter table automation_steps add column if not exists parent_step_id uuid references automation_steps(id) on delete cascade;
create index if not exists idx_automation_steps_parent on automation_steps(parent_step_id) where parent_step_id is not null;

-- 2. REGISTO POR PASSO -----------------------------------------------------
create table if not exists automation_step_log (
  id bigint generated always as identity primary key,
  brand_id uuid not null references brands(id) on delete cascade,
  automation_id uuid not null references automations(id) on delete cascade,
  run_id uuid references automation_runs(id) on delete cascade,
  step_id uuid not null references automation_steps(id) on delete cascade,
  contact_id uuid references contacts(id) on delete cascade,
  outcome text not null check (outcome in ('done', 'skipped', 'failed', 'yes', 'no')),
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists idx_automation_step_log_step on automation_step_log(step_id, outcome);
create index if not exists idx_automation_step_log_automation on automation_step_log(automation_id, created_at desc);

alter table automation_step_log enable row level security;
drop policy if exists automation_step_log_select on automation_step_log;
create policy automation_step_log_select on automation_step_log for select using (can_manage_brand(brand_id));
-- Sem políticas de escrita: só o motor (service role) escreve.

-- 3. VOLTAR AO MESMO PASSO -------------------------------------------------
alter table automation_runs add column if not exists repeat_current boolean not null default false;
-- Quando o passo atual começou (o bloco "Pergunta com botões" espera pela
-- resposta a partir daqui).
alter table automation_runs add column if not exists step_started_at timestamptz;

-- Bloco "Pergunta com botões" (ask_question): envia uma pergunta de
-- whatsapp_questions e segue pelo caminho do botão escolhido (passos com
-- config.path = id da opção, ou "timeout" para quem não responde).
alter table automation_steps drop constraint if exists automation_steps_action_type_check;
alter table automation_steps add constraint automation_steps_action_type_check check (action_type in (
  'send_whatsapp', 'send_sms', 'send_email', 'add_tag', 'remove_tag', 'create_task',
  'assign_user', 'create_deal', 'update_contact', 'move_pipeline_stage', 'http_request', 'start_automation',
  'notify_team', 'ask_question'
));

-- 4. ABERTURAS E CLIQUES POR ENVIO -----------------------------------------
alter table email_sends add column if not exists opened_at timestamptz;
alter table email_sends add column if not exists clicked_at timestamptz;
create index if not exists idx_email_sends_step on email_sends(automation_step_id) where automation_step_id is not null;

-- 6. APAGAR UM PASSO -------------------------------------------------------
-- Um passo que já enviou emails ou onde terminaram execuções não se podia
-- apagar (a base de dados recusava). O histórico fica; só deixa de apontar
-- para o passo apagado. O quadro não deixa apagar um passo com pessoas à
-- espera nele.
do $fk$
declare
  r record;
begin
  for r in
    select con.conname, rel.relname, att.attname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
    where con.contype = 'f'
      and con.confrelid = 'automation_steps'::regclass
      and con.confdeltype = 'a'
      and ((rel.relname = 'email_sends' and att.attname = 'automation_step_id')
        or (rel.relname = 'automation_runs' and att.attname = 'current_step_id')
        or (rel.relname = 'automation_steps' and att.attname in ('on_true_step_id', 'on_false_step_id')))
  loop
    execute format('alter table %I drop constraint %I', r.relname, r.conname);
    execute format('alter table %I add constraint %I foreign key (%I) references automation_steps(id) on delete set null',
                   r.relname, r.conname, r.attname);
  end loop;
end $fk$;

-- 5. NÚMEROS DO QUADRO -----------------------------------------------------
create or replace function automation_stats(p_automation uuid)
returns jsonb
language sql stable
set search_path = public
as $fn$
  with runs as (
    select status, current_step_id, created_at from automation_runs where automation_id = p_automation
  ),
  steps as (
    select id from automation_steps where automation_id = p_automation
  ),
  logs as (
    select step_id, outcome, count(*) as n
    from automation_step_log
    where automation_id = p_automation
    group by step_id, outcome
  ),
  paths as (
    select step_id, substr(detail, 6) as path, count(*) as n
    from automation_step_log
    where automation_id = p_automation and outcome = 'done' and detail like 'path:%'
    group by step_id, substr(detail, 6)
  ),
  here as (
    select current_step_id as step_id, count(*) as n
    from runs where status = 'waiting' and current_step_id is not null
    group by current_step_id
  ),
  mails as (
    select automation_step_id as step_id,
           count(*) filter (where status <> 'failed' and sent_at is not null) as sent,
           count(*) filter (where opened_at is not null or status in ('opened', 'clicked')) as opened,
           count(*) filter (where clicked_at is not null or status = 'clicked') as clicked,
           count(*) filter (where status = 'failed') as failed
    from email_sends
    where automation_step_id in (select id from steps)
    group by automation_step_id
  )
  select jsonb_build_object(
    'runs', jsonb_build_object(
      'entered', (select count(*) from runs),
      'thisMonth', (select count(*) from runs where created_at >= date_trunc('month', now() at time zone 'Europe/Lisbon') at time zone 'Europe/Lisbon'),
      'thisWeek', (select count(*) from runs where created_at >= now() - interval '7 days'),
      'active', (select count(*) from runs where status in ('running', 'waiting')),
      'finished', (select count(*) from runs where status in ('completed', 'cancelled')),
      'failed', (select count(*) from runs where status = 'failed')
    ),
    'steps', coalesce((
      select jsonb_object_agg(s.id, jsonb_build_object(
        'done', coalesce((select n from logs l where l.step_id = s.id and l.outcome = 'done'), 0),
        'skipped', coalesce((select n from logs l where l.step_id = s.id and l.outcome = 'skipped'), 0),
        'failed', coalesce((select n from logs l where l.step_id = s.id and l.outcome = 'failed'), 0),
        'yes', coalesce((select n from logs l where l.step_id = s.id and l.outcome = 'yes'), 0),
        'no', coalesce((select n from logs l where l.step_id = s.id and l.outcome = 'no'), 0),
        'here', coalesce((select n from here h where h.step_id = s.id), 0),
        'sent', coalesce((select sent from mails m where m.step_id = s.id), 0),
        'opened', coalesce((select opened from mails m where m.step_id = s.id), 0),
        'clicked', coalesce((select clicked from mails m where m.step_id = s.id), 0),
        'mailFailed', coalesce((select failed from mails m where m.step_id = s.id), 0),
        'paths', coalesce((select jsonb_object_agg(p.path, p.n) from paths p where p.step_id = s.id), '{}'::jsonb)
      ))
      from steps s
    ), '{}'::jsonb)
  );
$fn$;

revoke all on function automation_stats(uuid) from public, anon;
grant execute on function automation_stats(uuid) to authenticated;
