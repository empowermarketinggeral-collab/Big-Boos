import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, inputStyle, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import { Plus, Trash2 } from "lucide-react";
import { kindOf, pathOf, slugify } from "./flowLogic.js";

/* ---------------------------------------------------------
   Editor de um bloco do quadro (novo ou já existente).
   Começa sempre do config guardado e só mexe nas chaves que o
   formulário mostra: opções feitas à medida (por SQL) ficam como estão.
--------------------------------------------------------- */

const label = { ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 };
const hint = { ...sans, fontSize: 12.5, color: c.mist, marginTop: 5, lineHeight: 1.45 };
const check = { ...sans, fontSize: 14, color: c.ink, display: "flex", gap: 8, alignItems: "flex-start", lineHeight: 1.4 };

function Field({ title, children, note }) {
  return (
    <div>
      <div style={label}>{title}</div>
      {children}
      {note && <div style={hint}>{note}</div>}
    </div>
  );
}

function parseFields(text) {
  const fields = {};
  for (const line of String(text || "").split("\n")) {
    const i = line.indexOf("=");
    if (i <= 0) continue;
    const key = line.slice(0, i).trim();
    if (key) fields[key] = line.slice(i + 1).trim();
  }
  return fields;
}

const UNITS = [
  { k: "min", l: "minutos", m: 1 },
  { k: "h", l: "horas", m: 60 },
  { k: "d", l: "dias", m: 1440 },
];
function splitMinutes(total) {
  const m = Number(total) || 0;
  if (m >= 1440 && m % 1440 === 0) return [m / 1440, "d"];
  if (m >= 60 && m % 60 === 0) return [m / 60, "h"];
  return [m || 1, "min"];
}

const smsParts = (text) => {
  const len = String(text || "").length;
  if (!len) return 0;
  return len <= 160 ? 1 : Math.ceil(len / 153);
};

// Regra "Só se…" de um passo (config.onlyIf). Listas feitas à medida ficam como estão.
function OnlyIfEditor({ value, onChange }) {
  if (Array.isArray(value) && value.length > 1) {
    return <div style={hint}>Este passo tem {value.length} condições feitas à medida. Ficam como estão.</div>;
  }
  const cur = Array.isArray(value) ? value[0] : value;
  const mode = !cur?.field ? "none" : cur.empty ? "empty" : cur.equals !== undefined ? "equals" : cur.notEquals !== undefined ? "notEquals" : "filled";
  const set = (patch) => {
    const next = { field: cur?.field || "", ...patch };
    onChange(next.field ? next : null);
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <select style={inputStyle} value={mode} onChange={(e) => {
        const m = e.target.value;
        if (m === "none") return onChange(null);
        const base = { field: cur?.field || "" };
        if (m === "empty") base.empty = true;
        if (m === "equals") base.equals = cur?.equals ?? "";
        if (m === "notEquals") base.notEquals = cur?.notEquals ?? "";
        onChange(base);
      }}>
        <option value="none">Corre sempre</option>
        <option value="filled">Só se um campo estiver preenchido</option>
        <option value="equals">Só se um campo for igual a…</option>
        <option value="notEquals">Só se um campo não for…</option>
        <option value="empty">Só se um campo estiver vazio</option>
      </select>
      {mode !== "none" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8 }}>
          <input style={inputStyle} placeholder="Nome do campo (ex.: trilho)" value={cur?.field || ""}
            onChange={(e) => onChange({ ...(cur || {}), field: e.target.value })} />
          {(mode === "equals" || mode === "notEquals") && (
            <input style={inputStyle} placeholder="Valor" value={cur?.[mode] ?? ""} onChange={(e) => set({ ...cur, [mode]: e.target.value })} />
          )}
        </div>
      )}
    </div>
  );
}

/* Pergunta com botões: escolher uma de whatsapp_questions ou escrever uma nova. */
function QuestionFields({ brandId, questions, state, setState }) {
  const q = state.question;
  const setQ = (patch) => setState((s) => ({ ...s, question: { ...s.question, ...patch } }));
  const setOption = (i, patch) => setQ({ options: q.options.map((o, j) => (j === i ? { ...o, ...patch } : o)) });
  const otherQuestions = (questions || []).filter((x) => x.id !== q?.id);
  return (
    <>
      <Field title="Pergunta">
        <select style={inputStyle} value={state.questionId || "new"} onChange={(e) => {
          const id = e.target.value;
          if (id === "new") setState((s) => ({ ...s, questionId: "", question: { name: "", body: "", options: [{ id: "", title: "", tags: [], next: [] }], final_message: "" } }));
          else {
            const found = questions.find((x) => x.id === id);
            setState((s) => ({ ...s, questionId: id, question: found ? { ...found, options: (found.options || []).map((o) => ({ ...o, tags: o.tags || [], next: o.next || [] })) } : null }));
          }
        }}>
          {(questions || []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          <option value="new">Nova pergunta…</option>
        </select>
      </Field>
      {q && (
        <>
          <Field title="Nome (só a equipa vê)">
            <input style={inputStyle} value={q.name || ""} onChange={(e) => setQ({ name: e.target.value })} placeholder="Ex.: Interesse inicial" />
          </Field>
          <Field title="Texto da pergunta">
            <textarea rows={3} style={{ ...inputStyle, resize: "vertical" }} value={q.body || ""} onChange={(e) => setQ({ body: e.target.value })} placeholder="Ex.: Olá! O que te interessa mais?" />
          </Field>
          <div>
            <div style={label}>Botões (até 3 aparecem como botões; de 4 a 10 aparecem numa lista)</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {q.options.map((o, i) => (
                <div key={i} style={{ border: `1px solid ${c.line}`, borderRadius: 3, padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input style={inputStyle} maxLength={24} value={o.title || ""} onChange={(e) => setOption(i, { title: e.target.value })} placeholder={`Botão ${i + 1}`} />
                    <button type="button" aria-label="Tirar este botão" onClick={() => setQ({ options: q.options.filter((_, j) => j !== i) })}
                      style={{ ...btnGhost, padding: "6px 10px" }} disabled={q.options.length <= 1}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <input style={inputStyle} value={(o.tags || []).join(", ")} onChange={(e) => setOption(i, { tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })}
                    placeholder="Tags a pôr (separadas por vírgulas)" />
                  <select style={inputStyle} value={(o.next || [])[0] || ""} onChange={(e) => setOption(i, { next: e.target.value ? [e.target.value] : [] })}>
                    <option value="">Não faz outra pergunta</option>
                    {otherQuestions.map((x) => <option key={x.id} value={x.key}>Segue para: {x.name}</option>)}
                  </select>
                </div>
              ))}
            </div>
            {q.options.length < 10 && (
              <button type="button" onClick={() => setQ({ options: [...q.options, { id: "", title: "", tags: [], next: [] }] })}
                style={{ ...btnGhost, marginTop: 8, display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Plus size={14} /> Juntar botão
              </button>
            )}
          </div>
          <Field title="Mensagem final (opcional)" note="Vai quando a pessoa responde e já não há mais perguntas.">
            <input style={inputStyle} value={q.final_message || ""} onChange={(e) => setQ({ final_message: e.target.value })} />
          </Field>
          {state.questionId && <div style={hint}>Mudar a pergunta muda-a também nos outros sítios onde é usada.</div>}
        </>
      )}
    </>
  );
}

export default function StepEditor({ brand, automation, step, steps, data, onSave, onCancel }) {
  const qc = useQueryClient();
  const cfg0 = step.config || {};
  const isNew = !step.id;
  const [config, setConfig] = useState(() => ({ ...cfg0 }));
  const [waitValue, setWaitValue] = useState(() => splitMinutes(step.wait_minutes || 1440)[0]);
  const [waitUnit, setWaitUnit] = useState(() => splitMinutes(step.wait_minutes || 1440)[1]);
  const [fieldsText, setFieldsText] = useState(() => Object.entries(cfg0.fields || {}).map(([k, v]) => `${k}=${v}`).join("\n"));
  const [waMode, setWaMode] = useState(cfg0.templateName ? "template" : "text");
  const [qState, setQState] = useState(() => {
    if (step.action_type !== "ask_question") return null;
    const found = (data.questions || []).find((x) => x.id === cfg0.questionId) || (isNew ? null : null);
    if (found) return { questionId: found.id, question: { ...found, options: (found.options || []).map((o) => ({ ...o, tags: o.tags || [], next: o.next || [] })) } };
    if ((data.questions || []).length && isNew) {
      const first = data.questions[0];
      return { questionId: first.id, question: { ...first, options: (first.options || []).map((o) => ({ ...o, tags: o.tags || [], next: o.next || [] })) } };
    }
    return { questionId: "", question: { name: "", body: "", options: [{ id: "", title: "", tags: [], next: [] }], final_message: "" } };
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const set = (patch) => setConfig((cur) => {
    const next = { ...cur, ...patch };
    for (const [k, v] of Object.entries(patch)) if (v === undefined || v === null || v === "") delete next[k];
    return next;
  });
  const setCheck = (patch) => setConfig((cur) => ({ ...cur, check: { ...(cur.check || {}), ...patch } }));
  const kind = kindOf(step);
  const a = step.action_type;
  const checkCfg = config.check || {};
  const emailSteps = (steps || []).filter((s) => s.action_type === "send_email" && s.id !== step.id);
  const stagesOf = (pipelineId) => (data.stages || []).filter((s) => s.pipeline_id === pipelineId).sort((x, y) => (x.position || 0) - (y.position || 0));
  const template = useMemo(() => (data.templates || []).find((t) => t.name === config.templateName), [data.templates, config.templateName]);
  const templateVars = useMemo(() => {
    const nums = [...String(template?.body || "").matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
    return nums.length ? Math.max(...nums) : 0;
  }, [template]);

  const save = async () => {
    setError("");
    const next = { ...config };
    let payload = { type: step.type, action_type: step.type === "action" ? a : null, wait_minutes: step.wait_minutes ?? null };

    if (step.type === "wait") {
      if (next.untilField !== undefined) {
        if (!String(next.untilField || "").trim()) return setError("Indica o campo da ficha com a data.");
        payload.wait_minutes = 1;
      } else {
        const unit = UNITS.find((u) => u.k === waitUnit) || UNITS[2];
        const minutes = Math.round((Number(waitValue) || 0) * unit.m);
        if (minutes < 1) return setError("Indica quanto tempo esperar.");
        payload.wait_minutes = minutes;
      }
    }
    if (step.type === "condition") {
      const k = next.check?.kind;
      if (k === "tag" && !next.check.tagId) return setError("Escolhe a tag.");
      if (k === "field" && !String(next.check.field || "").trim()) return setError("Indica o campo da ficha.");
      if (k === "split") next.check = { kind: "split", percent: Math.min(99, Math.max(1, Number(next.check.percent) || 50)) };
    }
    if (a === "add_tag" || a === "remove_tag") { if (!next.tagId) return setError("Escolhe a tag."); }
    if (a === "send_sms" && !String(next.body || "").trim()) return setError("Escreve a mensagem.");
    if (a === "send_whatsapp") {
      if (waMode === "template") {
        if (!next.templateName) return setError("Escolhe o modelo aprovado.");
        next.templateVariables = Array.from({ length: templateVars }, (_, i) => (next.templateVariables || [])[i] || "");
      } else {
        delete next.templateName; delete next.templateVariables;
        if (!String(next.body || "").trim()) return setError("Escreve a mensagem.");
      }
    }
    if (a === "send_email" && (!String(next.subject || "").trim() || !String(next.body || "").trim())) return setError("Escreve o assunto e o texto do email.");
    if (a === "update_contact") {
      const fields = parseFields(fieldsText);
      if (Object.keys(fields).length) next.fields = fields; else delete next.fields;
      if (!next.fields && !next.consentEmail) return setError("Indica pelo menos um campo (campo=valor).");
    }
    if (a === "create_deal" || a === "move_pipeline_stage") {
      if (!next.pipelineId || !next.stageId) return setError("Escolhe o pipeline e a fase.");
      if (next.value === "" || next.value === undefined) delete next.value; else next.value = Number(next.value) || 0;
    }
    if (a === "notify_team" && !String(next.message || "").trim()) return setError("Escreve o aviso.");
    if (a === "http_request" && !/^https:\/\//i.test(String(next.url || ""))) return setError("Indica um endereço https://");

    setSaving(true);
    try {
      if (a === "ask_question") {
        const q = qState?.question;
        if (!q) throw new Error("Escolhe a pergunta.");
        const options = (q.options || []).filter((o) => String(o.title || "").trim());
        if (!String(q.name || "").trim() || !String(q.body || "").trim() || !options.length) throw new Error("A pergunta precisa de nome, texto e pelo menos um botão.");
        const taken = [];
        const cleanOptions = options.map((o) => {
          const id = o.id || slugify(o.title, [...taken, ...options.map((x) => x.id).filter(Boolean)]);
          taken.push(id);
          return { id, title: String(o.title).trim().slice(0, 24), ...(o.description ? { description: o.description } : {}), tags: o.tags || [], next: o.next || [] };
        });
        // Um botão tirado com passos no caminho dele deixava esses passos perdidos.
        if (step.id) {
          const keep = new Set([...cleanOptions.map((o) => o.id), "timeout"]);
          const orphan = (steps || []).find((s) => s.parent_step_id === step.id && !keep.has(pathOf(s)));
          if (orphan) throw new Error("Há passos no caminho de um botão que tiraste. Apaga-os primeiro.");
        }
        const row = { name: q.name.trim(), body: q.body.trim(), options: cleanOptions, final_message: q.final_message?.trim() || null };
        let questionId = qState.questionId;
        if (questionId) {
          const before = (data.questions || []).find((x) => x.id === questionId);
          const changed = before && (before.body !== row.body || JSON.stringify(before.options || []) !== JSON.stringify(cleanOptions));
          const { error: e1 } = await supabase.from("whatsapp_questions")
            .update({ ...row, ...(changed ? { content_sid: null } : {}), updated_at: new Date().toISOString() }).eq("id", questionId);
          if (e1) throw e1;
        } else {
          const key = `${slugify(row.name)}_${Math.random().toString(36).slice(2, 7)}`;
          const { data: created, error: e2 } = await supabase.from("whatsapp_questions").insert({ brand_id: brand.id, key, ...row }).select("id").single();
          if (e2) throw e2;
          questionId = created.id;
        }
        next.questionId = questionId;
        next.timeoutMinutes = Math.max(60, Math.round((Number(next.timeoutDays ?? (Number(next.timeoutMinutes || 2880) / 1440)) || 2) * 1440));
        delete next.timeoutDays;
        if (!next.templateName) delete next.templateName;
        qc.invalidateQueries({ queryKey: ["whatsapp_questions", brand.id] });
      }
      payload.config = next;
      await onSave(payload);
    } catch (err) {
      setError(err?.message || "Não foi possível guardar.");
    } finally {
      setSaving(false);
    }
  };

  const unsupported = step.type === "action" && !["send_whatsapp", "send_email", "send_sms", "ask_question", "add_tag", "remove_tag", "update_contact", "create_deal", "move_pipeline_stage", "create_task", "notify_team", "http_request"].includes(a);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ ...sans, fontSize: 13, color: c.mist }}>{isNew ? "Novo bloco" : "Editar"}: {kind.label}</div>

      {unsupported && <div style={hint}>Este passo foi feito à medida e só se muda por SQL. As regras em baixo podem mudar-se aqui.</div>}

      {step.type === "wait" && config.untilField === undefined && (
        <Field title="Esperar">
          <div style={{ display: "flex", gap: 8 }}>
            <input type="number" min="1" style={{ ...inputStyle, maxWidth: 120 }} value={waitValue} onChange={(e) => setWaitValue(e.target.value)} />
            <select style={inputStyle} value={waitUnit} onChange={(e) => setWaitUnit(e.target.value)}>
              {UNITS.map((u) => <option key={u.k} value={u.k}>{u.l}</option>)}
            </select>
          </div>
        </Field>
      )}

      {step.type === "wait" && config.untilField !== undefined && (
        <>
          <Field title="Campo da ficha com a data" note="Ex.: data_inicio_curso. A data pode estar como 2027-03-15 ou 15/03/2027.">
            <input style={inputStyle} value={config.untilField || ""} onChange={(e) => setConfig((cur) => ({ ...cur, untilField: e.target.value }))} />
          </Field>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10 }}>
            <Field title="Dias (negativo = antes)">
              <input type="number" style={inputStyle} value={config.offsetDays ?? 0} onChange={(e) => setConfig((cur) => ({ ...cur, offsetDays: Number(e.target.value) || 0 }))} />
            </Field>
            <Field title="Hora (UTC)">
              <select style={inputStyle} value={config.hourUTC ?? 9} onChange={(e) => setConfig((cur) => ({ ...cur, hourUTC: Number(e.target.value) }))}>
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
              </select>
            </Field>
          </div>
          <div style={hint}>Em Portugal a hora UTC é a mesma no inverno e menos uma no verão. Se a data já passou, este bloco é saltado.</div>
        </>
      )}

      {step.type === "condition" && checkCfg.kind === "split" && (
        <Field title="Percentagem que vai pelo caminho A" note="Cada pessoa calha ao acaso. As outras continuam pela linha principal (caminho B).">
          <input type="number" min="1" max="99" style={{ ...inputStyle, maxWidth: 120 }} value={checkCfg.percent ?? 50} onChange={(e) => setCheck({ percent: e.target.value })} />
        </Field>
      )}

      {step.type === "condition" && checkCfg.kind !== "split" && (
        <>
          <Field title="Pergunta">
            <select style={inputStyle} value={checkCfg.kind || "tag"} onChange={(e) => setConfig((cur) => ({ ...cur, check: { kind: e.target.value } }))}>
              <option value="tag">Tem uma tag?</option>
              <option value="field">Um campo da ficha…</option>
              <option value="replied_whatsapp">Respondeu no WhatsApp?</option>
              <option value="opened_email">Abriu o email?</option>
              <option value="clicked_email">Clicou num link do email?</option>
              <option value="consent_email">Deu consentimento de email?</option>
            </select>
          </Field>
          {(checkCfg.kind || "tag") === "tag" && (
            <Field title="Tag">
              <select style={inputStyle} value={checkCfg.tagId || ""} onChange={(e) => setCheck({ kind: "tag", tagId: e.target.value })}>
                <option value="">Escolhe uma tag…</option>
                {(data.tags || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
          )}
          {checkCfg.kind === "field" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8 }}>
              <input style={inputStyle} placeholder="Nome do campo (ex.: trilho)" value={checkCfg.field || ""} onChange={(e) => setCheck({ field: e.target.value })} />
              <select style={inputStyle} value={checkCfg.empty ? "empty" : checkCfg.equals !== undefined ? "equals" : "filled"}
                onChange={(e) => {
                  const m = e.target.value;
                  setConfig((cur) => ({ ...cur, check: { kind: "field", field: cur.check?.field || "", ...(m === "empty" ? { empty: true } : m === "equals" ? { equals: cur.check?.equals ?? "" } : {}) } }));
                }}>
                <option value="filled">Está preenchido</option>
                <option value="equals">É igual a…</option>
                <option value="empty">Está vazio</option>
              </select>
              {checkCfg.equals !== undefined && !checkCfg.empty && (
                <input style={inputStyle} placeholder="Valor" value={checkCfg.equals} onChange={(e) => setCheck({ equals: e.target.value })} />
              )}
            </div>
          )}
          {(checkCfg.kind === "opened_email" || checkCfg.kind === "clicked_email") && (
            <Field title="Que email" note="Põe um bloco Esperar antes, para dar tempo à pessoa de abrir. Só conta emails enviados depois de a automação ser atualizada.">
              <select style={inputStyle} value={checkCfg.stepId || ""} onChange={(e) => setCheck({ stepId: e.target.value || undefined })}>
                <option value="">Qualquer email deste fluxo</option>
                {emailSteps.map((s) => <option key={s.id} value={s.id}>{s.config?.subject || "Email sem assunto"}</option>)}
              </select>
            </Field>
          )}
          {checkCfg.kind === "replied_whatsapp" && <div style={hint}>Conta qualquer mensagem da pessoa desde que entrou neste fluxo (carregar num botão também conta).</div>}
        </>
      )}

      {a === "ask_question" && qState && (
        <>
          <QuestionFields brandId={brand.id} questions={data.questions} state={qState} setState={setQState} />
          <Field title="Primeira mensagem" note="Fora das 24 horas só sai num modelo aprovado pela Meta, com os mesmos botões. Dentro das 24 horas pode ir sem modelo.">
            <select style={inputStyle} value={config.templateName || ""} onChange={(e) => set({ templateName: e.target.value })}>
              <option value="">Sem modelo (só dentro das 24 horas)</option>
              {(data.templates || []).map((t) => <option key={t.id || t.name} value={t.name}>{t.name}</option>)}
            </select>
          </Field>
          <Field title="Sem resposta ao fim de quantos dias" note="Quem não carregar em nada segue pelo caminho Sem resposta.">
            <input type="number" min="0.1" step="0.5" style={{ ...inputStyle, maxWidth: 120 }}
              value={config.timeoutDays ?? Math.round((Number(config.timeoutMinutes || 2880) / 1440) * 10) / 10}
              onChange={(e) => setConfig((cur) => ({ ...cur, timeoutDays: e.target.value }))} />
          </Field>
        </>
      )}

      {(a === "add_tag" || a === "remove_tag") && (
        <Field title="Tag">
          <select style={inputStyle} value={config.tagId || ""} onChange={(e) => set({ tagId: e.target.value })}>
            <option value="">Escolhe uma tag…</option>
            {(data.tags || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
      )}

      {a === "send_whatsapp" && (
        <>
          <Field title="Como sai">
            <select style={inputStyle} value={waMode} onChange={(e) => setWaMode(e.target.value)}>
              <option value="text">Texto livre (só dentro das 24 horas)</option>
              <option value="template">Modelo aprovado (serve sempre)</option>
            </select>
          </Field>
          {waMode === "text" ? (
            <Field title="Mensagem" note="Pode levar {{nome}} e outros campos da ficha.">
              <textarea rows={4} style={{ ...inputStyle, resize: "vertical" }} value={config.body || ""} onChange={(e) => set({ body: e.target.value })} />
            </Field>
          ) : (
            <>
              <Field title="Modelo">
                <select style={inputStyle} value={config.templateName || ""} onChange={(e) => set({ templateName: e.target.value })}>
                  <option value="">Escolhe um modelo aprovado…</option>
                  {(data.templates || []).map((t) => <option key={t.id || t.name} value={t.name}>{t.name}</option>)}
                </select>
              </Field>
              {template?.body && <div style={{ ...hint, whiteSpace: "pre-wrap", background: c.paper, padding: 10, borderRadius: 3 }}>{template.body}</div>}
              {Array.from({ length: templateVars }, (_, i) => (
                <Field key={i} title={`Valor de {{${i + 1}}}`}>
                  <input style={inputStyle} value={(config.templateVariables || [])[i] || ""} placeholder="Ex.: {{nome}}"
                    onChange={(e) => {
                      const vars = Array.from({ length: templateVars }, (_, j) => (config.templateVariables || [])[j] || "");
                      vars[i] = e.target.value;
                      setConfig((cur) => ({ ...cur, templateVariables: vars }));
                    }} />
                </Field>
              ))}
            </>
          )}
        </>
      )}

      {a === "send_sms" && (
        <Field title="Mensagem" note={`${String(config.body || "").length} caracteres, ${smsParts(config.body)} SMS. Pode levar {{nome}}.`}>
          <textarea rows={4} style={{ ...inputStyle, resize: "vertical" }} value={config.body || ""} onChange={(e) => set({ body: e.target.value })} />
        </Field>
      )}

      {a === "send_email" && (
        <>
          <Field title="Assunto">
            <input style={inputStyle} value={config.subject || ""} onChange={(e) => set({ subject: e.target.value })} />
          </Field>
          <Field title="Pré-cabeçalho (opcional)" note="O texto que aparece a seguir ao assunto na caixa de entrada.">
            <input style={inputStyle} value={config.preheader || ""} onChange={(e) => set({ preheader: e.target.value })} />
          </Field>
          <Field title="Texto" note="Texto simples: cada linha em branco faz um parágrafo e [texto](endereço) faz um link. Variáveis: {{nome}}, {{campo|reserva}}, {{clique:tag|endereço}}, {{anular_subscricao}}.">
            <textarea rows={10} style={{ ...inputStyle, resize: "vertical" }} value={config.body || ""} onChange={(e) => set({ body: e.target.value })} />
          </Field>
        </>
      )}

      {a === "update_contact" && (
        <>
          <Field title="Campos (um por linha: campo=valor)">
            <textarea rows={3} style={{ ...inputStyle, resize: "vertical" }} value={fieldsText} onChange={(e) => setFieldsText(e.target.value)} placeholder="linha_interesse=Skin Cleansing" />
          </Field>
          <label style={check}>
            <input type="checkbox" checked={!!config.consentEmail} onChange={(e) => set({ consentEmail: e.target.checked || undefined })} style={{ marginTop: 3 }} />
            Marcar o consentimento de email (só se a pessoa o deu, por exemplo num formulário)
          </label>
        </>
      )}

      {(a === "create_deal" || a === "move_pipeline_stage") && (
        <>
          <Field title="Pipeline">
            <select style={inputStyle} value={config.pipelineId || ""} onChange={(e) => setConfig((cur) => { const n = { ...cur, pipelineId: e.target.value }; delete n.stageId; if (!e.target.value) delete n.pipelineId; return n; })}>
              <option value="">Escolhe…</option>
              {(data.pipelines || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field title="Fase">
            <select style={inputStyle} value={config.stageId || ""} onChange={(e) => set({ stageId: e.target.value })} disabled={!config.pipelineId}>
              <option value="">Escolhe…</option>
              {stagesOf(config.pipelineId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          {a === "create_deal" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
              <Field title="Nome do negócio">
                <input style={inputStyle} value={config.title ?? ""} placeholder="{{nome}}" onChange={(e) => set({ title: e.target.value })} />
              </Field>
              <Field title="Valor em euros (opcional)">
                <input type="number" min="0" style={inputStyle} value={config.value ?? ""} onChange={(e) => setConfig((cur) => ({ ...cur, value: e.target.value }))} />
              </Field>
            </div>
          )}
          {a === "move_pipeline_stage" && (
            <label style={check}>
              <input type="checkbox" checked={config.onlyForward !== false} onChange={(e) => setConfig((cur) => ({ ...cur, onlyForward: e.target.checked }))} style={{ marginTop: 3 }} />
              Só move para a frente (um negócio já mais à frente fica onde está)
            </label>
          )}
        </>
      )}

      {a === "create_task" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
          <Field title="Tarefa">
            <input style={inputStyle} value={config.title || ""} placeholder="Ligar a {{nome}}" onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field title="Prazo em horas (opcional)">
            <input type="number" min="0" style={inputStyle} value={config.dueInMinutes ? Math.round(config.dueInMinutes / 60) : ""}
              onChange={(e) => set({ dueInMinutes: e.target.value ? Math.round(Number(e.target.value) * 60) : undefined })} />
          </Field>
        </div>
      )}

      {a === "notify_team" && (
        <Field title="Aviso no sino da equipa" note="Pode levar {{nome}} e outros campos da ficha.">
          <textarea rows={3} style={{ ...inputStyle, resize: "vertical" }} value={config.message || ""} onChange={(e) => set({ message: e.target.value })} />
        </Field>
      )}

      {a === "http_request" && (
        <Field title="Endereço" note="Recebe um POST com os dados do contacto.">
          <input style={inputStyle} value={config.url || ""} placeholder="https://…" onChange={(e) => set({ url: e.target.value })} />
        </Field>
      )}

      {(step.type === "condition" || a === "ask_question") && (
        <label style={check}>
          <input type="checkbox" checked={config.rejoin ?? (a === "ask_question")} onChange={(e) => setConfig((cur) => ({ ...cur, rejoin: e.target.checked }))} style={{ marginTop: 3 }} />
          {step.type === "condition"
            ? "No fim do caminho Se sim, voltar ao fluxo principal (senão o fluxo termina aí)"
            : "No fim de cada caminho, voltar ao fluxo principal (senão o fluxo termina aí)"}
        </label>
      )}

      {step.type === "action" && a !== "ask_question" && (
        <div style={{ borderTop: `1px solid ${c.line}`, paddingTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ ...sans, fontSize: 14, fontWeight: 600, color: c.ink }}>Regras deste passo</div>
          <OnlyIfEditor value={config.onlyIf} onChange={(v) => set({ onlyIf: v || undefined })} />
          {a === "send_email" && (
            <>
              <label style={check}>
                <input type="checkbox" checked={!!config.requireConsent} onChange={(e) => set({ requireConsent: e.target.checked || undefined })} style={{ marginTop: 3 }} />
                Email de marketing: só a quem deu consentimento (os outros saltam este passo)
              </label>
              <label style={check}>
                <input type="checkbox" checked={!!config.sendNow} onChange={(e) => set({ sendNow: e.target.checked || undefined })} style={{ marginTop: 3 }} />
                Sai logo, sem esperar pelo horário de envio nem pelo máximo por semana
              </label>
            </>
          )}
          {(a === "send_whatsapp" || a === "send_sms" || a === "send_email") && (
            <label style={check}>
              <input type="checkbox" checked={!!config.optional} onChange={(e) => set({ optional: e.target.checked || undefined })} style={{ marginTop: 3 }} />
              Se não tiver este canal ou o envio falhar, segue em frente
            </label>
          )}
        </div>
      )}

      {error && <div role="alert" style={{ ...sans, fontSize: 14, color: c.rose }}>{error}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button onClick={save} disabled={saving} style={btnPrimary}>{saving ? "A guardar…" : isNew ? "Juntar ao fluxo" : "Guardar"}</button>
        <button onClick={onCancel} style={btnGhost}>Cancelar</button>
      </div>
    </div>
  );
}
