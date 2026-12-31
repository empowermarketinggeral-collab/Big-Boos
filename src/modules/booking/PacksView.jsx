import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, serif } from "../../shared/theme.jsx";
import { money, apptServicesLabel } from "./publicBooking.js";
import { useUrlState } from "../../shared/urlState.js";
import { PacksSection } from "./ClientAppAdmin.jsx";
import { ReferralSection } from "./ReferralAdmin.jsx";

/* ---------------------------------------------------------
   PACKS E INDICAÇÕES — packs das clientes e à venda, sinais pagos
   ao marcar e o programa de indicações (Amigas). Só lê as mesmas
   tabelas de sempre; as ações continuam nos painéis de sempre.
--------------------------------------------------------- */

const PARTS = [["packs", "Packs"], ["sinais", "Sinais"], ["amigas", "Amigas"]];

function Stat({ label, value, tone }) {
  return (
    <div style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "10px 14px", minWidth: 0 }}>
      <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>{label}</div>
      <div style={{ ...serif, fontSize: 20, color: tone || c.ink }}>{value}</div>
    </div>
  );
}

function PacksPart({ brand, services }) {
  const query = useQuery({
    queryKey: ["client_packs", brand.id, "stats"],
    queryFn: async () => {
      const { data, error } = await supabase.from("client_packs").select("id, sessions_total, sessions_used, status, expires_at, price_paid, purchased_at, created_at").eq("brand_id", brand.id).limit(2000);
      if (error) throw error;
      return data || [];
    },
  });
  const stats = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const list = query.data || [];
    const live = list.filter((p) => p.status === "active" && p.sessions_used < p.sessions_total && (!p.expires_at || new Date(p.expires_at) > now));
    const sold = list.filter((p) => p.status === "active" && new Date(p.purchased_at || p.created_at) >= monthStart);
    return {
      active: live.length,
      sessions: live.reduce((sum, p) => sum + (p.sessions_total - p.sessions_used), 0),
      ending: live.filter((p) => p.expires_at && new Date(p.expires_at) < monthEnd).length,
      soldValue: sold.reduce((sum, p) => sum + (Number(p.price_paid) || 0), 0),
      soldCount: sold.length,
    };
  }, [query.data]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
        <Stat label="Packs ativos" value={stats.active} />
        <Stat label="Sessões por usar" value={stats.sessions} />
        <Stat label="Acabam este mês" value={stats.ending} tone={stats.ending ? c.amber : undefined} />
        <Stat label="Vendido este mês" value={stats.soldCount ? `${money(stats.soldValue)} (${stats.soldCount})` : money(0)} />
      </div>
      <div style={{ maxWidth: 720 }}>
        <PacksSection brand={brand} services={services} />
      </div>
    </div>
  );
}

const DEPOSIT_LABEL = { paid: "Pago", pending: "Por pagar", failed: "Não pago" };

function SinaisPart({ brand }) {
  const query = useQuery({
    queryKey: ["booking_list", brand.id, "sinais"],
    queryFn: async () => {
      const since = new Date(Date.now() - 120 * 86400000);
      const { data, error } = await supabase.from("booking_appointments")
        .select("id, customer_name, starts_at, created_at, status, deposit_status, deposit_amount, extra_services, booking_services(name)")
        .eq("brand_id", brand.id).in("deposit_status", ["paid", "pending", "failed"]).gte("created_at", since.toISOString())
        .order("created_at", { ascending: false }).limit(500);
      if (error) throw error;
      return data || [];
    },
  });
  const list = query.data || [];
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const received = list.filter((a) => a.deposit_status === "paid" && new Date(a.created_at) >= monthStart);
  const pending = list.filter((a) => a.deposit_status === "pending" && a.status === "pending_payment");
  const failed = list.filter((a) => a.deposit_status === "failed" && new Date(a.created_at) >= monthStart);
  const cell = { ...sans, fontSize: 14, color: c.ink, padding: "9px 12px", borderTop: `1px solid ${c.line}`, textAlign: "left", verticalAlign: "top" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
        <Stat label="Recebidos este mês" value={money(received.reduce((s, a) => s + (Number(a.deposit_amount) || 0), 0))} />
        <Stat label="Por pagar agora" value={pending.length} tone={pending.length ? c.amber : undefined} />
        <Stat label="Não pagos este mês" value={failed.length} />
      </div>
      <div style={{ ...sans, fontSize: 13.5, color: c.mist, lineHeight: 1.5 }}>
        Os sinais são pagos pelo Stripe da marca (ou, sem ele, pelo da agência). Uma marcação com o sinal por pagar há mais de 35 minutos é desmarcada sozinha e o horário fica livre. Devoluções fazem-se no Stripe.
      </div>
      <div style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 520 }}>
          <thead>
            <tr>
              {["Marcação", "Cliente", "Serviço", "Sinal", "Estado"].map((h) => <th key={h} style={{ ...cell, borderTop: "none", fontSize: 12.5, color: c.mist, fontWeight: 700 }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {list.map((a) => (
              <tr key={a.id}>
                <td style={cell}>{new Date(a.starts_at).toLocaleString("pt-PT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                <td style={cell}>{a.customer_name}</td>
                <td style={cell}>{apptServicesLabel(a)}</td>
                <td style={cell}>{money(a.deposit_amount)}</td>
                <td style={{ ...cell, color: a.deposit_status === "paid" ? c.sage : a.deposit_status === "pending" ? c.amber : c.mist, fontWeight: 700 }}>{DEPOSIT_LABEL[a.deposit_status]}</td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={5} style={{ ...cell, color: c.mist, textAlign: "center" }}>{query.isLoading ? "A carregar…" : "Sem sinais nos últimos 4 meses."}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function PacksView({ brand, services }) {
  const [part, setPart] = useUrlState("parte", "packs");
  const current = PARTS.some(([k]) => k === part) ? part : "packs";
  const chip = (on) => ({ ...sans, fontSize: 13.5, fontWeight: 700, borderRadius: 999, padding: "6px 14px", cursor: "pointer", border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.boss : c.folha, color: on ? c.onBoss : c.ink });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {PARTS.map(([k, label]) => <button key={k} type="button" onClick={() => setPart(k)} style={chip(current === k)}>{label}</button>)}
      </div>
      {current === "packs" && <PacksPart brand={brand} services={services} />}
      {current === "sinais" && <SinaisPart brand={brand} />}
      {current === "amigas" && <div style={{ maxWidth: 720 }}><ReferralSection brand={brand} /></div>}
    </div>
  );
}
