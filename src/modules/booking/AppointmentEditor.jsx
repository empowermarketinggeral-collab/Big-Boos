import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, Modal, inputStyle, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import { AlertTriangle, X, Plus } from "lucide-react";
import { ContactPicker } from "./ClientAppAdmin.jsx";
import { normalizePhone } from "../../shared/csv.js";
import { money } from "./publicBooking.js";
import { MoneyInput, parseMoney, moneyInputValue } from "./ServiceOptions.jsx";

/* ---------------------------------------------------------
   EDITAR / NOVA MARCAÇÃO (uma visita)
   Uma visita tem uma ou mais partes. Cada parte é uma linha de
   booking_appointments (serviço, profissional, hora, duração, preço);
   as partes da mesma visita partilham visit_id (migração 122) e só a
   primeira (visit_lead) leva os lembretes.
   Marcações antigas com serviços extra (extra_services, vindas da
   página de marcação) mantêm-nos na mesma parte: nada se converte.
   Ao escolher a profissional, a hora mostra só as horas livres dela
   nesse dia (horário semanal, folgas, outras marcações e Google).
   As colunas novas só se escrevem quando são precisas, por isso
   arrastar e editar uma marcação simples funciona mesmo antes da 122.
--------------------------------------------------------- */

const pad = (n) => String(n).padStart(2, "0");
const toDateInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const minToHhmm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const hhmmToMin = (t) => { const [h, m] = String(t || "").split(":").map(Number); return h * 60 + (m || 0); };
const timeToMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const overlaps = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;

export const VISIT_STATUS = [
  ["confirmed", "Confirmada"],
  ["completed", "Concluída"],
  ["no_show", "Faltou"],
];

let keySeq = 0;
const newKey = () => `l${Date.now()}${keySeq++}`;

function lineFromRow(row) {
  const start = new Date(row.starts_at);
  return {
    key: row.id, id: row.id, serviceId: row.service_id || "", extras: Array.isArray(row.extra_services) ? row.extra_services : [],
    staffId: row.staff_id || "", time: hhmm(start), duration: Math.max(5, Math.round((new Date(row.ends_at) - start) / 60000)),
    price: row.total_price != null ? moneyInputValue(row.total_price) : "",
  };
}

// Tudo o que ocupa esse dia: horários, folgas, outras marcações, Google.
function useDayContext(brandId, date) {
  return useQuery({
    queryKey: ["agenda_day", brandId, date],
    enabled: !!date,
    queryFn: async () => {
      const from = new Date(`${date}T00:00:00`);
      const to = new Date(from.getTime() + 86400000);
      if (Number.isNaN(from.getTime())) return { rules: [], timeOff: [], appts: [], busy: [] };
      const [rules, timeOff, appts, busy] = await Promise.all([
        supabase.from("booking_availability").select("staff_id, weekday, start_time, end_time").eq("brand_id", brandId),
        supabase.from("booking_time_off").select("staff_id, starts_at, ends_at").eq("brand_id", brandId).lt("starts_at", to.toISOString()).gt("ends_at", from.toISOString()),
        supabase.from("booking_appointments").select("id, staff_id, starts_at, ends_at, customer_name, status").eq("brand_id", brandId).lt("starts_at", to.toISOString()).gt("ends_at", from.toISOString()).in("status", ["confirmed", "pending_payment", "completed"]),
        supabase.from("booking_external_busy").select("staff_id, starts_at, ends_at").eq("brand_id", brandId).lt("starts_at", to.toISOString()).gt("ends_at", from.toISOString()),
      ]);
      return { rules: rules.data || [], timeOff: timeOff.data || [], appts: appts.data || [], busy: busy.data || [], from };
    },
  });
}

export default function AppointmentEditor({ brandId, statics, initial, visitRows = [], onClose, onSaved }) {
  const qc = useQueryClient();
  const { staff, services, links } = statics;
  const editing = visitRows.length > 0;
  const lead = visitRows.find((r) => r.visit_lead !== false) || visitRows[0];
  const sortedRows = [...visitRows].sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));

  const [contact, setContact] = useState(lead?.contact_id ? { id: lead.contact_id, name: lead.customer_name, phone: lead.customer_phone, email: lead.customer_email } : null);
  const [newClient, setNewClient] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [date, setDate] = useState(editing ? toDateInput(new Date(sortedRows[0].starts_at)) : toDateInput(initial.date));
  const [lines, setLines] = useState(() => editing ? sortedRows.map(lineFromRow) : [{
    key: newKey(), id: null, serviceId: "", extras: [], staffId: initial.staffId || staff[0]?.id || "",
    time: minToHhmm(initial.minutes ?? 600), duration: 60, price: "",
  }]);
  const [status, setStatus] = useState(lead?.status || "confirmed");
  const [notes, setNotes] = useState(lead?.team_notes || "");
  const [notify, setNotify] = useState(false);
  const [packId, setPackId] = useState("");
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");
  const [addMenu, setAddMenu] = useState(false);

  const day = useDayContext(brandId, date);
  const ownIds = new Set(visitRows.map((r) => r.id));
  const categories = [...new Set(services.map((s) => s.category || "Sem categoria"))];
  const doesService = (svId, stId) => { const ids = links.filter((l) => l.service_id === svId).map((l) => l.staff_id); return !svId || !ids.length || ids.includes(stId); };

  const setLine = (key, patch) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const chooseService = (line, serviceId) => {
    const sv = services.find((s) => s.id === serviceId);
    const extraDur = line.extras.reduce((sum, x) => sum + (Number(x.duration_minutes) || 0), 0);
    const extraPrice = line.extras.reduce((sum, x) => sum + (Number(x.price) || 0), 0);
    const patch = { serviceId };
    if (sv) {
      patch.duration = (sv.duration_minutes || 30) + extraDur;
      patch.price = moneyInputValue((Number(sv.price) || 0) + extraPrice);
      if (!doesService(serviceId, line.staffId)) patch.staffId = staff.find((st) => doesService(serviceId, st.id))?.id || line.staffId;
    }
    setLine(line.key, patch);
  };

  const lineStart = (l) => hhmmToMin(l.time);
  const lineEnd = (l) => lineStart(l) + Number(l.duration || 0);

  // Horas livres de uma profissional nesse dia, para uma duração.
  const freeTimes = (line) => {
    const ctx = day.data;
    if (!ctx || !line.staffId) return [];
    const weekday = new Date(`${date}T12:00:00`).getDay();
    const dayStart = new Date(`${date}T00:00:00`).getTime();
    const toMin = (iso) => (new Date(iso).getTime() - dayStart) / 60000;
    const ranges = ctx.rules.filter((r) => r.staff_id === line.staffId && r.weekday === weekday).map((r) => [timeToMin(r.start_time), timeToMin(r.end_time)]);
    const taken = [
      ...ctx.timeOff.filter((t) => t.staff_id === line.staffId).map((t) => [toMin(t.starts_at), toMin(t.ends_at)]),
      ...ctx.appts.filter((a) => a.staff_id === line.staffId && !ownIds.has(a.id)).map((a) => [toMin(a.starts_at), toMin(a.ends_at)]),
      ...ctx.busy.filter((b) => b.staff_id === line.staffId).map((b) => [toMin(b.starts_at), toMin(b.ends_at)]),
      ...lines.filter((o) => o.key !== line.key && o.staffId === line.staffId).map((o) => [lineStart(o), lineEnd(o)]),
    ];
    const dur = Math.max(Number(line.duration) || 0, 5);
    const out = [];
    for (const [s, e] of ranges) {
      for (let m = Math.ceil(s / 15) * 15; m + dur <= e; m += 15) {
        if (!taken.some(([a, b]) => overlaps(m, m + dur, a, b))) out.push(m);
      }
    }
    return [...new Set(out)].sort((a, b) => a - b);
  };

  const conflictFor = (line) => {
    const ctx = day.data;
    if (!ctx) return null;
    const dayStart = new Date(`${date}T00:00:00`).getTime();
    const toMin = (iso) => (new Date(iso).getTime() - dayStart) / 60000;
    const s = lineStart(line), e = lineEnd(line);
    const appt = ctx.appts.find((a) => a.staff_id === line.staffId && !ownIds.has(a.id) && overlaps(s, e, toMin(a.starts_at), toMin(a.ends_at)));
    if (appt) return `já tem ${appt.customer_name} a essa hora`;
    if (ctx.busy.some((b) => b.staff_id === line.staffId && overlaps(s, e, toMin(b.starts_at), toMin(b.ends_at)))) return "está ocupada no Google Agenda";
    const other = lines.find((o) => o.key !== line.key && o.staffId === line.staffId && overlaps(s, e, lineStart(o), lineEnd(o)));
    if (other) return "tem outro serviço desta visita à mesma hora";
    return null;
  };

  const addLine = (sameStaff) => {
    const last = [...lines].sort((a, b) => lineEnd(a) - lineEnd(b)).pop();
    const otherStaff = staff.find((s) => s.id !== last?.staffId)?.id || last?.staffId || "";
    setLines((ls) => [...ls, { key: newKey(), id: null, serviceId: "", extras: [], staffId: sameStaff ? last?.staffId || "" : otherStaff, time: minToHhmm(last ? lineEnd(last) : 600), duration: 30, price: "" }]);
    setAddMenu(false);
  };

  const removeLine = (key) => setLines((ls) => ls.filter((l) => l.key !== key));
  const removeExtra = (line, idx) => {
    const x = line.extras[idx];
    setLine(line.key, {
      extras: line.extras.filter((_, i) => i !== idx),
      duration: Math.max(5, Number(line.duration) - (Number(x.duration_minutes) || 0)),
      price: moneyInputValue(Math.max(0, (parseMoney(line.price) || 0) - (Number(x.price) || 0))),
    });
  };

  const total = lines.reduce((sum, l) => sum + (parseMoney(l.price) || 0), 0);
  const visitFrom = Math.min(...lines.map(lineStart));
  const visitTo = Math.max(...lines.map(lineEnd));

  // Packs da cliente (só numa marcação nova com um serviço).
  const packsQuery = useQuery({
    queryKey: ["contact_packs", contact?.id],
    enabled: !editing && !!contact?.id,
    queryFn: async () => {
      const { data, error: err } = await supabase.from("client_packs").select("*").eq("contact_id", contact.id).eq("status", "active");
      if (err) throw err;
      return data;
    },
  });
  const single = lines.length === 1 && !lines[0].extras.length ? lines[0] : null;
  const usablePacks = (packsQuery.data || []).filter((p) => {
    const ids = p.service_ids || [];
    return single && p.sessions_used < p.sessions_total && (!p.expires_at || new Date(p.expires_at) > new Date()) && (!ids.length || ids.includes(single.serviceId));
  });

  const save = useMutation({
    mutationFn: async (force) => {
      for (const l of lines) {
        if (!l.serviceId) throw new Error("Escolha o serviço de cada linha.");
        if (!l.staffId) throw new Error("Escolha a profissional de cada linha.");
        if (!/^\d{1,2}:\d{2}$/.test(l.time)) throw new Error("Hora inválida.");
        if (!(Number(l.duration) > 0)) throw new Error("A duração tem de ser maior que zero.");
        if (Number.isNaN(parseMoney(l.price))) throw new Error("Um preço não parece válido (ex: 12,50).");
      }
      if (!force) {
        const clash = lines.map((l) => [l, conflictFor(l)]).find(([, w]) => w);
        if (clash) return { warning: `${staff.find((s) => s.id === clash[0].staffId)?.name || "A profissional"} ${clash[1]}.` };
      }

      let ct = contact;
      if (newClient) {
        const normalized = normalizePhone(phone);
        if (!name.trim()) throw new Error("Escreva o nome da cliente.");
        if (normalized) {
          const { data: existing } = await supabase.from("contacts").select("id, name, email, phone").eq("brand_id", brandId).eq("phone", normalized).maybeSingle();
          if (existing) ct = existing;
        }
        if (!ct) {
          const { data: created, error: err } = await supabase.from("contacts").insert({ brand_id: brandId, name: name.trim(), phone: normalized || null, source: "manual" }).select("id, name, email, phone").single();
          if (err) throw err;
          ct = created;
        }
      }
      if (!ct && !editing) throw new Error("Escolha a cliente.");

      const sorted = [...lines].sort((a, b) => lineStart(a) - lineStart(b));
      const multi = sorted.length > 1;
      const visitId = lead?.visit_id || (multi ? crypto.randomUUID() : null);
      const leadKey = sorted[0].key;
      const firstStart = new Date(`${date}T${sorted[0].time}:00`).getTime();
      const leadMoved = !lead || new Date(sortedRows[0].starts_at).getTime() !== firstStart;
      const contactChanged = editing && ct && ct.id !== lead.contact_id;
      const customer = ct ? { contact_id: ct.id, customer_name: ct.name, customer_phone: ct.phone || null, customer_email: ct.email || null } : {};
      const notesChanged = (lead?.team_notes || "") !== notes;

      const rowFor = (l) => {
        const start = new Date(`${date}T${l.time}:00`);
        const row = {
          service_id: l.serviceId, staff_id: l.staffId,
          starts_at: start.toISOString(), ends_at: new Date(start.getTime() + Number(l.duration) * 60000).toISOString(),
          total_price: parseMoney(l.price), extra_services: l.extras,
        };
        if (visitId) { row.visit_id = visitId; row.visit_lead = l.key === leadKey; }
        if (l.key === leadKey && (notesChanged || (!editing && notes))) row.team_notes = notes.trim() || null;
        return row;
      };

      if (editing) {
        const keptIds = new Set(lines.filter((l) => l.id).map((l) => l.id));
        for (const l of sorted) {
          const row = rowFor(l);
          if (contactChanged) Object.assign(row, customer);
          if (l.id) {
            const orig = visitRows.find((r) => r.id === l.id);
            if (status !== lead.status && status !== "pending_payment") row.status = status;
            const moved = new Date(orig.starts_at).toISOString() !== row.starts_at;
            if (moved || (l.key === leadKey && leadMoved)) Object.assign(row, { reminder_24h_sent: false, reminder_1h_sent: false, post_visit_sent: false });
            else if (l.key === leadKey && orig.id !== lead.id) Object.assign(row, { reminder_24h_sent: lead.reminder_24h_sent, reminder_1h_sent: lead.reminder_1h_sent, post_visit_sent: lead.post_visit_sent });
            const { error: err } = await supabase.from("booking_appointments").update(row).eq("id", l.id).eq("brand_id", brandId);
            if (err) throw err;
          } else {
            const { error: err } = await supabase.from("booking_appointments").insert({
              brand_id: brandId, ...row, contact_id: lead.contact_id, customer_name: lead.customer_name, customer_phone: lead.customer_phone, customer_email: lead.customer_email,
              ...(contactChanged ? customer : {}),
              status: status === "pending_payment" ? "pending_payment" : status, selected_upsells: [],
              deposit_required: false, deposit_status: "not_required", source: "manual",
            });
            if (err) throw err;
          }
        }
        for (const r of visitRows) {
          if (keptIds.has(r.id)) continue;
          const { error: err } = await supabase.from("booking_appointments").update({ status: "cancelled" }).eq("id", r.id).eq("brand_id", brandId);
          if (err) throw err;
        }
        return { ok: true, leadId: sorted[0].id || lead.id };
      }

      if (packId) {
        const pack = usablePacks.find((p) => p.id === packId);
        const { error: err } = await supabase.from("client_packs").update({ sessions_used: pack.sessions_used + 1 }).eq("id", pack.id).eq("sessions_used", pack.sessions_used);
        if (err) throw err;
      }
      const { error: err } = await supabase.from("booking_appointments").insert(sorted.map((l) => ({
        brand_id: brandId, ...rowFor(l), ...customer, status: "confirmed", selected_upsells: [],
        deposit_required: false, deposit_status: "not_required", client_pack_id: packId && l.key === leadKey ? packId : null, source: "manual",
      })));
      if (err) throw err;
      return { ok: true };
    },
    onSuccess: async (res) => {
      if (res?.warning) { setWarning(res.warning); return; }
      qc.invalidateQueries({ queryKey: ["agenda", brandId] });
      qc.invalidateQueries({ queryKey: ["agenda_stats", brandId] });
      qc.invalidateQueries({ queryKey: ["agenda_visit"] });
      qc.invalidateQueries({ queryKey: ["booking_appointments", brandId] });
      qc.invalidateQueries({ queryKey: ["booking_list", brandId] });
      qc.invalidateQueries({ queryKey: ["client_packs", brandId] });
      let notified = null;
      if (editing && notify && res?.leadId) {
        const { data, error: err } = await supabase.functions.invoke("booking-notify-change", { body: { brandId, appointmentId: res.leadId } });
        notified = err || data?.error ? `Guardado, mas não deu para avisar a cliente: ${data?.error || err.message}` : "Guardado. A cliente foi avisada.";
      }
      onSaved?.(notified);
      onClose();
    },
    onError: (err) => setError(err.message),
  });

  const cancelVisit = useMutation({
    mutationFn: async () => {
      for (const r of visitRows) {
        const { error: err } = await supabase.from("booking_appointments").update({ status: "cancelled" }).eq("id", r.id).eq("brand_id", brandId);
        if (err) throw err;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agenda", brandId] });
      qc.invalidateQueries({ queryKey: ["agenda_stats", brandId] });
      qc.invalidateQueries({ queryKey: ["booking_list", brandId] });
      qc.invalidateQueries({ queryKey: ["booking_appointments", brandId] });
      qc.invalidateQueries({ queryKey: ["client_packs", brandId] });
      onSaved?.("Visita desmarcada.");
      onClose();
    },
    onError: (err) => setError(err.message),
  });

  const submit = (force = false) => { setError(""); setWarning(""); save.mutate(force); };
  const small = { ...sans, fontSize: 12.5, color: c.mist };
  const lbl = { ...sans, fontSize: 13, fontWeight: 700, color: c.ink, marginBottom: 6 };

  const paymentText = !editing ? null
    : lead.client_pack_id ? "Usa uma sessão de um pack"
      : lead.deposit_status === "paid" ? `Sinal de ${money(lead.deposit_amount)} pago pelo Stripe`
        : lead.deposit_status === "pending" ? "Sinal por pagar"
          : "Paga tudo na loja";
  const source = editing ? ({ app: "App das clientes", online: "Página de marcação", manual: "Equipa", import: "Importada" }[lead.source] || lead.source || "") : "";

  return (
    <Modal title={editing ? "Editar marcação" : "Nova marcação"} onClose={onClose} width={620}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <span style={lbl}>Cliente</span>
            <button type="button" onClick={() => { setNewClient(!newClient); if (!newClient) setContact(editing ? contact : null); }} style={{ ...sans, fontSize: 12.5, color: c.bossText, background: "none", border: "none", cursor: "pointer" }}>
              {newClient ? "Procurar cliente existente" : "+ Cliente nova"}
            </button>
          </div>
          {newClient ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 8 }}>
              <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome" />
              <input style={inputStyle} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Telemóvel" inputMode="tel" />
            </div>
          ) : editing && !lead.contact_id && !contact ? (
            <div style={{ ...sans, fontSize: 14, color: c.ink }}>{lead.customer_name} <span style={{ color: c.mist }}>(sem ficha no CRM)</span></div>
          ) : (
            <ContactPicker brandId={brandId} value={contact} onChange={setContact} />
          )}
        </div>

        <label style={{ ...small, maxWidth: 200 }}>Dia
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} />
        </label>

        <div>
          <div style={lbl}>Serviços desta visita</div>
          <div style={{ ...small, marginBottom: 8 }}>Ao escolher a profissional, mostramos só as horas livres dela nesse dia.</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {lines.map((l, idx) => {
              const free = freeTimes(l);
              const cur = hhmmToMin(l.time);
              const options = free.includes(cur) ? free : [...free, cur].sort((a, b) => a - b);
              const staffOk = staff.filter((st) => doesService(l.serviceId, st.id) || st.id === l.staffId);
              const conflict = conflictFor(l);
              return (
                <div key={l.key} style={{ border: `1px solid ${c.line}`, borderRadius: 3, padding: 10, background: c.paper }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                    <span style={{ ...sans, fontSize: 12.5, fontWeight: 700, color: c.mist }}>{lines.length > 1 ? `${idx + 1}.` : ""}</span>
                    <select value={l.serviceId} onChange={(e) => chooseService(l, e.target.value)} style={{ ...inputStyle, flex: 1 }} aria-label="Serviço">
                      <option value="">Escolher serviço…</option>
                      {categories.map((cat) => (
                        <optgroup key={cat} label={cat}>
                          {services.filter((s) => (s.category || "Sem categoria") === cat).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </optgroup>
                      ))}
                      {l.serviceId && !services.some((s) => s.id === l.serviceId) && <option value={l.serviceId}>Serviço arquivado</option>}
                    </select>
                    {lines.length > 1 && (
                      <button type="button" onClick={() => removeLine(l.key)} aria-label="Tirar este serviço" style={{ background: "none", border: "none", cursor: "pointer", color: c.mist, padding: 4 }}><X size={16} /></button>
                    )}
                  </div>
                  {l.extras.map((x, i) => (
                    <div key={i} style={{ ...sans, fontSize: 13.5, color: c.ink, display: "flex", alignItems: "center", gap: 8, padding: "2px 0 6px 18px" }}>
                      <span style={{ flex: 1 }}>com {x.name} <span style={{ color: c.mist }}>({x.duration_minutes} min)</span></span>
                      <button type="button" onClick={() => removeExtra(l, i)} aria-label={`Tirar ${x.name}`} style={{ background: "none", border: "none", cursor: "pointer", color: c.mist, padding: 2 }}><X size={14} /></button>
                    </div>
                  ))}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 8 }}>
                    <label style={small}>Profissional
                      <select value={l.staffId} onChange={(e) => setLine(l.key, { staffId: e.target.value })} style={{ ...inputStyle, marginTop: 4 }}>
                        {!l.staffId && <option value="">Escolher…</option>}
                        {staffOk.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </label>
                    <label style={small}>Hora
                      <select value={cur} onChange={(e) => setLine(l.key, { time: minToHhmm(Number(e.target.value)) })} style={{ ...inputStyle, marginTop: 4 }}>
                        {options.map((m) => <option key={m} value={m}>{minToHhmm(m)}{free.includes(m) ? "" : " (ocupada)"}</option>)}
                      </select>
                    </label>
                    <label style={small}>Duração (min)<input type="number" min={5} step={5} value={l.duration} onChange={(e) => setLine(l.key, { duration: e.target.value })} style={{ ...inputStyle, marginTop: 4 }} /></label>
                    <label style={small}>Preço (€)<MoneyInput value={l.price} onChange={(v) => setLine(l.key, { price: v })} style={{ marginTop: 4 }} placeholder="0,00" /></label>
                  </div>
                  {!free.length && day.isSuccess && l.staffId && <div style={{ ...small, color: c.amber, marginTop: 6 }}>Sem horas livres neste dia. Pode marcar na mesma noutra hora (fica com aviso).</div>}
                  {conflict && <div style={{ ...small, color: c.amber, marginTop: 6 }}>Atenção: {staff.find((s) => s.id === l.staffId)?.name} {conflict}.</div>}
                </div>
              );
            })}
          </div>

          <div style={{ position: "relative", marginTop: 10 }}>
            <button type="button" onClick={() => setAddMenu(!addMenu)} style={{ ...btnGhost, padding: "6px 12px" }}><Plus size={14} /> Juntar serviço</button>
            {addMenu && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 8, marginTop: 8 }}>
                <button type="button" onClick={() => addLine(true)} style={{ ...sans, textAlign: "left", background: c.folha, border: `1px solid ${c.lineStrong}`, borderRadius: 3, padding: "10px 12px", cursor: "pointer", color: c.ink }}>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>Logo a seguir, com a mesma profissional</div>
                  <div style={{ fontSize: 12.5, color: c.mist, marginTop: 2 }}>Fica seguido na agenda, sem buracos.</div>
                </button>
                <button type="button" onClick={() => addLine(false)} style={{ ...sans, textAlign: "left", background: c.folha, border: `1px solid ${c.lineStrong}`, borderRadius: 3, padding: "10px 12px", cursor: "pointer", color: c.ink }}>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>Com outra profissional</div>
                  <div style={{ fontSize: 12.5, color: c.mist, marginTop: 2 }}>Escolhe quem e a que horas, por exemplo cabelo às 11:00.</div>
                </button>
              </div>
            )}
          </div>
        </div>

        <div style={{ ...sans, fontSize: 14.5, color: c.ink, display: "flex", justifyContent: "space-between", gap: 8, borderTop: `1px solid ${c.line}`, paddingTop: 10, flexWrap: "wrap" }}>
          <span>Total da visita{Number.isFinite(visitFrom) && Number.isFinite(visitTo) ? `, das ${minToHhmm(visitFrom)} às ${minToHhmm(visitTo)}` : ""}</span>
          <strong>{money(total)}</strong>
        </div>

        {editing ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
            <div style={small}>Pagamento<div style={{ ...sans, fontSize: 14, color: c.ink, marginTop: 4 }}>{paymentText}</div></div>
            <label style={small}>Estado
              <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ ...inputStyle, marginTop: 4 }}>
                {lead.status === "pending_payment" && <option value="pending_payment">Sinal por pagar</option>}
                {VISIT_STATUS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </label>
            {source && <div style={small}>Origem<div style={{ ...sans, fontSize: 14, color: c.ink, marginTop: 4 }}>{source}</div></div>}
          </div>
        ) : usablePacks.length > 0 && (
          <label style={small}>Pagamento
            <select value={packId} onChange={(e) => setPackId(e.target.value)} style={{ ...inputStyle, marginTop: 4 }}>
              <option value="">Paga na loja</option>
              {usablePacks.map((p) => <option key={p.id} value={p.id}>Usar o {p.name} (faltam {p.sessions_total - p.sessions_used})</option>)}
            </select>
          </label>
        )}

        <label style={small}>Notas para a equipa
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} style={{ ...inputStyle, marginTop: 4, resize: "vertical" }} placeholder="A cliente não vê estas notas." />
        </label>

        {editing && (
          <label style={{ ...sans, fontSize: 14, color: c.ink, display: "flex", alignItems: "center", gap: 8 }}>
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            Avisar a cliente das alterações (pelo canal da confirmação)
          </label>
        )}

        {warning && (
          <div style={{ ...sans, fontSize: 14, color: c.ink, background: c.amberSoft, borderRadius: 3, padding: "10px 12px", display: "flex", gap: 8, alignItems: "flex-start" }}>
            <AlertTriangle size={16} color={c.amber} style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ flex: 1 }}>
              {warning}
              <div style={{ marginTop: 8 }}>
                <button type="button" onClick={() => submit(true)} style={{ ...btnGhost, padding: "5px 12px", minHeight: 0 }}>Guardar mesmo assim</button>
              </div>
            </div>
          </div>
        )}
        {error && <div style={{ ...sans, fontSize: 14, color: c.rose }}>{error}</div>}

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button type="button" onClick={onClose} style={btnGhost}>Cancelar</button>
          <button type="button" onClick={() => submit(false)} disabled={save.isPending} style={btnPrimary}>{save.isPending ? "A guardar…" : editing ? "Guardar" : "Marcar"}</button>
          {editing && lead.status !== "cancelled" && (
            <button type="button" onClick={() => { if (window.confirm("Desmarcar a visita toda?")) cancelVisit.mutate(); }} disabled={cancelVisit.isPending} style={{ ...btnGhost, color: c.rose, marginLeft: "auto" }}>Desmarcar a visita</button>
          )}
        </div>
        {!editing && <div style={small}>Marcações feitas pela equipa não pedem sinal. Os lembretes automáticos saem na mesma.</div>}
      </div>
    </Modal>
  );
}

