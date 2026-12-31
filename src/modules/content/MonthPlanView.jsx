import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import { c, sans, serif, inputStyle, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import {
  MONTHS, STORY_DAYS, TYPE_LABEL, statusOf, dateOf, addDays, monthStart, addMonths, todayIso, mondayOfWeek, weekOfMonth, shortDate,
  useMonthPlan, useSaveMonthPlan, useStoryWeeks, useSaveStoryWeek, useOldSchedulesCount,
} from "./contentData.js";

/* ---------------------------------------------------------
   PLANO DO MÊS — objetivo e meta do mês, o tema de cada semana e
   as ideias (cada ideia tem o seu roteiro, num só campo). Uma ideia
   com dia passa a estar no calendário. Em baixo, os stories da
   semana (plano de stories de sempre, story_week_plans).
--------------------------------------------------------- */

const monthLabel = (m) => `${MONTHS[dateOf(m).getMonth()]} ${dateOf(m).getFullYear()}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function weeksOfMonth(month) {
  const last = addDays(addMonths(month, 1), -1);
  const count = weekOfMonth(last);
  return Array.from({ length: count }, (_, i) => i + 1);
}

function Goal({ plan, canManage, onSave, saving, month }) {
  const [editing, setEditing] = useState(false);
  const [objective, setObjective] = useState(plan.objective || "");
  const [goal, setGoal] = useState(plan.goal || "");
  useEffect(() => { setObjective(plan.objective || ""); setGoal(plan.goal || ""); }, [plan.objective, plan.goal]);

  if (editing) {
    return (
      <div style={{ background: c.folha, border: `1px solid ${c.lineStrong}`, borderRadius: 3, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
        <label style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.mist }}>Objetivo de {MONTHS[dateOf(month).getMonth()]}
          <input value={objective} onChange={(e) => setObjective(e.target.value)} placeholder="Ex.: Encher as manhãs de semana" style={{ ...inputStyle, marginTop: 4 }} />
        </label>
        <label style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.mist }}>Meta
          <input value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Ex.: 20 marcações de manhã" style={{ ...inputStyle, marginTop: 4 }} />
        </label>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" disabled={saving} onClick={async () => { await onSave({ objective: objective.trim(), goal: goal.trim() }); setEditing(false); }} style={btnPrimary}>Guardar</button>
          <button type="button" onClick={() => setEditing(false)} style={btnGhost}>Cancelar</button>
        </div>
      </div>
    );
  }
  return (
    <div style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 14, display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
      <div style={{ flex: "1 1 260px" }}>
        <div style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.mist }}>Objetivo de {MONTHS[dateOf(month).getMonth()]}</div>
        <div style={{ ...serif, fontSize: 19, color: plan.objective ? c.ink : c.mist }}>{plan.objective || "Ainda sem objetivo."}</div>
      </div>
      <div style={{ flex: "1 1 200px" }}>
        <div style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.mist }}>Meta</div>
        <div style={{ ...sans, fontSize: 15, color: plan.goal ? c.ink : c.mist }}>{plan.goal || "Sem meta."}</div>
      </div>
      {canManage && <button type="button" onClick={() => setEditing(true)} style={{ ...btnGhost, minHeight: 34, padding: "5px 12px" }}>Editar</button>}
    </div>
  );
}

function WeekTheme({ value, canManage, onSave }) {
  const [text, setText] = useState(value || "");
  useEffect(() => setText(value || ""), [value]);
  if (!canManage) return <div style={{ ...sans, fontSize: 14, color: value ? c.ink : c.mist }}>{value || "Sem tema."}</div>;
  return (
    <input
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text.trim() !== (value || "") && onSave(text.trim())}
      placeholder="Tema da semana"
      style={{ ...inputStyle, minHeight: 36, fontWeight: 600 }}
    />
  );
}

function StoriesWeek({ brand, month, canManage }) {
  const weeks = weeksOfMonth(month);
  const thisWeek = todayIso().slice(0, 7) === month.slice(0, 7) ? weekOfMonth(todayIso()) : 1;
  const [n, setN] = useState(thisWeek);
  useEffect(() => setN(thisWeek), [month]); // eslint-disable-line react-hooks/exhaustive-deps
  const weekStart = mondayOfWeek(month, Math.min(n, weeks.length));
  const q = useStoryWeeks(brand.id, weekStart, weekStart);
  const save = useSaveStoryWeek(brand.id);
  const row = q.data?.[weekStart];
  const days = row?.days || {};
  const [adding, setAdding] = useState(null);
  const [title, setTitle] = useState("");
  const [steps, setSteps] = useState("");
  const [open, setOpen] = useState(null);

  const write = (next) => save.mutate({ id: row?.id, weekStart, days: next });
  const add = (dayKey) => {
    if (!title.trim()) return;
    write({ ...days, [dayKey]: [...(days[dayKey] || []), { title: title.trim(), steps: steps.split("\n").map((s) => s.trim()).filter(Boolean) }] });
    setTitle(""); setSteps(""); setAdding(null);
  };
  const remove = (dayKey, i) => write({ ...days, [dayKey]: (days[dayKey] || []).filter((_, j) => j !== i) });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={{ ...serif, fontSize: 18, color: c.ink, marginRight: 6 }}>Stories da semana</div>
        {weeks.map((w) => (
          <button key={w} type="button" onClick={() => setN(w)} style={{ ...sans, fontSize: 13.5, fontWeight: 700, borderRadius: 999, padding: "5px 12px", cursor: "pointer", border: `1px solid ${n === w ? c.boss : c.line}`, background: n === w ? c.bossSoft : c.folha, color: n === w ? c.bossText : c.ink }}>Semana {w}</button>
        ))}
      </div>
      <div style={{ ...sans, fontSize: 13, color: c.mist }}>{shortDate(weekStart)} a {shortDate(addDays(weekStart, 6))}. Os stories aparecem no calendário, em cada dia.</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8 }}>
        {STORY_DAYS.map((d) => {
          const list = Array.isArray(days[d.key]) ? days[d.key] : [];
          return (
            <div key={d.key} style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 10, display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
              <div style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.bossText }}>{d.label}</div>
              {list.length === 0 && adding !== d.key && <div style={{ ...sans, fontSize: 13, color: c.mistLight }}>Folga</div>}
              {list.map((s, i) => (
                <div key={i} style={{ background: c.paper, borderRadius: 3, padding: "6px 8px" }}>
                  <div style={{ display: "flex", gap: 4, alignItems: "flex-start" }}>
                    <button type="button" onClick={() => setOpen(open === `${d.key}${i}` ? null : `${d.key}${i}`)} style={{ ...sans, flex: 1, textAlign: "left", fontSize: 13.5, fontWeight: 600, color: c.ink, background: "none", border: "none", padding: 0, cursor: "pointer" }}>{s.title}</button>
                    {canManage && <button type="button" aria-label="Tirar" onClick={() => remove(d.key, i)} style={{ background: "none", border: "none", color: c.mist, cursor: "pointer", padding: 0 }}><X size={13} /></button>}
                  </div>
                  {open === `${d.key}${i}` && (s.steps || []).length > 0 && (
                    <ol style={{ ...sans, fontSize: 13, color: c.ink, margin: "6px 0 0", paddingLeft: 18, lineHeight: 1.5 }}>
                      {s.steps.map((st, k) => <li key={k}>{st}</li>)}
                    </ol>
                  )}
                </div>
              ))}
              {canManage && (adding === d.key ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="O que vai ter" style={{ ...inputStyle, minHeight: 34, fontSize: 13.5, padding: "6px 8px" }} />
                  <textarea value={steps} onChange={(e) => setSteps(e.target.value)} rows={3} placeholder="Passos (um por linha)" style={{ ...inputStyle, fontSize: 13.5, padding: "6px 8px", resize: "vertical" }} />
                  <div style={{ display: "flex", gap: 6 }}>
                    <button type="button" onClick={() => add(d.key)} style={{ ...btnPrimary, minHeight: 32, padding: "4px 10px", fontSize: 13 }}>Guardar</button>
                    <button type="button" onClick={() => setAdding(null)} style={{ ...btnGhost, minHeight: 32, padding: "4px 10px", fontSize: 13 }}>Cancelar</button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => { setAdding(d.key); setTitle(""); setSteps(""); }} style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.bossText, background: "none", border: "none", padding: 0, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}><Plus size={13} /> Juntar</button>
              ))}
            </div>
          );
        })}
      </div>
      {save.error && <div style={{ ...sans, fontSize: 13.5, color: c.rose }}>{save.error.message}</div>}
    </div>
  );
}

export default function MonthPlanView({ brand, contents, canManage, onOpen, onNew, legacyPlanning }) {
  const [month, setMonth] = useState(() => monthStart(todayIso()));
  const planQ = useMonthPlan(brand.id, month);
  const savePlan = useSaveMonthPlan(brand.id, month);
  const oldCount = useOldSchedulesCount(brand.id);
  const [showOld, setShowOld] = useState(false);
  const plan = planQ.data || { weeks: [] };
  const weeks = weeksOfMonth(month);

  const ideas = useMemo(() => contents.filter((x) => x.planMonth === month || (!x.planMonth && x.date && monthStart(x.date) === month)), [contents, month]);
  const weekOf = (x) => x.planWeek || (x.date ? weekOfMonth(x.date) : 1);
  const themeOf = (n) => plan.weeks.find((w) => Number(w.n) === n)?.theme || "";
  const saveTheme = (n, theme) => {
    const next = weeks.map((w) => ({ n: w, theme: w === n ? theme : themeOf(w) }));
    savePlan.mutate({ objective: plan.objective || "", goal: plan.goal || "", weeks: next });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button type="button" aria-label="Mês anterior" onClick={() => setMonth(addMonths(month, -1))} style={{ ...btnGhost, width: 34, minHeight: 34, padding: 0, borderRadius: 999 }}><ChevronLeft size={16} /></button>
        <div style={{ ...serif, fontSize: 19, color: c.ink, minWidth: 150, textAlign: "center" }}>{cap(monthLabel(month))}</div>
        <button type="button" aria-label="Mês seguinte" onClick={() => setMonth(addMonths(month, 1))} style={{ ...btnGhost, width: 34, minHeight: 34, padding: 0, borderRadius: 999 }}><ChevronRight size={16} /></button>
        <div style={{ ...sans, fontSize: 13.5, color: c.mist, flex: "1 1 260px" }}>O objetivo do mês, o tema de cada semana e as ideias. Uma ideia com dia passa a estar no calendário.</div>
      </div>
      {plan.missing && <div style={{ ...sans, fontSize: 13.5, color: c.amber }}>Falta correr a migração 123 no Supabase para guardar o objetivo e os temas.</div>}

      <Goal plan={plan} canManage={canManage} saving={savePlan.isPending} month={month} onSave={(p) => savePlan.mutateAsync({ ...p, weeks: plan.weeks || [] })} />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
        {weeks.map((n) => {
          const list = ideas.filter((x) => weekOf(x) === n);
          const start = mondayOfWeek(month, n);
          return (
            <div key={n} style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 12, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
              <div style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.mist }}>Semana {n}, {shortDate(start < month ? month : start)}</div>
              <WeekTheme value={themeOf(n)} canManage={canManage} onSave={(t) => saveTheme(n, t)} />
              {list.length === 0 && <div style={{ ...sans, fontSize: 13, color: c.mistLight }}>Sem ideias.</div>}
              {list.map((x) => {
                const st = statusOf(x.status);
                return (
                  <button key={x.id} type="button" onClick={() => onOpen(x.id)} style={{ ...sans, textAlign: "left", background: c.paper, border: "none", borderLeft: `3px solid ${st.color()}`, borderRadius: 3, padding: "7px 9px", cursor: "pointer", color: c.ink }}>
                    <span style={{ display: "block", fontSize: 12.5, color: c.mist }}>{TYPE_LABEL[x.type]}{x.date ? `, ${shortDate(x.date)}` : ", sem dia"}</span>
                    <span style={{ display: "block", fontSize: 14, fontWeight: 600 }}>{x.title}</span>
                    <span style={{ display: "block", fontSize: 12.5, color: x.script ? c.sage : c.mist }}>
                      {x.script ? (x.scriptStatus === "approved" ? "Roteiro aprovado" : x.scriptStatus === "pending" ? "Roteiro à espera da cliente" : "Roteiro escrito") : x.type === "reel" ? "Roteiro por escrever" : st.label}
                    </span>
                  </button>
                );
              })}
              {canManage && (
                <button type="button" onClick={() => onNew({ planMonth: month, planWeek: n, status: "idea" })} style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.bossText, background: "none", border: "none", padding: 0, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}>
                  <Plus size={13} /> Nova ideia
                </button>
              )}
            </div>
          );
        })}
      </div>

      <StoriesWeek brand={brand} month={month} canManage={canManage} />

      {(oldCount.data || 0) > 0 && legacyPlanning && (
        <div>
          <button type="button" onClick={() => setShowOld(!showOld)} style={{ ...btnGhost, minHeight: 34, padding: "5px 12px" }}>
            {showOld ? "Esconder" : "Ver"} os planeamentos antigos ({oldCount.data})
          </button>
          {showOld && <div style={{ marginTop: 12 }}>{legacyPlanning}</div>}
        </div>
      )}
    </div>
  );
}
