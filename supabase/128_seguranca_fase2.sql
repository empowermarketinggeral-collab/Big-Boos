-- =========================================================
-- 128 — Segurança, fase 2: limite nas respostas aos formulários
--
-- Só acrescenta. Os formulários públicos gravam a resposta direto na
-- base de dados (sem login) e cada resposta pode arrancar automações que
-- enviam emails e mensagens. Sem limite, alguém podia encher um
-- formulário com milhares de respostas (e emails de outras pessoas) e
-- pôr o domínio da marca a enviar emails a quem não pediu.
--   1. request_ip(): o endereço de internet de quem faz o pedido (o que a
--      API do Supabase recebe em x-forwarded-for).
--   2. Respostas a formulários (form_submissions, também as do quiz) vindas
--      de fora: no máximo 5 por endereço e formulário em 10 minutos e 300
--      por formulário numa hora. A equipa e as funções (service role) não
--      têm limite.
--   3. Visitas e cliques das landing pages (funnel_events, se a tabela
--      existir): no máximo 600 por endereço numa hora.
-- Usa a tabela e a função de limite da migração 127 (corre essa antes).
-- Pode correr-se mais de uma vez.
-- =========================================================

-- 1. ENDEREÇO DE QUEM PEDE -------------------------------------------------
create or replace function request_ip()
returns text
language sql
stable
set search_path = public
as $fn$
  select nullif(trim(split_part(coalesce(
    (nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for'),
    (nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip'),
    ''), ',', 1)), '');
$fn$;

-- Papel de quem fez o pedido pela API (anon, authenticated, service_role).
create or replace function request_role()
returns text
language sql
stable
set search_path = public
as $fn$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::json ->> 'role', '');
$fn$;

-- 2. FORMULÁRIOS -----------------------------------------------------------
create or replace function trg_form_submission_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_ip text := request_ip();
begin
  if request_role() <> 'anon' then
    return new;
  end if;
  if v_ip is not null and not rate_limit_hit('form:ip:' || v_ip || ':' || new.form_id, 600, 5) then
    raise exception 'Demasiadas respostas seguidas. Tente outra vez daqui a uns minutos.' using errcode = 'P0001';
  end if;
  if not rate_limit_hit('form:all:' || new.form_id, 3600, 300) then
    raise exception 'Demasiadas respostas seguidas. Tente outra vez daqui a uns minutos.' using errcode = 'P0001';
  end if;
  return new;
end;
$fn$;

do $blk$
begin
  if to_regclass('public.form_submissions') is not null then
    execute 'drop trigger if exists form_submissions_rate_limit on form_submissions';
    execute 'create trigger form_submissions_rate_limit before insert on form_submissions for each row execute function trg_form_submission_rate_limit()';
  end if;
end
$blk$;

-- 3. LANDING PAGES ---------------------------------------------------------
create or replace function trg_funnel_event_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_ip text := request_ip();
begin
  if request_role() <> 'anon' or v_ip is null then
    return new;
  end if;
  if not rate_limit_hit('funnel:ip:' || v_ip, 3600, 600) then
    raise exception 'Demasiados pedidos seguidos.' using errcode = 'P0001';
  end if;
  return new;
end;
$fn$;

-- Só se a tabela existir (a migração 26, das landing pages, pode nunca ter corrido).
do $blk$
begin
  if to_regclass('public.funnel_events') is not null then
    execute 'drop trigger if exists funnel_events_rate_limit on funnel_events';
    execute 'create trigger funnel_events_rate_limit before insert on funnel_events for each row execute function trg_funnel_event_rate_limit()';
  end if;
end
$blk$;

revoke all on function trg_form_submission_rate_limit() from public, anon, authenticated;
revoke all on function trg_funnel_event_rate_limit() from public, anon, authenticated;
