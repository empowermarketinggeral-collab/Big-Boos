import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, serif, display, Modal, inputStyle, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import { setParams } from "../../shared/urlState.js";
import {
  ArrowLeft, Play, Pause, Plus, Pencil, Trash2, ChevronUp, ChevronDown, X, Zap, MessageCircle, Mail, Smartphone,
  Clock, CalendarClock, GitBranch, Shuffle, Tag, UserPen, Briefcase, ListChecks, Bell, Link2, ListOrdered, Shield, FlaskConical, Users,
} from "lucide-react";
import StepEditor from "./StepEditor.jsx";
import {
  buildTree, descendantsOf, hasPaths, rejoins, pathsOf, pathOf, PALETTE, draftFromPalette, kindOf, stepTitle, stepDetail,
  stepRules, flowRules, stepStats, pathCount, renumber, triggerLabel, triggerDetail, HOUR_OPTIONS, hourLabel,
  DEFAULT_SEND_HOUR, MAX_DAY_BY_MONTH, daysLabel,
} from "./flowLogic.js";

/* ---------------------------------------------------------
   AUTOMAÇÕES EM QUADRO BRANCO (migração 126)
   Começar → Regras do fluxo → blocos. Cada decisão tem o caminho
   "Se sim" ao lado (o "não" continua pela linha) e cada pergunta com
   botões tem um caminho por botão. Arrasta da paleta para um espaço
   entre blocos, ou carrega no +. No telemóvel é uma lista na vertical.
   Os números de cada bloco vêm de automation_stats.
--------------------------------------------------------- */

const BoardCtx = createContext(null);
const useBoard = () => useContext(BoardCtx);

function useNarrow(query = "(max-width: 860px)") {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return undefined;
    const on = () => setNarrow(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, [query]);
  return narrow;
}

const ICONS = {
  send_whatsapp: MessageCircle, send_email: Mail, send_sms: Smartphone, ask_question: ListOrdered,
  wait: Clock, wait_until: CalendarClock, condition: GitBranch, split: Shuffle,
  add_tag: Tag, remove_tag: Tag, update_contact: UserPen, create_deal: Briefcase, move_pipeline_stage: Briefcase,
  create_task: ListChecks, notify_team: Bell, http_request: Link2,
};
const iconFor = (step) => {
  if (step.type === "wait") return step.config?.untilField !== undefined ? CalendarClock : Clock;
  if (step.type === "condition") return step.config?.check?.kind === "split" ? Shuffle : GitBranch;
  return ICONS[step.action_type] || Zap;
};

const isMissing = (err) => err && (err.code === "42883" || err.code === "PGRST202" || err.code === "42703" || err.code === "PGRST204" || /automation_stats|parent_step_id|step_started_at|repeat_current/.test(err.message || ""));

/* ---------------------------------------------------------
   DADOS
--------------------------------------------------------- */
function useBoardData(brand, automation) {
  const brandId = brand.id;
  const steps = useQuery({
    queryKey: ["automation_steps", automation.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("automation_steps").select("*").eq("automation_id", automation.id).order("position");
      if (error) throw error;
      return data || [];
    },
  });
  const stats = useQuery({
    queryKey: ["automation_stats", automation.id],
    refetchInterval: 60000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("automation_stats", { p_automation: automation.id });
      if (error) throw error;
      return data || null;
    },
  });
  const tags = useQuery({
    queryKey: ["crm_tags", brandId],
    queryFn: async () => {
      const { data, error } = await supabase.from("tags").select("*").eq("brand_id", brandId).order("name");
      if (error) throw error;
      return data || [];
    },
  });
  const forms = useQuery({
    queryKey: ["forms", brandId],
    queryFn: async () => {
      const { data, error } = await supabase.from("forms").select("id, name").eq("brand_id", brandId).order("name");
      if (error) throw error;
      return data || [];
    },
  });
  const questions = useQuery({
    queryKey: ["whatsapp_questions", brandId],
    queryFn: async () => {
      const { data, error } = await supabase.from("whatsapp_questions").select("*").eq("brand_id", brandId).order("name");
      if (error) return [];
      return data || [];
    },
  });
  const templates = useQuery({
    queryKey: ["automation_wa_templates", brandId],
    queryFn: async () => {
      const { data, error } = await supabase.from("whatsapp_templates").select("id, name, body, status").eq("brand_id", brandId).eq("status", "approved").order("name");
      if (error) return [];
      return data || [];
    },
  });
  const pipelines = useQuery({
    queryKey: ["automation_pipelines", brandId],
    queryFn: async () => {
      const { data: ps, error } = await supabase.from("pipelines").select("id, name").eq("brand_id", brandId).order("created_at");
      if (error) return { pipelines: [], stages: [] };
      const ids = (ps || []).map((p) => p.id);
      const { data: st } = ids.length
        ? await supabase.from("pipeline_stages").select("id, name, pipeline_id, position").in("pipeline_id", ids).order("position")
        : { data: [] };
      return { pipelines: ps || [], stages: st || [] };
    },
  });
  const data = {
    tags: tags.data || [], forms: forms.data || [], questions: questions.data || [], templates: templates.data || [],
    pipelines: pipelines.data?.pipelines || [], stages: pipelines.data?.stages || [],
  };
  return { steps, stats, data };
}

/* ---------------------------------------------------------
   PEÇAS DO QUADRO
--------------------------------------------------------- */
function Gap({ loc }) {
  const b = useBoard();
  const [over, setOver] = useState(false);
  const active = !!b.dragging;
  const onDrop = (e) => {
    e.preventDefault();
    setOver(false);
    const raw = e.dataTransfer.getData("text/plain") || b.dragging || "";
    b.setDragging(null);
    b.dropAt(raw, loc);
  };
  return (
    <div
      onDragOver={(e) => { if (active) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      style={{ display: "flex", flexDirection: "column", alignItems: "center", minHeight: active ? 46 : 34, justifyContent: "center", position: "relative" }}
    >
      <div style={{ position: "absolute", top: 0, bottom: 0, left: "50%", width: 2, marginLeft: -1, background: c.lineStrong }} aria-hidden="true" />
      {active ? (
        <div style={{
          position: "relative", ...sans, fontSize: 12.5, color: over ? "#fff" : c.bossText, background: over ? c.boss : c.folha,
          border: `1.5px dashed ${over ? c.boss : c.lineStrong}`, borderRadius: 3, padding: "6px 14px",
        }}>Largar aqui</div>
      ) : (
        <button type="button" aria-label="Juntar um bloco aqui" onClick={() => b.openAdd(loc)}
          style={{ position: "relative", width: 24, height: 24, borderRadius: 999, border: `1.5px solid ${c.lineStrong}`, background: c.folha, color: c.mist, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0 }}>
          <Plus size={13} />
        </button>
      )}
    </div>
  );
}

function StatLine({ items }) {
  if (!items?.length) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", marginTop: 8 }}>
      {items.map((s, i) => (
        <span key={i} style={{ ...sans, fontSize: 12.5, color: s.bad ? c.rose : s.here ? c.bossText : c.mist }}>
          <strong style={{ color: s.bad ? c.rose : c.ink }}>{s.n}</strong> {s.label}
        </span>
      ))}
    </div>
  );
}

function BlockCard({ step }) {
  const b = useBoard();
  const Icon = iconFor(step);
  const kind = kindOf(step);
  const selected = b.selected?.kind === "step" && b.selected.id === step.id;
  const rules = stepRules(step).filter((r) => !/caminho|volta ao fluxo/.test(r));
  const detail = stepDetail(step, b.labels);
  return (
    <div
      role="button"
      tabIndex={0}
      draggable={!b.narrow}
      onDragStart={(e) => { e.dataTransfer.setData("text/plain", `move:${step.id}`); b.setDragging(`move:${step.id}`); }}
      onDragEnd={() => b.setDragging(null)}
      onClick={() => b.select({ kind: "step", id: step.id })}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); b.select({ kind: "step", id: step.id }); } }}
      style={{
        width: "100%", boxSizing: "border-box", background: c.folha, borderRadius: 3, padding: "12px 14px", cursor: "pointer",
        border: selected ? `2px solid ${c.boss}` : `1px solid ${c.line}`, margin: selected ? 0 : 1, textAlign: "left",
      }}
    >
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        <div style={{ width: 30, height: 30, borderRadius: 3, background: c.bossSoft, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <Icon size={15} color={c.bossText} strokeWidth={1.8} />
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>{kind.label}</div>
          <div style={{ ...serif, fontSize: 15, color: c.ink, marginTop: 1, overflowWrap: "anywhere" }}>{stepTitle(step, b.labels)}</div>
          {detail && <div style={{ ...sans, fontSize: 13, color: c.mist, marginTop: 3, overflowWrap: "anywhere" }}>{detail}</div>}
        </div>
      </div>
      {rules.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
          {rules.map((r) => (
            <span key={r} style={{ ...sans, fontSize: 12.5, color: c.mist, border: `1px solid ${c.line}`, borderRadius: 999, padding: "2px 8px" }}>{r}</span>
          ))}
        </div>
      )}
      <StatLine items={stepStats(step, b.stats?.steps?.[step.id])} />
    </div>
  );
}

function EndMarker({ text }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <div style={{ width: 2, height: 14, background: c.lineStrong }} aria-hidden="true" />
      <div style={{ ...sans, fontSize: 12.5, color: c.mist, border: `1px solid ${c.line}`, borderRadius: 999, padding: "4px 12px", background: c.folha }}>{text}</div>
    </div>
  );
}

function PathLabel({ text, tone = "sage" }) {
  const color = tone === "sage" ? c.sage : tone === "mist" ? c.mist : c.bossText;
  return (
    <div style={{ ...sans, fontSize: 13, fontWeight: 600, color, padding: "2px 0" }}>{text}</div>
  );
}

function PathBox({ block, path, label, depth }) {
  const b = useBoard();
  const items = b.tree.childrenOf(block.id, path);
  const count = pathCount(block, b.stats?.steps, path);
  return (
    <div style={{ borderLeft: `2px solid ${c.sage}`, paddingLeft: 12, minWidth: 0 }}>
      <PathLabel text={`${label}${count !== null ? `: ${count} ${count === 1 ? "pessoa" : "pessoas"}` : ""}`} />
      <FlowList items={items} parentId={block.id} path={path} depth={depth + 1}
        end={rejoins(block) ? "Volta ao fluxo principal" : "Fim do fluxo"} />
    </div>
  );
}

function BlockRow({ step, depth }) {
  const b = useBoard();
  const paths = hasPaths(step) ? pathsOf(step, b.labels.questionsById) : [];
  const side = paths.length > 0 && depth === 0 && b.wide;
  const noCount = step.type === "condition" ? pathCount(step, b.stats?.steps, "no") : null;
  const split = step.config?.check?.kind === "split";
  const branches = paths.map((p) => <PathBox key={p.path} block={step} path={p.path} label={p.label} depth={depth} />);
  return (
    <>
      {side ? (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(260px, 420px) minmax(260px, 1fr)", gap: 28, alignItems: "start" }}>
          <BlockCard step={step} />
          <div style={{ display: "flex", flexDirection: "column", gap: 14, paddingTop: 4 }}>{branches}</div>
        </div>
      ) : (
        <div style={{ maxWidth: depth === 0 && !b.narrow ? 420 : undefined }}>
          <BlockCard step={step} />
          {paths.length > 0 && <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 10, marginLeft: 10 }}>{branches}</div>}
        </div>
      )}
      {step.type === "condition" && (
        <div style={{ marginTop: 10, maxWidth: side ? 420 : undefined }}>
          <PathLabel tone="mist" text={`${split ? "Caminho B" : "Se não"}${noCount !== null ? `: ${noCount} ${noCount === 1 ? "pessoa" : "pessoas"}` : ""}, continua aqui`} />
        </div>
      )}
    </>
  );
}

function FlowList({ items, parentId, path, depth, end }) {
  const b = useBoard();
  const colW = depth === 0 && !b.narrow ? 420 : undefined;
  return (
    <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
      {items.map((step, i) => (
        <div key={step.id} style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ maxWidth: colW }}>
            <Gap loc={{ parentId, path, index: i }} />
          </div>
          <BlockRow step={step} depth={depth} />
        </div>
      ))}
      <div style={{ maxWidth: colW }}>
        <Gap loc={{ parentId, path, index: items.length }} />
        <EndMarker text={end} />
      </div>
    </div>
  );
}

function TriggerCard({ automation }) {
  const b = useBoard();
  const selected = b.selected?.kind === "trigger";
  const runs = b.stats?.runs;
  return (
    <div role="button" tabIndex={0} onClick={() => b.select({ kind: "trigger" })}
      onKeyDown={(e) => { if (e.key === "Enter") b.select({ kind: "trigger" }); }}
      style={{ background: c.folha, borderRadius: 3, padding: "12px 14px", cursor: "pointer", border: selected ? `2px solid ${c.boss}` : `1px solid ${c.line}`, margin: selected ? 0 : 1 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        <div style={{ width: 30, height: 30, borderRadius: 3, background: c.boss, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <Zap size={15} color={c.onBoss} strokeWidth={1.8} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>Começar</div>
          <div style={{ ...serif, fontSize: 15, color: c.ink }}>{triggerLabel(automation.trigger_type)}</div>
          {triggerDetail(automation, b.labels) && <div style={{ ...sans, fontSize: 13, color: c.mist, marginTop: 3 }}>{triggerDetail(automation, b.labels)}</div>}
        </div>
      </div>
      {runs && <StatLine items={[{ n: runs.thisMonth, label: "entraram este mês" }, { n: runs.entered, label: "no total" }]} />}
    </div>
  );
}

function RulesCard({ automation }) {
  const b = useBoard();
  const selected = b.selected?.kind === "rules";
  const rules = flowRules(automation, b.labels);
  const [open, setOpen] = useState(!b.narrow);
  return (
    <div style={{ background: c.folha, borderRadius: 3, padding: "12px 14px", border: selected ? `2px solid ${c.boss}` : `1px dashed ${c.lineStrong}`, margin: selected ? 0 : 1 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <Shield size={15} color={c.bossText} strokeWidth={1.8} />
        <button type="button" onClick={() => setOpen((v) => !v)} style={{ ...serif, fontSize: 15, color: c.ink, background: "none", border: "none", padding: 0, cursor: "pointer", flex: 1, textAlign: "left" }}>
          Regras do fluxo ({rules.length})
        </button>
        <button type="button" onClick={() => b.select({ kind: "rules" })} style={{ ...btnGhost, padding: "4px 10px", fontSize: 13 }}>Mudar</button>
      </div>
      {open && (
        <ul style={{ margin: "8px 0 0", paddingLeft: 30, display: "flex", flexDirection: "column", gap: 3 }}>
          {rules.map((r) => <li key={r} style={{ ...sans, fontSize: 13.5, color: c.mist }}>{r}</li>)}
        </ul>
      )}
    </div>
  );
}

function Palette() {
  const b = useBoard();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ ...sans, fontSize: 13, color: c.mist, lineHeight: 1.45 }}>Arrasta para um espaço entre blocos, ou carrega para juntar no fim.</div>
      {PALETTE.map((g) => (
        <div key={g.group}>
          <div style={{ ...serif, fontSize: 14, color: c.ink, marginBottom: 6 }}>{g.group}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            {g.items.map((it) => {
              const Icon = ICONS[it.key] || Zap;
              return (
                <button key={it.key} type="button" draggable
                  onDragStart={(e) => { e.dataTransfer.setData("text/plain", `new:${it.key}`); b.setDragging(`new:${it.key}`); }}
                  onDragEnd={() => b.setDragging(null)}
                  onClick={() => b.startNew(it.key, { parentId: null, path: null, index: b.tree.main.length })}
                  style={{ ...sans, fontSize: 13.5, color: c.ink, background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "7px 10px", display: "flex", alignItems: "center", gap: 8, cursor: "grab", textAlign: "left" }}>
                  <Icon size={14} color={c.bossText} strokeWidth={1.8} /> {it.label}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function AddMenu({ loc, onClose }) {
  const b = useBoard();
  return (
    <Modal title="Juntar aqui" onClose={onClose} width={420}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {PALETTE.map((g) => (
          <div key={g.group}>
            <div style={{ ...serif, fontSize: 14, color: c.ink, marginBottom: 6 }}>{g.group}</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {g.items.map((it) => {
                const Icon = ICONS[it.key] || Zap;
                return (
                  <button key={it.key} type="button" onClick={() => { onClose(); b.startNew(it.key, loc); }}
                    style={{ ...sans, fontSize: 14, color: c.ink, background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "8px 12px", display: "flex", alignItems: "center", gap: 7, cursor: "pointer" }}>
                    <Icon size={14} color={c.bossText} strokeWidth={1.8} /> {it.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------
   PAINEL DO BLOCO
--------------------------------------------------------- */
function PeopleHere({ step }) {
  const q = useQuery({
    queryKey: ["automation_here", step.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("automation_runs").select("id, contact_id, next_run_at, contacts(name)")
        .eq("current_step_id", step.id).eq("status", "waiting").order("next_run_at").limit(50);
      if (error) throw error;
      return data || [];
    },
  });
  if (q.isLoading) return <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>A carregar…</div>;
  if (!q.data?.length) return <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>Ninguém está neste bloco agora.</div>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {q.data.map((r) => (
        <button key={r.id} type="button" onClick={() => openContact(r.contact_id)}
          style={{ ...sans, fontSize: 14, color: c.ink, background: "none", border: "none", borderBottom: `1px solid ${c.line}`, padding: "6px 0", textAlign: "left", cursor: "pointer", display: "flex", justifyContent: "space-between", gap: 10 }}>
          <span>{r.contacts?.name || "Sem nome"}</span>
          {r.next_run_at && step.type === "wait" && <span style={{ color: c.mist, fontSize: 13 }}>segue {new Date(r.next_run_at).toLocaleString("pt-PT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" })}</span>}
        </button>
      ))}
    </div>
  );
}

function openContact(id) {
  setParams({ m: "crm", contacto: id, automacao: null, aba: null }, { push: true });
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function StepPanel({ step, brand, automation, steps, data, onClose }) {
  const b = useBoard();
  const [editing, setEditing] = useState(false);
  const [showPeople, setShowPeople] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { setEditing(false); setShowPeople(false); setConfirmDelete(false); setError(""); }, [step.id]);
  const kind = kindOf(step);
  const s = b.stats?.steps?.[step.id];
  const rules = stepRules(step);
  const sibs = step.parent_step_id ? b.tree.childrenOf(step.parent_step_id, pathOf(step)) : b.tree.main;
  const i = sibs.findIndex((x) => x.id === step.id);
  const inside = descendantsOf(steps, step.id);

  if (editing) {
    return (
      <StepEditor brand={brand} automation={automation} step={step} steps={steps} data={data}
        onCancel={() => setEditing(false)}
        onSave={async (payload) => { await b.saveStep(step, payload); setEditing(false); }} />
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>{kind.group}: {kind.label}</div>
        <div style={{ ...display, fontSize: 21, color: c.ink, marginTop: 2, overflowWrap: "anywhere" }}>{stepTitle(step, b.labels)}</div>
        {stepDetail(step, b.labels) && <div style={{ ...sans, fontSize: 14, color: c.mist, marginTop: 4, overflowWrap: "anywhere" }}>{stepDetail(step, b.labels)}</div>}
      </div>
      {step.action_type === "send_email" && step.config?.body && (
        <div style={{ ...sans, fontSize: 13.5, color: c.ink, whiteSpace: "pre-wrap", background: c.paper, borderRadius: 3, padding: 10, maxHeight: 220, overflow: "auto" }}>
          {String(step.config.body).replace(/<[^>]+>/g, "").slice(0, 1200)}
        </div>
      )}
      {(step.action_type === "send_whatsapp" || step.action_type === "send_sms" || step.action_type === "notify_team") && (step.config?.body || step.config?.message) && (
        <div style={{ ...sans, fontSize: 13.5, color: c.ink, whiteSpace: "pre-wrap", background: c.paper, borderRadius: 3, padding: 10 }}>{step.config.body || step.config.message}</div>
      )}
      {step.action_type === "ask_question" && (() => {
        const q = b.labels.questionsById.get(step.config?.questionId);
        return q ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {(q.options || []).map((o) => (
              <div key={o.id} style={{ ...sans, fontSize: 13.5, color: c.ink, border: `1px solid ${c.line}`, borderRadius: 3, padding: "6px 10px" }}>
                <strong>{o.title}</strong>{o.tags?.length ? <span style={{ color: c.mist }}>: põe {o.tags.join(", ")}</span> : null}
                {o.next?.length ? <span style={{ color: c.mist }}>. Segue para {(b.labels.questionsByKey.get(o.next[0])?.name) || o.next[0]}</span> : null}
              </div>
            ))}
          </div>
        ) : null;
      })()}
      {rules.length > 0 && (
        <div>
          <div style={{ ...sans, fontSize: 14, fontWeight: 600, color: c.ink, marginBottom: 4 }}>Regras deste passo</div>
          <ul style={{ margin: 0, paddingLeft: 18 }}>{rules.map((r) => <li key={r} style={{ ...sans, fontSize: 13.5, color: c.mist }}>{r}</li>)}</ul>
        </div>
      )}
      {s && (
        <div>
          <div style={{ ...sans, fontSize: 14, fontWeight: 600, color: c.ink }}>Números</div>
          <StatLine items={stepStats(step, s)} />
          {step.action_type === "ask_question" && Object.keys(s.paths || {}).length > 0 && (
            <div style={{ ...sans, fontSize: 13, color: c.mist, marginTop: 6 }}>
              {pathsOf(step, b.labels.questionsById).map((p) => `${p.label}: ${Number(s.paths?.[p.path] || 0)}`).join(". ")}
            </div>
          )}
        </div>
      )}
      <div>
        <button type="button" onClick={() => setShowPeople((v) => !v)} style={{ ...btnGhost, display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Users size={14} /> {showPeople ? "Esconder" : "Ver quem está aqui"}{s?.here ? ` (${s.here})` : ""}
        </button>
        {showPeople && <div style={{ marginTop: 8 }}><PeopleHere step={step} /></div>}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", borderTop: `1px solid ${c.line}`, paddingTop: 12 }}>
        <button type="button" onClick={() => setEditing(true)} style={{ ...btnPrimary, display: "inline-flex", alignItems: "center", gap: 6 }}><Pencil size={13} /> Editar</button>
        <button type="button" aria-label="Subir" disabled={i <= 0} onClick={() => b.moveTo(step.id, { parentId: step.parent_step_id || null, path: step.parent_step_id ? pathOf(step) : null, index: i - 1 })} style={btnGhost}><ChevronUp size={14} /></button>
        <button type="button" aria-label="Descer" disabled={i < 0 || i >= sibs.length - 1} onClick={() => b.moveTo(step.id, { parentId: step.parent_step_id || null, path: step.parent_step_id ? pathOf(step) : null, index: i + 2 })} style={btnGhost}><ChevronDown size={14} /></button>
        <button type="button" onClick={() => setConfirmDelete(true)} style={{ ...btnGhost, color: c.rose, display: "inline-flex", alignItems: "center", gap: 6 }}><Trash2 size={13} /> Apagar</button>
      </div>
      {confirmDelete && (
        <div style={{ border: `1px solid ${c.rose}`, borderRadius: 3, padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ ...sans, fontSize: 14, color: c.ink }}>
            {Number(s?.here || 0) > 0
              ? `Há ${s.here} ${Number(s.here) === 1 ? "pessoa" : "pessoas"} neste bloco agora. Espera que avancem, ou pausa a automação, antes de o apagar.`
              : inside.length
                ? `Apaga este bloco e os ${inside.length} ${inside.length === 1 ? "bloco" : "blocos"} dos caminhos dele. O histórico de envios fica.`
                : "Apagar este bloco? O histórico de envios fica."}
          </div>
          {error && <div style={{ ...sans, fontSize: 13.5, color: c.rose }}>{error}</div>}
          <div style={{ display: "flex", gap: 8 }}>
            {!(Number(s?.here || 0) > 0) && (
              <button type="button" style={{ ...btnPrimary, background: c.roseSolid }} onClick={async () => {
                setError("");
                try { await b.deleteStep(step); onClose(); } catch (err) { setError(err?.message || "Não foi possível apagar."); }
              }}>Apagar</button>
            )}
            <button type="button" style={btnGhost} onClick={() => setConfirmDelete(false)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* Começar: o gatilho e as suas definições. */
function TriggerPanel({ automation, data, updateAutomation }) {
  const cfg = automation.trigger_config || {};
  const t = automation.trigger_type;
  const [draft, setDraft] = useState(() => ({ ...cfg }));
  const [specialMonth, setSpecialMonth] = useState(String(cfg.month ?? ""));
  const [specialDay, setSpecialDay] = useState(String(cfg.day ?? ""));
  const [msg, setMsg] = useState({ text: "", ok: false });
  const isDate = t === "contact_birthday" || t === "annual_date";
  const set = (patch) => { setDraft((d) => { const n = { ...d, ...patch }; for (const [k, v] of Object.entries(patch)) if (v === "" || v == null) delete n[k]; return n; }); setMsg({ text: "", ok: false }); };
  const save = async () => {
    const next = { ...draft };
    if (isDate) {
      next.hourLocal = Math.min(23, Math.max(0, parseInt(next.hourLocal ?? DEFAULT_SEND_HOUR, 10) || 0));
      next.daysBefore = Math.min(60, Math.max(0, parseInt(next.daysBefore ?? 0, 10) || 0));
      next.requireConsent = next.requireConsent !== false;
      if (t === "annual_date") {
        const m = parseInt(specialMonth, 10); const d = parseInt(specialDay, 10);
        if (!m || !d || m < 1 || m > 12 || d < 1 || d > MAX_DAY_BY_MONTH[m - 1]) return setMsg({ text: "Data inválida.", ok: false });
        next.month = m; next.day = d;
      }
    }
    if (t === "contact_tagged" && !next.tagId) return setMsg({ text: "Escolhe a tag.", ok: false });
    try {
      await updateAutomation.mutateAsync({ id: automation.id, patch: { trigger_config: next } });
      setMsg({ text: "Guardado. Vale para quem entrar a partir de agora.", ok: true });
    } catch (err) {
      setMsg({ text: err.message || "Não foi possível guardar.", ok: false });
    }
  };
  const lab = { ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 };
  const stagesOf = (pid) => data.stages.filter((s) => s.pipeline_id === pid);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>Começar</div>
        <div style={{ ...display, fontSize: 21, color: c.ink }}>{triggerLabel(t)}</div>
      </div>
      {t === "contact_tagged" && (
        <div><div style={lab}>Tag</div>
          <select style={inputStyle} value={draft.tagId || ""} onChange={(e) => set({ tagId: e.target.value })}>
            <option value="">Escolhe uma tag…</option>
            {data.tags.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </div>
      )}
      {t === "form_submitted" && (
        <div><div style={lab}>Formulário</div>
          <select style={inputStyle} value={draft.formId || ""} onChange={(e) => set({ formId: e.target.value })}>
            <option value="">Qualquer formulário</option>
            {data.forms.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </div>
      )}
      {t === "contact_referred" && (
        <div><div style={lab}>Corre para…</div>
          <select style={inputStyle} value={draft.target || "referrer"} onChange={(e) => set({ target: e.target.value })}>
            <option value="referrer">Quem indicou (agradecimento)</option>
            <option value="referred">Quem foi indicado (boas-vindas)</option>
          </select>
        </div>
      )}
      {t === "deal_stage_changed" && (
        <div><div style={lab}>Fase</div>
          <select style={inputStyle} value={draft.stageId || ""} onChange={(e) => set({ stageId: e.target.value })}>
            <option value="">Qualquer fase</option>
            {data.pipelines.map((p) => (
              <optgroup key={p.id} label={p.name}>
                {stagesOf(p.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
      )}
      {isDate && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10 }}>
          {t === "annual_date" && (
            <>
              <div><div style={lab}>Dia</div><input type="number" min="1" max="31" style={inputStyle} value={specialDay} onChange={(e) => setSpecialDay(e.target.value)} /></div>
              <div><div style={lab}>Mês</div><input type="number" min="1" max="12" style={inputStyle} value={specialMonth} onChange={(e) => setSpecialMonth(e.target.value)} /></div>
            </>
          )}
          <div><div style={lab}>Hora (Lisboa)</div>
            <select style={inputStyle} value={String(draft.hourLocal ?? DEFAULT_SEND_HOUR)} onChange={(e) => set({ hourLocal: Number(e.target.value) })}>
              {HOUR_OPTIONS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </select>
          </div>
          <div><div style={lab}>Dias antes</div><input type="number" min="0" max="60" style={inputStyle} value={draft.daysBefore ?? 0} onChange={(e) => set({ daysBefore: e.target.value })} /></div>
          <div><div style={lab}>Só com a tag</div>
            <select style={inputStyle} value={draft.tagId || ""} onChange={(e) => set({ tagId: e.target.value })}>
              <option value="">Todos os contactos</option>
              {data.tags.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </div>
        </div>
      )}
      {isDate && (
        <label style={{ ...sans, fontSize: 14, color: c.ink, display: "flex", gap: 8, alignItems: "flex-start" }}>
          <input type="checkbox" checked={draft.requireConsent !== false} onChange={(e) => set({ requireConsent: e.target.checked })} style={{ marginTop: 3 }} />
          Só contactos com consentimento (WhatsApp, email ou SMS), recomendado
        </label>
      )}
      {!["contact_tagged", "form_submitted", "contact_referred", "deal_stage_changed", "contact_birthday", "annual_date"].includes(t) && (
        <div style={{ ...sans, fontSize: 14, color: c.mist }}>Este começo não tem opções.</div>
      )}
      {["contact_tagged", "form_submitted", "contact_referred", "deal_stage_changed", "contact_birthday", "annual_date"].includes(t) && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <button type="button" onClick={save} disabled={updateAutomation.isPending} style={btnPrimary}>{updateAutomation.isPending ? "A guardar…" : "Guardar"}</button>
          {msg.text && <span style={{ ...sans, fontSize: 14, color: msg.ok ? c.sage : c.rose }}>{msg.text}</span>}
        </div>
      )}
    </div>
  );
}

function TagPicker({ tags, value, onChange }) {
  const chosen = (value || []).map((id) => tags.find((t) => t.id === id) || { id, name: "tag apagada" });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {chosen.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {chosen.map((t) => (
            <span key={t.id} style={{ ...sans, fontSize: 13, color: c.ink, border: `1px solid ${c.line}`, borderRadius: 999, padding: "3px 6px 3px 10px", display: "inline-flex", alignItems: "center", gap: 4 }}>
              {t.name}
              <button type="button" aria-label={`Tirar ${t.name}`} onClick={() => onChange((value || []).filter((x) => x !== t.id))} style={{ background: "none", border: "none", cursor: "pointer", color: c.mist, padding: 2, display: "flex" }}><X size={12} /></button>
            </span>
          ))}
        </div>
      )}
      <select style={inputStyle} value="" onChange={(e) => e.target.value && onChange([...(value || []), e.target.value])}>
        <option value="">Juntar tag…</option>
        {tags.filter((t) => !(value || []).includes(t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    </div>
  );
}

const DAY_OPTIONS = [[1, "Seg"], [2, "Ter"], [3, "Qua"], [4, "Qui"], [5, "Sex"], [6, "Sáb"], [7, "Dom"]];

function RulesPanel({ automation, data, updateAutomation }) {
  const cfg = automation.trigger_config || {};
  const [draft, setDraft] = useState(() => ({ ...cfg }));
  const [msg, setMsg] = useState({ text: "", ok: false });
  const win = draft.sendWindow;
  const set = (patch) => { setDraft((d) => { const n = { ...d, ...patch }; for (const [k, v] of Object.entries(patch)) if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length) || v === false) delete n[k]; return n; }); setMsg({ text: "", ok: false }); };
  const setWin = (patch) => set({ sendWindow: { tz: "Europe/Lisbon", days: [1, 2, 3, 4, 5], start: "09:00", end: "19:00", ...(win || {}), ...patch } });
  const save = async () => {
    const next = { ...draft };
    if (next.maxEmailsPerWeek !== undefined) {
      const n = parseInt(next.maxEmailsPerWeek, 10);
      if (n > 0) next.maxEmailsPerWeek = n; else delete next.maxEmailsPerWeek;
    }
    if (next.sendWindow) {
      const w = next.sendWindow;
      if (!w.days?.length) return setMsg({ text: "Escolhe pelo menos um dia.", ok: false });
      if (!/^\d{2}:\d{2}$/.test(w.start || "") || !/^\d{2}:\d{2}$/.test(w.end || "") || w.start >= w.end) return setMsg({ text: "O horário tem de acabar depois de começar.", ok: false });
    }
    try {
      await updateAutomation.mutateAsync({ id: automation.id, patch: { trigger_config: next } });
      setMsg({ text: "Guardado.", ok: true });
    } catch (err) {
      setMsg({ text: err.message || "Não foi possível guardar.", ok: false });
    }
  };
  const lab = { ...sans, fontSize: 14, fontWeight: 600, color: c.ink, marginBottom: 6 };
  const chk = { ...sans, fontSize: 14, color: c.ink, display: "flex", gap: 8, alignItems: "flex-start", lineHeight: 1.4 };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div>
        <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>Valem para todos os blocos</div>
        <div style={{ ...display, fontSize: 21, color: c.ink }}>Regras do fluxo</div>
      </div>
      <div>
        <div style={lab}>Horário dos emails</div>
        <label style={chk}>
          <input type="checkbox" checked={!!win} onChange={(e) => (e.target.checked ? setWin({}) : set({ sendWindow: undefined }))} style={{ marginTop: 3 }} />
          Emails só num horário (hora de Lisboa); fora dele esperam
        </label>
        {win && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {DAY_OPTIONS.map(([d, l]) => {
                const on = (win.days || []).map(Number).includes(d);
                return (
                  <button key={d} type="button" aria-pressed={on} onClick={() => setWin({ days: on ? win.days.filter((x) => Number(x) !== d) : [...(win.days || []), d].sort() })}
                    style={{ ...sans, fontSize: 13, padding: "5px 10px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.boss : c.folha, color: on ? c.onBoss : c.ink }}>{l}</button>
                );
              })}
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", ...sans, fontSize: 14, color: c.mist }}>
              das <input type="time" style={{ ...inputStyle, maxWidth: 120 }} value={win.start || "09:00"} onChange={(e) => setWin({ start: e.target.value })} />
              às <input type="time" style={{ ...inputStyle, maxWidth: 120 }} value={win.end || "19:00"} onChange={(e) => setWin({ end: e.target.value })} />
            </div>
            <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>{daysLabel(win.days)}</div>
          </div>
        )}
      </div>
      <div>
        <div style={lab}>Máximo de emails por semana a cada pessoa</div>
        <input type="number" min="0" style={{ ...inputStyle, maxWidth: 120 }} value={draft.maxEmailsPerWeek ?? ""} placeholder="Sem limite" onChange={(e) => set({ maxEmailsPerWeek: e.target.value })} />
      </div>
      <div>
        <div style={lab}>Sai do fluxo se tiver a tag</div>
        <TagPicker tags={data.tags} value={draft.stopTagIds} onChange={(v) => set({ stopTagIds: v })} />
      </div>
      <div>
        <div style={lab}>Sai do fluxo se receber a tag depois de entrar</div>
        <TagPicker tags={data.tags} value={draft.stopIfTaggedAfterStartIds} onChange={(v) => set({ stopIfTaggedAfterStartIds: v })} />
      </div>
      <label style={chk}>
        <input type="checkbox" checked={!!draft.stopOnReply} onChange={(e) => set({ stopOnReply: e.target.checked })} style={{ marginTop: 3 }} />
        Sai do fluxo se responder no WhatsApp (carregar num botão não conta)
      </label>
      <label style={chk}>
        <input type="checkbox" checked={!!draft.singleRun} onChange={(e) => set({ singleRun: e.target.checked })} style={{ marginTop: 3 }} />
        Se voltar a entrar, recomeça do início (senão pode estar no fluxo duas vezes)
      </label>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button type="button" onClick={save} disabled={updateAutomation.isPending} style={btnPrimary}>{updateAutomation.isPending ? "A guardar…" : "Guardar regras"}</button>
        {msg.text && <span style={{ ...sans, fontSize: 14, color: msg.ok ? c.sage : c.rose }}>{msg.text}</span>}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   TESTAR E FALHAS
--------------------------------------------------------- */
function TestModal({ brand, automation, onClose, onDone }) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState(null);
  const [msg, setMsg] = useState({ text: "", ok: false });
  const term = q.replace(/[%,()*\\]/g, " ").trim();
  const results = useQuery({
    queryKey: ["automation_test_search", brand.id, term],
    enabled: term.length >= 2,
    queryFn: async () => {
      const { data, error } = await supabase.from("contacts").select("id, name, email, phone").eq("brand_id", brand.id)
        .or(`name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`).limit(8);
      if (error) throw error;
      return data || [];
    },
  });
  const start = async () => {
    setMsg({ text: "", ok: false });
    const { error } = await supabase.from("automation_runs").insert({
      brand_id: brand.id, automation_id: automation.id, contact_id: picked.id, current_step_id: null, status: "waiting", next_run_at: new Date().toISOString(),
    });
    if (error) return setMsg({ text: error.message, ok: false });
    setMsg({ text: `${picked.name || "O contacto"} entrou no fluxo. O primeiro bloco corre no próximo minuto.`, ok: true });
    onDone();
  };
  return (
    <Modal title="Testar com um contacto" onClose={onClose} width={440}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ ...sans, fontSize: 14, color: c.mist, lineHeight: 1.45 }}>
          Põe uma pessoa no fluxo agora, sem esperar pelo começo. As mensagens saem mesmo: usa a tua ficha ou a de alguém da equipa.
          {automation.status === "paused" && " A automação está em pausa: ativa-a para o teste andar."}
        </div>
        <input autoFocus style={inputStyle} value={q} onChange={(e) => { setQ(e.target.value); setPicked(null); }} placeholder="Procurar por nome, email ou telemóvel" />
        {(results.data || []).map((r) => (
          <button key={r.id} type="button" onClick={() => setPicked(r)}
            style={{ ...sans, fontSize: 14, textAlign: "left", padding: "8px 10px", borderRadius: 3, cursor: "pointer", border: `1px solid ${picked?.id === r.id ? c.boss : c.line}`, background: c.folha, color: c.ink }}>
            {r.name || "Sem nome"} <span style={{ color: c.mist }}>{r.email || r.phone || ""}</span>
          </button>
        ))}
        {term.length >= 2 && results.data && !results.data.length && <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>Ninguém com esse nome.</div>}
        {msg.text && <div role="status" style={{ ...sans, fontSize: 14, color: msg.ok ? c.sage : c.rose }}>{msg.text}</div>}
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" style={btnPrimary} disabled={!picked || msg.ok} onClick={start}>Pôr no fluxo</button>
          <button type="button" style={btnGhost} onClick={onClose}>{msg.ok ? "Fechar" : "Cancelar"}</button>
        </div>
      </div>
    </Modal>
  );
}

function FailedModal({ automation, labels, onClose, onChanged }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["automation_failed", automation.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("automation_runs").select("id, contact_id, current_step_id, error, created_at, contacts(name)")
        .eq("automation_id", automation.id).eq("status", "failed").order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return data || [];
    },
  });
  const [err, setErr] = useState("");
  const retry = async (run) => {
    setErr("");
    const { error } = await supabase.from("automation_runs").update({
      status: "waiting", next_run_at: new Date().toISOString(), error: null, repeat_current: !!run.current_step_id, step_started_at: null,
    }).eq("id", run.id);
    if (error) return setErr(error.message);
    qc.invalidateQueries({ queryKey: ["automation_failed", automation.id] });
    onChanged();
  };
  return (
    <Modal title="Porque falharam" onClose={onClose} width={560}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {q.isLoading && <div style={{ ...sans, fontSize: 14, color: c.mist }}>A carregar…</div>}
        {q.data && !q.data.length && <div style={{ ...sans, fontSize: 14, color: c.mist }}>Nenhuma falhou.</div>}
        {(q.data || []).map((r) => {
          const step = labels.byId.get(r.current_step_id);
          return (
            <div key={r.id} style={{ border: `1px solid ${c.line}`, borderRadius: 3, padding: 10, display: "flex", gap: 10, alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap" }}>
              <div style={{ minWidth: 0, flex: "1 1 240px" }}>
                <div style={{ ...sans, fontSize: 14, color: c.ink }}>{r.contacts?.name || "Sem nome"}{step ? <span style={{ color: c.mist }}> em {stepTitle(step, labels)}</span> : null}</div>
                <div style={{ ...sans, fontSize: 13.5, color: c.rose, marginTop: 2, overflowWrap: "anywhere" }}>{r.error || "Sem motivo registado"}</div>
              </div>
              <button type="button" style={btnGhost} onClick={() => retry(r)}>Tentar outra vez</button>
            </div>
          );
        })}
        {err && <div style={{ ...sans, fontSize: 13.5, color: c.rose }}>{err}</div>}
        <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>"Tentar outra vez" repete o bloco que falhou. Corrige primeiro o que falta (telefone, modelo aprovado, campo da ficha).</div>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------
   QUADRO
--------------------------------------------------------- */
export default function FlowBoard({ brand, automation, onBack, updateAutomation }) {
  const qc = useQueryClient();
  const narrow = useNarrow();
  const { steps: stepsQ, stats: statsQ, data } = useBoardData(brand, automation);
  const steps = stepsQ.data || [];
  const tree = useMemo(() => buildTree(steps), [steps]);
  const stats = statsQ.data || null;
  const missing = statsQ.error && isMissing(statsQ.error);
  const [selected, setSelected] = useState(null);
  const [dragging, setDragging] = useState(null);
  const [addAt, setAddAt] = useState(null);
  const [showTest, setShowTest] = useState(false);
  const [showFailed, setShowFailed] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(automation.name);
  const [boardError, setBoardError] = useState("");
  // Caminhos ao lado só quando o quadro tem largura (com o painel aberto vão para baixo).
  const canvasRef = useRef(null);
  const [canvasWidth, setCanvasWidth] = useState(0);
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([entry]) => setCanvasWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const wide = !narrow && canvasWidth >= 640;

  const labels = useMemo(() => ({
    tagsById: new Map(data.tags.map((t) => [t.id, t])),
    formsById: new Map(data.forms.map((f) => [f.id, f])),
    questionsById: new Map(data.questions.map((q) => [q.id, q])),
    questionsByKey: new Map(data.questions.map((q) => [q.key, q])),
    pipelinesById: new Map(data.pipelines.map((p) => [p.id, p])),
    stagesById: new Map(data.stages.map((s) => [s.id, s])),
    byId: tree.byId,
  }), [data, tree]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["automation_steps", automation.id] });
    qc.invalidateQueries({ queryKey: ["automation_stats", automation.id] });
  };

  const listAt = (loc, excludeId) => (loc.parentId ? tree.childrenOf(loc.parentId, loc.path) : tree.main).filter((s) => s.id !== excludeId);
  const writePositions = async (list) => {
    for (const u of renumber(list)) {
      if (!u.changed) continue;
      const { error } = await supabase.from("automation_steps").update({ position: u.position }).eq("id", u.id);
      if (error) throw error;
    }
  };
  const migrationError = (err) => (isMissing(err) ? new Error("Falta correr a migração 126 no Supabase para usar caminhos e blocos novos.") : err);

  const insertStep = useMutation({
    mutationFn: async ({ payload, loc }) => {
      const list = listAt(loc);
      const index = Math.min(Math.max(0, loc.index), list.length);
      const config = { ...(payload.config || {}) };
      if (loc.parentId) config.path = loc.path; else delete config.path;
      const row = { brand_id: brand.id, automation_id: automation.id, type: payload.type, action_type: payload.action_type, wait_minutes: payload.wait_minutes, config, position: index + 1 };
      if (loc.parentId) row.parent_step_id = loc.parentId;
      const { data: created, error } = await supabase.from("automation_steps").insert(row).select().single();
      if (error) throw migrationError(error);
      const next = [...list];
      next.splice(index, 0, created);
      await writePositions(next);
      return created;
    },
    onSettled: refresh,
  });

  const saveStep = async (step, payload) => {
    if (!step.id) {
      const created = await insertStep.mutateAsync({ payload, loc: step.__loc });
      setSelected({ kind: "step", id: created.id });
      return;
    }
    const config = { ...(payload.config || {}) };
    if (step.parent_step_id) config.path = pathOf(step); else delete config.path;
    const { error } = await supabase.from("automation_steps").update({ type: payload.type, action_type: payload.action_type, wait_minutes: payload.wait_minutes, config }).eq("id", step.id);
    if (error) throw migrationError(error);
    refresh();
  };

  const moveTo = async (id, loc) => {
    setBoardError("");
    const step = tree.byId.get(id);
    if (!step) return;
    if (loc.parentId && (loc.parentId === id || descendantsOf(steps, id).some((d) => d.id === loc.parentId))) {
      setBoardError("Um bloco não pode ir para dentro do seu próprio caminho.");
      return;
    }
    try {
      const sameList = (step.parent_step_id || null) === (loc.parentId || null) && (step.parent_step_id ? pathOf(step) === loc.path : true);
      const oldList = step.parent_step_id ? tree.childrenOf(step.parent_step_id, pathOf(step)) : tree.main;
      let index = loc.index;
      if (sameList && oldList.findIndex((s) => s.id === id) < index) index -= 1;
      const target = listAt(loc, id);
      index = Math.min(Math.max(0, index), target.length);
      if (!sameList) {
        const config = { ...(step.config || {}) };
        if (loc.parentId) config.path = loc.path; else delete config.path;
        const { error } = await supabase.from("automation_steps").update({ parent_step_id: loc.parentId || null, config }).eq("id", id);
        if (error) throw migrationError(error);
        await writePositions(oldList.filter((s) => s.id !== id));
      }
      const next = [...target];
      next.splice(index, 0, { ...step, position: -1 });
      await writePositions(next);
    } catch (err) {
      setBoardError(err?.message || "Não foi possível mudar o bloco de sítio.");
    } finally {
      refresh();
    }
  };

  const deleteStep = async (step) => {
    const { error } = await supabase.from("automation_steps").delete().eq("id", step.id);
    if (error) {
      if (error.code === "23503") throw new Error("Este bloco tem histórico de envios. Corre a migração 126 para o poder apagar.");
      throw error;
    }
    const sibs = (step.parent_step_id ? tree.childrenOf(step.parent_step_id, pathOf(step)) : tree.main).filter((s) => s.id !== step.id);
    await writePositions(sibs).catch(() => {});
    refresh();
  };

  const startNew = (key, loc) => {
    setBoardError("");
    if ((key === "condition" || key === "split" || key === "ask_question" || loc.parentId) && missing) {
      setBoardError("Falta correr a migração 126 no Supabase para usar decisões e perguntas com botões.");
      return;
    }
    setSelected({ kind: "new", draft: { ...draftFromPalette(key), __loc: loc } });
  };
  const dropAt = (raw, loc) => {
    if (raw.startsWith("new:")) startNew(raw.slice(4), loc);
    else if (raw.startsWith("move:")) moveTo(raw.slice(5), loc);
  };

  const ctx = {
    tree, stats, labels, narrow, wide, selected, select: setSelected, dragging, setDragging, dropAt, startNew,
    openAdd: (loc) => setAddAt(loc), saveStep, moveTo, deleteStep,
  };

  const isActive = automation.status === "active";
  const runs = stats?.runs;
  const selectedStep = selected?.kind === "step" ? tree.byId.get(selected.id) : null;
  useEffect(() => { if (selected?.kind === "step" && !stepsQ.isLoading && !selectedStep) setSelected(null); }, [selected, selectedStep, stepsQ.isLoading]);

  const panel = selected && (
    selected.kind === "trigger" ? <TriggerPanel key={`t-${automation.id}`} automation={automation} data={data} updateAutomation={updateAutomation} />
      : selected.kind === "rules" ? <RulesPanel key={`r-${automation.id}`} automation={automation} data={data} updateAutomation={updateAutomation} />
        : selected.kind === "new" ? (
          <StepEditor key={JSON.stringify(selected.draft.__loc) + selected.draft.type + (selected.draft.action_type || "") + (selected.draft.config?.check?.kind || "")}
            brand={brand} automation={automation} step={selected.draft} steps={steps} data={data}
            onCancel={() => setSelected(null)} onSave={(payload) => saveStep(selected.draft, payload)} />
        ) : selectedStep ? (
          <StepPanel step={selectedStep} brand={brand} automation={automation} steps={steps} data={data} onClose={() => setSelected(null)} />
        ) : null
  );

  const tile = (n, l, onClick, tone) => (
    <button type="button" onClick={onClick} disabled={!onClick}
      style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "10px 14px", textAlign: "left", cursor: onClick ? "pointer" : "default" }}>
      <div style={{ ...display, fontSize: 24, color: tone || c.ink }}>{n ?? "–"}</div>
      <div style={{ ...sans, fontSize: 13, color: c.mist }}>{l}</div>
    </button>
  );

  return (
    <BoardCtx.Provider value={ctx}>
      <div className="bb-page" style={{ padding: narrow ? "8px 14px 80px" : "8px 28px 60px" }}>
        <button onClick={onBack} style={{ ...sans, display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: c.mist, background: "none", border: "none", cursor: "pointer", marginBottom: 14, padding: 0 }}>
          <ArrowLeft size={14} /> Automações
        </button>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flexWrap: "wrap" }}>
            {renaming ? (
              <form onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; await updateAutomation.mutateAsync({ id: automation.id, patch: { name: name.trim() } }); setRenaming(false); }} style={{ display: "flex", gap: 6 }}>
                <input autoFocus style={{ ...inputStyle, minWidth: 220 }} value={name} onChange={(e) => setName(e.target.value)} />
                <button type="submit" style={btnPrimary}>Guardar</button>
                <button type="button" style={btnGhost} onClick={() => { setName(automation.name); setRenaming(false); }}>Cancelar</button>
              </form>
            ) : (
              <>
                <h1 style={{ ...display, fontSize: 24, color: c.ink, margin: 0, overflowWrap: "anywhere" }}>{automation.name}</h1>
                <button type="button" aria-label="Mudar o nome" onClick={() => setRenaming(true)} style={{ background: "none", border: "none", color: c.mist, cursor: "pointer", padding: 4 }}><Pencil size={14} /></button>
              </>
            )}
            <span style={{ ...sans, fontSize: 12.5, fontWeight: 700, borderRadius: 999, padding: "4px 10px", color: isActive ? c.sage : c.mist, background: isActive ? c.sageSoft : c.paper }}>
              {isActive ? "Ativa" : automation.status === "paused" ? "Em pausa" : "Rascunho"}
            </span>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" onClick={() => setShowTest(true)} style={{ ...btnGhost, display: "inline-flex", alignItems: "center", gap: 6 }}><FlaskConical size={14} /> Testar com um contacto</button>
            <button type="button"
              onClick={() => updateAutomation.mutate({ id: automation.id, patch: { status: isActive ? "paused" : "active" } })}
              style={{ ...(isActive ? btnGhost : btnPrimary), display: "inline-flex", alignItems: "center", gap: 6 }}>
              {isActive ? <><Pause size={13} /> Pausar</> : <><Play size={13} /> Ativar</>}
            </button>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10, marginBottom: 16 }}>
          {tile(runs?.thisMonth, "Entraram este mês")}
          {tile(runs?.active, "A meio do fluxo")}
          {tile(runs?.finished, "Terminaram")}
          {tile(runs?.failed, "Falharam", runs ? () => setShowFailed(true) : null, Number(runs?.failed) > 0 ? c.rose : undefined)}
        </div>

        {missing && (
          <div role="status" style={{ ...sans, fontSize: 14, color: c.ink, background: c.amberSoft, border: `1px solid ${c.amber}`, borderRadius: 3, padding: "10px 14px", marginBottom: 14 }}>
            Falta correr a migração 126 no Supabase: sem ela não aparecem os números de cada bloco e não dá para usar decisões nem perguntas com botões. O resto funciona como antes.
          </div>
        )}
        {boardError && <div role="alert" style={{ ...sans, fontSize: 14, color: c.rose, marginBottom: 12 }}>{boardError}</div>}

        <div style={{ display: "grid", gridTemplateColumns: narrow ? "1fr" : selected ? "200px minmax(0, 1fr) 380px" : "200px minmax(0, 1fr)", gap: 20, alignItems: "start" }}>
          {!narrow && (
            <aside style={{ position: "sticky", top: 12 }}>
              <Palette />
            </aside>
          )}
          <div ref={canvasRef} style={{ minWidth: 0, overflowX: "auto", background: c.paper, borderRadius: 3, padding: narrow ? 0 : "4px 6px 20px" }}>
            <div style={{ maxWidth: narrow ? undefined : 420 }}>
              <TriggerCard automation={automation} />
              <div style={{ display: "flex", justifyContent: "center" }}><div style={{ width: 2, height: 14, background: c.lineStrong }} /></div>
              <RulesCard automation={automation} />
            </div>
            {stepsQ.isLoading ? (
              <div style={{ ...sans, fontSize: 14, color: c.mist, padding: 20 }}>A carregar…</div>
            ) : (
              <FlowList items={tree.main} parentId={null} path={null} depth={0} end="Fim do fluxo" />
            )}
          </div>
          {!narrow && selected && (
            <aside style={{ position: "sticky", top: 12, background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 16, maxHeight: "calc(100vh - 40px)", overflowY: "auto" }}>
              <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: -6 }}>
                <button type="button" aria-label="Fechar" onClick={() => setSelected(null)} style={{ background: "none", border: "none", color: c.mist, cursor: "pointer", padding: 2 }}><X size={16} /></button>
              </div>
              {panel}
            </aside>
          )}
        </div>
      </div>

      {narrow && selected && (
        <Modal title={selected.kind === "trigger" ? "Começar" : selected.kind === "rules" ? "Regras do fluxo" : "Bloco"} onClose={() => setSelected(null)} width={520}>
          {panel}
        </Modal>
      )}
      {addAt && <AddMenu loc={addAt} onClose={() => setAddAt(null)} />}
      {showTest && <TestModal brand={brand} automation={automation} onClose={() => setShowTest(false)} onDone={refresh} />}
      {showFailed && <FailedModal automation={automation} labels={labels} onClose={() => setShowFailed(false)} onChanged={refresh} />}
    </BoardCtx.Provider>
  );
}
