import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, serif } from "../../shared/theme.jsx";
import { Check, MessageCircle, Image as ImageIcon, Euro, AlertTriangle, Sparkles, Film } from "lucide-react";
import { useBrandSignals, signalsFor, brandTodo, lisbonYmd, lisbonTime } from "./brandSignals.js";
import { moduleVisible, CLIENT_ROLES } from "./navAreas.js";

/* ---------------------------------------------------------
   INÍCIO DA MARCA: o que precisa de ti hoje e como vai o mês.
--------------------------------------------------------- */

const ICONS = { conversas: MessageCircle, alteracoes: ImageIcon, aprovar: ImageIcon, fatura: Euro, twilio: AlertTriangle, criativos: Sparkles };
const card = { background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "14px 16px" };
const h2 = { ...serif, fontWeight: 400, fontSize: 21, margin: 0, color: c.ink };
const linkBtn = { ...sans, background: "none", border: "none", padding: 0, cursor: "pointer", color: c.bossText, fontSize: 14, fontWeight: 700 };

function useMonthStats(brandId, isClient) {
  return useQuery({
    queryKey: ["brand_month", brandId, isClient],
    staleTime: 120_000,
    queryFn: async () => {
      const ymd = lisbonYmd();
      const monthStart = `${ymd.slice(0, 7)}-01T00:00:00Z`;
      const count = async (q) => {
        try { const { count: n, error } = await q; return error ? null : n; } catch { return null; }
      };
      const [bookings, contacts, plans] = await Promise.all([
        count(supabase.from("booking_appointments").select("id", { count: "exact", head: true }).eq("brand_id", brandId)
          .gte("starts_at", monthStart).neq("status", "cancelled")),
        isClient ? null : count(supabase.from("contacts").select("id", { count: "exact", head: true }).eq("brand_id", brandId).gte("created_at", monthStart)),
        supabase.from("action_plans").select("title, status, goals, sort_order, created_at").eq("brand_id", brandId).eq("status", "active")
          .order("sort_order", { ascending: true, nullsFirst: false }).order("created_at").then(({ data }) => data || [], () => []),
      ]);
      const plan = plans.find((p) => (p.goals || []).some((g) => !g.completed)) || plans[0] || null;
      return { bookings, contacts, plan };
    },
  });
}

export default function BrandHome({ brand, session, onOpen }) {
  const isClient = CLIENT_ROLES.includes(session.role);
  const signalsQ = useBrandSignals(true);
  const s = signalsFor(signalsQ.data, brand.id);
  const todo = brandTodo(s, isClient).filter((t) => moduleVisible(t.module, brand, session.role));
  const month = useMonthStats(brand.id, isClient);
  const m = month.data;
  const canSee = (key) => moduleVisible(key, brand, session.role);

  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "var(--bb-split, minmax(0, 1fr) 340px)", gap: 16, alignItems: "start" }}>
        <section style={{ ...card, padding: 0 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, padding: "14px 16px 10px", borderBottom: `1px solid ${c.line}` }}>
            <h2 style={h2}>Precisa de ti</h2>
            {!signalsQ.isLoading && <span style={{ ...sans, fontSize: 14, fontWeight: 700, color: c.mist }}>{todo.length ? `${todo.length} ${todo.length === 1 ? "coisa" : "coisas"}` : "Tudo feito"}</span>}
          </div>
          {signalsQ.isLoading && <div style={{ ...sans, padding: 16, color: c.mist, fontSize: 14.5 }}>A ver o que há…</div>}
          {!signalsQ.isLoading && todo.length === 0 && (
            <div style={{ ...sans, display: "flex", alignItems: "center", gap: 8, padding: 16, color: c.sage, fontWeight: 700, fontSize: 15 }}>
              <Check size={18} /> Está tudo em dia nesta marca.
            </div>
          )}
          {todo.map((t) => {
            const Icon = ICONS[t.key] || AlertTriangle;
            return (
              <div key={t.key} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px", padding: "12px 16px", borderBottom: `1px solid ${c.line}` }}>
                <span style={{ flex: "none", width: 36, height: 36, borderRadius: 3, background: t.tone === "erro" ? c.roseSoft : c.amberSoft, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                  <Icon size={18} color={t.tone === "erro" ? c.rose : c.amber} />
                </span>
                <span style={{ flex: "1 1 220px", minWidth: 0 }}>
                  <span style={{ ...sans, display: "block", fontSize: 15, fontWeight: 700, color: c.ink }}>{t.title}</span>
                  <span style={{ ...sans, fontSize: 13.5, color: c.mist }}>{t.sub}</span>
                </span>
                <button type="button" onClick={() => onOpen(t.module)}
                  style={{ ...sans, minHeight: 40, padding: "0 14px", borderRadius: 6, border: `1px solid ${c.lineStrong}`, background: c.folha, color: c.ink, fontSize: 14, fontWeight: 700, cursor: "pointer" }}>
                  {t.action}
                </button>
              </div>
            );
          })}
        </section>

        <section style={card}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, marginBottom: 6 }}>
            <h2 style={h2}>Hoje</h2>
            {canSee("agendamento") && <button type="button" onClick={() => onOpen("agendamento")} style={linkBtn}>Ver a agenda</button>}
          </div>
          {s.today.length === 0 && s.todayContents.length === 0 && (
            <div style={{ ...sans, fontSize: 14.5, color: c.mist, padding: "6px 0" }}>Nada marcado para hoje.</div>
          )}
          {s.today.length > 0 && <div style={{ ...sans, fontSize: 15, fontWeight: 700, color: c.ink, margin: "4px 0" }}>{s.today.length} {s.today.length === 1 ? "marcação" : "marcações"}</div>}
          {s.today.slice(0, 6).map((b) => (
            <div key={b.id} style={{ display: "flex", gap: 10, padding: "8px 0", borderBottom: `1px solid ${c.line}`, ...sans }}>
              <b style={{ flex: "none", width: 48, fontSize: 14.5, color: c.ink }}>{lisbonTime(b.starts_at)}</b>
              <span style={{ minWidth: 0 }}>
                <b style={{ display: "block", fontSize: 14.5, color: c.ink }}>{b.customer_name}</b>
                <span style={{ fontSize: 13.5, color: c.mist }}>{[b.booking_services?.name, b.booking_staff?.name && `com ${b.booking_staff.name}`].filter(Boolean).join(", ")}</span>
              </span>
            </div>
          ))}
          {s.today.length > 6 && <div style={{ ...sans, fontSize: 13.5, color: c.mist, paddingTop: 6 }}>E mais {s.today.length - 6}.</div>}
          {s.todayContents.map((p) => (
            <div key={p.id} style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 10, ...sans }}>
              <Film size={18} color={c.bossText} style={{ flex: "none" }} />
              <span style={{ minWidth: 0 }}>
                <b style={{ display: "block", fontSize: 14.5, color: c.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {p.type === "reel" ? "Reel" : "Publicação"}{p.title || p.caption ? `: ${(p.title || p.caption).slice(0, 50)}` : ""}
                </b>
                <span style={{ fontSize: 13.5, fontWeight: 700, color: p.approval_status === "approved" ? c.sage : p.approval_status === "rejected" ? c.rose : c.amber }}>
                  {p.approval_status === "approved" ? "Aprovada" : p.approval_status === "rejected" ? "Pedido de alteração" : "À espera de aprovação"}
                </span>
              </span>
            </div>
          ))}
        </section>
      </div>

      <h2 style={{ ...h2, margin: "20px 0 8px" }}>Este mês</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
        {canSee("agendamento") && (
          <button type="button" onClick={() => onOpen("agendamento")} style={{ ...card, textAlign: "left", cursor: "pointer" }}>
            <span style={{ ...sans, fontSize: 13.5, color: c.mist }}>Marcações este mês</span>
            <b style={{ ...sans, display: "block", fontSize: 22, color: c.ink }}>{m?.bookings ?? "…"}</b>
            <span style={{ ...sans, fontSize: 13.5, color: c.mist }}>Esta semana: {s.weekBookings}</span>
          </button>
        )}
        {!isClient && (
          <button type="button" onClick={() => onOpen("crm")} style={{ ...card, textAlign: "left", cursor: "pointer" }}>
            <span style={{ ...sans, fontSize: 13.5, color: c.mist }}>Contactos novos este mês</span>
            <b style={{ ...sans, display: "block", fontSize: 22, color: c.ink }}>{m?.contacts ?? "…"}</b>
            <span style={{ ...sans, fontSize: 13.5, color: c.mist }}>No CRM</span>
          </button>
        )}
        {canSee("conteudos") && (
          <button type="button" onClick={() => onOpen("conteudos")} style={{ ...card, textAlign: "left", cursor: "pointer" }}>
            <span style={{ ...sans, fontSize: 13.5, color: c.mist }}>Publicações esta semana</span>
            <b style={{ ...sans, display: "block", fontSize: 22, color: c.ink }}>{s.weekContents}</b>
            <span style={{ ...sans, fontSize: 13.5, color: c.mist }}>{s.pendingApproval ? `${s.pendingApproval} por aprovar` : "Nenhuma por aprovar"}</span>
          </button>
        )}
        {canSee("plano") && m?.plan && (
          <button type="button" onClick={() => onOpen("plano")} style={{ ...card, textAlign: "left", cursor: "pointer" }}>
            <span style={{ ...sans, fontSize: 13.5, color: c.mist }}>Prioridade do Mapa em curso</span>
            <b style={{ ...sans, display: "block", fontSize: 16, color: c.ink, margin: "2px 0" }}>{m.plan.title}</b>
            <span style={{ ...sans, fontSize: 13.5, color: c.mist }}>
              {(m.plan.goals || []).filter((g) => g.completed).length} de {(m.plan.goals || []).length} tarefas feitas
            </span>
          </button>
        )}
      </div>
    </>
  );
}
