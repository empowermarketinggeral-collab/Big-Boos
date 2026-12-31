-- =========================================================
-- 125 — Clientes novos num só caminho (plano de simplificação, parte 8)
--
-- Reunião → proposta → contrato → criar a marca. Só acrescenta:
-- reuniões, propostas e contratos que já existem ficam como estão e
-- continuam nas listas de sempre.
--
--   1. new_clients: cada cliente novo, com a fase em que está e as
--      ligações à reunião, à proposta, ao contrato e à marca criada.
--   2. proposals ganha serviços com preço, total, contagem de vistas
--      e quem aceitou.
--   3. A página pública da proposta passa a ler por proposal_public(slug)
--      (uma proposta de cada vez, conta as vistas) e o cliente pode
--      aceitar por proposal_accept(slug, nome). A leitura anónima direta
--      da tabela (que deixava listar todas as propostas enviadas) fecha.
--   4. Ao criar a marca, o contrato do cliente passa a estar ligado a ela
--      (new_client_link_contract), mesmo que já esteja assinado.
-- Pode correr-se mais de uma vez.
-- =========================================================

-- 1. CLIENTES NOVOS --------------------------------------------------------
create table if not exists new_clients (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  business_name text not null check (char_length(business_name) between 1 and 120),
  person_name text,
  email text,
  phone text,
  stage text not null default 'reuniao' check (stage in ('reuniao', 'proposta', 'contrato', 'marca', 'ganho', 'perdido')),
  meeting_at timestamptz,
  meeting_id uuid references meetings(id) on delete set null,
  proposal_id uuid references proposals(id) on delete set null,
  contract_id uuid references contracts(id) on delete set null,
  brand_id uuid references brands(id) on delete set null,
  lost_reason text,
  won_at timestamptz,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_new_clients_agency on new_clients(agency_id, stage, updated_at desc);

alter table new_clients enable row level security;

drop policy if exists new_clients_team on new_clients;
create policy new_clients_team on new_clients for all
  using (can_manage_agency(agency_id)) with check (can_manage_agency(agency_id));

-- 2. PROPOSTAS COM PREÇO ---------------------------------------------------
alter table proposals add column if not exists services jsonb not null default '[]'::jsonb; -- [{ name, detail, price_cents }]
alter table proposals add column if not exists total_cents integer;
alter table proposals add column if not exists period text not null default 'mes';
alter table proposals add column if not exists view_count integer not null default 0;
alter table proposals add column if not exists last_viewed_at timestamptz;
alter table proposals add column if not exists accepted_at timestamptz;
alter table proposals add column if not exists accepted_by_name text;

do $chk$
begin
  if not exists (select 1 from pg_constraint where conname = 'proposals_period_check') then
    alter table proposals add constraint proposals_period_check check (period in ('mes', 'ano', 'unico'));
  end if;
end $chk$;

-- 3. PÁGINA PÚBLICA DA PROPOSTA --------------------------------------------
create or replace function proposal_public(p_slug text)
returns jsonb
language plpgsql security definer
set search_path = public
as $fn$
declare
  v proposals;
  v_agency text;
begin
  select * into v from proposals where slug = p_slug and status in ('sent', 'accepted');
  if not found then
    return null;
  end if;
  -- Conta a vista (a equipa vê "vista N vezes, a última …").
  update proposals set view_count = view_count + 1, last_viewed_at = now() where id = v.id;
  select name into v_agency from agencies where id = v.agency_id;
  return jsonb_build_object(
    'client_name', v.client_name,
    'branding_color', v.branding_color,
    'phases', coalesce(v.phases, '[]'::jsonb),
    'services', coalesce(v.services, '[]'::jsonb),
    'total_cents', v.total_cents,
    'period', v.period,
    'status', v.status,
    'accepted_at', v.accepted_at,
    'agency_name', v_agency
  );
end;
$fn$;

create or replace function proposal_accept(p_slug text, p_name text)
returns jsonb
language plpgsql security definer
set search_path = public
as $fn$
declare
  v proposals;
  v_name text := left(trim(coalesce(p_name, '')), 120);
begin
  if char_length(v_name) < 2 then
    raise exception 'Escreva o seu nome para aceitar.';
  end if;
  select * into v from proposals where slug = p_slug and status in ('sent', 'accepted');
  if not found then
    raise exception 'Proposta não encontrada.';
  end if;
  if v.status = 'accepted' then
    return jsonb_build_object('accepted_at', v.accepted_at);
  end if;
  update proposals
     set status = 'accepted', approval_status = 'approved', accepted_at = now(), accepted_by_name = v_name
   where id = v.id
   returning * into v;
  insert into notifications (agency_id, area, message)
  values (v.agency_id, 'propostas', v_name || ' aceitou a proposta para ' || v.client_name || '. Falta fazer o contrato, em Clientes novos.');
  return jsonb_build_object('accepted_at', v.accepted_at);
end;
$fn$;

revoke all on function proposal_public(text) from public;
revoke all on function proposal_accept(text, text) from public;
grant execute on function proposal_public(text) to anon, authenticated;
grant execute on function proposal_accept(text, text) to anon, authenticated;

-- A página pública já não lê a tabela diretamente.
drop policy if exists proposals_public_read on proposals;

-- 4. LIGAR O CONTRATO À MARCA CRIADA ---------------------------------------
-- O contrato é feito antes de a marca existir. Quando a marca é criada,
-- o contrato (mesmo já assinado) passa a aparecer em Contrato e faturação
-- da marca. A regra dos contratos (migração 70) ganha só esta exceção.
create or replace function trg_contracts_guard() returns trigger
language plpgsql security definer set search_path = public as $guard$
begin
  new.updated_at := now();
  if coalesce(auth.role(), '') <> 'authenticated' then
    return new; -- service role / SQL Editor
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.body_hash is not null or new.sent_at is not null
       or new.agency_signed_at is not null or new.counterparty_signed_at is not null or new.completed_at is not null then
      raise exception 'Um contrato novo tem de começar como rascunho.';
    end if;
    return new;
  end if;

  -- Clientes novos (migração 125): new_client_link_contract liga um
  -- contrato já enviado ou assinado à marca criada. Só muda brand_id,
  -- de vazio para uma marca; tudo o resto tem de ficar igual.
  if current_setting('bb.contract_brand_link', true) = 'on'
     and old.brand_id is null and new.brand_id is not null
     and (new.agency_id, new.title, new.body_html, new.status, new.counterparty_name, new.counterparty_email,
          new.body_hash, new.sent_at, new.agency_signed_at, new.counterparty_signed_at, new.completed_at, new.app_url)
         is not distinct from
         (old.agency_id, old.title, old.body_html, old.status, old.counterparty_name, old.counterparty_email,
          old.body_hash, old.sent_at, old.agency_signed_at, old.counterparty_signed_at, old.completed_at, old.app_url) then
    return new;
  end if;

  if new.agency_id is distinct from old.agency_id then
    raise exception 'Não é possível mudar a agência de um contrato.';
  end if;
  if new.body_hash is distinct from old.body_hash or new.sent_at is distinct from old.sent_at
     or new.agency_signed_at is distinct from old.agency_signed_at
     or new.counterparty_signed_at is distinct from old.counterparty_signed_at
     or new.completed_at is distinct from old.completed_at or new.app_url is distinct from old.app_url then
    raise exception 'Estes campos só são preenchidos pelo envio e pelas assinaturas.';
  end if;

  -- Apagar uma marca desliga-a do contrato (on delete set null) — o
  -- registo do contrato mantém-se, mesmo assinado.
  if new.brand_id is null and old.brand_id is not null
     and (new.title, new.body_html, new.status, new.counterparty_name, new.counterparty_email)
         is not distinct from (old.title, old.body_html, old.status, old.counterparty_name, old.counterparty_email) then
    return new;
  end if;

  if old.status = 'draft' then
    if new.status not in ('draft', 'cancelled') then
      raise exception 'Para enviar o contrato usa "Assinar e enviar".';
    end if;
  elsif old.status = 'sent' then
    -- só se pode cancelar; o conteúdo já foi assinado pela agência
    if new.status not in ('sent', 'cancelled')
       or new.title is distinct from old.title or new.body_html is distinct from old.body_html
       or new.counterparty_name is distinct from old.counterparty_name
       or new.counterparty_email is distinct from old.counterparty_email
       or new.brand_id is distinct from old.brand_id then
      raise exception 'Um contrato enviado não pode ser alterado — só cancelado.';
    end if;
  else
    raise exception 'Um contrato % não pode ser alterado.', case old.status when 'signed' then 'assinado' else 'cancelado' end;
  end if;
  return new;
end;
$guard$;

create or replace function new_client_link_contract(p_client uuid)
returns void
language plpgsql security definer
set search_path = public
as $fn$
declare
  v new_clients;
begin
  select * into v from new_clients where id = p_client;
  if not found or not can_manage_agency(v.agency_id) then
    raise exception 'Sem acesso a este cliente.';
  end if;
  if v.contract_id is null or v.brand_id is null then
    return;
  end if;
  if brand_agency(v.brand_id) is distinct from v.agency_id then
    raise exception 'A marca não pertence a esta agência.';
  end if;
  perform set_config('bb.contract_brand_link', 'on', true);
  update contracts set brand_id = v.brand_id
   where id = v.contract_id and agency_id = v.agency_id and brand_id is null;
  perform set_config('bb.contract_brand_link', 'off', true);
end;
$fn$;

revoke all on function new_client_link_contract(uuid) from public, anon;
grant execute on function new_client_link_contract(uuid) to authenticated;
