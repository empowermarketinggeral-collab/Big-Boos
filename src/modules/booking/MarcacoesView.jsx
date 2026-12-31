import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, serif, inputStyle, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import { Download, Plus, Search } from "lucide-react";
import { money, apptServicesLabel } from "./publicBooking.js";
import { useUrlState } from "../../shared/urlState.js";

/* ---------------------------------------------------------
   MARCAÇÕES — todas numa lista, com filtros.
   Cada visita é uma linha (as partes de uma visita com vários serviços
   aparecem por baixo). Clicar abre a marcação na agenda. Importar uma
   agenda antiga passou para Configurar.
--------------------------------------------------------- */

const STATUS_LABEL = { confirmed: "Confirmada", completed: "Concluída", cancelled: "Desmarcada", no_show: "Faltou", pending_payment: "Sinal por pagar" };
const SOURCE_LABEL = { app: "App das clientes", online: "Página de marcação", manual: "Equipa", import: "Importada" };

const FILTERS = [
  ["proximas", "Próximas"],
  ["hoje", "Hoje"],
  ["passadas", "Passadas"],
  ["sinal", "Sinal por pagar"],
  ["faltou", "Faltaram"],
  ["desmarcadas", "Desmarcadas"],
];

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const hhmm = (d) => d.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

function useAppointmentList(brandId, filter) {
  return useQuery({
    queryKey: ["booking_list", brandId, filter],
    queryFn: async () => {
      const now = new Date();
      const today = startOfDay(now);
      const yearAgo = new Date(now.getTime() - 365 * 86400000);
      let q = supabase.from("booking_appointments").select("*, booking_services(name, category), booking_staff(name)").eq("brand_id", brandId);
      if (filter === "proximas") q = q.gte("ends_at", now.toISOString()).in("status", ["confirmed", "pending_payment"]).order("starts_at");
      else if (filter === "hoje") q = q.gte("starts_at", today.toISOString()).lt("starts_at", new Date(today.getTime() + 86400000).toISOString()).neq("status", "cancelled").order("starts_at");
      else if (filter === "passadas") q = q.lt("ends_at", now.toISOString()).gte("starts_at", yearAgo.toISOString()).in("status", ["confirmed", "completed", "no_show"]).order("starts_at", { ascending: false });
      else if (filter === "sinal") q = q.eq("status", "pending_payment").order("starts_at");
      else if (filter === "faltou") q = q.eq("status", "no_show").gte("starts_at", yearAgo.toISOString()).order("starts_at", { ascending: false });
      else q = q.eq("status", "cancelled").gte("starts_at", yearAgo.toISOString()).order("starts_at", { ascending: false });
      const { data, error } = await q.limit(1500);
      if (error) throw error;
      return data || [];
    },
  });
}

// Junta as partes da mesma visita.
function toVisits(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = r.visit_id || r.id;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(r);
  }
  return [...map.values()].map((parts) => {
    parts.sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
    const lead = parts.find((p) => p.visit_lead !== false) || parts[0];
    return {
      key: lead.visit_id || lead.id, lead, parts,
      start: new Date(parts[0].starts_at),
      end: new Date(Math.max(...parts.map((p) => new Date(p.ends_at).getTime()))),
      total: parts.reduce((sum, p) => sum + (Number(p.total_price) || 0), 0),
    };
  });
}

const paymentLabel = (v) => {
  const l = v.lead;
  if (l.client_pack_id) return "Pack";
  if (l.deposit_status === "paid") return `${money(v.total)}, sinal pago`;
  if (l.deposit_status === "pending") return `${money(v.total)}, sinal por pagar`;
  return v.total ? money(v.total) : "";
};

function downloadCsv(visits, label) {
  const head = ["Data", "Hora", "Fim", "Cliente", "Telemóvel", "Email", "Serviços", "Profissional", "Total", "Pagamento", "Estado", "Origem"];
  const lines = visits.map((v) => [
    v.start.toLocaleDateString("pt-PT"), hhmm(v.start), hhmm(v.end), v.lead.customer_name, v.lead.customer_phone || "", v.lead.customer_email || "",
    v.parts.map((p) => apptServicesLabel(p)).join(" + "), [...new Set(v.parts.map((p) => p.booking_staff?.name).filter(Boolean))].join(", "),
    v.total, paymentLabel(v), STATUS_LABEL[v.lead.status] || v.lead.status, SOURCE_LABEL[v.lead.source] || v.lead.source || "",
  ]);
  const csv = [head, ...lines].map((l) => l.map((x) => `"${(typeof x === "number" ? String(x).replace(".", ",") : String(x ?? "")).replace(/"/g, '""')}"`).join(";")).join("\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `marcacoes-${label}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function MarcacoesView({ brand, onOpenInAgenda, onNew }) {
  const [filterParam, setFilter] = useUrlState("filtro", "proximas");
  const filter = FILTERS.some(([k]) => k === filterParam) ? filterParam : "proximas";
  const [search, setSearch] = useState("");
  const [staffId, setStaffId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const listQuery = useAppointmentList(brand.id, filter);

  const staticsQuery = useQuery({
    queryKey: ["agenda_statics_light", brand.id],
    queryFn: async () => {
      const [{ data: staff }, { data: services }] = await Promise.all([
        supabase.from("booking_staff").select("id, name, status").eq("brand_id", brand.id).order("created_at"),
        supabase.from("booking_services").select("id, name, status").eq("brand_id", brand.id).order("sort_order"),
      ]);
      return { staff: (staff || []).filter((s) => s.status !== "archived"), services: (services || []).filter((s) => s.status !== "archived") };
    },
  });
  const staff = staticsQuery.data?.staff || [];
  const services = staticsQuery.data?.services || [];

  const visits = useMemo(() => {
    const rows = (listQuery.data || []).filter((r) => !(r.status === "cancelled" && r.deposit_status === "failed" && filter !== "desmarcadas"));
    const term = search.trim().toLowerCase();
    return toVisits(rows).filter((v) => {
      if (staffId && !v.parts.some((p) => p.staff_id === staffId)) return false;
      if (serviceId && !v.parts.some((p) => p.service_id === serviceId || (p.extra_services || []).some((x) => x?.id === serviceId))) return false;
      if (term && ![v.lead.customer_name, v.lead.customer_phone, v.lead.customer_email].some((x) => String(x || "").toLowerCase().includes(term))) return false;
      return true;
    });
  }, [listQuery.data, search, staffId, serviceId, filter]);

  const days = useMemo(() => {
    const out = [];
    for (const v of visits) {
      const k = dayKey(v.start);
      let d = out[out.length - 1];
      if (!d || d.key !== k) { d = { key: k, date: v.start, visits: [] }; out.push(d); }
      d.visits.push(v);
    }
    return out;
  }, [visits]);

  const chip = (on) => ({ ...sans, fontSize: 13.5, fontWeight: 700, borderRadius: 999, padding: "6px 13px", cursor: "pointer", border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.boss : c.folha, color: on ? c.onBoss : c.ink, whiteSpace: "nowrap" });
  const statusTone = (s) => (s === "pending_payment" || s === "no_show" ? c.amber : s === "cancelled" ? c.rose : s === "completed" ? c.sage : c.ink);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={{ ...sans, fontSize: 13.5, color: c.mist, flex: "1 1 260px" }}>Todas as marcações numa lista. Clica numa para abrir na agenda. Importar uma agenda antiga passou para Configurar.</div>
        <button type="button" onClick={() => downloadCsv(visits, FILTERS.find(([k]) => k === filter)?.[0] || "lista")} disabled={!visits.length} style={{ ...btnGhost, padding: "6px 12px" }}><Download size={14} /> Exportar</button>
        <button type="button" onClick={onNew} style={{ ...btnPrimary, padding: "6px 14px" }}><Plus size={14} /> Nova marcação</button>
      </div>

      <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2 }}>
        {FILTERS.map(([key, label]) => <button key={key} type="button" onClick={() => setFilter(key)} style={chip(filter === key)}>{label}</button>)}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
        <label style={{ position: "relative", display: "block" }}>
          <Search size={15} color={c.mist} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)" }} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Pesquisar cliente" style={{ ...inputStyle, paddingLeft: 32 }} aria-label="Pesquisar cliente" />
        </label>
        <select value={staffId} onChange={(e) => setStaffId(e.target.value)} style={inputStyle} aria-label="Profissional">
          <option value="">Todas as profissionais</option>
          {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} style={inputStyle} aria-label="Serviço">
          <option value="">Todos os serviços</option>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>

      {listQuery.isLoading ? (
        <div style={{ ...sans, fontSize: 14, color: c.mist, padding: 20 }}>A carregar…</div>
      ) : !days.length ? (
        <div style={{ ...sans, fontSize: 14, color: c.mist, background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 24, textAlign: "center" }}>Nada aqui.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {days.map((d) => (
            <div key={d.key} style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "10px 14px", borderBottom: `1px solid ${c.line}` }}>
                <span style={{ ...serif, fontSize: 15.5, color: c.ink }}>{cap(d.date.toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long", year: d.date.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined }))}</span>
                <span style={{ ...sans, fontSize: 12.5, color: c.mist }}>{d.visits.length} {d.visits.length === 1 ? "marcação" : "marcações"}</span>
              </div>
              <div className="bb-booking-list">
                {d.visits.map((v) => (
                  <button
                    key={v.key}
                    type="button"
                    onClick={() => onOpenInAgenda(v.lead.id)}
                    className="bb-booking-row"
                    style={{ ...sans, display: "grid", gridTemplateColumns: "96px minmax(120px, 1.2fr) minmax(160px, 2fr) minmax(100px, 1fr) 120px", gap: 10, alignItems: "start", width: "100%", textAlign: "left", background: "none", border: "none", borderTop: `1px solid ${c.line}`, padding: "10px 14px", cursor: "pointer", color: c.ink, fontSize: 14 }}
                  >
                    <span className="bb-br-time" style={{ color: c.mist }}>{hhmm(v.start)} às {hhmm(v.end)}</span>
                    <span className="bb-br-name" style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis" }}>{v.lead.customer_name}</span>
                    <span className="bb-br-services">
                      {v.parts.map((p) => (
                        <span key={p.id} style={{ display: "block" }}>
                          {apptServicesLabel(p) || "Serviço"}<span style={{ color: c.mist }}>{p.booking_staff?.name ? `, ${p.booking_staff.name}` : ""}{v.parts.length > 1 ? `, ${hhmm(new Date(p.starts_at))}` : ""}</span>
                        </span>
                      ))}
                    </span>
                    <span className="bb-br-pay" style={{ color: c.mist }}>{paymentLabel(v)}</span>
                    <span className="bb-br-status" style={{ color: statusTone(v.lead.status), fontWeight: 700 }}>{STATUS_LABEL[v.lead.status] || v.lead.status}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
          {(listQuery.data || []).length >= 1500 && <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>Mostra as primeiras 1500. Use os filtros para ver menos.</div>}
        </div>
      )}
      <style>{`
        .bb-booking-list { container-type: inline-size; }
        @container (max-width: 640px) {
          .bb-booking-row { grid-template-columns: 1fr auto !important; gap: 2px 10px !important; }
          .bb-br-time { grid-column: 1; grid-row: 1; }
          .bb-br-status { grid-column: 2; grid-row: 1; text-align: right; }
          .bb-br-name { grid-column: 1 / -1; grid-row: 2; }
          .bb-br-services { grid-column: 1 / -1; grid-row: 3; }
          .bb-br-pay { grid-column: 1 / -1; grid-row: 4; }
        }
      `}</style>
    </div>
  );
}
