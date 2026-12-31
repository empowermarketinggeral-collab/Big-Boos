import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { c, sans, serif, btnGhost } from "../../shared/theme.jsx";
import { useUrlState } from "../../shared/urlState.js";
import {
  STATUS, statusOf, TYPE_LABEL, MONTHS, WEEKDAYS_SHORT, dateOf, addDays, mondayOf, monthStart, addMonths, todayIso, weekOfMonth,
  useStoryWeeks, storiesByDate, useBirthdays, birthdaysOn, useSaveContent, useInvalidateContent, metricool, shortDate,
} from "./contentData.js";

/* ---------------------------------------------------------
   CALENDÁRIO — tudo o que sai: publicações, stories (do plano da
   semana) e aniversários (lembrete para publicar). Arrastar um
   conteúdo para outro dia muda a data (e no Metricool, se já lá
   estiver). No telemóvel: pontos por dia e a lista do dia tocado.
--------------------------------------------------------- */

function useNarrow() {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.innerWidth < 720);
  useEffect(() => {
    const on = () => setNarrow(window.innerWidth < 720);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return narrow;
}

function monthCells(month) {
  const first = mondayOf(month);
  const last = addDays(addMonths(month, 1), -1);
  const end = addDays(mondayOf(last), 6);
  const out = [];
  for (let d = first; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

function ItemChip({ item, draggable, onOpen, onDragStart, compact }) {
  const st = statusOf(item.status);
  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={(e) => { e.dataTransfer.setData("text/plain", item.id); e.dataTransfer.effectAllowed = "move"; onDragStart?.(item.id); }}
      onClick={(e) => { e.stopPropagation(); onOpen(item.id); }}
      title={`${item.title} (${st.label})`}
      style={{
        ...sans, display: "block", width: "100%", textAlign: "left", cursor: draggable ? "grab" : "pointer",
        border: `1px solid ${c.line}`, borderLeft: `3px solid ${st.color()}`, borderRadius: 3, background: c.folha,
        padding: compact ? "2px 6px" : "4px 7px", color: c.ink,
      }}
    >
      {!compact && <span style={{ display: "block", fontSize: 12.5, color: c.mist, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{TYPE_LABEL[item.type] || item.type}{item.time ? `, ${item.time}` : ""}</span>}
      <span style={{ display: "block", fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.title}</span>
    </button>
  );
}

function StoriesLine({ list, onOpenPlan }) {
  if (!list?.length) return null;
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onOpenPlan(); }} title={list.map((s) => s.title).join(", ")} style={{ ...sans, fontSize: 12.5, color: c.mist, background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
      Stories: {list.length === 1 ? list[0].title : `${list.length}`}
    </button>
  );
}

function BirthdayLine({ list, onCreate, canManage }) {
  if (!list?.length) return null;
  return (
    <button type="button" disabled={!canManage} onClick={(e) => { e.stopPropagation(); onCreate(list); }} title="Aniversário: lembrete para publicar" style={{ ...sans, display: "flex", alignItems: "center", gap: 5, fontSize: 12.5, color: c.ink, background: "none", border: "none", padding: 0, textAlign: "left", cursor: canManage ? "pointer" : "default", minWidth: 0 }}>
      <span style={{ width: 8, height: 8, background: c.gold, flexShrink: 0 }} />
      <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{list.map((b) => b.name.split(" ")[0]).join(", ")}</span>
    </button>
  );
}

export default function CalendarView({ brand, contents, canManage, onOpen, onNew, onOpenPlan }) {
  const narrow = useNarrow();
  const [mode, setMode] = useUrlState("vista", "mes");
  const [cursor, setCursor] = useState(() => todayIso());
  const [pickedDay, setPickedDay] = useState(() => todayIso());
  const [dragId, setDragId] = useState(null);
  const [overDay, setOverDay] = useState(null);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const save = useSaveContent(brand.id);
  const invalidate = useInvalidateContent(brand.id);
  const week = mode === "semana" && !narrow;

  const month = monthStart(cursor);
  const cells = week ? Array.from({ length: 7 }, (_, i) => addDays(mondayOf(cursor), i)) : monthCells(month);
  const from = cells[0];
  const to = cells[cells.length - 1];
  const storiesQ = useStoryWeeks(brand.id, mondayOf(from), to);
  const stories = useMemo(() => storiesByDate(storiesQ.data), [storiesQ.data]);
  const birthdaysQ = useBirthdays(brand.id);
  const today = todayIso();

  const byDay = useMemo(() => {
    const out = {};
    for (const it of contents) if (it.date && it.date >= from && it.date <= to) (out[it.date] = out[it.date] || []).push(it);
    for (const k of Object.keys(out)) out[k].sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
    return out;
  }, [contents, from, to]);
  const undated = contents.filter((it) => !it.date && it.status !== "idea");

  const showToast = (t) => {
    clearTimeout(toastTimer.current);
    setToast(t);
    toastTimer.current = setTimeout(() => setToast(null), 9000);
  };
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const move = async (id, day) => {
    const it = contents.find((x) => x.id === id);
    if (!it || it.date === day) return;
    const before = it.date;
    // Com a migração 123, a ideia muda também de mês/semana no plano.
    const planPatch = (d) => (it.planMonth && d ? { plan_month: monthStart(d), plan_week: weekOfMonth(d) } : {});
    try {
      await save.mutateAsync({ id, patch: { scheduled_date: day, ...planPatch(day) } });
      let extra = "";
      if (it.metricoolStatus === "scheduled") {
        try { await metricool("schedule", brand.id, { contentId: id }); invalidate(); extra = " O Metricool também mudou."; }
        catch (err) { extra = ` O Metricool não mudou: ${err.message}`; }
      }
      showToast({ text: `«${it.title}» passou para ${shortDate(day)}.${extra}`, undo: async () => {
        await save.mutateAsync({ id, patch: { scheduled_date: before, ...planPatch(before) } });
        if (it.metricoolStatus === "scheduled") metricool("schedule", brand.id, { contentId: id }).then(invalidate).catch(() => {});
        setToast(null);
      } });
    } catch (err) {
      showToast({ text: err.message || "Não foi possível mudar o dia." });
    }
  };

  const createFromBirthday = (day, list) => onNew({ date: day, title: `Aniversário de ${list.map((b) => b.name).join(" e ")}`, type: "post" });

  const nav = (dir) => setCursor(week ? addDays(cursor, dir * 7) : addMonths(month, dir));
  const title = week
    ? `${dateOf(from).getDate()} ${MONTHS[dateOf(from).getMonth()].slice(0, 3)} a ${dateOf(to).getDate()} ${MONTHS[dateOf(to).getMonth()].slice(0, 3)}`
    : `${MONTHS[dateOf(month).getMonth()][0].toUpperCase()}${MONTHS[dateOf(month).getMonth()].slice(1)} ${dateOf(month).getFullYear()}`;
  const navBtn = { width: 34, height: 34, borderRadius: 999, border: `1px solid ${c.line}`, background: c.folha, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: c.ink };

  const header = (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
      <button type="button" aria-label="Anterior" onClick={() => nav(-1)} style={navBtn}><ChevronLeft size={16} /></button>
      <div style={{ ...serif, fontSize: 18, color: c.ink, minWidth: 150, textAlign: "center" }}>{title}</div>
      <button type="button" aria-label="Seguinte" onClick={() => nav(1)} style={navBtn}><ChevronRight size={16} /></button>
      <button type="button" onClick={() => { setCursor(today); setPickedDay(today); }} style={{ ...btnGhost, minHeight: 34, padding: "5px 12px" }}>Hoje</button>
      {!narrow && (
        <div style={{ display: "flex", gap: 4, marginLeft: "auto" }}>
          {[["mes", "Mês"], ["semana", "Semana"]].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setMode(k)} style={{ ...sans, fontSize: 13.5, fontWeight: 700, borderRadius: 999, padding: "6px 14px", cursor: "pointer", border: `1px solid ${(mode === k) ? c.boss : c.line}`, background: mode === k ? c.bossSoft : c.folha, color: mode === k ? c.bossText : c.ink }}>{l}</button>
          ))}
        </div>
      )}
    </div>
  );

  const legend = (
    <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 10, ...sans, fontSize: 12.5, color: c.mist }}>
      {Object.entries(STATUS).map(([k, s]) => (
        <span key={k} style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 9, height: 9, borderRadius: 999, background: s.color() }} />{s.label}</span>
      ))}
      <span style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 9, height: 9, background: c.gold }} />Aniversário: lembrete para publicar</span>
    </div>
  );

  const toastEl = toast && (
    <div role="status" style={{ position: "fixed", left: "50%", bottom: 84, transform: "translateX(-50%)", zIndex: 70, background: c.ink, color: c.folha, borderRadius: 3, padding: "10px 14px", display: "flex", alignItems: "center", gap: 12, maxWidth: "calc(100vw - 32px)", ...sans, fontSize: 14 }}>
      <span>{toast.text}</span>
      {toast.undo && <button type="button" onClick={toast.undo} style={{ ...sans, fontSize: 14, fontWeight: 700, background: "none", border: "none", color: "inherit", textDecoration: "underline", cursor: "pointer" }}>Desfazer</button>}
      <button type="button" aria-label="Fechar" onClick={() => setToast(null)} style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: 2 }}><X size={15} /></button>
    </div>
  );

  /* ---------- telemóvel ---------- */
  if (narrow) {
    const dayItems = byDay[pickedDay] || [];
    const dayStories = stories[pickedDay] || [];
    const dayBirthdays = birthdaysOn(birthdaysQ.data, pickedDay);
    return (
      <div>
        {header}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 3 }}>
          {["S", "T", "Q", "Q", "S", "S", "D"].map((d, i) => <div key={i} style={{ ...sans, fontSize: 12.5, fontWeight: 700, color: c.mist, textAlign: "center" }}>{d}</div>)}
          {cells.map((day) => {
            const inMonth = day.slice(0, 7) === month.slice(0, 7);
            const items = byDay[day] || [];
            const bday = birthdaysOn(birthdaysQ.data, day).length > 0;
            const picked = day === pickedDay;
            return (
              <button key={day} type="button" onClick={() => setPickedDay(day)} style={{ ...sans, minHeight: 52, border: `1px solid ${picked ? c.boss : c.line}`, borderRadius: 3, background: picked ? c.bossSoft : c.folha, opacity: inMonth ? 1 : 0.45, padding: "4px 2px", display: "flex", flexDirection: "column", alignItems: "center", gap: 4, cursor: "pointer" }}>
                <span style={{ fontSize: 13, fontWeight: day === today ? 800 : 600, color: day === today ? c.bossText : c.ink }}>{dateOf(day).getDate()}</span>
                <span style={{ display: "flex", gap: 2, flexWrap: "wrap", justifyContent: "center" }}>
                  {items.slice(0, 4).map((it) => <span key={it.id} style={{ width: 6, height: 6, borderRadius: 999, background: statusOf(it.status).color() }} />)}
                  {bday && <span style={{ width: 6, height: 6, background: c.gold }} />}
                </span>
              </button>
            );
          })}
        </div>
        <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginTop: 8 }}>Cada ponto é um conteúdo, com a cor do estado. O quadrado é um aniversário. Toque num dia.</div>

        <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <div style={{ ...serif, fontSize: 17, color: c.ink }}>{shortDate(pickedDay)}</div>
            {canManage && <button type="button" onClick={() => onNew({ date: pickedDay })} style={{ ...btnGhost, minHeight: 34, padding: "5px 12px" }}>Novo neste dia</button>}
          </div>
          {dayBirthdays.length > 0 && (
            <div style={{ ...sans, fontSize: 14, color: c.ink, border: `1px solid ${c.gold}`, borderRadius: 3, padding: "8px 10px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span style={{ width: 9, height: 9, background: c.gold }} />
              <span style={{ flex: 1 }}>Aniversário: {dayBirthdays.map((b) => b.name).join(", ")}</span>
              {canManage && <button type="button" onClick={() => createFromBirthday(pickedDay, dayBirthdays)} style={{ ...btnGhost, minHeight: 32, padding: "4px 10px" }}>Criar publicação</button>}
            </div>
          )}
          {dayItems.map((it) => <ItemChip key={it.id} item={it} onOpen={onOpen} />)}
          {dayStories.length > 0 && (
            <button type="button" onClick={onOpenPlan} style={{ ...sans, textAlign: "left", fontSize: 14, color: c.ink, background: c.paper, border: `1px solid ${c.line}`, borderRadius: 3, padding: "8px 10px", cursor: "pointer" }}>
              Stories: {dayStories.map((s) => s.title).join(", ")}
            </button>
          )}
          {!dayItems.length && !dayStories.length && !dayBirthdays.length && <div style={{ ...sans, fontSize: 14, color: c.mist }}>Nada marcado neste dia.</div>}
        </div>
        {legend}
        {toastEl}
      </div>
    );
  }

  /* ---------- computador ---------- */
  return (
    <div>
      {header}
      <div style={{ ...sans, fontSize: 13, color: c.mist, marginBottom: 8 }}>
        {canManage ? "Arraste um conteúdo para outro dia. Clique para abrir. Clique num dia vazio para criar." : "Clique num conteúdo para o ver."}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 4 }}>
        {WEEKDAYS_SHORT.map((d) => <div key={d} style={{ ...sans, fontSize: 12.5, fontWeight: 700, color: c.mist, textAlign: "center", padding: "2px 0" }}>{d}</div>)}
        {cells.map((day) => {
          const inMonth = week || day.slice(0, 7) === month.slice(0, 7);
          const items = byDay[day] || [];
          const isOver = overDay === day && dragId;
          const max = week ? 12 : 3;
          return (
            <div
              key={day}
              data-day={day}
              onClick={() => canManage && onNew({ date: day })}
              onDragOver={canManage ? (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (overDay !== day) setOverDay(day); } : undefined}
              onDragLeave={canManage ? () => setOverDay((d) => (d === day ? null : d)) : undefined}
              onDrop={canManage ? (e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain") || dragId; setOverDay(null); setDragId(null); if (id) move(id, day); } : undefined}
              style={{
                minHeight: week ? 320 : 108, border: `1px solid ${isOver ? c.boss : day === today ? c.lineStrong : c.line}`, borderRadius: 3,
                background: isOver ? c.bossSoft : c.folha, opacity: inMonth ? 1 : 0.5, padding: 5, display: "flex", flexDirection: "column", gap: 4,
                cursor: canManage ? "pointer" : "default", minWidth: 0,
              }}
            >
              <span style={{ ...sans, fontSize: 13, fontWeight: day === today ? 800 : 600, color: day === today ? c.bossText : c.ink }}>
                {week ? shortDate(day) : dateOf(day).getDate()}
              </span>
              <BirthdayLine list={birthdaysOn(birthdaysQ.data, day)} canManage={canManage} onCreate={(list) => createFromBirthday(day, list)} />
              {items.slice(0, max).map((it) => (
                <ItemChip key={it.id} item={it} draggable={canManage} onOpen={onOpen} onDragStart={setDragId} compact={!week && items.length > 2} />
              ))}
              {items.length > max && <span style={{ ...sans, fontSize: 12.5, color: c.mist }}>+{items.length - max}</span>}
              <StoriesLine list={stories[day]} onOpenPlan={onOpenPlan} />
            </div>
          );
        })}
      </div>
      {legend}
      {undated.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <div style={{ ...serif, fontSize: 16, color: c.ink, marginBottom: 8 }}>Sem dia marcado ({undated.length})</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 6 }}>
            {undated.slice(0, 24).map((it) => <ItemChip key={it.id} item={it} draggable={canManage} onOpen={onOpen} onDragStart={setDragId} />)}
          </div>
          {canManage && <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginTop: 6 }}>Arraste para um dia do calendário para o marcar.</div>}
        </div>
      )}
      {toastEl}
    </div>
  );
}

