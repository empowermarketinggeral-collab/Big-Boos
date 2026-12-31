import { useState, useMemo, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, serif, Modal, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import { ChevronLeft, ChevronRight, Plus, Phone, X } from "lucide-react";
import { money, apptServicesLabel } from "./publicBooking.js";
import { useUrlState, getParam, setParams } from "../../shared/urlState.js";
import AppointmentEditor from "./AppointmentEditor.jsx";

/* ---------------------------------------------------------
   AGENDA — calendário das marcações da marca.
   Vistas dia / semana / mês, para todas as profissionais ou uma só.
   No dia com "Todas", cada profissional tem a sua coluna. As horas fora
   do horário semanal (e as férias/folgas) aparecem a cinzento.
   Clicar num espaço vazio cria uma marcação à mão (telefone, balcão);
   clicar numa marcação abre-a (concluída, faltou, editar, ficha).
   Arrastar uma marcação muda a hora e, no dia com "Todas", a
   profissional; no telemóvel mantém-se o dedo em cima antes de
   arrastar. Depois aparece "Avisar a cliente" e "Desfazer".
   Uma visita com vários serviços (visit_id) mostra "1 de 3" em cada
   parte. As marcações feitas aqui não pedem sinal e podem ficar fora
   de horas (com aviso). Quem tem o mesmo email que uma profissional
   abre a agenda só dela.
--------------------------------------------------------- */

const HOUR_PX = 56;
const STAFF_COLORS = [c.boss, c.sageSolid, c.amberSolid, c.info, c.roseSolid, c.gold, c.bossDeep];
const VIEWS = [["day", "Dia"], ["week", "Semana"], ["month", "Mês"]];
const DAY_NAMES = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const STATUS_LABEL = { confirmed: "Confirmada", completed: "Concluída", cancelled: "Cancelada", no_show: "Faltou", pending_payment: "Sinal por pagar" };

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const startOfWeek = (d) => addDays(startOfDay(d), -((d.getDay() + 6) % 7)); // segunda
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const minutesOf = (d) => d.getHours() * 60 + d.getMinutes();
const hhmm = (d) => d.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
// O calendário usa o fuso do computador. Se não for o de Portugal, as horas
// aparecem mudadas: avisa (compara a diferença para UTC, não o nome do fuso).
function offsetOf(tz, at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(at).map((x) => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - at.getTime()) / 60000);
}
function deviceOutsidePortugal() {
  try {
    const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return offsetOf(deviceTz) !== offsetOf("Europe/Lisbon") ? deviceTz : null;
  } catch {
    return null;
  }
}
const toDateInput = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const timeToMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

function visibleRange(view, cursor) {
  if (view === "day") return [startOfDay(cursor), addDays(startOfDay(cursor), 1)];
  if (view === "week") { const s = startOfWeek(cursor); return [s, addDays(s, 7)]; }
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const s = startOfWeek(first);
  return [s, addDays(s, 42)];
}

/* ---------------------------------------------------------
   DADOS
--------------------------------------------------------- */
function useAgendaAppointments(brandId, from, to) {
  return useQuery({
    queryKey: ["agenda", brandId, from.toISOString(), to.toISOString()],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("booking_appointments")
        .select("*, booking_services(name, category), booking_staff(name)")
        .eq("brand_id", brandId)
        .gte("starts_at", from.toISOString())
        .lt("starts_at", to.toISOString())
        .neq("status", "cancelled")
        .order("starts_at");
      if (error) throw error;
      return data;
    },
  });
}

function useAgendaSchedule(brandId, from, to) {
  return useQuery({
    queryKey: ["agenda_schedule", brandId, from.toISOString(), to.toISOString()],
    queryFn: async () => {
      const [{ data: rules, error: e1 }, { data: timeOff, error: e2 }] = await Promise.all([
        supabase.from("booking_availability").select("staff_id, weekday, start_time, end_time").eq("brand_id", brandId),
        supabase.from("booking_time_off").select("staff_id, starts_at, ends_at, reason").eq("brand_id", brandId).lt("starts_at", to.toISOString()).gt("ends_at", from.toISOString()),
      ]);
      if (e1) throw e1;
      if (e2) throw e2;
      return { rules: rules || [], timeOff: timeOff || [] };
    },
  });
}

// Ocupado no Google Agenda de cada profissional (sincronizado de 5 em 5 min).
function useAgendaExternalBusy(brandId, from, to) {
  return useQuery({
    queryKey: ["agenda_busy", brandId, from.toISOString(), to.toISOString()],
    queryFn: async () => {
      const { data, error } = await supabase.from("booking_external_busy").select("staff_id, starts_at, ends_at")
        .eq("brand_id", brandId).lt("starts_at", to.toISOString()).gt("ends_at", from.toISOString());
      if (error) throw error;
      return data || [];
    },
  });
}

// Números do topo: hoje, sinais por pagar, faltas do mês e a próxima.
function useAgendaStats(brandId) {
  return useQuery({
    queryKey: ["agenda_stats", brandId],
    queryFn: async () => {
      const now = new Date();
      const dayStart = startOfDay(now);
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const [today, pending, noShow, next] = await Promise.all([
        supabase.from("booking_appointments").select("*").eq("brand_id", brandId).gte("starts_at", dayStart.toISOString()).lt("starts_at", addDays(dayStart, 1).toISOString()).neq("status", "cancelled"),
        supabase.from("booking_appointments").select("id", { count: "exact", head: true }).eq("brand_id", brandId).eq("status", "pending_payment").gte("starts_at", now.toISOString()),
        supabase.from("booking_appointments").select("id", { count: "exact", head: true }).eq("brand_id", brandId).eq("status", "no_show").gte("starts_at", monthStart.toISOString()),
        supabase.from("booking_appointments").select("id, customer_name, starts_at").eq("brand_id", brandId).in("status", ["confirmed", "pending_payment"]).gte("starts_at", now.toISOString()).order("starts_at").limit(1),
      ]);
      return {
        today: (today.data || []).filter((a) => a.visit_lead !== false).length,
        pending: pending.count || 0,
        noShow: noShow.count || 0,
        next: (next.data || [])[0] || null,
      };
    },
  });
}

// Todas as partes da visita de uma marcação (ou só ela).
function useVisitRows(brandId, appt) {
  return useQuery({
    queryKey: ["agenda_visit", appt?.id, appt?.visit_id],
    enabled: !!appt,
    queryFn: async () => {
      if (!appt.visit_id) return [appt];
      const { data, error } = await supabase.from("booking_appointments").select("*, booking_services(name, category), booking_staff(name)")
        .eq("brand_id", brandId).eq("visit_id", appt.visit_id).neq("status", "cancelled").order("starts_at");
      if (error) throw error;
      const rows = (data || []).filter((r) => r.visit_id === appt.visit_id);
      return rows.length ? rows : [appt];
    },
  });
}

function useAgendaStatics(brandId) {
  return useQuery({
    queryKey: ["agenda_statics", brandId],
    queryFn: async () => {
      const [{ data: staff }, { data: services }, { data: links }] = await Promise.all([
        supabase.from("booking_staff").select("id, name, email, status").eq("brand_id", brandId).order("created_at"),
        supabase.from("booking_services").select("id, name, category, duration_minutes, price, status").eq("brand_id", brandId).order("sort_order").order("created_at"),
        supabase.from("booking_service_staff").select("service_id, staff_id").eq("brand_id", brandId),
      ]);
      return {
        staff: (staff || []).filter((s) => s.status !== "archived"),
        services: (services || []).filter((s) => s.status === "active"),
        links: links || [],
      };
    },
  });
}

function useInvalidateAgenda(brandId) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["agenda", brandId] });
    qc.invalidateQueries({ queryKey: ["agenda_stats", brandId] });
    qc.invalidateQueries({ queryKey: ["agenda_visit"] });
    qc.invalidateQueries({ queryKey: ["booking_list", brandId] });
    qc.invalidateQueries({ queryKey: ["booking_appointments", brandId] });
    qc.invalidateQueries({ queryKey: ["client_packs", brandId] });
  };
}

/* ---------------------------------------------------------
   PEÇAS DO CALENDÁRIO
--------------------------------------------------------- */
// Marcações que se sobrepõem ficam lado a lado.
function layoutLanes(items) {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out = [];
  let cluster = [];
  let clusterEnd = -1;
  const flush = () => {
    const lanes = [];
    for (const it of cluster) {
      let lane = lanes.findIndex((end) => end <= it.start);
      if (lane === -1) { lane = lanes.length; lanes.push(it.end); } else lanes[lane] = it.end;
      it.lane = lane;
    }
    for (const it of cluster) out.push({ ...it, lanes: lanes.length });
    cluster = [];
  };
  for (const it of sorted) {
    if (cluster.length && it.start >= clusterEnd) flush();
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.end);
  }
  if (cluster.length) flush();
  return out;
}

function EventBlock({ appt, color, top, height, left, width, onClick, onPress, compact, partLabel, dragging }) {
  const muted = appt.status === "no_show" || appt.status === "completed";
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick(appt); }}
      onPointerDown={(e) => { if (e.button === 0 || e.pointerType !== "mouse") onPress?.(appt, e); }}
      onContextMenu={(e) => e.preventDefault()}
      title={`${hhmm(new Date(appt.starts_at))} ${appt.customer_name}, ${apptServicesLabel(appt)}${partLabel ? ` (${partLabel})` : ""}`}
      style={{
        ...sans, position: "absolute", top, height: Math.max(height, 20), left: `calc(${left}% + 2px)`, width: `calc(${width}% - 4px)`,
        background: `color-mix(in srgb, ${color} ${muted ? 10 : 18}%, ${c.folha})`,
        borderStyle: appt.status === "pending_payment" ? "dashed" : "solid", borderWidth: appt.status === "pending_payment" ? "1px 1px 1px 3px" : "0 0 0 3px", borderColor: color,
        borderRadius: 3, padding: "2px 6px", textAlign: "left", cursor: onPress ? "grab" : "pointer", overflow: "hidden", color: c.ink, zIndex: 2,
        textDecoration: appt.status === "no_show" ? "line-through" : "none", opacity: dragging ? 0.35 : muted ? 0.75 : 1,
        userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none",
      }}
    >
      <div style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        {compact ? appt.customer_name : `${hhmm(new Date(appt.starts_at))} ${appt.customer_name}`}
      </div>
      {!compact && height > 34 && (
        <div style={{ fontSize: 12.5, color: c.mist, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{apptServicesLabel(appt)}{partLabel ? `, ${partLabel}` : ""}</div>
      )}
    </button>
  );
}

// Uma coluna da grelha horária (um dia, ou um dia de uma profissional).
function DayColumn({ colKey, date, appts, gridStart, gridEnd, colorFor, blocked, busy = [], onSlot, onOpen, onPress, compact, partOf, drag }) {
  const height = ((gridEnd - gridStart) / 60) * HOUR_PX;
  const items = layoutLanes(
    appts.map((a) => {
      const s = new Date(a.starts_at);
      const e = new Date(a.ends_at);
      return { appt: a, start: sameDay(s, date) ? minutesOf(s) : gridStart, end: sameDay(e, date) ? minutesOf(e) : gridEnd };
    })
  );
  const now = new Date();
  const nowMin = minutesOf(now);

  const click = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const minutes = gridStart + Math.floor(((e.clientY - rect.top) / HOUR_PX) * 60 / 15) * 15;
    onSlot(date, Math.min(Math.max(minutes, gridStart), gridEnd - 15));
  };
  const ghost = drag && drag.colKey === colKey && drag.minutes != null ? drag : null;

  return (
    <div data-agenda-col={colKey} onClick={click} style={{ position: "relative", height, borderLeft: `1px solid ${c.line}`, cursor: "copy" }}>
      {blocked.map((b, i) => (
        <div key={i} style={{ position: "absolute", left: 0, right: 0, top: ((b.from - gridStart) / 60) * HOUR_PX, height: ((b.to - b.from) / 60) * HOUR_PX, background: `color-mix(in srgb, ${c.ink} 6%, transparent)`, pointerEvents: "none" }} />
      ))}
      {busy.map((b, i) => (
        <div key={`g${i}`} title={b.kind === "timeoff" ? `${b.label}: bloqueado` : b.label ? `${b.label}: ocupado no Google Agenda` : "Ocupado no Google Agenda"} style={{ ...sans, position: "absolute", left: 0, right: 0, top: ((b.from - gridStart) / 60) * HOUR_PX, height: ((b.to - b.from) / 60) * HOUR_PX, background: `color-mix(in srgb, ${b.kind === "timeoff" ? c.ink : c.amber} ${b.kind === "timeoff" ? 8 : 12}%, transparent)`, borderLeft: `3px dashed ${b.kind === "timeoff" ? c.mist : c.amber}`, fontSize: 12.5, color: c.mist, padding: "2px 6px", overflow: "hidden", pointerEvents: "none" }}>
          {b.kind === "timeoff" ? `Bloqueado: ${b.label}` : b.label ? (compact ? b.label : `Google: ${b.label}`) : !compact && "Google"}
        </div>
      ))}
      {Array.from({ length: (gridEnd - gridStart) / 60 }).map((_, i) => (
        <div key={i} style={{ position: "absolute", left: 0, right: 0, top: i * HOUR_PX, borderTop: `1px solid ${c.line}`, pointerEvents: "none" }} />
      ))}
      {sameDay(date, now) && nowMin >= gridStart && nowMin <= gridEnd && (
        <div style={{ position: "absolute", left: 0, right: 0, top: ((nowMin - gridStart) / 60) * HOUR_PX, borderTop: `2px solid ${c.rose}`, zIndex: 3, pointerEvents: "none" }} />
      )}
      {items.map((it) => (
        <EventBlock
          key={it.appt.id}
          appt={it.appt}
          color={colorFor(it.appt.staff_id)}
          top={((Math.max(it.start, gridStart) - gridStart) / 60) * HOUR_PX}
          height={((Math.min(it.end, gridEnd) - Math.max(it.start, gridStart)) / 60) * HOUR_PX - 2}
          left={(it.lane / it.lanes) * 100}
          width={100 / it.lanes}
          onClick={onOpen}
          onPress={onPress}
          compact={compact}
          partLabel={partOf(it.appt)}
          dragging={drag?.appt.id === it.appt.id}
        />
      ))}
      {ghost && (
        <div style={{ ...sans, position: "absolute", left: 2, right: 2, top: ((ghost.minutes - gridStart) / 60) * HOUR_PX, height: (ghost.duration / 60) * HOUR_PX - 2, border: `2px dashed ${c.bossText}`, background: `color-mix(in srgb, ${c.boss} 12%, ${c.folha})`, borderRadius: 3, zIndex: 5, pointerEvents: "none", fontSize: 12.5, fontWeight: 700, color: c.bossText, padding: "2px 6px", overflow: "hidden", whiteSpace: "nowrap" }}>
          {String(Math.floor(ghost.minutes / 60)).padStart(2, "0")}:{String(ghost.minutes % 60).padStart(2, "0")} {ghost.appt.customer_name}
        </div>
      )}
    </div>
  );
}

function TimeGrid({ columns, gridStart, gridEnd, colorFor, onSlot, onOpen, onPress, minColWidth, gutter = 48, partOf, drag }) {
  const hours = Array.from({ length: (gridEnd - gridStart) / 60 }, (_, i) => gridStart / 60 + i);
  return (
    <div style={{ overflowX: "auto", border: `1px solid ${c.line}`, borderRadius: 3, background: c.folha }}>
      <div style={{ display: "grid", gridTemplateColumns: `${gutter}px repeat(${columns.length}, minmax(${minColWidth}px, 1fr))`, minWidth: gutter + columns.length * minColWidth }}>
        <div style={{ position: "sticky", top: 0, background: c.folha, zIndex: 4, borderBottom: `1px solid ${c.line}` }} />
        {columns.map((col) => (
          <div key={col.key} style={{ ...sans, fontSize: 13, fontWeight: 700, color: col.highlight ? c.bossText : c.ink, padding: "8px 4px", textAlign: "center", borderBottom: `1px solid ${c.line}`, borderLeft: `1px solid ${c.line}`, background: c.folha, position: "sticky", top: 0, zIndex: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {col.color && <span style={{ display: "inline-block", width: 9, height: 9, borderRadius: 999, background: col.color, marginRight: 6 }} />}
            {col.title}
            {col.subtitle && <div style={{ fontSize: 12.5, fontWeight: 400, color: c.mist, overflow: "hidden", textOverflow: "ellipsis" }}>{col.subtitle}</div>}
          </div>
        ))}
        <div style={{ position: "relative" }}>
          {hours.map((h, i) => (
            <div key={h} style={{ ...sans, position: "absolute", top: i * HOUR_PX - 7, right: 6, fontSize: 12.5, color: c.mist }}>{i === 0 ? "" : `${String(h).padStart(2, "0")}:00`}</div>
          ))}
        </div>
        {columns.map((col) => (
          <DayColumn key={col.key} colKey={col.key} date={col.date} appts={col.appts} gridStart={gridStart} gridEnd={gridEnd} colorFor={colorFor} blocked={col.blocked} busy={col.busy} onSlot={(d, m) => onSlot(d, m, col.staffId)} onOpen={onOpen} onPress={onPress} compact={col.compact} partOf={partOf} drag={drag} />
        ))}
      </div>
    </div>
  );
}

function MonthGrid({ cursor, appts, colorFor, onDay, onOpen }) {
  const [from] = visibleRange("month", cursor);
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i));
  const today = new Date();
  return (
    <div style={{ border: `1px solid ${c.line}`, borderRadius: 3, background: c.folha, overflowX: "auto" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(92px, 1fr))", minWidth: 644 }}>
        {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
          <div key={wd} style={{ ...sans, fontSize: 12.5, fontWeight: 700, color: c.mist, padding: "8px 8px", borderBottom: `1px solid ${c.line}` }}>{DAY_NAMES[wd]}</div>
        ))}
        {days.map((d) => {
          const list = appts.filter((a) => sameDay(new Date(a.starts_at), d));
          const inMonth = d.getMonth() === cursor.getMonth();
          return (
            <div key={d.toISOString()} onClick={() => onDay(d)} style={{ minHeight: 96, padding: 6, borderTop: `1px solid ${c.line}`, borderLeft: `1px solid ${c.line}`, cursor: "pointer", background: inMonth ? c.folha : c.paper }}>
              <div style={{ ...sans, fontSize: 13, fontWeight: 700, color: sameDay(d, today) ? c.bossText : inMonth ? c.ink : c.mistLight, marginBottom: 4 }}>{d.getDate()}</div>
              {list.slice(0, 3).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onOpen(a); }}
                  style={{ ...sans, display: "block", width: "100%", textAlign: "left", fontSize: 12.5, color: c.ink, background: `color-mix(in srgb, ${colorFor(a.staff_id)} 16%, ${c.folha})`, borderStyle: "solid", borderWidth: "0 0 0 3px", borderColor: colorFor(a.staff_id), borderRadius: 3, padding: "2px 5px", marginBottom: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", cursor: "pointer" }}
                >
                  {hhmm(new Date(a.starts_at))} {a.customer_name}
                </button>
              ))}
              {list.length > 3 && <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>+{list.length - 3} mais</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   MARCAÇÃO — ver a visita, concluída, faltou, editar, ficha
--------------------------------------------------------- */
function VisitPanel({ brandId, appt, onClose, onEdit, onOpenContact }) {
  const invalidate = useInvalidateAgenda(brandId);
  const visitQuery = useVisitRows(brandId, appt);
  const rows = visitQuery.data || [appt];
  const lead = rows.find((r) => r.visit_lead !== false) || rows[0];
  const start = new Date(rows[0].starts_at);
  const end = new Date(Math.max(...rows.map((r) => new Date(r.ends_at).getTime())));
  const past = end < new Date();
  const total = rows.reduce((sum, r) => sum + (Number(r.total_price) || 0), 0);
  const [error, setError] = useState("");

  const setStatus = useMutation({
    mutationFn: async (status) => {
      for (const r of rows) {
        const { error: err } = await supabase.from("booking_appointments").update({ status }).eq("id", r.id).eq("brand_id", brandId);
        if (err) throw err;
      }
    },
    onSuccess: () => { invalidate(); onClose(); },
    onError: (err) => setError(err.message),
  });

  const row = { ...sans, fontSize: 14, color: c.ink, display: "flex", gap: 8, padding: "7px 0", borderTop: `1px solid ${c.line}` };
  const lbl = { color: c.mist, width: 104, flexShrink: 0 };

  return (
    <Modal title={lead.customer_name} onClose={onClose} width={480}>
      <div style={{ ...sans, fontSize: 14, color: c.mist, marginBottom: 10 }}>
        {cap(start.toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long" }))}, {hhmm(start)} às {hhmm(end)}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
        {rows.map((r) => (
          <div key={r.id} style={{ ...sans, fontSize: 14, color: c.ink, display: "flex", gap: 10, alignItems: "baseline", background: c.paper, borderRadius: 3, padding: "8px 10px" }}>
            <span style={{ color: c.mist, flexShrink: 0 }}>{hhmm(new Date(r.starts_at))}</span>
            <span style={{ flex: 1 }}>{apptServicesLabel(r) || "Serviço"}{r.selected_options?.length ? ` (${r.selected_options.map((o) => o.name).join(", ")})` : ""}{r.selected_upsells?.length ? ` e ${r.selected_upsells.map((u) => u.name).join(", ")}` : ""}</span>
            <span style={{ color: c.mist }}>{r.booking_staff?.name || "Sem profissional"}</span>
          </div>
        ))}
      </div>
      <div style={{ marginBottom: 14 }}>
        <div style={row}><span style={lbl}>Estado</span><span>{STATUS_LABEL[lead.status] || lead.status}</span></div>
        <div style={row}>
          <span style={lbl}>Pagamento</span>
          <span>
            {lead.client_pack_id ? "Pack" : money(total)}
            {lead.deposit_status === "paid" ? `, sinal pago ${money(lead.deposit_amount)}` : lead.deposit_status === "pending" ? ", sinal por pagar" : ""}
          </span>
        </div>
        {lead.customer_phone && <div style={row}><span style={lbl}>Telemóvel</span><a href={`tel:${lead.customer_phone}`} style={{ color: c.bossText, display: "flex", alignItems: "center", gap: 5 }}><Phone size={13} /> {lead.customer_phone}</a></div>}
        {lead.customer_email && <div style={row}><span style={lbl}>Email</span><span style={{ overflowWrap: "anywhere" }}>{lead.customer_email}</span></div>}
        <div style={row}><span style={lbl}>Origem</span><span>{{ app: "App das clientes", online: "Página de marcação", manual: "Equipa", import: "Importada" }[lead.source] || lead.source || "?"}</span></div>
        {lead.team_notes && <div style={row}><span style={lbl}>Notas</span><span style={{ whiteSpace: "pre-wrap" }}>{lead.team_notes}</span></div>}
      </div>
      {error && <div style={{ ...sans, fontSize: 14, color: c.rose, marginBottom: 10 }}>{error}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {past && lead.status !== "completed" && <button type="button" onClick={() => setStatus.mutate("completed")} style={{ ...btnGhost, color: c.sage }}>Concluída</button>}
        {past && lead.status !== "no_show" && <button type="button" onClick={() => setStatus.mutate("no_show")} style={{ ...btnGhost, color: c.amber }}>Faltou</button>}
        <button type="button" onClick={() => onEdit(rows)} disabled={visitQuery.isLoading} style={btnPrimary}>Editar marcação</button>
        {lead.contact_id && <button type="button" onClick={() => onOpenContact({ id: lead.contact_id, name: lead.customer_name })} style={btnGhost}>Abrir a ficha</button>}
      </div>
    </Modal>
  );
}

// Aviso depois de arrastar: avisar a cliente ou desfazer.
function MoveToast({ toast, onUndo, onNotify, onClose }) {
  useEffect(() => {
    if (toast.busy) return undefined;
    const t = setTimeout(onClose, toast.done ? 4000 : 12000);
    return () => clearTimeout(t);
  }, [toast, onClose]);
  return (
    <div role="status" style={{ ...sans, position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: "calc(env(safe-area-inset-bottom, 0px) + 84px)", zIndex: 60, width: "min(560px, calc(100vw - 24px))", background: c.ink, color: c.folha, borderRadius: 3, padding: "10px 12px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 14 }}>
      <span style={{ flex: "1 1 220px" }}>{toast.text}</span>
      {!toast.done && (
        <>
          {toast.canNotify && <button type="button" disabled={toast.busy} onClick={onNotify} style={{ ...sans, fontSize: 14, fontWeight: 700, background: c.folha, color: c.ink, border: "none", borderRadius: 3, padding: "6px 12px", cursor: "pointer" }}>Avisar a cliente</button>}
          <button type="button" disabled={toast.busy} onClick={onUndo} style={{ ...sans, fontSize: 14, fontWeight: 700, background: "none", color: c.folha, border: `1px solid ${c.folha}`, borderRadius: 3, padding: "6px 12px", cursor: "pointer" }}>Desfazer</button>
        </>
      )}
      <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: "none", border: "none", color: c.folha, cursor: "pointer", padding: 4 }}><X size={15} /></button>
    </div>
  );
}

function StatTile({ label, value, tone }) {
  return (
    <div style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "10px 14px", minWidth: 0 }}>
      <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>{label}</div>
      <div style={{ ...serif, fontSize: 20, color: tone || c.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{value}</div>
    </div>
  );
}

/* ---------------------------------------------------------
   AGENDA
--------------------------------------------------------- */
export default function AgendaCalendar({ brand, session, onOpenContact }) {
  const qc = useQueryClient();
  const staticsQuery = useAgendaStatics(brand.id);
  const statics = staticsQuery.data || { staff: [], services: [], links: [] };
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.innerWidth < 720);
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 720);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const [view, setView] = useUrlState("vista", narrow ? "day" : "week");
  const [cursor, setCursor] = useState(() => startOfDay(new Date()));
  const [staffFilter, setStaffFilter] = useState(null); // null = ainda não escolhido
  const [openAppt, setOpenAppt] = useState(null);
  const [editRows, setEditRows] = useState(null);
  const [newAt, setNewAt] = useState(null);
  const [drag, setDrag] = useState(null);
  const [toast, setToast] = useState(null);
  const suppressRef = useRef(false);
  const columnsRef = useRef([]);
  const statsQuery = useAgendaStats(brand.id);

  // A profissional com o email da sessão vê só a agenda dela por omissão.
  useEffect(() => {
    if (staffFilter !== null || !staticsQuery.isSuccess) return;
    const me = statics.staff.find((s) => s.email && session?.email && s.email.toLowerCase() === session.email.toLowerCase());
    setStaffFilter(me ? me.id : "all");
  }, [staticsQuery.isSuccess, statics.staff, session, staffFilter]);

  // Abrir pela lista de Marcações (?marcacao=<id>) ou "Nova marcação" (?marcacao=nova).
  useEffect(() => {
    const target = getParam("marcacao");
    if (!target) return;
    setParams({ marcacao: null });
    if (target === "nova") { setNewAt({ date: startOfDay(new Date()), minutes: 10 * 60, staffId: null }); return; }
    supabase.from("booking_appointments").select("*, booking_services(name, category), booking_staff(name)").eq("brand_id", brand.id).eq("id", target).maybeSingle()
      .then(({ data }) => { if (data) { setCursor(startOfDay(new Date(data.starts_at))); setOpenAppt(data); } });
  }, [brand.id]);

  const [from, to] = visibleRange(view, cursor);
  const apptsQuery = useAgendaAppointments(brand.id, from, to);
  const scheduleQuery = useAgendaSchedule(brand.id, from, to);
  const busyQuery = useAgendaExternalBusy(brand.id, from, to);
  const filter = staffFilter || "all";
  const allAppts = apptsQuery.data || [];
  const appts = allAppts.filter((a) => filter === "all" || a.staff_id === filter);
  const colorFor = useMemo(() => {
    const map = Object.fromEntries(statics.staff.map((s, i) => [s.id, STAFF_COLORS[i % STAFF_COLORS.length]]));
    return (id) => map[id] || c.mist;
  }, [statics.staff]);

  // "1 de 3": posição da parte dentro da visita.
  const partOf = useMemo(() => {
    const groups = {};
    for (const a of allAppts) if (a.visit_id) (groups[a.visit_id] ||= []).push(a);
    for (const list of Object.values(groups)) list.sort((x, y) => new Date(x.starts_at) - new Date(y.starts_at));
    return (a) => {
      const list = a.visit_id && groups[a.visit_id];
      return list && list.length > 1 ? `${list.findIndex((x) => x.id === a.id) + 1} de ${list.length}` : "";
    };
  }, [allAppts]);

  // Horas mostradas: do início ao fim do horário mais largo (com margem).
  const rules = scheduleQuery.data?.rules || [];
  const gridStart = Math.min(8 * 60, ...rules.map((r) => Math.floor(timeToMin(r.start_time) / 60) * 60));
  const gridEnd = Math.max(20 * 60, ...rules.map((r) => Math.ceil(timeToMin(r.end_time) / 60) * 60));

  // Zonas sem atendimento de uma profissional num dia (fora do horário ou de folga).
  const blockedFor = (staffId, date) => {
    const dayRules = rules.filter((r) => r.staff_id === staffId && r.weekday === date.getDay()).map((r) => [timeToMin(r.start_time), timeToMin(r.end_time)]).sort((a, b) => a[0] - b[0]);
    const blocks = [];
    let cursorMin = gridStart;
    for (const [s, e] of dayRules) { if (s > cursorMin) blocks.push({ from: cursorMin, to: s }); cursorMin = Math.max(cursorMin, e); }
    if (cursorMin < gridEnd) blocks.push({ from: cursorMin, to: gridEnd });
    const dayStart = startOfDay(date).getTime();
    for (const t of scheduleQuery.data?.timeOff || []) {
      if (t.staff_id !== staffId) continue;
      const s = Math.max(new Date(t.starts_at).getTime(), dayStart);
      const e = Math.min(new Date(t.ends_at).getTime(), dayStart + 86400000);
      if (e > s) blocks.push({ from: Math.max(gridStart, (s - dayStart) / 60000), to: Math.min(gridEnd, (e - dayStart) / 60000) });
    }
    return blocks;
  };

  // Ocupado no Google de uma profissional num dia (em minutos do dia).
  // staffId = null: de todas as profissionais (vista "Todas"), com o nome de cada uma.
  const busyFor = (staffId, date) => {
    const dayStart = startOfDay(date).getTime();
    const out = [];
    for (const b of busyQuery.data || []) {
      if (staffId && b.staff_id !== staffId) continue;
      const s = Math.max(new Date(b.starts_at).getTime(), dayStart);
      const e = Math.min(new Date(b.ends_at).getTime(), dayStart + 86400000);
      if (e > s) out.push({ from: Math.max(gridStart, (s - dayStart) / 60000), to: Math.min(gridEnd, (e - dayStart) / 60000), label: staffId ? "" : statics.staff.find((st) => st.id === b.staff_id)?.name || "" });
    }
    // Na vista "Todas": também as folgas/bloqueios de cada profissional.
    if (!staffId) {
      for (const t of scheduleQuery.data?.timeOff || []) {
        const s = Math.max(new Date(t.starts_at).getTime(), dayStart);
        const e = Math.min(new Date(t.ends_at).getTime(), dayStart + 86400000);
        if (e > s) out.push({ kind: "timeoff", from: Math.max(gridStart, (s - dayStart) / 60000), to: Math.min(gridEnd, (e - dayStart) / 60000), label: statics.staff.find((st) => st.id === t.staff_id)?.name || "" });
      }
    }
    return out.filter((b) => b.to > b.from);
  };

  const move = (dir) => {
    if (view === "day") setCursor(addDays(cursor, dir));
    else if (view === "week") setCursor(addDays(cursor, 7 * dir));
    else setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + dir, 1));
  };

  const title = view === "day"
    ? cap(cursor.toLocaleDateString("pt-PT", { weekday: narrow ? "short" : "long", day: "numeric", month: "long", ...(narrow ? {} : { year: "numeric" }) }))
    : view === "week"
      ? `${from.toLocaleDateString("pt-PT", { day: "numeric", month: narrow ? "short" : "long" })} a ${addDays(to, -1).toLocaleDateString("pt-PT", { day: "numeric", month: narrow ? "short" : "long", ...(narrow ? {} : { year: "numeric" }) })}`
      : cap(cursor.toLocaleDateString("pt-PT", { month: "long", year: "numeric" }));

  let columns = [];
  if (view === "day" && filter === "all") {
    columns = statics.staff.map((s) => ({
      key: s.id, title: s.name, color: colorFor(s.id), staffId: s.id, date: cursor,
      appts: appts.filter((a) => a.staff_id === s.id && sameDay(new Date(a.starts_at), cursor)), blocked: blockedFor(s.id, cursor), busy: busyFor(s.id, cursor),
    }));
  } else if (view === "day") {
    columns = [{ key: "one", title: statics.staff.find((s) => s.id === filter)?.name || "", staffId: filter, date: cursor, appts: appts.filter((a) => sameDay(new Date(a.starts_at), cursor)), blocked: blockedFor(filter, cursor), busy: busyFor(filter, cursor) }];
  } else if (view === "week") {
    columns = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(from, i);
      return {
        key: d.toISOString(), date: d, staffId: filter === "all" ? null : filter, highlight: sameDay(d, new Date()), compact: filter === "all" || narrow,
        title: narrow ? `${DAY_NAMES[d.getDay()].charAt(0)} ${d.getDate()}` : `${DAY_NAMES[d.getDay()]} ${d.getDate()}`,
        appts: appts.filter((a) => sameDay(new Date(a.starts_at), d)),
        blocked: filter === "all" ? [] : blockedFor(filter, d),
        busy: busyFor(filter === "all" ? null : filter, d),
      };
    });
  }
  columnsRef.current = columns;

  /* ---------- arrastar ---------- */
  const moveMutation = useMutation({
    mutationFn: async ({ id, patch }) => {
      const { error } = await supabase.from("booking_appointments").update(patch).eq("id", id).eq("brand_id", brand.id);
      if (error) throw error;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["agenda", brand.id] });
      qc.invalidateQueries({ queryKey: ["agenda_stats", brand.id] });
      qc.invalidateQueries({ queryKey: ["agenda_visit"] });
      qc.invalidateQueries({ queryKey: ["booking_list", brand.id] });
      qc.invalidateQueries({ queryKey: ["booking_appointments", brand.id] });
    },
  });

  const drop = (appt, state) => {
    const col = columnsRef.current.find((cc) => cc.key === state.colKey);
    if (!col || state.minutes == null) return;
    const start = new Date(startOfDay(col.date).getTime() + state.minutes * 60000);
    // Corrige a mudança de hora (verão/inverno) no próprio dia.
    start.setHours(Math.floor(state.minutes / 60), state.minutes % 60, 0, 0);
    const durationMs = new Date(appt.ends_at) - new Date(appt.starts_at);
    const staffId = col.staffId || appt.staff_id;
    if (start.getTime() === new Date(appt.starts_at).getTime() && staffId === appt.staff_id) return;
    const before = { starts_at: appt.starts_at, ends_at: appt.ends_at, staff_id: appt.staff_id, reminder_24h_sent: appt.reminder_24h_sent ?? false, reminder_1h_sent: appt.reminder_1h_sent ?? false, post_visit_sent: appt.post_visit_sent ?? false };
    const timeChanged = start.getTime() !== new Date(appt.starts_at).getTime();
    const patch = { starts_at: start.toISOString(), ends_at: new Date(start.getTime() + durationMs).toISOString(), staff_id: staffId, ...(timeChanged ? { reminder_24h_sent: false, reminder_1h_sent: false, post_visit_sent: false } : {}) };
    // Mostra já na nova posição (a resposta do servidor confirma).
    qc.setQueryData(["agenda", brand.id, from.toISOString(), to.toISOString()], (old) => (old || []).map((a) => (a.id === appt.id ? { ...a, ...patch, booking_staff: { name: statics.staff.find((s) => s.id === staffId)?.name } } : a)));
    const staffName = statics.staff.find((s) => s.id === staffId)?.name;
    const when = `${cap(start.toLocaleDateString("pt-PT", { weekday: "short" }).replace(".", ""))} ${start.getDate()}, às ${hhmm(start)}`;
    moveMutation.mutate({ id: appt.id, patch }, {
      onSuccess: () => setToast({ id: appt.id, visitId: appt.visit_id, before, text: `${appt.customer_name} passou para ${when}${staffName ? ` com ${staffName}` : ""}.`, canNotify: !!(appt.customer_phone || appt.customer_email) && start > new Date() }),
      onError: (err) => setToast({ done: true, text: `Não foi possível mudar: ${err.message}` }),
    });
  };

  const startPress = (appt, e) => {
    if (view === "month") return;
    const isTouch = e.pointerType === "touch" || e.pointerType === "pen";
    const startX = e.clientX, startY = e.clientY;
    const rect = e.currentTarget.getBoundingClientRect();
    const grabOffset = ((startY - rect.top) / HOUR_PX) * 60;
    const duration = (new Date(appt.ends_at) - new Date(appt.starts_at)) / 60000;
    let active = false;
    let state = { appt, colKey: null, minutes: null, duration };
    let timer = null;

    const update = (x, y) => {
      const el = document.elementFromPoint(x, y)?.closest?.("[data-agenda-col]");
      if (!el) { state = { ...state, colKey: null, minutes: null }; setDrag(state); return; }
      const r = el.getBoundingClientRect();
      let minutes = gridStart + ((y - r.top) / HOUR_PX) * 60 - grabOffset;
      minutes = Math.round(minutes / 15) * 15;
      minutes = Math.max(gridStart, Math.min(minutes, gridEnd - Math.min(duration, gridEnd - gridStart)));
      if (minutes === state.minutes && el.dataset.agendaCol === state.colKey) return;
      state = { ...state, colKey: el.dataset.agendaCol, minutes };
      setDrag(state);
    };
    const activate = (x, y) => {
      active = true;
      try { navigator.vibrate?.(12); } catch { /* sem vibração */ }
      update(x, y);
    };
    const onMove = (ev) => {
      if (!active) {
        const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        if (isTouch) { if (dist > 8) cleanup(); return; } // é para deslizar a agenda
        if (dist < 5) return;
        activate(ev.clientX, ev.clientY);
        return;
      }
      update(ev.clientX, ev.clientY);
    };
    const blockScroll = (ev) => { if (active && ev.cancelable) ev.preventDefault(); };
    const onUp = () => {
      const wasActive = active;
      cleanup();
      if (!wasActive) return;
      suppressRef.current = true;
      setTimeout(() => { suppressRef.current = false; }, 80);
      drop(appt, state);
    };
    const onCancel = () => cleanup();
    function cleanup() {
      clearTimeout(timer);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("touchmove", blockScroll);
      setDrag(null);
    }
    if (isTouch) timer = setTimeout(() => activate(startX, startY), 380);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("touchmove", blockScroll, { passive: false });
  };

  const undo = () => {
    if (!toast?.id) return;
    setToast((t) => ({ ...t, busy: true }));
    moveMutation.mutate({ id: toast.id, patch: toast.before }, {
      onSuccess: () => setToast({ done: true, text: "Voltou ao sítio de antes." }),
      onError: (err) => setToast({ done: true, text: `Não foi possível desfazer: ${err.message}` }),
    });
  };
  const notify = async () => {
    if (!toast?.id) return;
    setToast((t) => ({ ...t, busy: true }));
    let leadId = toast.id;
    if (toast.visitId) {
      const { data } = await supabase.from("booking_appointments").select("id, visit_id, visit_lead, starts_at").eq("brand_id", brand.id).eq("visit_id", toast.visitId).neq("status", "cancelled").order("starts_at");
      const first = (data || []).filter((r) => r.visit_id === toast.visitId)[0];
      if (first) leadId = first.id;
    }
    const { data, error } = await supabase.functions.invoke("booking-notify-change", { body: { brandId: brand.id, appointmentId: leadId } });
    setToast({ done: true, text: error || data?.error ? `Não deu para avisar: ${data?.error || error.message}` : "A cliente foi avisada." });
  };

  const openAppointment = (a) => { if (!suppressRef.current) setOpenAppt(a); };
  const openSlot = (date, minutes, staffId) => { if (!suppressRef.current) setNewAt({ date, minutes, staffId: staffId || (filter === "all" ? null : filter) }); };

  const pill = (on) => ({ ...sans, fontSize: 13.5, fontWeight: 700, borderRadius: 999, padding: "6px 13px", cursor: "pointer", border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.boss : c.folha, color: on ? c.onBoss : c.ink, whiteSpace: "nowrap" });
  const foreignTz = deviceOutsidePortugal();
  const stats = statsQuery.data;
  const minColWidth = view === "day" ? (narrow ? 96 : 150) : narrow ? 44 : filter === "all" ? 110 : 90;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {foreignTz && (
        <div style={{ ...sans, fontSize: 13.5, color: c.ink, border: `1px solid ${c.amber}`, background: `color-mix(in srgb, ${c.amber} 10%, transparent)`, borderRadius: 3, padding: "10px 12px", lineHeight: 1.5 }}>
          <strong style={{ color: c.amber }}>Atenção ao fuso horário.</strong> Este aparelho está noutro fuso ({foreignTz}), por isso as horas da agenda não estão em hora de Portugal. Acerte a data e hora do aparelho para Portugal (Lisboa) para ver as marcações à hora certa.
        </div>
      )}

      {!narrow && stats && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
          <StatTile label="Marcações hoje" value={stats.today} />
          <StatTile label="Sinal por pagar" value={stats.pending} tone={stats.pending ? c.amber : undefined} />
          <StatTile label="Faltaram este mês" value={stats.noShow} />
          <StatTile label="Próxima" value={stats.next ? `${hhmm(new Date(stats.next.starts_at))} ${stats.next.customer_name}` : "Nenhuma"} />
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 4 }}>
          <button type="button" onClick={() => move(-1)} style={{ ...btnGhost, padding: "6px 9px", minHeight: 36 }} aria-label="Anterior"><ChevronLeft size={16} /></button>
          <button type="button" onClick={() => setCursor(startOfDay(new Date()))} style={{ ...btnGhost, padding: "6px 12px", minHeight: 36 }}>Hoje</button>
          <button type="button" onClick={() => move(1)} style={{ ...btnGhost, padding: "6px 9px", minHeight: 36 }} aria-label="Seguinte"><ChevronRight size={16} /></button>
        </div>
        <div style={{ ...serif, fontSize: 17, color: c.ink, flex: "1 1 140px" }}>{title}</div>
        <div style={{ display: "flex", gap: 4 }}>
          {VIEWS.filter(([key]) => !narrow || key !== "month").map(([key, label]) => <button key={key} type="button" onClick={() => setView(key)} style={pill(view === key)}>{label}</button>)}
        </div>
        <button type="button" onClick={() => setNewAt({ date: cursor, minutes: 10 * 60, staffId: filter === "all" ? null : filter })} style={{ ...btnPrimary, minHeight: 36, padding: "6px 14px" }}><Plus size={14} /> {narrow ? "Marcar" : "Nova marcação"}</button>
      </div>

      <div style={{ display: "flex", gap: 6, flexWrap: narrow ? "nowrap" : "wrap", overflowX: narrow ? "auto" : "visible", paddingBottom: narrow ? 2 : 0 }}>
        <button type="button" onClick={() => setStaffFilter("all")} style={pill(filter === "all")}>Todas</button>
        {statics.staff.map((s) => (
          <button key={s.id} type="button" onClick={() => setStaffFilter(s.id)} style={{ ...pill(filter === s.id), display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 9, height: 9, borderRadius: 999, background: colorFor(s.id) }} /> {s.name}
          </button>
        ))}
      </div>

      <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>
        {narrow ? "Mantém o dedo numa marcação e arrasta. Toca para ver." : "Arrasta uma marcação para outra hora ou outra profissional. Clica para ver ou editar."}
      </div>

      {!statics.staff.length && staticsQuery.isSuccess ? (
        <div style={{ ...sans, fontSize: 14, color: c.mist, background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 20 }}>Crie primeiro as profissionais e o horário de cada uma (em Configurar).</div>
      ) : view === "month" ? (
        <MonthGrid cursor={cursor} appts={appts} colorFor={colorFor} onDay={(d) => { setCursor(d); setView("day"); }} onOpen={openAppointment} />
      ) : (
        <TimeGrid
          columns={columns}
          gridStart={gridStart}
          gridEnd={gridEnd}
          colorFor={colorFor}
          minColWidth={minColWidth}
          gutter={narrow ? 40 : 48}
          onSlot={openSlot}
          onOpen={openAppointment}
          onPress={startPress}
          partOf={partOf}
          drag={drag}
        />
      )}
      <div style={{ ...sans, fontSize: 12.5, color: c.mist, lineHeight: 1.6 }}>
        Contorno tracejado: sinal por pagar. Riscada: faltou. "1 de 3": uma parte de uma visita com vários serviços. A cinzento: fora do horário ou de folga. Com traço âmbar: ocupado no Google Agenda da profissional.
      </div>

      {openAppt && (
        <VisitPanel
          brandId={brand.id}
          appt={openAppt}
          onClose={() => setOpenAppt(null)}
          onEdit={(rows) => { setOpenAppt(null); setEditRows(rows); }}
          onOpenContact={(ct) => { setOpenAppt(null); onOpenContact(ct); }}
        />
      )}
      {editRows && staticsQuery.isSuccess && (
        <AppointmentEditor brandId={brand.id} statics={statics} visitRows={editRows} onClose={() => setEditRows(null)} onSaved={(msg) => msg && setToast({ done: true, text: msg })} />
      )}
      {newAt && staticsQuery.isSuccess && (
        <AppointmentEditor brandId={brand.id} statics={statics} initial={newAt} onClose={() => setNewAt(null)} onSaved={(msg) => msg && setToast({ done: true, text: msg })} />
      )}
      {toast && <MoveToast toast={toast} onUndo={undo} onNotify={notify} onClose={() => setToast(null)} />}
    </div>
  );
}
