import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, serif, Eyebrow, Modal, inputStyle, btnPrimary, btnGhost, display } from "../../shared/theme.jsx";
import { ArrowLeft, Plus, Trash2, Zap } from "lucide-react";

/* ---------------------------------------------------------
   AUTOMAÇÕES — motor orientado a dados, não if/else hardcoded.
   Módulo do EMPOWER OS. Ver docs/EMPOWER_OS_ARCHITECTURE_STRATEGY.md
   (secção 17). Cada automação corre passo a passo através do Edge
   Function "automations-run", agendado a cada minuto por pg_cron
   (supabase/33_automations_cron.sql) — nada disto executa no
   frontend, aqui só se desenha a automação.

   Cada automação abre no quadro branco (FlowBoard.jsx, migração 126):
   linha principal, decisões "sim ou não", teste A/B e perguntas com
   botões, cada uma com os seus caminhos.
--------------------------------------------------------- */

import FlowBoard from "./FlowBoard.jsx";
import { TRIGGER_TYPES, triggerLabel, HOUR_OPTIONS, hourLabel, DEFAULT_SEND_HOUR, MAX_DAY_BY_MONTH, SPECIAL_DATES } from "./flowLogic.js";
import { useUrlState } from "../../shared/urlState.js";

/* ---------------------------------------------------------
   DATA
--------------------------------------------------------- */
function useAutomations(brandId) {
  return useQuery({
    queryKey: ["automations", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      const { data, error } = await supabase.from("automations").select("*").eq("brand_id", brandId).order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}

function useCreateAutomation(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, triggerType, triggerConfig }) => {
      const { data, error } = await supabase
        .from("automations")
        .insert({ brand_id: brandId, name, trigger_type: triggerType, trigger_config: triggerConfig || {}, status: "draft" })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["automations", brandId] }),
  });
}

function useUpdateAutomation(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }) => {
      const { error } = await supabase.from("automations").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["automations", brandId] }),
  });
}

function useDeleteAutomation(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id) => {
      const { error } = await supabase.from("automations").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["automations", brandId] }),
  });
}

// Mesma queryKey do módulo de CRM — as duas vistas partilham a
// mesma lista de tags em cache, sem precisar de um módulo de dados à parte.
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

// Idem para os formulários — mesma queryKey do módulo de Formulários.
function useForms(brandId) {
  return useQuery({
    queryKey: ["forms", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      const { data, error } = await supabase.from("forms").select("id, name").eq("brand_id", brandId).order("name");
      if (error) throw error;
      return data;
    },
  });
}

/* ---------------------------------------------------------
   CRIAR AUTOMAÇÃO
--------------------------------------------------------- */
function NewAutomationModal({ brandId, tags, forms, onClose }) {
  const [name, setName] = useState("");
  const [triggerType, setTriggerType] = useState(TRIGGER_TYPES[0].value);
  const [tagId, setTagId] = useState("");
  const [formId, setFormId] = useState("");
  const [specialDate, setSpecialDate] = useState(SPECIAL_DATES[0].key);
  const [customMonth, setCustomMonth] = useState("1");
  const [customDay, setCustomDay] = useState("1");
  const [daysBefore, setDaysBefore] = useState("0");
  const [hourLocal, setHourLocal] = useState(String(DEFAULT_SEND_HOUR));
  const [audienceTagId, setAudienceTagId] = useState("");
  const [requireConsent, setRequireConsent] = useState(true);
  const [referralTarget, setReferralTarget] = useState("referrer");
  const [error, setError] = useState("");
  const createAutomation = useCreateAutomation(brandId);

  const isDateTrigger = triggerType === "contact_birthday" || triggerType === "annual_date";

  const save = async () => {
    if (!name.trim()) { setError("O nome é obrigatório."); return; }
    if (triggerType === "contact_tagged" && !tagId) { setError("Escolhe a tag."); return; }
    let dateConfig = null;
    if (isDateTrigger) {
      const before = Math.min(60, Math.max(0, parseInt(daysBefore, 10) || 0));
      dateConfig = { daysBefore: before, hourLocal: parseInt(hourLocal, 10), requireConsent, ...(audienceTagId ? { tagId: audienceTagId } : {}) };
      if (triggerType === "annual_date") {
        const preset = SPECIAL_DATES.find((d) => d.key === specialDate);
        const month = preset?.month ?? parseInt(customMonth, 10);
        const day = preset?.day ?? parseInt(customDay, 10);
        const maxDay = MAX_DAY_BY_MONTH[month - 1];
        if (!month || !day || month < 1 || month > 12 || day < 1 || day > maxDay) { setError("Data inválida."); return; }
        dateConfig = { ...dateConfig, month, day };
      }
    }
    try {
      const triggerConfig =
        triggerType === "contact_tagged" ? { tagId } :
        triggerType === "form_submitted" && formId ? { formId } :
        triggerType === "contact_referred" ? { target: referralTarget } :
        dateConfig || {};
      await createAutomation.mutateAsync({ name: name.trim(), triggerType, triggerConfig });
      onClose();
    } catch (err) {
      setError(err.message || "Não foi possível criar a automação.");
    }
  };

  return (
    <Modal title="Nova automação" onClose={onClose} width={420}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Nome</div>
          <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Boas-vindas a novo lead" />
        </div>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Quando…</div>
          <select style={inputStyle} value={triggerType} onChange={(e) => setTriggerType(e.target.value)}>
            {TRIGGER_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        {triggerType === "contact_tagged" && (
          <div>
            <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Tag</div>
            <select style={inputStyle} value={tagId} onChange={(e) => setTagId(e.target.value)}>
              <option value="">Escolhe uma tag…</option>
              {(tags || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            {!tags?.length && <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginTop: 5 }}>Ainda não há tags — cria uma primeiro no CRM.</div>}
          </div>
        )}
        {triggerType === "form_submitted" && (
          <div>
            <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Formulário (opcional)</div>
            <select style={inputStyle} value={formId} onChange={(e) => setFormId(e.target.value)}>
              <option value="">Qualquer formulário</option>
              {(forms || []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
        )}
        {triggerType === "annual_date" && (
          <div>
            <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Data (repete-se todos os anos)</div>
            <select style={inputStyle} value={specialDate} onChange={(e) => setSpecialDate(e.target.value)}>
              {SPECIAL_DATES.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
            </select>
            {specialDate === "custom" && (
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <input style={inputStyle} type="number" min="1" max="31" value={customDay} onChange={(e) => setCustomDay(e.target.value)} placeholder="Dia" />
                <input style={inputStyle} type="number" min="1" max="12" value={customMonth} onChange={(e) => setCustomMonth(e.target.value)} placeholder="Mês" />
              </div>
            )}
          </div>
        )}
        {isDateTrigger && (
          <>
            <div>
              <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Quantos dias antes? (0 = no próprio dia)</div>
              <input style={inputStyle} type="number" min="0" max="60" value={daysBefore} onChange={(e) => setDaysBefore(e.target.value)} />
            </div>
            <div>
              <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Hora de envio (hora de Lisboa)</div>
              <select style={inputStyle} value={hourLocal} onChange={(e) => setHourLocal(e.target.value)}>
                {HOUR_OPTIONS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select>
            </div>
            <div>
              <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Só contactos com a tag (opcional)</div>
              <select style={inputStyle} value={audienceTagId} onChange={(e) => setAudienceTagId(e.target.value)}>
                <option value="">Todos os contactos</option>
                {(tags || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            <label style={{ ...sans, fontSize: 14, color: c.ink, display: "flex", alignItems: "flex-start", gap: 7 }}>
              <input type="checkbox" checked={requireConsent} onChange={(e) => setRequireConsent(e.target.checked)} style={{ marginTop: 2 }} />
              Só contactos com consentimento (WhatsApp, email ou SMS) — recomendado
            </label>
            <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>
              {triggerType === "contact_birthday"
                ? "Precisa da data de nascimento preenchida na ficha do contacto. "
                : ""}
              Uma vez por contacto e por ano, à hora escolhida. Se ativares a automação depois dessa hora, envia na hora seguinte.
            </div>
          </>
        )}
        {triggerType === "contact_referred" && (
          <div>
            <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>A automação corre para…</div>
            <select style={inputStyle} value={referralTarget} onChange={(e) => setReferralTarget(e.target.value)}>
              <option value="referrer">Quem indicou (agradecimento / recompensa)</option>
              <option value="referred">Quem foi indicado (boas-vindas)</option>
            </select>
            <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginTop: 5 }}>
              Dispara quando um contacto passa a ter "Indicado por" preenchido — na ficha do contacto ou pela entrada de leads.
            </div>
          </div>
        )}
        {error && <div style={{ ...sans, fontSize: 14, color: c.rose }}>{error}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
          <button onClick={save} disabled={createAutomation.isPending} style={btnPrimary}>
            {createAutomation.isPending ? "A criar…" : "Criar automação"}
          </button>
          <button onClick={onClose} style={btnGhost}>Cancelar</button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------
   MÓDULO
--------------------------------------------------------- */
export default function AutomationsModule({ brand, onBack }) {
  const automationsQuery = useAutomations(brand.id);
  const tagsQuery = useTags(brand.id);
  const formsQuery = useForms(brand.id);
  const deleteAutomation = useDeleteAutomation(brand.id);
  const [showNew, setShowNew] = useState(false);
  // ?automacao=<id>: o refresh mantém o quadro aberto e o "Voltar" do browser funciona.
  const [openId, setOpenId] = useUrlState("automacao", "");
  const updateAutomation = useUpdateAutomation(brand.id);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const automations = automationsQuery.data || [];
  const open = openId ? automations.find((a) => a.id === openId) : null;

  if (open) {
    return <FlowBoard key={open.id} brand={brand} automation={open} updateAutomation={updateAutomation} onBack={() => setOpenId("")} />;
  }

  return (
    <div className="bb-page" style={{ padding: "8px 40px 60px", maxWidth: 1040 }}>
      <button onClick={onBack} style={{ ...sans, display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: c.mist, background: "none", border: "none", cursor: "pointer", marginBottom: 20 }}>
        <ArrowLeft size={14} /> Voltar à marca
      </button>

      <Eyebrow>Automações</Eyebrow>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
        <h1 style={{ ...display, fontSize: 24, color: c.ink, margin: 0 }}>Automações</h1>
        <button onClick={() => setShowNew(true)} style={btnPrimary}>
          <Plus size={14} /> Nova automação
        </button>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {automations.map((a) => (
          <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 14, background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "14px 18px", cursor: "pointer" }} onClick={() => setOpenId(a.id)}>
            <div style={{ width: 34, height: 34, borderRadius: 6, background: c.bossSoft, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <Zap size={16} color={c.bossText} strokeWidth={1.8} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ ...serif, fontSize: 15, color: c.ink }}>{a.name}</div>
              <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginTop: 2 }}>{triggerLabel(a.trigger_type)}</div>
            </div>
            <span
              style={{
                ...sans, fontSize: 12.5, fontWeight: 700, borderRadius: 999, padding: "4px 10px",
                color: a.status === "active" ? c.sage : c.mist, background: a.status === "active" ? c.sageSoft : c.paper,
              }}
            >
              {a.status === "active" ? "Ativa" : a.status === "paused" ? "Pausada" : "Rascunho"}
            </span>
            <button
              onClick={(e) => { e.stopPropagation(); setConfirmDelete(a); }}
              style={{ background: "none", border: "none", cursor: "pointer", color: c.mist, padding: 6, flexShrink: 0 }}
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
        {!automationsQuery.isLoading && automations.length === 0 && (
          <div style={{ ...sans, fontSize: 14.5, color: c.mistLight, textAlign: "center", padding: "40px 0" }}>
            Ainda não há automações.
          </div>
        )}
      </div>

      {showNew && <NewAutomationModal brandId={brand.id} tags={tagsQuery.data} forms={formsQuery.data} onClose={() => setShowNew(false)} />}

      {confirmDelete && (
        <Modal title="Eliminar automação" onClose={() => setConfirmDelete(null)} width={380}>
          <div style={{ ...sans, fontSize: 14.5, color: c.ink, marginBottom: 16 }}>
            Vais eliminar <strong>{confirmDelete.name}</strong> e todos os seus passos. Esta ação não pode ser desfeita.
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => deleteAutomation.mutate(confirmDelete.id, { onSuccess: () => setConfirmDelete(null) })} style={{ ...btnPrimary, background: c.roseSolid }}>
              Eliminar
            </button>
            <button onClick={() => setConfirmDelete(null)} style={btnGhost}>Cancelar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
