-- =========================================================
-- 129 — Segurança, fase 3: código em 2 passos (app autenticadora)
--
-- Só acrescenta; ninguém fica afetado enquanto não ativar o código.
--   0. Correção de segurança (já existia antes): can_manage_agency,
--      can_manage_brand, is_approver_of e is_brand_member devolviam vazio
--      (null) em vez de "não" a quem não tem perfil. Nas regras das tabelas
--      isso já contava como "não", mas nas funções que verificam com
--      "if not …" o vazio deixava passar: uma conta da app das clientes
--      (que qualquer pessoa pode criar) conseguia, por exemplo, rodar e ler
--      o token de entrada de leads de outra marca, guardar o hottok da
--      Hotmart ou aprovar conteúdos. Passam a responder sempre sim ou não;
--      a lógica de quem pode o quê fica igual.
--   1. agencies.require_mfa: a agência pode obrigar a equipa (admin_geral,
--      membro, agencia_admin, agencia_membro) a usar o código em 2 passos.
--      Por omissão desligado.
--   2. mfa_satisfied(): verdadeiro quando a sessão já passou o código
--      (aal2) ou quando a pessoa não precisa dele (sem código ativado e sem
--      obrigação da agência). Guarda a resposta durante o pedido.
--   3. my_role(), my_agency(), my_brand_ids() e my_team_brand_ids() só
--      respondem com a sessão no nível certo. Como todas as regras de
--      acesso (can_manage_brand, is_brand_member, …) passam por elas, quem
--      tem o código ativado não vê nem muda nada só com a palavra-passe:
--      uma palavra-passe roubada deixa de chegar. A própria linha em
--      profiles continua legível (a app precisa dela para pedir o código).
--   4. my_mfa_status(): o que a app precisa de saber (código ativado,
--      obrigação da agência, nível da sessão).
--   5. agency_set_require_mfa(agência, ligar): só quem administra a agência,
--      e para ligar tem de ter já entrado com o código.
-- App das clientes: não usa profiles, não é afetada.
-- Pode correr-se mais de uma vez. No Supabase: Authentication →
-- Multi-Factor → TOTP tem de estar ativo (vem ativo por omissão).
-- =========================================================

-- 0. FUNÇÕES DE ACESSO SEMPRE SIM OU NÃO ------------------------------------
create or replace function can_manage_agency(target_agency uuid) returns boolean
language sql stable security definer set search_path = public as $fn$
  select coalesce(
    my_role() = 'admin_geral'
    or (my_role() = 'membro' and is_root_agency(target_agency))
    or (my_role() in ('agencia_admin', 'agencia_membro') and target_agency = my_agency()),
    false)
$fn$;

create or replace function can_manage_brand(target_brand uuid) returns boolean
language sql stable security definer set search_path = public as $fn$
  select coalesce(
    can_manage_agency(brand_agency(target_brand))
    and (my_team_unrestricted() or target_brand = any(my_team_brand_ids())),
    false)
$fn$;

create or replace function is_approver_of(target_brand uuid) returns boolean
language sql stable security definer set search_path = public as $fn$
  select coalesce(my_role() in ('aprovador_marca', 'agencia_aprovador') and target_brand = any(my_brand_ids()), false)
$fn$;

create or replace function is_brand_member(target_brand uuid) returns boolean
language sql stable security definer set search_path = public as $fn$
  select coalesce(can_manage_brand(target_brand) or is_approver_of(target_brand), false)
$fn$;

-- 1. OBRIGAÇÃO POR AGÊNCIA -------------------------------------------------
alter table agencies add column if not exists require_mfa boolean not null default false;

-- 2. A SESSÃO CUMPRE O CÓDIGO? ---------------------------------------------
create or replace function mfa_satisfied()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  v_uid uuid := auth.uid();
  v_jwt jsonb := coalesce(auth.jwt(), '{}'::jsonb);
  v_key text;
  v_cached text;
  v_ok boolean;
begin
  if v_uid is null then
    return true;
  end if;
  if coalesce(v_jwt ->> 'aal', 'aal1') = 'aal2' then
    return true;
  end if;
  v_key := v_uid::text || ':' || coalesce(v_jwt ->> 'session_id', '');
  v_cached := current_setting('bb.mfa_ok', true);
  if v_cached is not null and v_cached <> '' and split_part(v_cached, '=', 1) = v_key then
    return split_part(v_cached, '=', 2) = 'true';
  end if;
  v_ok := not (
    exists (select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status = 'verified')
    or exists (
      select 1 from profiles p join agencies a on a.id = p.agency_id
       where p.id = v_uid and a.require_mfa
         and p.role in ('admin_geral', 'membro', 'agencia_admin', 'agencia_membro')
    )
  );
  perform set_config('bb.mfa_ok', v_key || '=' || v_ok::text, true);
  return v_ok;
end;
$fn$;

-- 3. AS FUNÇÕES DE ACESSO SÓ RESPONDEM COM O CÓDIGO CUMPRIDO -----------------
create or replace function my_role() returns text
language sql stable security definer set search_path = public as $fn$
  select role from profiles where id = auth.uid() and mfa_satisfied()
$fn$;

create or replace function my_agency() returns uuid
language sql stable security definer set search_path = public as $fn$
  select agency_id from profiles where id = auth.uid() and mfa_satisfied()
$fn$;

create or replace function my_brand_ids() returns uuid[]
language sql stable security definer set search_path = public as $fn$
  select coalesce(brand_ids, '{}') from profiles where id = auth.uid() and mfa_satisfied()
$fn$;

create or replace function my_team_brand_ids() returns uuid[]
language sql stable security definer set search_path = public as $fn$
  select team_brand_ids from profiles where id = auth.uid() and mfa_satisfied()
$fn$;

-- 4. ESTADO PARA A APP -----------------------------------------------------
create or replace function my_mfa_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $fn$
  select jsonb_build_object(
    'enrolled', exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified'),
    'agencyRequires', exists (
      select 1 from profiles p join agencies a on a.id = p.agency_id
       where p.id = auth.uid() and a.require_mfa
         and p.role in ('admin_geral', 'membro', 'agencia_admin', 'agencia_membro')
    ),
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'satisfied', mfa_satisfied()
  )
$fn$;

-- 5. LIGAR/DESLIGAR A OBRIGAÇÃO NA AGÊNCIA ---------------------------------
create or replace function agency_set_require_mfa(p_agency uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if not coalesce(my_role() in ('admin_geral', 'agencia_admin') and can_manage_agency(p_agency), false) then
    raise exception 'Só quem administra a agência pode mudar isto.';
  end if;
  if p_on and coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Ativa primeiro o código em 2 passos na tua conta e entra com ele.';
  end if;
  update agencies set require_mfa = coalesce(p_on, false) where id = p_agency;
end;
$fn$;

revoke all on function mfa_satisfied() from public, anon;
revoke all on function my_mfa_status() from public, anon;
revoke all on function agency_set_require_mfa(uuid, boolean) from public, anon;
grant execute on function mfa_satisfied() to authenticated;
grant execute on function my_mfa_status() to authenticated;
grant execute on function agency_set_require_mfa(uuid, boolean) to authenticated;
