import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase, invokeFunction, fetchAll } from "../../lib/supabaseClient.js";
import { c, sans, serif, display, Modal, inputStyle, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import {
  VariableChips, useVariableInsert, IncludeWithoutConsent, blockedContactIds, sendInBatches, SendResultSummary,
  ScheduleCampaignModal, ScheduledNotice, scheduleCampaign, unscheduleCampaign, campaignStatusLabel, CampaignResults,
} from "../../shared/MessageVariables.jsx";
import { useUrlState, setParams } from "../../shared/urlState.js";
import { ArrowLeft, MessageCircle, Mail, MessageSquare, Plus, Send, Clock, Trash2, X } from "lucide-react";

/* ---------------------------------------------------------
   CAMPANHAS — um só sítio para as campanhas de WhatsApp, email e SMS,
   com os mesmos 4 passos: por onde vai, quem recebe, a mensagem e
   quando. Cada campanha continua na tabela do seu canal
   (whatsapp_campaigns, email_campaigns, sms_campaigns) e sai pelas
   mesmas funções de sempre (whatsapp-campaign-send, email-send,
   sms-campaign-send) ou pelo agendamento (campaigns-scheduled-run).
   As campanhas antigas aparecem aqui como estão.
--------------------------------------------------------- */

const CHANNELS = {
  whatsapp: { label: "WhatsApp", icon: MessageCircle, table: "whatsapp_campaigns", consent: "opted_in_whatsapp", field: "phone", fn: "whatsapp-campaign-send", batch: 500, contactLabel: "telefone" },
  email: { label: "Email", icon: Mail, table: "email_campaigns", consent: "opted_in_email", field: "email", fn: "email-send", batch: 100, contactLabel: "email" },
  sms: { label: "SMS", icon: MessageSquare, table: "sms_campaigns", consent: "opted_in_sms", field: "phone", fn: "sms-campaign-send", batch: 500, contactLabel: "telefone" },
};
const CHANNEL_KEYS = ["whatsapp", "email", "sms"];
const STEPS = ["Por onde vai", "Quem recebe", "A mensagem", "Quando"];

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-PT", { day: "numeric", month: "short", year: "numeric" }) : "");

/* ---------------------------------------------------------
   DATA (as mesmas chaves de cache dos módulos de cada canal)
--------------------------------------------------------- */
function useAllCampaigns(brandId) {
  const refetchInterval = (q) => ((q.state.data || []).some((cp) => cp.status === "scheduled" || cp.status === "sending") ? 20000 : false);
  const wa = useQuery({
    queryKey: ["whatsapp_campaigns", brandId], enabled: !!brandId, refetchInterval,
    queryFn: async () => {
      const { data, error } = await supabase.from("whatsapp_campaigns").select("*, whatsapp_templates(name, status, variables, body)").eq("brand_id", brandId).order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
  const em = useQuery({
    queryKey: ["email_campaigns", brandId], enabled: !!brandId, refetchInterval,
    queryFn: async () => {
      const { data, error } = await supabase.from("email_campaigns").select("*").eq("brand_id", brandId).order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
  const sm = useQuery({
    queryKey: ["sms_campaigns", brandId], enabled: !!brandId, refetchInterval,
    queryFn: async () => {
      const { data, error } = await supabase.from("sms_campaigns").select("*").eq("brand_id", brandId).order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
  const list = [
    ...(wa.data || []).map((cp) => ({ ...cp, channel: "whatsapp" })),
    ...(em.data || []).map((cp) => ({ ...cp, channel: "email" })),
    ...(sm.data || []).map((cp) => ({ ...cp, channel: "sms" })),
  ].sort((a, b) => new Date(b.scheduled_at || b.created_at) - new Date(a.scheduled_at || a.created_at));
  return { list, isLoading: wa.isLoading || em.isLoading || sm.isLoading, error: wa.error || em.error || sm.error };
}

export function useChannelAccounts(brandId) {
  return useQuery({
    queryKey: ["comm_accounts", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      const [wa, em, sm] = await Promise.all([
        supabase.from("whatsapp_accounts").select("id, provider, display_phone, status").eq("brand_id", brandId).maybeSingle(),
        supabase.from("email_domains").select("id, domain, from_name, from_email, verified").eq("brand_id", brandId).maybeSingle(),
        supabase.from("sms_accounts").select("id, from_number, status").eq("brand_id", brandId).maybeSingle(),
      ]);
      return { whatsapp: wa.data || null, email: em.data || null, sms: sm.data || null };
    },
  });
}

function useAudienceData(brandId) {
  return useQuery({
    queryKey: ["comm_audience", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      const [contacts, tags, map] = await Promise.all([
        fetchAll(() => supabase.from("contacts").select("id, name, email, phone, opted_in_whatsapp, opted_in_email, opted_in_sms").eq("brand_id", brandId).order("id")),
        supabase.from("tags").select("id, name, color").eq("brand_id", brandId).order("name"),
        fetchAll(() => supabase.from("contact_tags").select("contact_id, tag_id").eq("brand_id", brandId).order("contact_id").order("tag_id")),
      ]);
      return { contacts, tags: tags.data || [], map };
    },
  });
}

function useTemplates(brandId) {
  return useQuery({
    queryKey: ["whatsapp_templates", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      const { data, error } = await supabase.from("whatsapp_templates").select("*").eq("brand_id", brandId).order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}

function useCampaignRows(channel, campaignId) {
  return useQuery({
    queryKey: channel === "whatsapp" ? ["whatsapp_campaign_sends", campaignId] : channel === "sms" ? ["sms_campaign_messages", campaignId] : ["email_sends", campaignId],
    enabled: !!campaignId,
    refetchInterval: channel === "email" ? false : 30000,
    queryFn: async () => {
      if (channel === "whatsapp") return fetchAll(() => supabase.from("whatsapp_campaign_sends").select("id, contact_id, status, error, contacts(name, phone)").eq("campaign_id", campaignId).order("id"));
      if (channel === "sms") return fetchAll(() => supabase.from("sms_messages").select("id, contact_id, status, error, contacts(name, phone)").eq("campaign_id", campaignId).order("id"));
      const { data, error } = await supabase.from("email_sends").select("status, error, contacts(name, email)").eq("campaign_id", campaignId);
      if (error) throw error;
      return data;
    },
  });
}

// Quem recebe: com pelo menos uma das tags (sem tags = todos), sem nenhuma das
// excluídas, com consentimento (ou a caixa marcada), com o dado de contacto e
// nunca quem tem rgpd:opt-out / "Não contactar".
function computeAudience(data, channel, includeIds, excludeIds, includeWithoutConsent) {
  if (!data) return { ids: [], tagged: 0 };
  const ch = CHANNELS[channel];
  const byContact = new Map();
  for (const m of data.map) {
    if (!byContact.has(m.contact_id)) byContact.set(m.contact_id, new Set());
    byContact.get(m.contact_id).add(m.tag_id);
  }
  const blocked = blockedContactIds(data.tags, data.map);
  let tagged = 0;
  const ids = [];
  for (const ct of data.contacts) {
    const tags = byContact.get(ct.id) || new Set();
    if (includeIds.length && !includeIds.some((t) => tags.has(t))) continue;
    if (excludeIds.some((t) => tags.has(t))) continue;
    tagged += 1;
    if (!ct[ch.field] || blocked.has(ct.id)) continue;
    if (!includeWithoutConsent && !ct[ch.consent]) continue;
    ids.push(ct.id);
  }
  return { ids, tagged };
}

// SMS: 160 caracteres (ou 70 com acentos e emojis fora do alfabeto GSM) por mensagem.
const GSM = /^[A-Za-z0-9 @£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà^{}\\[~\]|€]*$/;
function smsParts(text) {
  const gsm = GSM.test(text);
  const single = gsm ? 160 : 70;
  const multi = gsm ? 153 : 67;
  const n = text.length <= single ? 1 : Math.ceil(text.length / multi);
  return { n, single, gsm };
}

const fillExample = (text, values = []) =>
  String(text || "")
    .replace(/\{\{(\d+)\}\}/g, (_, i) => values[Number(i) - 1] || `{{${i}}}`)
    .replace(/\{\{\s*primeiro_nome[^}]*\}\}/g, "Marta")
    .replace(/\{\{\s*nome[^}]*\}\}/g, "Marta Ferreira");

/* ---------------------------------------------------------
   PEÇAS
--------------------------------------------------------- */
const card = { background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 18 };
const h2 = { ...serif, fontWeight: 400, fontSize: 20, color: c.ink, margin: 0 };
const hint = { ...sans, fontSize: 14, color: c.mist, lineHeight: 1.5 };

function ChannelBadge({ channel }) {
  const ch = CHANNELS[channel];
  const Icon = ch.icon;
  return (
    <span style={{ flex: "none", width: 36, height: 36, borderRadius: 6, background: channel === "whatsapp" ? c.sageSoft : channel === "email" ? c.bossSoft : c.infoSoft, color: channel === "whatsapp" ? c.sage : channel === "email" ? c.bossText : c.info, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
      <Icon size={17} />
    </span>
  );
}

function Stepper({ step, onStep, maxStep }) {
  return (
    <ol style={{ display: "flex", flexWrap: "wrap", gap: 8, listStyle: "none", padding: 0, margin: "0 0 18px" }}>
      {STEPS.map((label, i) => {
        const n = i + 1;
        const on = n === step;
        const done = n < step;
        const can = n <= maxStep;
        return (
          <li key={label}>
            <button type="button" onClick={() => can && onStep(n)} disabled={!can} aria-current={on ? "step" : undefined}
              style={{ ...sans, display: "inline-flex", alignItems: "center", gap: 8, minHeight: 40, padding: "0 14px 0 6px", borderRadius: 999, fontSize: 14, fontWeight: 700,
                cursor: can ? "pointer" : "default", border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.boss : c.folha, color: on ? c.onBoss : can ? c.ink : c.mistLight }}>
              <span style={{ width: 28, height: 28, borderRadius: 999, display: "inline-flex", alignItems: "center", justifyContent: "center",
                background: on ? "color-mix(in srgb, white 22%, transparent)" : done ? c.sageSoft : c.folha2, color: on ? c.onBoss : done ? c.sage : c.mist }}>{n}</span>
              {label}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function TagPicker({ tags, selected, onToggle, emptyText }) {
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const chosen = tags.filter((t) => selected.includes(t.id));
  const options = tags.filter((t) => !selected.includes(t.id) && t.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", position: "relative" }}>
      {chosen.length === 0 && <span style={{ ...sans, fontSize: 14, color: c.mist }}>{emptyText}</span>}
      {chosen.map((t) => (
        <span key={t.id} style={{ ...sans, display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 6px 3px 10px", borderRadius: 999, background: c.bossSoft, color: c.bossText, fontSize: 13.5, fontWeight: 700 }}>
          {t.name}
          <button type="button" onClick={() => onToggle(t.id)} aria-label={`Tirar ${t.name}`} style={{ display: "inline-flex", width: 22, height: 22, alignItems: "center", justifyContent: "center", background: "none", border: "none", color: c.bossText, cursor: "pointer", padding: 0 }}>
            <X size={13} />
          </button>
        </span>
      ))}
      <span style={{ position: "relative" }}>
        <button type="button" onClick={() => setAdding((v) => !v)} style={{ ...sans, padding: "4px 12px", borderRadius: 999, background: "transparent", border: `1px dashed ${c.lineStrong}`, color: c.mist, fontSize: 13.5, fontWeight: 700, cursor: "pointer" }}>+ Tag</button>
        {adding && (
          <div style={{ position: "absolute", zIndex: 20, top: "calc(100% + 6px)", left: 0, width: 260, maxWidth: "80vw", padding: 8, background: c.folha, border: `1px solid ${c.lineStrong}`, borderRadius: 6 }}>
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar tag" style={{ ...inputStyle, minHeight: 38 }}
              onKeyDown={(e) => { if (e.key === "Escape") setAdding(false); }} />
            <div style={{ maxHeight: 220, overflowY: "auto", marginTop: 4 }}>
              {options.slice(0, 60).map((t) => (
                <button key={t.id} type="button" onClick={() => { onToggle(t.id); setAdding(false); setQ(""); }}
                  style={{ ...sans, display: "block", width: "100%", minHeight: 36, padding: "0 8px", background: "none", border: "none", textAlign: "left", fontSize: 14.5, color: c.ink, cursor: "pointer" }}>
                  {t.name}
                </button>
              ))}
              {!options.length && <div style={{ ...sans, padding: 8, fontSize: 14, color: c.mist }}>Sem tags.</div>}
            </div>
          </div>
        )}
      </span>
    </div>
  );
}

function ChoiceCard({ on, onClick, title, sub, disabled }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={on}
      style={{ ...sans, textAlign: "left", minHeight: 64, padding: "12px 16px", borderRadius: 3, cursor: disabled ? "default" : "pointer",
        border: `${on ? 2 : 1}px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.bossSoft : c.folha, color: disabled ? c.mistLight : c.ink }}>
      <b style={{ display: "block", fontSize: 15 }}>{title}</b>
      {sub && <span style={{ display: "block", fontSize: 13.5, color: c.mist, marginTop: 2 }}>{sub}</span>}
    </button>
  );
}

function WhatsappPreview({ text, buttons }) {
  return (
    <div style={{ background: c.paper, borderRadius: 6, padding: 14 }}>
      <div style={{ maxWidth: 320, background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "10px 12px" }}>
        <div style={{ ...sans, fontSize: 14.5, color: c.ink, whiteSpace: "pre-wrap" }}>{text || "O texto do modelo aparece aqui."}</div>
        {buttons.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
            {buttons.map((b) => <span key={b} style={{ ...sans, fontSize: 13, padding: "3px 10px", borderRadius: 999, border: `1px solid ${c.lineStrong}`, color: c.bossText }}>{b}</span>)}
          </div>
        )}
      </div>
    </div>
  );
}

const templateButtons = (t) => {
  const layout = t?.layout || {};
  const quick = Array.isArray(layout.quickReplies) ? layout.quickReplies.map((q) => q?.title).filter(Boolean) : [];
  return quick.length ? quick : layout.buttonText ? [layout.buttonText] : [];
};

/* ---------------------------------------------------------
   UMA CAMPANHA: os 4 passos, ou os resultados depois de sair
--------------------------------------------------------- */
function CampaignFlow({ brand, campaign, accounts, onBack, onOpenChannels }) {
  const qc = useQueryClient();
  const audienceQ = useAudienceData(brand.id);
  const templatesQ = useTemplates(brand.id);
  const existing = campaign?.id ? campaign : null;
  const [rowId, setRowId] = useState(existing?.id || null);
  const [channel, setChannel] = useState(campaign?.channel || "");
  const [step, setStep] = useState(existing ? 2 : 1);
  const [name, setName] = useState(existing?.name || `Campanha de ${new Date().toLocaleDateString("pt-PT", { day: "numeric", month: "long" })}`);
  const [includeIds, setIncludeIds] = useState([]);
  const [excludeIds, setExcludeIds] = useState([]);
  const [withoutConsent, setWithoutConsent] = useState(false);
  const [templateId, setTemplateId] = useState(existing?.template_id || "");
  const [values, setValues] = useState([]);
  const [subject, setSubject] = useState(existing?.subject || "");
  const [bodyHtml, setBodyHtml] = useState(existing?.body_html || "");
  const [smsBody, setSmsBody] = useState(existing?.channel === "sms" ? existing.body || "" : "");
  const [when, setWhen] = useState("now");
  const [confirmSend, setConfirmSend] = useState(false);
  const [showSchedule, setShowSchedule] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const subjectVars = useVariableInsert(subject, setSubject);
  const bodyVars = useVariableInsert(bodyHtml, setBodyHtml);
  const smsVars = useVariableInsert(smsBody, setSmsBody);

  const data = audienceQ.data;
  const tags = data?.tags || [];
  const audience = useMemo(() => (channel ? computeAudience(data, channel, includeIds, excludeIds, withoutConsent) : { ids: [], tagged: 0 }), [data, channel, includeIds, excludeIds, withoutConsent]);
  const reachableBy = useMemo(() => Object.fromEntries(CHANNEL_KEYS.map((k) => [k, computeAudience(data, k, [], [], false).ids.length])), [data]);
  const templates = (templatesQ.data || []).filter((t) => t.status === "approved" || t.status === "pending");
  const template = (templatesQ.data || []).find((t) => t.id === templateId) || null;
  const ch = channel ? CHANNELS[channel] : null;
  const sms = smsParts(smsBody);

  const messageReady = channel === "whatsapp" ? !!template && template.status !== "rejected" && template.status !== "draft"
    : channel === "email" ? !!subject.trim() && !!bodyHtml.trim()
    : channel === "sms" ? !!smsBody.trim() : false;
  const maxStep = !channel ? 1 : !messageReady ? 3 : 4;

  const refresh = () => qc.invalidateQueries({ queryKey: [CHANNELS[channel].table, brand.id] });

  // Grava (ou cria) a campanha na tabela do canal com o que está no ecrã.
  const save = async () => {
    const table = ch.table;
    const content = channel === "whatsapp" ? { name, template_id: templateId } : channel === "email" ? { name, subject, body_html: bodyHtml } : { name, body: smsBody };
    if (rowId) {
      const { error: e } = await supabase.from(table).update(content).eq("id", rowId);
      if (e) throw e;
      return rowId;
    }
    const { data: created, error: e } = await supabase.from(table).insert({ brand_id: brand.id, status: "draft", ...(channel === "email" ? { subject: "", body_html: "" } : channel === "sms" ? { body: "" } : {}), ...content }).select().single();
    if (e) throw e;
    setRowId(created.id);
    return created.id;
  };

  const saveDraft = async () => {
    setError(""); setBusy(true);
    try { await save(); refresh(); onBack(); } catch (e) { setError(e.message || "Não foi possível guardar."); } finally { setBusy(false); }
  };

  const sendNow = async () => {
    setError(""); setBusy(true);
    try {
      const id = await save();
      const r = await sendInBatches(audience.ids, (ids, batch) => invokeFunction(ch.fn, {
        campaignId: id, contactIds: ids, includeWithoutConsent: withoutConsent, ...(channel === "whatsapp" ? { variableValues: values } : {}), ...batch,
      }), ch.batch);
      setConfirmSend(false);
      setResult(r);
      refresh();
    } catch (e) {
      setError(e.message || "Não foi possível enviar.");
    } finally {
      setBusy(false);
    }
  };

  const schedule = async (at, pace) => {
    const id = await save();
    await scheduleCampaign(ch.table, id, { at, contactIds: audience.ids, includeWithoutConsent: withoutConsent, variableValues: channel === "whatsapp" ? values : undefined, pace });
    setShowSchedule(false);
    refresh();
    onBack();
  };

  const toggle = (setter) => (id) => setter((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const connected = (k) => !!accounts?.[k] && accounts[k].status !== "disconnected";

  return (
    <div>
      <button type="button" onClick={onBack} style={{ ...sans, display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, fontSize: 14, color: c.mist, background: "none", border: "none", padding: 0, cursor: "pointer" }}>
        <ArrowLeft size={15} /> Campanhas
      </button>
      <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome da campanha"
        style={{ ...display, display: "block", width: "100%", fontSize: "clamp(20px, 5.5vw, 26px)", color: c.ink, border: "none", outline: "none", background: "transparent", padding: 0, margin: "6px 0 14px" }} />
      <Stepper step={step} onStep={setStep} maxStep={maxStep} />
      {error && <div role="alert" style={{ ...sans, fontSize: 14, color: c.rose, marginBottom: 12 }}>{error}</div>}

      {step === 1 && (
        <section style={card}>
          <h2 style={h2}>Por onde vai</h2>
          <p style={{ ...hint, margin: "4px 0 14px" }}>Escolhe o canal. O resto dos passos é igual para os três.</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
            {CHANNEL_KEYS.map((k) => {
              const ok = connected(k);
              return (
                <ChoiceCard key={k} on={channel === k} disabled={!ok || !!existing} onClick={() => { setChannel(k); setStep(2); }}
                  title={CHANNELS[k].label}
                  sub={ok ? `${reachableBy[k] ?? 0} podem receber` : "Ainda não ligado"} />
              );
            })}
          </div>
          {CHANNEL_KEYS.some((k) => !connected(k)) && (
            <button type="button" onClick={onOpenChannels} style={{ ...btnGhost, marginTop: 14 }}>Ligar um canal em Canais e saldo</button>
          )}
        </section>
      )}

      {step === 2 && ch && (
        <section style={card}>
          <h2 style={h2}>Quem recebe</h2>
          <div style={{ ...sans, fontSize: 14.5, fontWeight: 700, color: c.ink, margin: "14px 0 8px" }}>Quem tem uma destas tags</div>
          <TagPicker tags={tags} selected={includeIds} onToggle={toggle(setIncludeIds)} emptyText="Sem tags: todos os contactos." />
          <div style={{ ...sans, fontSize: 14.5, fontWeight: 700, color: c.ink, margin: "16px 0 8px" }}>Mas não quem tem</div>
          <TagPicker tags={tags} selected={excludeIds} onToggle={toggle(setExcludeIds)} emptyText="Ninguém fica de fora." />
          <div style={{ ...sans, fontSize: 15, color: c.ink, marginTop: 16 }}>
            {audienceQ.isLoading ? "A contar…" : <><b>{audience.ids.length}</b> {audience.ids.length === 1 ? "pessoa vai" : "pessoas vão"} receber.</>}
          </div>
          {!audienceQ.isLoading && audience.tagged > audience.ids.length && (
            <div style={{ ...sans, fontSize: 14, color: c.amber, marginTop: 4 }}>
              {audience.tagged - audience.ids.length} ficam de fora: sem consentimento de {ch.label}, sem {ch.field === "email" ? "email" : "telemóvel"} na ficha ou pediram para sair.
            </div>
          )}
          <div style={{ ...sans, fontSize: 13.5, color: c.mist, marginTop: 4 }}>Quem tem rgpd:opt-out nunca recebe.</div>
          <IncludeWithoutConsent checked={withoutConsent} onChange={setWithoutConsent} channelLabel={ch.label === "Email" ? "email" : ch.label} />
          <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
            {!existing && <button type="button" onClick={() => setStep(1)} style={btnGhost}>Anterior</button>}
            <button type="button" onClick={() => setStep(3)} style={btnPrimary}>Seguinte</button>
          </div>
        </section>
      )}

      {step === 3 && ch && (
        <section style={{ display: "grid", gridTemplateColumns: "var(--bb-split, minmax(0, 1.1fr) minmax(0, 1fr))", gap: 14, alignItems: "start" }}>
          <div style={card}>
            <h2 style={h2}>A mensagem</h2>
            {channel === "whatsapp" && (
              <>
                <p style={{ ...hint, margin: "4px 0 12px" }}>Para quem não falou contigo nas últimas 24 horas, o WhatsApp só deixa enviar modelos aprovados.</p>
                <select value={templateId} onChange={(e) => { setTemplateId(e.target.value); setValues([]); }} style={inputStyle} aria-label="Modelo aprovado">
                  <option value="">Escolher modelo aprovado</option>
                  {templates.map((t) => <option key={t.id} value={t.id}>{t.name}{t.status === "pending" ? " (à espera de aprovação)" : ""}</option>)}
                </select>
                {templates.length === 0 && !templatesQ.isLoading && <div style={{ ...sans, fontSize: 14, color: c.rose, marginTop: 8 }}>Ainda não há modelos aprovados. Cria um em Canais e saldo, no WhatsApp.</div>}
                {template?.status === "pending" && <div style={{ ...sans, fontSize: 13.5, color: c.mist, marginTop: 8 }}>Ainda à espera de aprovação: ao enviar, o Big Boss confirma na Twilio.</div>}
                {(template?.variables || []).map((label, i) => (
                  <VariableInput key={i} label={label || `Variável ${i + 1}`} value={values[i] || ""}
                    onChange={(v) => setValues((prev) => { const next = [...prev]; next[i] = v; return next; })} />
                ))}
              </>
            )}
            {channel === "email" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
                <label style={{ ...sans, fontSize: 13.5, color: c.mist }}>Assunto
                  <input ref={subjectVars.ref} value={subject} onChange={(e) => setSubject(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} />
                  <VariableChips onInsert={subjectVars.insert} hint={false} />
                </label>
                <label style={{ ...sans, fontSize: 13.5, color: c.mist }}>Texto
                  <textarea ref={bodyVars.ref} rows={9} value={bodyHtml} onChange={(e) => setBodyHtml(e.target.value)} style={{ ...inputStyle, marginTop: 4, resize: "vertical" }} />
                  <VariableChips onInsert={bodyVars.insert} />
                </label>
                {accounts?.email && <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>Sai de {accounts.email.from_name ? `${accounts.email.from_name} <${accounts.email.from_email}>` : accounts.email.from_email}.</div>}
              </div>
            )}
            {channel === "sms" && (
              <div style={{ marginTop: 12 }}>
                <label style={{ ...sans, fontSize: 13.5, color: c.mist }}>Texto do SMS
                  <textarea ref={smsVars.ref} rows={4} value={smsBody} onChange={(e) => setSmsBody(e.target.value)} style={{ ...inputStyle, marginTop: 4, resize: "vertical" }} />
                </label>
                <VariableChips onInsert={smsVars.insert} />
                <div style={{ ...sans, fontSize: 13.5, color: sms.n > 1 ? c.amber : c.mist, marginTop: 6 }}>
                  {smsBody.length} de {sms.single} caracteres: {sms.n} SMS por pessoa{!sms.gsm ? " (acentos especiais ou emojis contam a dobrar)" : ""}.
                </div>
              </div>
            )}
          </div>
          <div style={card}>
            <h2 style={{ ...h2, fontSize: 18, marginBottom: 10 }}>Como vai aparecer</h2>
            {channel === "whatsapp" && <WhatsappPreview text={fillExample(template?.body, values)} buttons={templateButtons(template)} />}
            {channel === "email" && (
              <div className="bb-force-light" style={{ background: c.folha, color: c.ink, borderRadius: 3, border: `1px solid ${c.line}`, padding: 14 }}>
                <div style={{ ...sans, fontSize: 15, fontWeight: 700 }}>{fillExample(subject) || "Assunto"}</div>
                <div style={{ ...sans, fontSize: 14.5, marginTop: 10, whiteSpace: "pre-wrap" }}>{fillExample(bodyHtml).replace(/<[^>]+>/g, "") || "O texto aparece aqui."}</div>
              </div>
            )}
            {channel === "sms" && <WhatsappPreview text={fillExample(smsBody)} buttons={[]} />}
            <div style={{ ...sans, fontSize: 13, color: c.mist, marginTop: 8 }}>Exemplo com o nome Marta.</div>
          </div>
          <div style={{ display: "flex", gap: 8, gridColumn: "1 / -1" }}>
            <button type="button" onClick={() => setStep(2)} style={btnGhost}>Anterior</button>
            <button type="button" onClick={() => setStep(4)} disabled={!messageReady} style={btnPrimary}>Seguinte</button>
          </div>
        </section>
      )}

      {step === 4 && ch && (
        <section style={card}>
          <h2 style={h2}>Quando</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10, margin: "14px 0" }}>
            <ChoiceCard on={when === "now"} onClick={() => setWhen("now")} title="Enviar agora" sub="Começa assim que confirmares." />
            <ChoiceCard on={when === "later"} onClick={() => setWhen("later")} title="Agendar" sub="Escolhes o dia, a hora e quantas por dia." />
          </div>
          {channel === "whatsapp" && <p style={{ ...hint, margin: "0 0 12px" }}>Para números novos, a Meta deixa iniciar até 250 conversas por dia. Ao agendar sugerimos 200 por dia.</p>}
          <div style={{ ...sans, fontSize: 15, color: c.ink, marginBottom: 14 }}>
            <b>{audience.ids.length}</b> {audience.ids.length === 1 ? "pessoa" : "pessoas"} por {ch.label}.
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" onClick={() => setStep(3)} style={btnGhost}>Anterior</button>
            <button type="button" onClick={saveDraft} disabled={busy} style={btnGhost}>Guardar rascunho</button>
            {when === "now" ? (
              <button type="button" onClick={() => setConfirmSend(true)} disabled={busy || !audience.ids.length} style={btnPrimary}><Send size={14} /> Enviar agora</button>
            ) : (
              <button type="button" onClick={() => setShowSchedule(true)} disabled={busy || !audience.ids.length} style={btnPrimary}><Clock size={14} /> Agendar envio</button>
            )}
          </div>
        </section>
      )}

      {confirmSend && (
        <Modal title="Enviar campanha" onClose={() => !busy && setConfirmSend(false)} width={400}>
          <div style={{ ...sans, fontSize: 14.5, color: c.ink, lineHeight: 1.6, marginBottom: 16 }}>
            Vais enviar <b>{name}</b> por {ch.label} a <b>{audience.ids.length}</b> {audience.ids.length === 1 ? "pessoa" : "pessoas"}. Não dá para desfazer.
          </div>
          {error && <div style={{ ...sans, fontSize: 14, color: c.rose, marginBottom: 12 }}>{error}</div>}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={sendNow} disabled={busy} style={btnPrimary}>{busy ? "A enviar…" : "Confirmar envio"}</button>
            <button type="button" onClick={() => setConfirmSend(false)} disabled={busy} style={btnGhost}>Cancelar</button>
          </div>
        </Modal>
      )}
      {showSchedule && (
        <ScheduleCampaignModal campaignName={name} recipientCount={audience.ids.length} onClose={() => setShowSchedule(false)} onConfirm={schedule} defaultDailyLimit={channel === "whatsapp" ? 200 : ""} />
      )}
      {result && (
        <Modal title="Campanha enviada" onClose={() => { setResult(null); onBack(); }} width={380}>
          <SendResultSummary result={result} contactLabel={ch.contactLabel} />
          <button type="button" onClick={() => { setResult(null); onBack(); }} style={{ ...btnGhost, marginTop: 16 }}>Fechar</button>
        </Modal>
      )}
    </div>
  );
}

function VariableInput({ label, value, onChange }) {
  const vars = useVariableInsert(value, onChange);
  return (
    <label style={{ ...sans, display: "block", fontSize: 13.5, color: c.mist, marginTop: 12 }}>
      {label}
      <input ref={vars.ref} value={value} onChange={(e) => onChange(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} />
      <VariableChips onInsert={vars.insert} hint={false} />
    </label>
  );
}

// Campanha que já saiu (ou está agendada/a sair): estado e resultados.
function CampaignDone({ brand, campaign, onBack }) {
  const qc = useQueryClient();
  const rowsQ = useCampaignRows(campaign.channel, campaign.id);
  const rows = rowsQ.data || [];
  const table = CHANNELS[campaign.channel].table;
  const refresh = () => qc.invalidateQueries({ queryKey: [table, brand.id] });
  const isScheduled = campaign.status === "scheduled";
  const counts = rows.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] || 0) + 1 }), {});
  return (
    <div>
      <button type="button" onClick={onBack} style={{ ...sans, display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, fontSize: 14, color: c.mist, background: "none", border: "none", padding: 0, cursor: "pointer" }}>
        <ArrowLeft size={15} /> Campanhas
      </button>
      <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "6px 0 16px" }}>
        <ChannelBadge channel={campaign.channel} />
        <div>
          <h1 style={{ ...display, fontSize: 26, color: c.ink, margin: 0 }}>{campaign.name}</h1>
          <div style={{ ...sans, fontSize: 14, color: c.mist }}>{CHANNELS[campaign.channel].label}, {campaignStatusLabel(campaign).toLowerCase()}</div>
        </div>
      </div>
      <ScheduledNotice campaign={campaign} onCancel={async () => { await unscheduleCampaign(table, campaign.id); refresh(); }} />
      {!isScheduled && campaign.channel !== "email" && (
        <CampaignResults rows={rows} channel={campaign.channel} loading={rowsQ.isLoading} campaignId={campaign.id} onRefreshed={() => rowsQ.refetch()} campaign={campaign}
          requeueDefaults={campaign.channel === "whatsapp" ? { dailyLimit: 200, windowStart: "10:00", windowEnd: "19:00", variableValues: campaign.scheduled_payload?.variableValues || [], includeWithoutConsent: true } : { includeWithoutConsent: true }}
          onRequeued={refresh} />
      )}
      {!isScheduled && campaign.channel === "email" && (
        <div style={card}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10 }}>
            {[["Enviados", rows.length - (counts.failed || 0) - (counts.bounced || 0)], ["Abriram", (counts.opened || 0) + (counts.clicked || 0)], ["Clicaram", counts.clicked || 0], ["Não chegaram", counts.bounced || 0], ["Falharam", counts.failed || 0]].map(([l, n]) => (
              <div key={l}>
                <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>{l}</div>
                <div style={{ ...serif, fontSize: 24, color: c.ink }}>{rowsQ.isLoading ? "…" : n}</div>
              </div>
            ))}
          </div>
          {rows.some((r) => r.status === "failed") && (
            <div style={{ marginTop: 14 }}>
              <div style={{ ...sans, fontSize: 14.5, fontWeight: 700, color: c.rose, marginBottom: 6 }}>Porque falharam</div>
              {rows.filter((r) => r.status === "failed").slice(0, 50).map((r, i) => (
                <div key={i} style={{ ...sans, fontSize: 14, color: c.ink }}>{r.contacts?.name || r.contacts?.email || "Contacto"}: {r.error || "motivo desconhecido"}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------
   MÓDULO
--------------------------------------------------------- */
export default function CampaignsModule({ brand, onOpenSub }) {
  const qc = useQueryClient();
  const { list, isLoading, error } = useAllCampaigns(brand.id);
  const accountsQ = useChannelAccounts(brand.id);
  const [openKey, setOpenKey] = useUrlState("campanha", "");
  const [filter, setFilter] = useState("all");
  const [confirmDelete, setConfirmDelete] = useState(null);

  const open = (key) => { setParams({ campanha: key }, { push: true }); setOpenKey(key); };
  const back = () => setOpenKey("");
  const openChannels = () => onOpenSub?.("canais");

  if (openKey === "nova") {
    return <CampaignFlow brand={brand} campaign={null} accounts={accountsQ.data} onBack={back} onOpenChannels={openChannels} />;
  }
  if (openKey) {
    const [channel, id] = openKey.split(":");
    const cp = list.find((x) => x.channel === channel && x.id === id);
    if (!cp) return <div style={{ ...sans, color: c.mist }}>{isLoading ? "A carregar…" : "Esta campanha já não existe."} <button type="button" onClick={back} style={btnGhost}>Voltar</button></div>;
    if (cp.status === "draft") return <CampaignFlow key={openKey} brand={brand} campaign={cp} accounts={accountsQ.data} onBack={back} onOpenChannels={openChannels} />;
    return <CampaignDone brand={brand} campaign={cp} onBack={back} />;
  }

  const shown = list.filter((cp) => filter === "all" || cp.channel === filter);
  const del = async () => {
    const { error: e } = await supabase.from(CHANNELS[confirmDelete.channel].table).delete().eq("id", confirmDelete.id);
    if (!e) qc.invalidateQueries({ queryKey: [CHANNELS[confirmDelete.channel].table, brand.id] });
    setConfirmDelete(null);
  };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <div role="tablist" aria-label="Canal" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {[["all", "Todas"], ...CHANNEL_KEYS.map((k) => [k, CHANNELS[k].label])].map(([k, l]) => {
            const on = filter === k;
            return (
              <button key={k} type="button" role="tab" aria-selected={on} onClick={() => setFilter(k)}
                style={{ ...sans, minHeight: 38, padding: "0 14px", borderRadius: 999, fontSize: 14, fontWeight: 700, cursor: "pointer",
                  border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.boss : c.folha, color: on ? c.onBoss : c.ink }}>{l}</button>
            );
          })}
        </div>
        <button type="button" onClick={() => open("nova")} style={btnPrimary}><Plus size={14} /> Nova campanha</button>
      </div>
      {error && <div style={{ ...sans, fontSize: 14, color: c.rose, marginBottom: 10 }}>Não foi possível carregar algumas campanhas.</div>}
      {isLoading && <div style={{ ...sans, color: c.mist }}>A carregar…</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {shown.map((cp) => (
          <div key={`${cp.channel}:${cp.id}`} role="button" tabIndex={0} onClick={() => open(`${cp.channel}:${cp.id}`)} onKeyDown={(e) => e.key === "Enter" && open(`${cp.channel}:${cp.id}`)}
            style={{ display: "flex", alignItems: "center", gap: 12, ...card, padding: "12px 16px", cursor: "pointer" }}>
            <ChannelBadge channel={cp.channel} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ ...serif, fontSize: 16, color: c.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cp.name}</div>
              <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>
                {[CHANNELS[cp.channel].label, cp.channel === "whatsapp" ? cp.whatsapp_templates?.name : cp.channel === "email" ? cp.subject : null, `criada a ${fmtDate(cp.created_at)}`].filter(Boolean).join(", ")}
              </div>
            </div>
            <span style={{ ...sans, fontSize: 13, fontWeight: 700, borderRadius: 999, padding: "4px 10px", flexShrink: 0,
              color: cp.status === "sent" ? c.sage : cp.status === "draft" ? c.mist : c.bossText, background: cp.status === "sent" ? c.sageSoft : cp.status === "draft" ? c.paper : c.bossSoft }}>
              {campaignStatusLabel(cp)}
            </span>
            {cp.status === "draft" && (
              <button type="button" onClick={(e) => { e.stopPropagation(); setConfirmDelete(cp); }} aria-label={`Apagar ${cp.name}`} style={{ background: "none", border: "none", cursor: "pointer", color: c.mist, padding: 8 }}>
                <Trash2 size={15} />
              </button>
            )}
          </div>
        ))}
        {!isLoading && shown.length === 0 && (
          <div style={{ ...sans, fontSize: 14.5, color: c.mist, textAlign: "center", padding: "40px 0" }}>Ainda não há campanhas{filter !== "all" ? ` de ${CHANNELS[filter].label}` : ""}.</div>
        )}
      </div>
      {confirmDelete && (
        <Modal title="Apagar rascunho" onClose={() => setConfirmDelete(null)} width={380}>
          <div style={{ ...sans, fontSize: 14.5, color: c.ink, marginBottom: 16 }}>Apagar o rascunho <b>{confirmDelete.name}</b>? Não dá para desfazer.</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={del} style={{ ...btnPrimary, background: c.roseSolid }}>Apagar</button>
            <button type="button" onClick={() => setConfirmDelete(null)} style={btnGhost}>Cancelar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
