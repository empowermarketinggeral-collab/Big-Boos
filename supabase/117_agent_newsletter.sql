-- Newsletter pelos agentes (exceção à regra "os agentes não enviam mensagens").
--
-- O Painel chama agent_newsletter pela API do Supabase, com a mesma chave do
-- agent_crm (migração 116). Só funciona para chaves com can_newsletter = true
-- (a do Painel fica com true aqui).
--
--   agendar  : cria uma campanha de email AGENDADA na marca, para uma lista.
--              Quem envia é o Big Boss (cron campaigns-scheduled-run →
--              email-send): só a contactos com email, com consentimento de
--              email (opted_in_email) e sem as tags rgpd:opt-out / Não contactar.
--              {{primeiro_nome}} e as outras variáveis são preenchidas pelo
--              email-send em cada envio. Tem sempre o link para anular a
--              inscrição.
--   ver      : campanhas da marca (agendadas, a enviar, enviadas, canceladas)
--              com destinatários, enviados, falhas, aberturas e cliques.
--   cancelar : cancela uma campanha criada pelo Painel que ainda não começou
--              a ser enviada (volta a rascunho; não apaga nada).
--
-- Aberturas e cliques por campanha: colunas novas em email_sends
-- (opened_at, clicked_at), preenchidas pelo email-click a partir desta versão
-- do email-send (o link leva o id da campanha). Envios antigos ficam sem estes
-- números.
--
-- Cada ação de escrita fica em agent_gateway_log.
-- Cortar só a newsletter: update agent_gateway_keys set can_newsletter = false;
-- Pode correr-se mais do que uma vez.

alter table agent_gateway_keys add column if not exists can_newsletter boolean not null default false;
update agent_gateway_keys set can_newsletter = true
 where key_sha256 = 'e1c9252fb4c2f4a5dafc6d5afa8aa35f2f61055a2203a1394e19fa3906b5677a';

alter table email_sends add column if not exists opened_at timestamptz;
alter table email_sends add column if not exists clicked_at timestamptz;

-- O email-click marca a abertura/o clique do envio desta campanha (só a 1.ª vez).
create or replace function email_send_mark(p_campaign uuid, p_contact uuid, p_action text) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if p_campaign is null or p_contact is null then return; end if;
  if p_action = 'o' then
    update email_sends set opened_at = now()
     where campaign_id = p_campaign and contact_id = p_contact and opened_at is null;
  elsif p_action = 'c' then
    update email_sends set clicked_at = coalesce(clicked_at, now()), opened_at = coalesce(opened_at, now())
     where campaign_id = p_campaign and contact_id = p_contact and (clicked_at is null or opened_at is null);
  end if;
end
$fn$;
revoke all on function email_send_mark(uuid, uuid, text) from public, anon, authenticated;
grant execute on function email_send_mark(uuid, uuid, text) to service_role;

create or replace function agent_newsletter(p_key text, p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_key agent_gateway_keys;
  v_args jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  v_act text := lower(btrim(coalesce(p_action, '')));
  v_agent text := left(btrim(coalesce(p_args->>'_agente', '')), 80);
  v_brand uuid;
  v_domain email_domains;
  v_from text;
  v_rem text;
  v_lista text;
  v_tag uuid;
  v_emails text[];
  v_ids uuid[];
  v_subject text;
  v_pre text;
  v_body text;
  v_when timestamptz;
  v_cid uuid;
  v_sem_nome int := 0;
  v_estado text;
  v_lim int := agent_gw_int(p_args->>'limite', 30, 1, 200);
  v_res jsonb;
  v_n int;
begin
  select * into v_key from agent_gateway_keys
   where key_sha256 = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex')
     and revoked_at is null;
  if not found or length(coalesce(p_key, '')) < 32 then
    return jsonb_build_object('ok', false, 'erro', 'Chave do agente inválida.');
  end if;
  if not v_key.can_newsletter then
    return jsonb_build_object('ok', false, 'erro', 'Esta chave não pode agendar newsletters.');
  end if;
  if v_act not in ('', 'ajuda', 'agendar', 'ver', 'cancelar') then
    return jsonb_build_object('ok', false, 'erro', 'Ação desconhecida: ' || v_act || ' (agendar, ver, cancelar).');
  end if;

  begin
    if v_act in ('', 'ajuda') then
      return jsonb_build_object('ok', true, 'acoes', jsonb_build_object(
        'agendar', 'Cria uma campanha de email agendada: marca, lista (inscritos | tag:NOME | emails:a@b,c@d), assunto, pre_cabecalho, corpo_html, enviar_em, remetente?.',
        'ver', 'Campanhas de email da marca (marca?, estado?, limite?) com destinatários, enviados, falhas, aberturas e cliques.',
        'cancelar', 'Cancela uma campanha criada pelo Painel que ainda não começou a sair (id).'));
    end if;

    -- ------------------------------------------------------------ agendar
    if v_act = 'agendar' then
      v_brand := agent_gw_brand(v_key.brand_ids, v_args->>'marca');
      select * into v_domain from email_domains where brand_id = v_brand order by verified desc nulls last, created_at limit 1;
      if v_domain.id is null or coalesce(v_domain.from_email, '') = '' then
        raise exception 'Esta marca não tem email ligado no Big Boss (Definições → Email).';
      end if;
      v_from := case when coalesce(v_domain.from_name, '') <> '' then v_domain.from_name || ' <' || v_domain.from_email || '>' else v_domain.from_email end;
      v_rem := btrim(coalesce(v_args->>'remetente', ''));
      if v_rem <> '' and lower(v_rem) not in (lower(v_domain.from_email), lower(coalesce(v_domain.from_name, '')), lower(v_from)) then
        raise exception 'O Big Boss envia desta marca sempre de % (para mudar, muda o email ligado da marca). Deixa o remetente vazio.', v_from;
      end if;

      v_subject := left(btrim(coalesce(v_args->>'assunto', '')), 200);
      v_pre := left(btrim(coalesce(v_args->>'pre_cabecalho', '')), 250);
      v_body := btrim(coalesce(v_args->>'corpo_html', ''));
      if v_subject = '' then raise exception 'Falta o assunto.'; end if;
      if v_body = '' then raise exception 'Falta o corpo_html.'; end if;
      if length(v_body) > 200000 then raise exception 'O corpo_html é demasiado grande (máximo 200 000 caracteres).'; end if;
      if (v_subject || v_body) ~ '\[AJUSTAR' then raise exception 'O texto ainda tem [AJUSTAR]: corrige antes de agendar.'; end if;

      v_when := agent_gw_ts(v_args->>'enviar_em');
      if v_when is null then raise exception 'Falta enviar_em (AAAA-MM-DDTHH:MM, hora de Lisboa).'; end if;
      if v_when < now() - interval '5 minutes' then raise exception 'enviar_em já passou: %', to_char(v_when at time zone 'Europe/Lisbon', 'YYYY-MM-DD HH24:MI'); end if;
      if v_when < now() then v_when := now(); end if;

      -- Destinatários: sempre com email, consentimento de email e sem bloqueio.
      v_lista := btrim(coalesce(v_args->>'lista', ''));
      if v_lista = '' then raise exception 'Falta a lista (inscritos, tag:NOME ou emails:a@b).'; end if;
      if lower(v_lista) ~ '^emails?:' then
        v_emails := array(select lower(btrim(x)) from regexp_split_to_table(regexp_replace(v_lista, '^[^:]*:', ''), '[,;\s]+') x where btrim(x) <> '');
        if coalesce(array_length(v_emails, 1), 0) = 0 then raise exception 'A lista emails: está vazia.'; end if;
        if array_length(v_emails, 1) > 50 then raise exception 'A lista emails: aceita até 50 endereços (é para testes).'; end if;
      elsif lower(v_lista) not in ('inscritos', 'todos', 'todos os inscritos') then
        select id into v_tag from tags where brand_id = v_brand and lower(name) = lower(btrim(regexp_replace(v_lista, '^tag:', '', 'i')));
        if v_tag is null then raise exception 'Não há nenhuma tag "%" nesta marca. Usa inscritos, tag:NOME ou emails:a@b.', btrim(regexp_replace(v_lista, '^tag:', '', 'i')); end if;
      end if;

      select array_agg(c.id order by c.created_at), count(*) filter (where coalesce(btrim(c.name), '') = '')
        into v_ids, v_sem_nome
        from contacts c
       where c.brand_id = v_brand
         and coalesce(btrim(c.email), '') <> ''
         and c.opted_in_email is true
         and (v_emails is null or lower(btrim(c.email)) = any(v_emails))
         and (v_tag is null or exists (select 1 from contact_tags ct where ct.contact_id = c.id and ct.tag_id = v_tag))
         and not exists (
           select 1 from contact_tags ct join tags t on t.id = ct.tag_id
            where ct.contact_id = c.id and lower(btrim(t.name)) in ('rgpd:opt-out', 'não contactar', 'nao contactar'));
      if coalesce(array_length(v_ids, 1), 0) = 0 then
        raise exception 'Ninguém na lista "%" tem email com consentimento (e sem rgpd:opt-out).', v_lista;
      end if;

      -- Pré-cabeçalho escondido + link para anular a inscrição (se o corpo não o tiver).
      if v_pre <> '' then
        v_body := '<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">'
               || replace(replace(replace(v_pre, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</div>' || v_body;
      end if;
      if position('{{anular_subscricao}}' in v_body) = 0 then
        v_body := v_body || '<p style="font-size:12px;line-height:1.5;color:#8a8a8a;margin-top:32px">Recebes este email porque te inscreveste. '
               || '<a href="{{anular_subscricao}}" style="color:#8a8a8a">Anular a inscrição</a>.</p>';
      end if;

      insert into email_campaigns (brand_id, domain_id, name, subject, body_html, status, scheduled_at, scheduled_payload, scheduled_offset, sent_today)
      values (v_brand, v_domain.id, left('Newsletter · ' || v_subject, 200), v_subject, v_body, 'scheduled', v_when,
              jsonb_build_object('contactIds', to_jsonb(v_ids), 'includeWithoutConsent', false, 'origem', 'painel',
                                 'agente', nullif(v_agent, ''), 'lista', v_lista),
              0, 0)
      returning id into v_cid;

      insert into agent_gateway_log (key_id, agent, action, brand_id, target_id, detail)
      values (v_key.id, v_agent, 'agendar_newsletter', v_brand, v_cid,
              left(v_subject || ' | ' || v_lista || ' | ' || array_length(v_ids, 1) || ' destinatários | ' || to_char(v_when at time zone 'Europe/Lisbon', 'YYYY-MM-DD HH24:MI'), 500));

      return jsonb_build_object(
        'ok', true, 'id', v_cid, 'destinatarios', array_length(v_ids, 1),
        'enviar_em', to_char(v_when at time zone 'Europe/Lisbon', 'YYYY-MM-DD"T"HH24:MI'),
        'remetente', v_from,
        'aviso', case when v_sem_nome > 0 and (v_subject || v_body) ~ '\{\{\s*primeiro_nome\s*\}\}'
                      then v_sem_nome || ' contacto(s) sem nome serão saltados por causa de {{primeiro_nome}} sem reserva (usa {{primeiro_nome|}} para não os saltar).'
                      end);
    end if;

    -- ------------------------------------------------------------ ver
    if v_act = 'ver' then
      if btrim(coalesce(v_args->>'marca', '')) <> '' then
        v_brand := agent_gw_brand(v_key.brand_ids, v_args->>'marca');
      end if;
      v_estado := lower(btrim(coalesce(v_args->>'estado', '')));
      if v_estado <> '' and v_estado not in ('agendada', 'a_enviar', 'enviada', 'cancelada', 'rascunho') then
        raise exception 'estado tem de ser um destes: agendada, a_enviar, enviada, cancelada, rascunho';
      end if;
      select coalesce(jsonb_agg(x order by x->>'quando' desc), '[]'::jsonb) into v_res from (
        select jsonb_build_object(
          'id', ec.id,
          'marca', b.name,
          'nome', ec.name,
          'assunto', ec.subject,
          'estado', e.estado,
          'quando', to_char(coalesce(ec.scheduled_at, ec.created_at) at time zone 'Europe/Lisbon', 'YYYY-MM-DD"T"HH24:MI'),
          'destinatarios', case when jsonb_typeof(ec.scheduled_payload->'contactIds') = 'array' then jsonb_array_length(ec.scheduled_payload->'contactIds') end,
          'enviados', s.enviados, 'falhados', s.falhados, 'aberturas', s.aberturas, 'cliques', s.cliques,
          'ultimo_erro', ec.last_error,
          'criada_pelo_painel', coalesce(ec.scheduled_payload->>'origem', '') = 'painel',
          'agente', ec.scheduled_payload->>'agente',
          'lista', ec.scheduled_payload->>'lista') as x
          from email_campaigns ec
          join brands b on b.id = ec.brand_id
          cross join lateral (
            select case
              when ec.status = 'sent' then 'enviada'
              when ec.status in ('scheduled', 'sending') and coalesce(ec.scheduled_offset, 0) = 0 and ec.status = 'scheduled' then 'agendada'
              when ec.status in ('scheduled', 'sending') then 'a_enviar'
              when ec.status = 'draft' and coalesce(ec.last_error, '') like 'Cancelada%' then 'cancelada'
              else 'rascunho' end as estado) e
          cross join lateral (
            select count(*) filter (where es.status <> 'failed') as enviados,
                   count(*) filter (where es.status = 'failed') as falhados,
                   count(*) filter (where es.opened_at is not null) as aberturas,
                   count(*) filter (where es.clicked_at is not null) as cliques
              from email_sends es where es.campaign_id = ec.id) s
         where (v_brand is null or ec.brand_id = v_brand)
           and (v_key.brand_ids is null or ec.brand_id = any(v_key.brand_ids))
           and (v_estado = '' or e.estado = v_estado)
         order by coalesce(ec.scheduled_at, ec.created_at) desc
         limit v_lim) q;
      return jsonb_build_object('ok', true, 'total', jsonb_array_length(v_res), 'newsletters', v_res);
    end if;

    -- ------------------------------------------------------------ cancelar
    if v_act = 'cancelar' then
      select ec.id, ec.brand_id into v_cid, v_brand from email_campaigns ec
       where ec.id::text = btrim(coalesce(v_args->>'id', ''))
         and (v_key.brand_ids is null or ec.brand_id = any(v_key.brand_ids));
      if v_cid is null then raise exception 'Campanha não encontrada.'; end if;
      if not exists (select 1 from email_campaigns where id = v_cid and coalesce(scheduled_payload->>'origem', '') = 'painel') then
        raise exception 'Só se cancelam aqui campanhas criadas pelo Painel. Esta cancela-se no Big Boss.';
      end if;
      update email_campaigns
         set status = 'draft', scheduled_at = null,
             last_error = 'Cancelada pelo Painel em ' || to_char(now() at time zone 'Europe/Lisbon', 'YYYY-MM-DD HH24:MI') || coalesce(' (' || nullif(v_agent, '') || ')', '')
       where id = v_cid and status = 'scheduled' and coalesce(scheduled_offset, 0) = 0;
      get diagnostics v_n = row_count;
      if v_n = 0 then
        raise exception 'Já não dá para cancelar: a campanha já começou a sair, já foi enviada ou já estava cancelada.';
      end if;
      insert into agent_gateway_log (key_id, agent, action, brand_id, target_id, detail)
      values (v_key.id, v_agent, 'cancelar_newsletter', v_brand, v_cid, 'cancelada');
      return jsonb_build_object('ok', true, 'id', v_cid, 'estado', 'cancelada');
    end if;

    return jsonb_build_object('ok', false, 'erro', 'Ação desconhecida: ' || v_act);
  exception when others then
    return jsonb_build_object('ok', false, 'erro', sqlerrm);
  end;
end
$fn$;

revoke all on function agent_newsletter(text, text, jsonb) from public;
grant execute on function agent_newsletter(text, text, jsonb) to anon, authenticated, service_role;

-- A API do Supabase passa a ver a função nova.
notify pgrst, 'reload schema';
