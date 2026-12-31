import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, serif, display } from "../../shared/theme.jsx";
import { Check, ChevronRight } from "lucide-react";
import { useBrandSignals, signalsFor, brandTodo } from "./brandSignals.js";
import { moduleVisible, CLIENT_ROLES } from "./navAreas.js";

/* ---------------------------------------------------------
   HOJE (agência): todas as marcas, primeiro as que precisam de ti.
   Junta o antigo Painel Global e o Centro de Comando (agenda e tarefas
   ficam por baixo, em `agenda`).
--------------------------------------------------------- */

const card = { background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3 };
const h2 = { ...serif, fontWeight: 400, fontSize: 21, margin: 0, color: c.ink };

function useNewClients(enabled) {
  return useQuery({
    queryKey: ["new_clients_summary"],
    enabled,
    staleTime: 120_000,
    queryFn: async () => {
      const count = async (q) => {
        try { const { count: n, error } = await q; return error ? 0 : n || 0; } catch { return 0; }
      };
      const [proposals, contracts] = await Promise.all([
        count(supabase.from("proposals").select("id", { count: "exact", head: true }).eq("status", "sent")),
        count(supabase.from("contracts").select("id", { count: "exact", head: true }).eq("status", "sent")),
      ]);
      return { proposals, contracts };
    },
  });
}

function Pill({ on, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      style={{ ...sans, minHeight: 40, padding: "0 14px", borderRadius: 999, cursor: "pointer", fontSize: 14, fontWeight: 700,
        border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.boss : c.folha, color: on ? c.onBoss : c.mist }}>
      {children}
    </button>
  );
}

export default function AgencyToday({ brands, session, onOpenBrand, onNavigate, agenda }) {
  const isClient = CLIENT_ROLES.includes(session.role);
  const signalsQ = useBrandSignals(true);
  const newClients = useNewClients(!isClient);
  const [onlyNeeds, setOnlyNeeds] = useState(true);

  const rows = brands.map((b) => {
    const s = signalsFor(signalsQ.data, b.id);
    const todo = brandTodo(s, isClient).filter((t) => moduleVisible(t.module, b, session.role));
    return { b, s, todo };
  });
  const needing = rows.filter((r) => r.todo.length).sort((a, z) => z.todo.filter((t) => t.tone === "erro").length - a.todo.filter((t) => t.tone === "erro").length);
  const shown = onlyNeeds ? needing : [...needing, ...rows.filter((r) => !r.todo.length)];
  const overdue = rows.reduce((n, r) => n + r.s.overdueInvoices, 0);
  const firstName = (session.name || "").split(" ")[0];

  return (
    <div className="bb-page" style={{ padding: "8px 40px 60px", maxWidth: 1280 }}>
      <h1 style={{ ...display, fontSize: 30, color: c.ink, margin: 0 }}>Hoje</h1>
      <div style={{ ...sans, fontSize: 14.5, color: c.mist, marginTop: 4 }}>
        {firstName ? `Olá, ${firstName}. ` : ""}Todas as marcas, primeiro as que precisam de ti. Clica numa marca para entrar.
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "var(--bb-split, minmax(0, 1fr) 320px)", gap: 16, marginTop: 16, alignItems: "start" }}>
        <section style={card}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "12px 16px", borderBottom: `1px solid ${c.line}` }}>
            <h2 style={h2}>Marcas</h2>
            <div style={{ display: "flex", gap: 6 }}>
              <Pill on={onlyNeeds} onClick={() => setOnlyNeeds(true)}>Precisam de mim, {needing.length}</Pill>
              <Pill on={!onlyNeeds} onClick={() => setOnlyNeeds(false)}>Todas, {brands.length}</Pill>
            </div>
          </div>
          {signalsQ.isLoading && <div style={{ ...sans, padding: 16, color: c.mist }}>A ver o que há…</div>}
          {!signalsQ.isLoading && shown.length === 0 && (
            <div style={{ ...sans, display: "flex", alignItems: "center", gap: 8, padding: 16, color: c.sage, fontWeight: 700, fontSize: 15 }}>
              <Check size={18} /> {brands.length ? "Nenhuma marca precisa de ti agora." : "Ainda não há marcas."}
            </div>
          )}
          {shown.map(({ b, s, todo }) => (
            <button key={b.id} type="button" onClick={() => onOpenBrand(b.id)}
              style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 14px", width: "100%", padding: "12px 16px", background: "none", border: "none", borderBottom: `1px solid ${c.line}`, textAlign: "left", cursor: "pointer", color: c.ink }}>
              <span style={{ flex: "none", width: 36, height: 36, borderRadius: 3, background: c.boss, color: c.onBoss, display: "inline-flex", alignItems: "center", justifyContent: "center", ...serif, fontSize: 16 }}>{b.initial}</span>
              <span style={{ flex: "1 1 180px", minWidth: 0 }}>
                <span style={{ ...sans, display: "block", fontSize: 15.5, fontWeight: 700 }}>{b.name}</span>
                <span style={{ ...sans, fontSize: 13.5, color: c.mist }}>
                  Esta semana: {s.weekBookings ? `${s.weekBookings} marcações` : "sem marcações"}, {s.weekContents} {s.weekContents === 1 ? "publicação" : "publicações"}
                </span>
              </span>
              <span style={{ flex: "2 1 260px", display: "flex", flexWrap: "wrap", gap: 6 }}>
                {todo.map((t) => (
                  <span key={t.key} style={{ ...sans, padding: "3px 10px", borderRadius: 999, fontSize: 13, fontWeight: 700,
                    background: t.tone === "erro" ? c.roseSoft : c.amberSoft, color: t.tone === "erro" ? c.rose : c.amber }}>{t.short}</span>
                ))}
                {!todo.length && <span style={{ ...sans, display: "inline-flex", alignItems: "center", gap: 4, fontSize: 13.5, fontWeight: 700, color: c.sage }}><Check size={14} /> Em dia</span>}
              </span>
              <ChevronRight size={18} color={c.mist} style={{ flex: "none" }} />
            </button>
          ))}
        </section>

        {!isClient && (
          <section style={{ ...card, padding: "14px 16px" }}>
            <h2 style={{ ...h2, marginBottom: 8 }}>Clientes novos</h2>
            {[
              ["Propostas à espera de resposta", newClients.data?.proposals, "clientes-novos"],
              ["Contratos por assinar", newClients.data?.contracts, "contratos"],
              ["Faturas atrasadas", overdue, null],
            ].map(([label, n, go]) => (
              <button key={label} type="button" disabled={!go} onClick={() => go && onNavigate(go)}
                style={{ ...sans, display: "flex", justifyContent: "space-between", width: "100%", padding: "9px 0", background: "none", border: "none", borderBottom: `1px solid ${c.line}`, fontSize: 14.5, color: c.ink, cursor: go ? "pointer" : "default", textAlign: "left" }}>
                <span>{label}</span><b>{n ?? "…"}</b>
              </button>
            ))}
          </section>
        )}
      </div>

      {agenda && (
        <>
          <h2 style={{ ...h2, margin: "26px 0 10px" }}>Agenda e tarefas</h2>
          {agenda}
        </>
      )}
    </div>
  );
}
