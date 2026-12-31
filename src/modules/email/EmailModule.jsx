import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase, invokeFunction, fetchAll } from "../../lib/supabaseClient.js";
import { VariableChips, RecipientSummary, useVariableInsert, IncludeWithoutConsent, blockedContactIds, sendInBatches, SendResultSummary, ScheduleCampaignModal, ScheduledNotice, scheduleCampaign, unscheduleCampaign, campaignStatusLabel } from "../../shared/MessageVariables.jsx";
import { c, sans, serif, Eyebrow, Modal, inputStyle, btnPrimary, btnGhost, display } from "../../shared/theme.jsx";
import { ArrowLeft, Plus, Trash2, Mail, Send, Clock } from "lucide-react";

/* ---------------------------------------------------------
   EMAIL — campanhas via Resend, camada de abstração fina.
   Módulo do EMPOWER OS. Ver docs/EMPOWER_OS_ARCHITECTURE_STRATEGY.md
   (secção 15) e docs/GUIA_EMAIL_RESEND.md para ligar um domínio real.

   O envio passa sempre pela Edge Function email-send — a chave da
   API vive no Supabase Vault, o frontend nunca a vê. Um destinatário
   só recebe email se opted_in_email = true (consentimento no CRM).
--------------------------------------------------------- */

function useEmailDomain(brandId) {
  return useQuery({
    queryKey: ["email_domain", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      const { data, error } = await supabase.from("email_domains").select("id, domain, from_name, from_email, verified, reply_to").eq("brand_id", brandId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

function useConnectEmail(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ domain, fromName, fromEmail, apiKey }) => {
      return invokeFunction("email-connect", { brandId, domain, fromName, fromEmail, apiKey });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["email_domain", brandId] }),
  });
}

function useSaveReplyTo(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, replyTo }) => {
      const { error } = await supabase.from("email_domains").update({ reply_to: replyTo || null }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["email_domain", brandId] }),
  });
}

// Remetente e "Responder para": os emails saem do domínio verificado e as
// respostas vão para a caixa da marca. "Trocar domínio" volta a ligar
// (ex.: quando a marca passar a ter o seu próprio domínio no Resend).
function SenderSettings({ brandId, domain, onChangeDomain }) {
  const save = useSaveReplyTo(brandId);
  const [replyTo, setReplyTo] = useState(domain.reply_to || "");
  const [msg, setMsg] = useState("");
  const submit = async () => {
    const v = replyTo.trim();
    if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { setMsg("Email inválido."); return; }
    try {
      await save.mutateAsync({ id: domain.id, replyTo: v });
      setMsg("Guardado.");
    } catch (err) {
      setMsg(err.message || "Não foi possível guardar.");
    }
  };
  return (
    <div style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "14px 18px", marginBottom: 18, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ ...sans, fontSize: 14, color: c.ink, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <span>Enviado de: <strong>{domain.from_name ? `${domain.from_name} <${domain.from_email}>` : domain.from_email}</strong></span>
        <button onClick={onChangeDomain} style={{ ...btnGhost, padding: "5px 10px", fontSize: 13 }}>Trocar domínio</button>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ ...sans, fontSize: 13.5, color: c.mist }}>As respostas vão para</span>
        <input style={{ ...inputStyle, flex: "1 1 220px", maxWidth: 320 }} type="email" value={replyTo} onChange={(e) => { setReplyTo(e.target.value); setMsg(""); }} placeholder="ex: ola@marca.pt (vazio = endereço de envio)" />
        <button onClick={submit} disabled={save.isPending} style={btnGhost}>{save.isPending ? "A guardar…" : "Guardar"}</button>
        {msg && <span style={{ ...sans, fontSize: 13, color: msg === "Guardado." ? c.sage : c.rose }}>{msg}</span>}
      </div>
    </div>
  );
}

function useCampaigns(brandId) {
  return useQuery({
    queryKey: ["email_campaigns", brandId],
    // Campanhas agendadas mudam sozinhas (o envio automático corre de minuto a minuto).
    refetchInterval: (q) => ((q.state.data || []).some((cp) => cp.status === "scheduled" || cp.status === "sending") ? 20000 : false),
    enabled: !!brandId,
    queryFn: async () => {
      const { data, error } = await supabase.from("email_campaigns").select("*").eq("brand_id", brandId).order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}

function useCreateCampaign(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (name) => {
      const { data, error } = await supabase.from("email_campaigns").insert({ brand_id: brandId, name, subject: "", body_html: "", status: "draft" }).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["email_campaigns", brandId] }),
  });
}

function useUpdateCampaign(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }) => {
      const { error } = await supabase.from("email_campaigns").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["email_campaigns", brandId] }),
  });
}

function useDeleteCampaign(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id) => {
      const { error } = await supabase.from("email_campaigns").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["email_campaigns", brandId] }),
  });
}

function useSendCampaign(brandId, campaignId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ contactIds, includeWithoutConsent }) =>
      sendInBatches(contactIds, (ids, batch) => invokeFunction("email-send", { campaignId, contactIds: ids, includeWithoutConsent, ...batch }), 100),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["email_campaigns", brandId] });
      qc.invalidateQueries({ queryKey: ["email_sends", campaignId] });
    },
  });
}

function useSends(campaignId) {
  return useQuery({
    queryKey: ["email_sends", campaignId],
    enabled: !!campaignId,
    queryFn: async () => {
      const { data, error } = await supabase.from("email_sends").select("status, error, contacts(name, email)").eq("campaign_id", campaignId);
      if (error) throw error;
      return data;
    },
  });
}

// Mesmas queryKeys do CRM — cache partilhado, sem duplicar dados.
function useContacts(brandId) {
  return useQuery({
    queryKey: ["crm_contacts_light", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      return fetchAll(() => supabase.from("contacts").select("id, name, email, opted_in_email").eq("brand_id", brandId).order("id"));
    },
  });
}

function useTags(brandId) {
  return useQuery({
    queryKey: ["crm_tags", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      const { data, error } = await supabase.from("tags").select("*").eq("brand_id", brandId).order("name");
      if (error) throw error;
      return data;
    },
  });
}

function useContactTagMap(brandId) {
  return useQuery({
    queryKey: ["crm_contact_tags_map", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      return fetchAll(() => supabase.from("contact_tags").select("contact_id, tag_id").eq("brand_id", brandId).order("contact_id").order("tag_id"));
    },
  });
}

/* ---------------------------------------------------------
   LIGAR DOMÍNIO
--------------------------------------------------------- */
export function ConnectEmailForm({ brandId, onConnected }) {
  const [domain, setDomain] = useState("");
  const [fromName, setFromName] = useState("");
  const [fromEmail, setFromEmail] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState("");
  const connect = useConnectEmail(brandId);

  const submit = async () => {
    setError("");
    if (!domain.trim() || !fromEmail.trim() || !apiKey.trim()) {
      setError("Domínio, email de envio e API key são obrigatórios.");
      return;
    }
    try {
      await connect.mutateAsync({ domain: domain.trim(), fromName: fromName.trim(), fromEmail: fromEmail.trim(), apiKey: apiKey.trim() });
      onConnected?.();
    } catch (err) {
      setError(err.message || "Não foi possível ligar o email.");
    }
  };

  return (
    <div style={{ maxWidth: 480 }}>
      <Eyebrow>Email</Eyebrow>
      <h1 style={{ ...display, fontSize: 24, color: c.ink, marginBottom: 8 }}>Ligar o domínio desta marca</h1>
      <p style={{ ...sans, fontSize: 14.5, color: c.mist, lineHeight: 1.6, marginBottom: 22 }}>
        Precisa de um domínio verificado no Resend e de uma chave API (começa por <strong>re_</strong>). Os emails automáticos e as campanhas desta marca passam a sair deste endereço.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Domínio verificado</div>
          <input style={inputStyle} value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="empowermarketing.pt" />
        </div>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Nome de remetente (opcional)</div>
          <input style={inputStyle} value={fromName} onChange={(e) => setFromName(e.target.value)} placeholder="Empower Marketing" />
        </div>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Email de envio</div>
          <input style={inputStyle} value={fromEmail} onChange={(e) => setFromEmail(e.target.value)} placeholder="contacto@empowermarketing.pt" />
        </div>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>API key do Resend</div>
          <input style={inputStyle} type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="re_…" />
        </div>
        {error && <div style={{ ...sans, fontSize: 14, color: c.rose }}>{error}</div>}
        <button onClick={submit} disabled={connect.isPending} style={{ ...btnPrimary, width: "fit-content" }}>
          {connect.isPending ? "A ligar…" : "Ligar email"}
        </button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   EDITOR DE CAMPANHA
--------------------------------------------------------- */
function SendCampaignModal({ brand, campaign, recipientCount, onClose, onSent, beforeSend }) {
  const sendCampaign = useSendCampaign(brand.id, campaign.id);
  const [error, setError] = useState("");

  const confirm = async () => {
    setError("");
    try {
      // Guarda primeiro o que está no ecrã: o envio usa o texto guardado.
      if (beforeSend) await beforeSend();
      const result = await sendCampaign.mutateAsync({ contactIds: campaign._contactIds, includeWithoutConsent: campaign._includeWithoutConsent });
      onSent(result);
    } catch (err) {
      setError(err.message || "Não foi possível enviar.");
    }
  };

  return (
    <Modal title="Enviar campanha" onClose={onClose} width={380}>
      <div style={{ ...sans, fontSize: 14.5, color: c.ink, marginBottom: 16, lineHeight: 1.6 }}>
        Vais enviar <strong>{campaign.name}</strong> a <strong>{recipientCount}</strong> contacto(s). Esta ação não pode ser desfeita.
      </div>
      {error && <div style={{ ...sans, fontSize: 14, color: c.rose, marginBottom: 12 }}>{error}</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={confirm} disabled={sendCampaign.isPending || recipientCount === 0} style={btnPrimary}>
          {sendCampaign.isPending ? "A enviar…" : "Confirmar envio"}
        </button>
        <button onClick={onClose} style={btnGhost}>Cancelar</button>
      </div>
    </Modal>
  );
}

function CampaignEditor({ brand, campaign, domain, onBack }) {
  const [name, setName] = useState(campaign.name);
  const [subject, setSubject] = useState(campaign.subject || "");
  const [bodyHtml, setBodyHtml] = useState(campaign.body_html || "");
  const [tagIds, setTagIds] = useState([]);
  const [includeWithoutConsent, setIncludeWithoutConsent] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showSend, setShowSend] = useState(false);
  const [showSchedule, setShowSchedule] = useState(false);
  const qc = useQueryClient();
  const [sendResult, setSendResult] = useState(null);
  const [error, setError] = useState("");

  const updateCampaign = useUpdateCampaign(brand.id);
  const tagsQuery = useTags(brand.id);
  const contactsQuery = useContacts(brand.id);
  const tagMapQuery = useContactTagMap(brand.id);
  const sendsQuery = useSends(campaign.id);

  const toggleTag = (id) => setTagIds((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));
  const subjectVars = useVariableInsert(subject, setSubject);
  const bodyVars = useVariableInsert(bodyHtml, setBodyHtml);

  // Sem tags escolhidas = todos; com tags = quem tiver pelo menos uma delas.
  // Só recebe quem tem consentimento e o dado de contacto na ficha.
  const withTag = tagIds.length ? new Set((tagMapQuery.data || []).filter((m) => tagIds.includes(m.tag_id)).map((m) => m.contact_id)) : null;
  const audience = (contactsQuery.data || []).filter((ct) => !withTag || withTag.has(ct.id));
  const blocked = blockedContactIds(tagsQuery.data || [], tagMapQuery.data || []);
  const recipientIds = audience.filter((ct) => (includeWithoutConsent || ct.opted_in_email) && ct.email && !blocked.has(ct.id)).map((ct) => ct.id);
  const loadingRecipients = contactsQuery.isLoading || tagMapQuery.isLoading;

  const save = async () => {
    setError("");
    try {
      await updateCampaign.mutateAsync({ id: campaign.id, patch: { name, subject, body_html: bodyHtml } });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err.message || "Não foi possível guardar.");
    }
  };

  const sends = sendsQuery.data || [];
  const statusCounts = sends.reduce((acc, s) => ({ ...acc, [s.status]: (acc[s.status] || 0) + 1 }), {});
  const isScheduled = campaign.status === "scheduled";
  // Agendada também fica fechada à edição (cancela-se o agendamento para mudar).
  const isSent = campaign.status === "sent" || campaign.status === "sending" || isScheduled;
  const refreshCampaigns = () => qc.invalidateQueries({ queryKey: ["email_campaigns", brand.id] });
  const schedule = async (at, pace) => {
    await updateCampaign.mutateAsync({ id: campaign.id, patch: { name, subject, body_html: bodyHtml } });
    await scheduleCampaign("email_campaigns", campaign.id, { at, contactIds: recipientIds, includeWithoutConsent, pace });
    setShowSchedule(false);
    refreshCampaigns();
  };
  const cancelSchedule = async () => {
    await unscheduleCampaign("email_campaigns", campaign.id);
    refreshCampaigns();
  };

  return (
    <div>
      <button onClick={onBack} style={{ ...sans, display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: c.mist, background: "none", border: "none", cursor: "pointer", marginBottom: 16 }}>
        <ArrowLeft size={14} /> Email
      </button>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
        <input value={name} onChange={(e) => setName(e.target.value)} disabled={isSent} style={{ ...display, fontSize: 24, color: c.ink, border: "none", outline: "none", background: "none" }} />
        {!isSent && (
          <button onClick={save} disabled={updateCampaign.isPending} style={btnPrimary}>
            {updateCampaign.isPending ? "A guardar…" : saved ? "Guardado ✓" : "Guardar"}
          </button>
        )}
      </div>
      <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 20 }}>
        Enviado de: <strong>{domain.from_name ? `${domain.from_name} <${domain.from_email}>` : domain.from_email}</strong>
      </div>

      {error && <div style={{ ...sans, fontSize: 14, color: c.rose, marginBottom: 16 }}>{error}</div>}

      {isSent && !isScheduled && (
        <>
          <div style={{ display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap" }}>
            {["sent", "opened", "clicked", "bounced", "failed"].map((k) => (
              <span key={k} style={{ ...sans, fontSize: 12.5, fontWeight: 600, borderRadius: 999, padding: "5px 12px", background: c.paper, color: c.ink }}>
                {statusCounts[k] || 0} {k}
              </span>
            ))}
          </div>
          {sends.some((s) => s.status === "failed") && (
            <div style={{ background: c.roseSoft, border: `1px solid ${c.rose}`, borderRadius: 3, padding: "12px 16px", marginBottom: 20, maxWidth: 640 }}>
              <div style={{ ...sans, fontSize: 13.5, fontWeight: 700, color: c.rose, marginBottom: 8 }}>Envios falhados</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {sends.filter((s) => s.status === "failed").map((s, i) => (
                  <div key={i} style={{ ...sans, fontSize: 13.5, color: c.ink }}>
                    <strong>{s.contacts?.name || s.contacts?.email || "Contacto"}</strong> — {s.error || "Motivo desconhecido"}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <ScheduledNotice campaign={campaign} onCancel={cancelSchedule} />

      <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 640 }}>
        <div style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 20 }}>
          <div style={{ ...serif, fontSize: 15.5, color: c.ink, marginBottom: 14 }}>Mensagem</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div>
              <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Assunto</div>
              <input ref={subjectVars.ref} style={inputStyle} value={subject} onChange={(e) => setSubject(e.target.value)} disabled={isSent} placeholder="Assunto do email" />
              {!isSent && <VariableChips onInsert={subjectVars.insert} hint={false} />}
            </div>
            <div>
              <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Corpo (aceita HTML simples)</div>
              <textarea ref={bodyVars.ref} rows={8} style={{ ...inputStyle, resize: "vertical" }} value={bodyHtml} onChange={(e) => setBodyHtml(e.target.value)} disabled={isSent} />
              {!isSent && <VariableChips onInsert={bodyVars.insert} />}
            </div>
          </div>
        </div>

        {!isSent && (
          <div style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 20 }}>
            <div style={{ ...serif, fontSize: 15.5, color: c.ink, marginBottom: 14 }}>Destinatários</div>
            <div style={{ ...sans, fontSize: 13, color: c.mist, marginBottom: 10 }}>Escolha as tags de quem deve receber. Sem nenhuma tag escolhida, recebem todos os contactos com consentimento de email.</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {(tagsQuery.data || []).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => toggleTag(t.id)}
                    style={{
                      ...sans, fontSize: 12.5, fontWeight: 600, padding: "5px 10px", borderRadius: 999, cursor: "pointer",
                      color: tagIds.includes(t.id) ? "#fff" : t.color, background: tagIds.includes(t.id) ? t.color : c.folha,
                      border: `1px solid ${t.color}`,
                    }}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            {loadingRecipients ? <div style={{ ...sans, fontSize: 13.5, color: c.mist, marginTop: 12 }}>A contar os contactos…</div> : <RecipientSummary tagged={tagIds.length ? audience.length : recipientIds.length} reachable={recipientIds.length} channelLabel="email" />}
            <IncludeWithoutConsent checked={includeWithoutConsent} onChange={setIncludeWithoutConsent} channelLabel="email" />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
              <button
                onClick={() => setShowSend(true)}
                disabled={!subject.trim() || recipientIds.length === 0}
                style={{ ...btnPrimary, display: "flex", alignItems: "center", gap: 6 }}
              >
                <Send size={13} /> Enviar campanha
              </button>
              <button onClick={() => setShowSchedule(true)} disabled={!subject.trim() || !bodyHtml.trim() || recipientIds.length === 0} style={{ ...btnGhost, display: "flex", alignItems: "center", gap: 6 }}>
                <Clock size={13} /> Agendar
              </button>
            </div>
          </div>
        )}
      </div>

      {showSchedule && (
        <ScheduleCampaignModal campaignName={campaign.name} recipientCount={recipientIds.length} onClose={() => setShowSchedule(false)} onConfirm={schedule} />
      )}

      {showSend && (
        <SendCampaignModal
          brand={brand}
          campaign={{ ...campaign, name, _contactIds: recipientIds, _includeWithoutConsent: includeWithoutConsent }}
          beforeSend={() => updateCampaign.mutateAsync({ id: campaign.id, patch: { name, subject, body_html: bodyHtml } })}
          recipientCount={recipientIds.length}
          onClose={() => setShowSend(false)}
          onSent={(result) => { setShowSend(false); setSendResult(result); }}
        />
      )}

      {sendResult && (
        <Modal title="Campanha enviada" onClose={() => setSendResult(null)} width={360}>
          <SendResultSummary result={sendResult} contactLabel="email" />
          <button onClick={() => setSendResult(null)} style={{ ...btnGhost, marginTop: 16 }}>Fechar</button>
        </Modal>
      )}
    </div>
  );
}

/* ---------------------------------------------------------
   MÓDULO
--------------------------------------------------------- */
export default function EmailModule({ brand, onBack }) {
  const domainQuery = useEmailDomain(brand.id);
  const campaignsQuery = useCampaigns(brand.id);
  const createCampaign = useCreateCampaign(brand.id);
  const deleteCampaign = useDeleteCampaign(brand.id);
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [openId, setOpenId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [changingDomain, setChangingDomain] = useState(false);

  const campaigns = campaignsQuery.data || [];
  const open = openId ? campaigns.find((cp) => cp.id === openId) : null;

  if (domainQuery.isLoading) {
    return <div style={{ ...sans, fontSize: 14.5, color: c.mist }}>A verificar ligação…</div>;
  }

  if (!domainQuery.data || changingDomain) {
    return (
      <div className="bb-page" style={{ padding: "8px 40px 60px", maxWidth: 1040 }}>
        <button onClick={onBack} style={{ ...sans, display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: c.mist, background: "none", border: "none", cursor: "pointer", marginBottom: 20 }}>
          <ArrowLeft size={14} /> Voltar à marca
        </button>
        <ConnectEmailForm brandId={brand.id} onConnected={() => setChangingDomain(false)} />
        {changingDomain && (
          <button onClick={() => setChangingDomain(false)} style={{ ...btnGhost, marginTop: 14 }}>Cancelar e manter o domínio atual</button>
        )}
      </div>
    );
  }

  if (open) {
    return (
      <div className="bb-page" style={{ padding: "8px 40px 60px", maxWidth: 1040 }}>
        <CampaignEditor brand={brand} campaign={open} domain={domainQuery.data} onBack={() => setOpenId(null)} />
      </div>
    );
  }

  return (
    <div className="bb-page" style={{ padding: "8px 40px 60px", maxWidth: 1040 }}>
      <button onClick={onBack} style={{ ...sans, display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: c.mist, background: "none", border: "none", cursor: "pointer", marginBottom: 20 }}>
        <ArrowLeft size={14} /> Voltar à marca
      </button>

      <Eyebrow>Email</Eyebrow>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
        <h1 style={{ ...display, fontSize: 24, color: c.ink, margin: 0 }}>Campanhas</h1>
        <button onClick={() => setShowNew(true)} style={btnPrimary}>
          <Plus size={14} /> Nova campanha
        </button>
      </div>

      <SenderSettings key={domainQuery.data.id + (domainQuery.data.reply_to || "")} brandId={brand.id} domain={domainQuery.data} onChangeDomain={() => setChangingDomain(true)} />

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {campaigns.map((cp) => (
          <div key={cp.id} style={{ display: "flex", alignItems: "center", gap: 14, background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "14px 18px", cursor: "pointer" }} onClick={() => setOpenId(cp.id)}>
            <div style={{ width: 34, height: 34, borderRadius: 6, background: c.bossSoft, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <Mail size={16} color={c.bossText} strokeWidth={1.8} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ ...serif, fontSize: 15, color: c.ink }}>{cp.name}</div>
              <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginTop: 2 }}>{cp.subject || "Sem assunto ainda"}</div>
            </div>
            <span
              style={{
                ...sans, fontSize: 12.5, fontWeight: 700, borderRadius: 999, padding: "4px 10px",
                color: cp.status === "sent" ? c.sage : c.mist, background: cp.status === "sent" ? c.sageSoft : c.paper,
              }}
            >
              {campaignStatusLabel(cp)}
            </span>
            {cp.status === "draft" && (
              <button onClick={(e) => { e.stopPropagation(); setConfirmDelete(cp); }} style={{ background: "none", border: "none", cursor: "pointer", color: c.mist, padding: 6, flexShrink: 0 }}>
                <Trash2 size={14} />
              </button>
            )}
          </div>
        ))}
        {!campaignsQuery.isLoading && campaigns.length === 0 && (
          <div style={{ ...sans, fontSize: 14.5, color: c.mistLight, textAlign: "center", padding: "40px 0" }}>Ainda não há campanhas.</div>
        )}
      </div>

      {showNew && (
        <Modal title="Nova campanha" onClose={() => setShowNew(false)} width={360}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <input style={inputStyle} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nome interno da campanha" autoFocus />
            <div style={{ display: "flex", gap: 8 }}>
              <button
                onClick={() => newName.trim() && createCampaign.mutate(newName.trim(), { onSuccess: (created) => { setShowNew(false); setNewName(""); setOpenId(created.id); } })}
                disabled={createCampaign.isPending}
                style={btnPrimary}
              >
                {createCampaign.isPending ? "A criar…" : "Criar"}
              </button>
              <button onClick={() => setShowNew(false)} style={btnGhost}>Cancelar</button>
            </div>
          </div>
        </Modal>
      )}

      {confirmDelete && (
        <Modal title="Eliminar campanha" onClose={() => setConfirmDelete(null)} width={360}>
          <div style={{ ...sans, fontSize: 14.5, color: c.ink, marginBottom: 16 }}>Tens a certeza? Esta ação não pode ser desfeita.</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => deleteCampaign.mutate(confirmDelete.id, { onSuccess: () => setConfirmDelete(null) })} style={{ ...btnPrimary, background: c.roseSolid }}>
              Eliminar
            </button>
            <button onClick={() => setConfirmDelete(null)} style={btnGhost}>Cancelar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
