-- =========================================================
-- 127 — Segurança, fase 1
--
-- Só fecha portas; não apaga nenhum dado nem nenhum ficheiro.
--   1. Ficheiros: ninguém de fora consegue LISTAR os ficheiros dos buckets
--      brand-logos, content-media, link-media, portfolio-media e
--      meeting-files. Antes bastava a chave pública do site para ver a
--      lista de todos os ficheiros de todas as marcas (PDFs das reuniões,
--      conteúdos por aprovar). Os links que já existem continuam a abrir:
--      um bucket público serve o ficheiro pelo endereço, sem esta regra.
--      Quem tem sessão só vê a lista do que gere (ou da sua marca), o que
--      basta para substituir um ficheiro (upload com upsert).
--   2. Limite de tentativas (public_rate_limits + rate_limit_hit): usado
--      pela booking-create para que a página de marcação não sirva para
--      gastar o saldo da Twilio com SMS/WhatsApp a números ao calhas.
--      Só a service role lhe chega.
--   3. Funções internas fechadas ao público: start_automation_run e
--      start_automations_for (deixavam arrancar automações noutra marca
--      pela API) e as funções dos triggers. Os triggers continuam a
--      funcionar igual: o Postgres não pede permissão para os disparar.
-- Pode correr-se mais de uma vez. Depois de a correr, atualizar as funções
-- booking-create, automations-run, booking-reminders, social-publish e
-- twilio-usage-sync.
-- =========================================================

-- 1. FICHEIROS: SEM LISTAGEM PÚBLICA ---------------------------------------
drop policy if exists "brand-logos_select" on storage.objects;
drop policy if exists "content-media_select" on storage.objects;
drop policy if exists "link-media_select" on storage.objects;
drop policy if exists "portfolio-media_select" on storage.objects;
drop policy if exists meeting_files_select on storage.objects;

create policy "brand-logos_select" on storage.objects for select to authenticated
  using (bucket_id = 'brand-logos' and (can_manage_brand(storage_path_owner_id(name)) or is_brand_member(storage_path_owner_id(name))));
create policy "content-media_select" on storage.objects for select to authenticated
  using (bucket_id = 'content-media' and (can_manage_brand(storage_path_owner_id(name)) or is_brand_member(storage_path_owner_id(name))));
create policy "link-media_select" on storage.objects for select to authenticated
  using (bucket_id = 'link-media' and (storage_path_owner_id(name) = auth.uid() or can_manage_brand(storage_path_owner_id(name)) or can_manage_agency(storage_path_owner_id(name))));
create policy "portfolio-media_select" on storage.objects for select to authenticated
  using (bucket_id = 'portfolio-media' and exists (select 1 from presentations p where p.id = storage_path_owner_id(name) and can_manage_agency(p.agency_id)));
create policy meeting_files_select on storage.objects for select to authenticated
  using (bucket_id = 'meeting-files' and exists (select 1 from meetings m where m.id = storage_path_owner_id(name) and can_manage_agency(m.agency_id)));

-- 2. LIMITE DE TENTATIVAS --------------------------------------------------
create table if not exists public_rate_limits (
  id bigint generated always as identity primary key,
  key text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_public_rate_limits_key on public_rate_limits(key, created_at);
alter table public_rate_limits enable row level security;
-- Sem políticas: só a service role lê e escreve.

-- Regista uma tentativa com esta chave e diz se ainda está dentro do limite
-- (p_max tentativas em p_window_seconds). true = pode seguir.
create or replace function rate_limit_hit(p_key text, p_window_seconds integer, p_max integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_count integer;
begin
  if p_key is null or p_key = '' then
    return true;
  end if;
  perform pg_advisory_xact_lock(hashtext('rate_limit:' || p_key));
  delete from public_rate_limits
   where key = p_key and created_at < now() - make_interval(secs => p_window_seconds);
  select count(*) into v_count from public_rate_limits where key = p_key;
  if v_count >= p_max then
    return false;
  end if;
  insert into public_rate_limits (key) values (p_key);
  -- Limpeza de vez em quando das chaves que não voltaram a aparecer.
  if random() < 0.02 then
    delete from public_rate_limits where created_at < now() - interval '2 days';
  end if;
  return true;
end;
$fn$;

revoke all on function rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function rate_limit_hit(text, integer, integer) to service_role;

-- 3. FUNÇÕES INTERNAS FECHADAS AO PÚBLICO ----------------------------------
do $blk$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and (p.prorettype = 'trigger'::regtype
            or p.proname in ('start_automation_run', 'start_automations_for'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end
$blk$;

do $blk$
begin
  if to_regprocedure('start_automations_for(uuid, text, uuid)') is not null then
    alter function start_automations_for(uuid, text, uuid) set search_path = public;
  end if;
end
$blk$;
