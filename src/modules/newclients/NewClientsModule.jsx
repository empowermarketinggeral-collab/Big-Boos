import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, Plus, Trash2, X } from "lucide-react";
import { supabase, invokeFunction } from "../../lib/supabaseClient.js";
import { c, sans, serif, display, inputStyle, btnPrimary, btnGhost, Modal } from "../../shared/theme.jsx";
import { useUrlState } from "../../shared/urlState.js";
import { mapProductRow, proposalPrice } from "../../shared/pricing.js";
import { useAgencyId } from "../contracts/contractsData.js";
import { STARTER_HTML } from "../contracts/ContractsModule.jsx";

/* ---------------------------------------------------------
   CLIENTES NOVOS — reunião, proposta, contrato e criar a marca, num só
   caminho (plano de simplificação, parte 8; migração 125).
   Cada cliente novo é uma linha de new_clients com a fase e as ligações
   à reunião (meetings), à proposta (proposals), ao contrato (contracts)
   e à marca criada. As listas de sempre (Reuniões, Propostas, Contratos)
   continuam a abrir pelos links no fim da página e pelo URL.
--------------------------------------------------------- */

const STEPS = [
  { key: "reuniao", label: "Reunião" },
  { key: "proposta", label: "Proposta" },
  { key: "contrato", label: "Contrato" },
  { key: "marca", label: "Criar a marca" },
];
const STEP_INDEX = { reuniao: 0, proposta: 1, contrato: 2, marca: 3, ganho: 4 };
const PERIODS = { mes: "por mês", ano: "por ano", unico: "pagamento único" };
const DEFAULT_PHASES = [
  { title: "Diagnóstico", description: "Perceber onde a marca está hoje e o que trava o crescimento." },
  { title: "Estratégia", description: "Definir a posição, o plano e as prioridades." },
  { title: "Execução", description: "Pôr o plano em prática." },
  { title: "Acompanhamento", description: "Relatório todos os meses e ajustes com base nos resultados." },
];

const SELECT = `id, agency_id, business_name, person_name, email, phone, stage, meeting_at, lost_reason, won_at, created_at, updated_at,
  meeting_id, proposal_id, contract_id, brand_id,
  meetings(id, sector, how_arrived, relevant_data),
  proposals(id, slug, status, phases, services, total_cents, period, view_count, last_viewed_at, accepted_at, accepted_by_name),
  contracts(id, title, status, sent_at, agency_signed_at, counterparty_signed_at, counterparty_name),
  brands(id, name)`;

const euro = (cents) => new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", minimumFractionDigits: cents % 100 ? 2 : 0 }).format((cents || 0) / 100);
const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-PT", { day: "numeric", month: "long" }) : "");
const dateTime = (iso) => (iso ? new Date(iso).toLocaleString("pt-PT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "");
const daysSince = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
const relDay = (iso) => {
  const d = daysSince(iso);
  if (d === 0) return `hoje às ${new Date(iso).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}`;
  if (d === 1) return "ontem";
  return `há ${d} dias`;
};
const toLocalInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const slugify = (text) => (text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const esc = (text) => String(text || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const valueLine = (p) => (p?.total_cents != null ? `${euro(p.total_cents)} ${PERIODS[p.period] || ""}`.trim() : "");

// O que diz o cartão de cada cliente, conforme a fase.
function cardLine(cl) {
  const p = cl.proposals;
  const ct = cl.contracts;
  if (cl.stage === "reuniao") {
    if (!cl.meeting_at) return { text: "Falta marcar a reunião", tone: "amber" };
    const past = new Date(cl.meeting_at) < new Date();
    return { text: past ? `Reunião feita a ${shortDate(cl.meeting_at)}` : `Reunião ${dateTime(cl.meeting_at)}`, tone: past ? "amber" : "info" };
  }
  if (cl.stage === "proposta") {
    if (!p) return { text: "Falta fazer a proposta", tone: "amber" };
    if (p.status === "accepted") return { text: `Aceite ${p.accepted_at ? `a ${shortDate(p.accepted_at)}` : ""}`.trim(), tone: "sage" };
    if (p.status === "draft") return { text: p.total_cents == null ? "Rascunho, falta o preço" : "Rascunho, falta enviar", tone: "amber" };
    if (p.view_count > 0) return { text: `Vista ${p.view_count === 1 ? "1 vez" : `${p.view_count} vezes`}, a última ${relDay(p.last_viewed_at)}`, tone: "info" };
    return { text: "Enviada, ainda não foi vista", tone: "info" };
  }
  if (cl.stage === "contrato") {
    if (!ct) return { text: "Falta fazer o contrato", tone: "amber" };
    if (ct.status === "signed") return { text: `Assinado ${ct.counterparty_signed_at ? `a ${shortDate(ct.counterparty_signed_at)}` : ""}`.trim(), tone: "sage" };
    if (ct.status === "sent") return { text: `À espera da assinatura há ${daysSince(ct.sent_at)} dias`, tone: "amber" };
    if (ct.status === "cancelled") return { text: "Contrato cancelado", tone: "rose" };
    return { text: "Rascunho do contrato", tone: "amber" };
  }
  if (cl.stage === "marca") return { text: "Falta criar a marca", tone: "info" };
  return { text: "", tone: "info" };
}
const TONE = () => ({ info: c.bossText, amber: c.amber, sage: c.sage, rose: c.rose });

function useNewClients(agencyId) {
  return useQuery({
    queryKey: ["new_clients", agencyId],
    enabled: !!agencyId,
    queryFn: async () => {
      const { data, error } = await supabase.from("new_clients").select(SELECT).eq("agency_id", agencyId).order("updated_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
    retry: (count, error) => error?.code !== "42P01" && count < 2,
  });
}

function useServices(agencyId) {
  return useQuery({
    queryKey: ["pricing_services", agencyId],
    enabled: !!agencyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("pricing_calculations")
        .select("id, pricing_type, name, inputs, cost_lines, deliverables, margin_pct, exclusivity, current_price_practiced, created_at")
        .eq("agency_id", agencyId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data || []).map((row) => {
        const product = mapProductRow(row);
        return { id: row.id, name: row.name, detail: row.pricing_type === "recorrente" ? "Por mês" : "", price_cents: proposalPrice(product) };
      });
    },
  });
}

// Propostas e contratos ainda sem cliente novo (para ligar os que já existem).
function useUnlinked(agencyId, table, enabled) {
  return useQuery({
    queryKey: ["new_clients_unlinked", table, agencyId],
    enabled: !!agencyId && enabled,
    queryFn: async () => {
      const cols = table === "proposals" ? "id, client_name, status, created_at" : "id, title, status, created_at";
      const { data, error } = await supabase.from(table).select(cols).eq("agency_id", agencyId).order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return data || [];
    },
  });
}

function useClientWrite(agencyId) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["new_clients", agencyId] });
  const update = useMutation({
    mutationFn: async ({ id, patch }) => {
      const { error } = await supabase.from("new_clients").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
  return { update, refresh, qc };
}

const label = { ...sans, fontSize: 13, color: c.mist, marginBottom: 5, display: "block" };
const card = { background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3 };

export default function NewClientsModule({ session, onOpenContract, onOpenBrand, onGoTo }) {
  const agencyQuery = useAgencyId(session);
  const agencyId = agencyQuery.data;
  const clientsQuery = useNewClients(agencyId);
  const [selected, setSelected] = useUrlState("cliente", "");
  const [adding, setAdding] = useState(false);
  const [showClosed, setShowClosed] = useState(false);

  const clients = clientsQuery.data || [];
  const open = clients.filter((cl) => STEP_INDEX[cl.stage] != null && cl.stage !== "ganho");
  const closed = clients.filter((cl) => cl.stage === "ganho" || cl.stage === "perdido");
  const current = clients.find((cl) => cl.id === selected) || null;

  const now = new Date();
  const waiting = open.filter((cl) => cl.stage === "proposta" && cl.proposals?.status === "sent");
  const monthly = open.filter((cl) => cl.stage === "proposta" && cl.proposals?.period === "mes").reduce((sum, cl) => sum + (cl.proposals?.total_cents || 0), 0);
  const wonThisMonth = clients.filter((cl) => cl.won_at && new Date(cl.won_at).getMonth() === now.getMonth() && new Date(cl.won_at).getFullYear() === now.getFullYear());
  const monthName = now.toLocaleDateString("pt-PT", { month: "long" });

  const missing = clientsQuery.error?.code === "42P01";

  return (
    <div className="bb-page" style={{ padding: "8px 40px 60px", maxWidth: 1280 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap", margin: "12px 0 18px" }}>
        <div style={{ minWidth: 0, flex: "1 1 320px" }}>
          <h1 style={{ ...display, fontSize: 30, color: c.ink, margin: "0 0 6px" }}>Clientes novos</h1>
          <div style={{ ...sans, fontSize: 15, color: c.mist }}>Reunião, proposta, contrato e marca criada, num só caminho. Clica num cliente para avançar os passos.</div>
        </div>
        {!missing && (
          <button type="button" onClick={() => setAdding(true)} style={btnPrimary} disabled={!agencyId}>
            <Plus size={15} /> Novo cliente
          </button>
        )}
      </div>

      {missing && (
        <div style={{ ...card, padding: "18px 20px", ...sans, fontSize: 15, color: c.ink }}>
          Falta correr a migração 125 no Supabase para usar este caminho. Entretanto, as listas de sempre continuam em baixo.
        </div>
      )}
      {clientsQuery.isError && !missing && (
        <div role="alert" style={{ ...sans, fontSize: 14.5, color: c.rose }}>Não foi possível carregar os clientes novos.</div>
      )}

      {!missing && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10, marginBottom: 18 }}>
            <Stat label="Propostas à espera de resposta" value={String(waiting.length)} />
            <Stat label="Em proposta, por mês" value={euro(monthly)} />
            <Stat label={`Clientes ganhos em ${monthName}`} value={String(wonThisMonth.length)} />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10, alignItems: "start" }}>
            {STEPS.map((step) => {
              const list = open.filter((cl) => cl.stage === step.key);
              return (
                <section key={step.key} aria-label={step.label} style={{ background: c.paper, border: `1px solid ${c.line}`, borderRadius: 3, padding: 10, minWidth: 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "2px 4px 8px" }}>
                    <div style={{ ...serif, fontSize: 16, color: c.ink }}>{step.label}</div>
                    <div style={{ ...sans, fontSize: 13, color: c.mist }}>{list.length}</div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {list.length === 0 && <div style={{ ...sans, fontSize: 13.5, color: c.mist, padding: "6px 4px" }}>Ninguém nesta fase.</div>}
                    {list.map((cl) => {
                      const line = cardLine(cl);
                      const on = cl.id === selected;
                      const value = valueLine(cl.proposals);
                      return (
                        <button key={cl.id} type="button" onClick={() => setSelected(on ? "" : cl.id)} aria-pressed={on}
                          style={{ textAlign: "left", cursor: "pointer", background: on ? `color-mix(in srgb, ${c.boss} 10%, ${c.folha})` : c.folha,
                            border: on ? `2px solid ${c.boss}` : `1px solid ${c.lineStrong}`, borderRadius: 3, padding: on ? "9px 11px" : "10px 12px" }}>
                          <div style={{ ...sans, fontSize: 15, fontWeight: 700, color: c.ink }}>{cl.business_name}</div>
                          {cl.person_name && <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>{cl.person_name}</div>}
                          {line.text && <div style={{ ...sans, fontSize: 13.5, color: TONE()[line.tone], marginTop: 6 }}>{line.text}</div>}
                          {value && <div style={{ ...sans, fontSize: 13.5, color: c.ink, marginTop: 4 }}>{value}</div>}
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>

          {current && (
            <ClientPanel key={current.id} client={current} agencyId={agencyId} session={session}
              onClose={() => setSelected("")} onOpenContract={onOpenContract} onOpenBrand={onOpenBrand} />
          )}

          <div style={{ marginTop: 22 }}>
            <button type="button" onClick={() => setShowClosed((v) => !v)} style={{ ...btnGhost, display: "inline-flex" }}>
              {showClosed ? "Esconder ganhos e perdidos" : `Ver ganhos e perdidos (${closed.length})`}
            </button>
            {showClosed && <ClosedList clients={closed} agencyId={agencyId} onSelect={setSelected} onOpenBrand={onOpenBrand} />}
          </div>
        </>
      )}

      <div style={{ ...sans, fontSize: 14, color: c.mist, marginTop: 26, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        As listas de sempre:
        {[["reunioes", "Reuniões"], ["propostas", "Propostas"], ["contratos", "Contratos"]].map(([key, text]) => (
          <button key={key} type="button" onClick={() => onGoTo(key)}
            style={{ ...sans, fontSize: 14, color: c.bossText, background: "none", border: "none", padding: "4px 6px", cursor: "pointer", textDecoration: "underline" }}>
            {text}
          </button>
        ))}
      </div>

      {adding && agencyId && (
        <NewClientModal agencyId={agencyId} session={session} onClose={() => setAdding(false)} onCreated={(id) => { setAdding(false); setSelected(id); }} />
      )}
    </div>
  );
}

function Stat({ label: text, value }) {
  return (
    <div style={{ ...card, padding: "14px 16px" }}>
      <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>{text}</div>
      <div style={{ ...display, fontSize: 26, color: c.ink, marginTop: 4 }}>{value}</div>
    </div>
  );
}

function NewClientModal({ agencyId, session, onClose, onCreated }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ business: "", person: "", email: "", phone: "", when: "", proposalId: "" });
  const [error, setError] = useState("");
  const proposalsQuery = useUnlinked(agencyId, "proposals", true);
  const create = useMutation({
    mutationFn: async () => {
      const proposal = (proposalsQuery.data || []).find((p) => p.id === form.proposalId);
      const row = {
        agency_id: agencyId,
        business_name: form.business.trim() || proposal?.client_name || "",
        person_name: form.person.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        meeting_at: form.when ? new Date(form.when).toISOString() : null,
        stage: proposal ? (proposal.status === "accepted" ? "contrato" : "proposta") : "reuniao",
        proposal_id: proposal?.id || null,
        created_by: session.id || null,
      };
      const { data, error: err } = await supabase.from("new_clients").insert(row).select("id").single();
      if (err) throw err;
      return data.id;
    },
    onSuccess: (id) => { qc.invalidateQueries({ queryKey: ["new_clients", agencyId] }); onCreated(id); },
    onError: (err) => setError(err.message || "Não foi possível guardar."),
  });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const submit = () => {
    setError("");
    if (!form.business.trim() && !form.proposalId) { setError("Escreve o nome do negócio."); return; }
    if (form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) { setError("O email não parece certo."); return; }
    create.mutate();
  };
  return (
    <Modal title="Novo cliente" onClose={onClose} width={480}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div><label style={label} htmlFor="nc-business">Nome do negócio</label><input id="nc-business" value={form.business} onChange={set("business")} style={inputStyle} autoFocus /></div>
        <div style={{ display: "grid", gridTemplateColumns: "var(--bb-grid-2, 1fr 1fr)", gap: 10 }}>
          <div><label style={label} htmlFor="nc-person">Pessoa</label><input id="nc-person" value={form.person} onChange={set("person")} style={inputStyle} /></div>
          <div><label style={label} htmlFor="nc-phone">Telemóvel</label><input id="nc-phone" value={form.phone} onChange={set("phone")} style={inputStyle} /></div>
        </div>
        <div><label style={label} htmlFor="nc-email">Email</label><input id="nc-email" type="email" value={form.email} onChange={set("email")} style={inputStyle} /></div>
        <div><label style={label} htmlFor="nc-when">Reunião (opcional)</label><input id="nc-when" type="datetime-local" value={form.when} onChange={set("when")} style={inputStyle} /></div>
        {(proposalsQuery.data || []).length > 0 && (
          <div>
            <label style={label} htmlFor="nc-proposal">Já tem uma proposta feita? (opcional)</label>
            <select id="nc-proposal" value={form.proposalId} onChange={set("proposalId")} style={inputStyle}>
              <option value="">Não, começa na reunião</option>
              {proposalsQuery.data.map((p) => <option key={p.id} value={p.id}>{p.client_name}</option>)}
            </select>
          </div>
        )}
        {error && <div role="alert" style={{ ...sans, fontSize: 14, color: c.rose }}>{error}</div>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <button type="button" onClick={onClose} style={btnGhost}>Cancelar</button>
          <button type="button" onClick={submit} disabled={create.isPending} style={btnPrimary}>{create.isPending ? "A guardar…" : "Guardar"}</button>
        </div>
      </div>
    </Modal>
  );
}

function ClientPanel({ client, agencyId, session, onClose, onOpenContract, onOpenBrand }) {
  const { update } = useClientWrite(agencyId);
  const [losing, setLosing] = useState(false);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState(false);
  const idx = STEP_INDEX[client.stage] ?? 0;
  const [view, setView] = useState(Math.min(idx, 3));
  useEffect(() => { setView(Math.min(STEP_INDEX[client.stage] ?? 0, 3)); }, [client.stage]);
  const won = client.stage === "ganho";

  const panelRef = useRef(null);
  // No telemóvel o painel fica por baixo do quadro: leva-o à vista ao abrir.
  useEffect(() => { panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, []);

  const markLost = () => update.mutate({ id: client.id, patch: { stage: "perdido", lost_reason: reason.trim() || null } }, { onSuccess: onClose });

  return (
    <section ref={panelRef} aria-label={`Cliente ${client.business_name}`} style={{ ...card, marginTop: 16, padding: "18px 20px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          {client.person_name && <div style={{ ...sans, fontSize: 14, color: c.mist }}>{client.person_name}</div>}
          <h2 style={{ ...display, fontSize: 24, color: c.ink, margin: "2px 0 0" }}>{client.business_name}</h2>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" onClick={() => setDetails((v) => !v)} style={btnGhost}>{details ? "Esconder contactos" : "Contactos"}</button>
          {!won && <button type="button" onClick={() => setLosing((v) => !v)} style={btnGhost}>Não avançou</button>}
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ ...btnGhost, padding: "0 10px" }}><X size={16} /></button>
        </div>
      </div>

      {details && <ContactFields client={client} onSave={(patch) => update.mutate({ id: client.id, patch })} />}

      {losing && (
        <div style={{ marginTop: 12, padding: 12, border: `1px solid ${c.lineStrong}`, borderRadius: 3 }}>
          <label style={label} htmlFor="nc-lost">Porque não avançou? (opcional)</label>
          <input id="nc-lost" value={reason} onChange={(e) => setReason(e.target.value)} style={inputStyle} placeholder="Ex.: achou caro, adiou para o próximo ano" />
          <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            <button type="button" onClick={markLost} disabled={update.isPending} style={btnPrimary}>Guardar como perdido</button>
            <button type="button" onClick={() => setLosing(false)} style={btnGhost}>Cancelar</button>
          </div>
        </div>
      )}

      <ol style={{ display: "flex", gap: 6, listStyle: "none", padding: 0, margin: "16px 0", flexWrap: "wrap" }}>
        {STEPS.map((step, i) => {
          const past = i < idx;
          const now = i === idx;
          const reachable = i <= idx;
          return (
            <li key={step.key}>
              <button type="button" disabled={!reachable} onClick={() => setView(i)} aria-current={view === i ? "step" : undefined}
                style={{ ...sans, display: "flex", alignItems: "center", gap: 8, minHeight: 38, padding: "0 12px 0 6px", borderRadius: 999, cursor: reachable ? "pointer" : "default",
                  border: view === i ? `2px solid ${c.ink}` : `1px solid ${c.lineStrong}`, background: c.folha, color: reachable ? c.ink : c.mist, fontSize: 14, fontWeight: 600 }}>
                <span style={{ width: 26, height: 26, borderRadius: 999, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700,
                  background: past || won ? c.sageSolid : now ? c.boss : "transparent", color: past || now || won ? "#fff" : c.mist, border: past || now || won ? "none" : `1px solid ${c.lineStrong}` }}>
                  {past || won ? <Check size={14} /> : i + 1}
                </span>
                {step.label}
              </button>
            </li>
          );
        })}
      </ol>

      {view === 0 && <MeetingStep client={client} agencyId={agencyId} session={session} active={idx === 0} />}
      {view === 1 && <ProposalStep client={client} agencyId={agencyId} active={idx === 1} />}
      {view === 2 && <ContractStep client={client} agencyId={agencyId} session={session} active={idx === 2} onOpenContract={onOpenContract} />}
      {view === 3 && <BrandStep client={client} agencyId={agencyId} onOpenBrand={onOpenBrand} />}
    </section>
  );
}

function ContactFields({ client, onSave }) {
  const [form, setForm] = useState({ business_name: client.business_name || "", person_name: client.person_name || "", email: client.email || "", phone: client.phone || "" });
  const blur = (key) => () => {
    const value = form[key].trim();
    if (key === "business_name" && !value) return;
    if (value !== (client[key] || "")) onSave({ [key]: value || null });
  };
  const field = (key, text, type = "text") => (
    <div>
      <label style={label} htmlFor={`nc-${key}`}>{text}</label>
      <input id={`nc-${key}`} type={type} value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} onBlur={blur(key)} style={inputStyle} />
    </div>
  );
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10, marginTop: 12 }}>
      {field("business_name", "Nome do negócio")}
      {field("person_name", "Pessoa")}
      {field("email", "Email", "email")}
      {field("phone", "Telemóvel")}
    </div>
  );
}

/* ---------- 1. Reunião ---------- */
function MeetingStep({ client, agencyId, session, active }) {
  const { update, refresh } = useClientWrite(agencyId);
  const m = client.meetings || {};
  const [when, setWhen] = useState(toLocalInput(client.meeting_at));
  const [form, setForm] = useState({ sector: m.sector || "", how_arrived: m.how_arrived || "", relevant_data: m.relevant_data || "" });
  const [error, setError] = useState("");

  const saveMeeting = useMutation({
    mutationFn: async (patch) => {
      const row = { ...patch, person_name: client.person_name || client.business_name };
      if (client.meeting_id) {
        const { error: err } = await supabase.from("meetings").update(row).eq("id", client.meeting_id);
        if (err) throw err;
        return;
      }
      const meetingDate = client.meeting_at ? client.meeting_at.slice(0, 10) : null;
      const { data, error: err } = await supabase.from("meetings")
        .insert({ agency_id: agencyId, created_by: session.id || null, meeting_date: meetingDate, ...row }).select("id").single();
      if (err) throw err;
      const { error: err2 } = await supabase.from("new_clients").update({ meeting_id: data.id }).eq("id", client.id);
      if (err2) throw err2;
    },
    onSuccess: refresh,
    onError: (err) => setError(err.message || "Não foi possível guardar as notas."),
  });

  const makeProposal = useMutation({
    mutationFn: async () => {
      const notes = (form.relevant_data || "").trim();
      const phases = DEFAULT_PHASES.map((ph, i) => (i === 0 && notes ? { ...ph, description: `${ph.description} Com base no que falámos: ${notes.slice(0, 220)}${notes.length > 220 ? "…" : ""}` } : ph));
      const { data, error: err } = await supabase.from("proposals")
        .insert({ agency_id: agencyId, client_name: client.business_name, slug: `${slugify(client.business_name) || "cliente"}-${Date.now()}`, phases })
        .select("id").single();
      if (err) throw err;
      const { error: err2 } = await supabase.from("new_clients").update({ proposal_id: data.id, stage: "proposta", updated_at: new Date().toISOString() }).eq("id", client.id);
      if (err2) throw err2;
    },
    onSuccess: refresh,
    onError: (err) => setError(err.message || "Não foi possível criar a proposta."),
  });

  const blur = (key) => () => { if (form[key] !== (m[key] || "")) saveMeeting.mutate({ [key]: form[key].trim() || null }); };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "var(--bb-split, minmax(0, 1fr) minmax(0, 1fr))", gap: 14 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div>
          <label style={label} htmlFor="nc-when-edit">Quando</label>
          <input id="nc-when-edit" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)}
            onBlur={() => update.mutate({ id: client.id, patch: { meeting_at: when ? new Date(when).toISOString() : null } })} style={inputStyle} />
        </div>
        <div><label style={label} htmlFor="nc-sector">Setor</label><input id="nc-sector" value={form.sector} onChange={(e) => setForm((f) => ({ ...f, sector: e.target.value }))} onBlur={blur("sector")} style={inputStyle} placeholder="Ex.: florista, clínica, restaurante" /></div>
        <div><label style={label} htmlFor="nc-how">Como chegou</label><input id="nc-how" value={form.how_arrived} onChange={(e) => setForm((f) => ({ ...f, how_arrived: e.target.value }))} onBlur={blur("how_arrived")} style={inputStyle} placeholder="Ex.: indicação, Instagram, site" /></div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
          <label style={label} htmlFor="nc-notes">Notas da reunião</label>
          <textarea id="nc-notes" value={form.relevant_data} onChange={(e) => setForm((f) => ({ ...f, relevant_data: e.target.value }))} onBlur={blur("relevant_data")}
            rows={6} style={{ ...inputStyle, flex: 1, resize: "vertical" }} placeholder="O que vende, o que quer, orçamento, prazos" />
        </div>
        {error && <div role="alert" style={{ ...sans, fontSize: 14, color: c.rose }}>{error}</div>}
        {active && !client.proposal_id && (
          <button type="button" onClick={() => makeProposal.mutate()} disabled={makeProposal.isPending} style={{ ...btnPrimary, alignSelf: "flex-start" }}>
            {makeProposal.isPending ? "A criar…" : "Fazer a proposta com estas notas"}
          </button>
        )}
        {active && client.proposal_id && (
          <button type="button" onClick={() => update.mutate({ id: client.id, patch: { stage: "proposta" } })} style={{ ...btnPrimary, alignSelf: "flex-start" }}>Passar à proposta</button>
        )}
      </div>
    </div>
  );
}

/* ---------- 2. Proposta ---------- */
function ProposalStep({ client, agencyId, active }) {
  const { update, refresh } = useClientWrite(agencyId);
  const p = client.proposals;
  const servicesQuery = useServices(agencyId);
  const unlinked = useUnlinked(agencyId, "proposals", !p);
  const [phases, setPhases] = useState(p?.phases?.length ? p.phases : []);
  const [lines, setLines] = useState(Array.isArray(p?.services) ? p.services : []);
  const [period, setPeriod] = useState(p?.period || "mes");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [linkId, setLinkId] = useState("");

  const total = lines.reduce((sum, l) => sum + (Number(l.price_cents) || 0), 0);

  const save = useMutation({
    mutationFn: async (patch) => {
      const { error: err } = await supabase.from("proposals").update(patch).eq("id", p.id);
      if (err) throw err;
    },
    onSuccess: refresh,
    onError: (err) => setError(err.message || "Não foi possível guardar a proposta."),
  });
  const saveLines = (next, nextPeriod = period) => {
    setLines(next);
    const sum = next.reduce((s, l) => s + (Number(l.price_cents) || 0), 0);
    save.mutate({ services: next, total_cents: next.length ? sum : null, period: nextPeriod });
  };

  const create = useMutation({
    mutationFn: async () => {
      const { data, error: err } = await supabase.from("proposals")
        .insert({ agency_id: agencyId, client_name: client.business_name, slug: `${slugify(client.business_name) || "cliente"}-${Date.now()}`, phases: DEFAULT_PHASES })
        .select("id").single();
      if (err) throw err;
      const { error: err2 } = await supabase.from("new_clients").update({ proposal_id: data.id }).eq("id", client.id);
      if (err2) throw err2;
    },
    onSuccess: refresh,
    onError: (err) => setError(err.message || "Não foi possível criar a proposta."),
  });

  const accept = useMutation({
    mutationFn: async () => {
      if (p.status !== "accepted") {
        const { error: err } = await supabase.from("proposals").update({ status: "accepted", approval_status: "approved", accepted_at: new Date().toISOString() }).eq("id", p.id);
        if (err) throw err;
      }
      const { error: err2 } = await supabase.from("new_clients").update({ stage: "contrato", updated_at: new Date().toISOString() }).eq("id", client.id);
      if (err2) throw err2;
    },
    onSuccess: refresh,
    onError: (err) => setError(err.message || "Não foi possível avançar."),
  });

  if (!p) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 560 }}>
        <div style={{ ...sans, fontSize: 15, color: c.ink }}>Ainda não há proposta para este cliente.</div>
        {error && <div role="alert" style={{ ...sans, fontSize: 14, color: c.rose }}>{error}</div>}
        <button type="button" onClick={() => create.mutate()} disabled={create.isPending} style={{ ...btnPrimary, alignSelf: "flex-start" }}>Fazer a proposta</button>
        {(unlinked.data || []).length > 0 && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
            <div style={{ flex: "1 1 240px" }}>
              <label style={label} htmlFor="nc-link-prop">Ou ligar uma proposta já feita</label>
              <select id="nc-link-prop" value={linkId} onChange={(e) => setLinkId(e.target.value)} style={inputStyle}>
                <option value="">Escolher</option>
                {unlinked.data.map((x) => <option key={x.id} value={x.id}>{x.client_name}</option>)}
              </select>
            </div>
            <button type="button" disabled={!linkId} onClick={() => update.mutate({ id: client.id, patch: { proposal_id: linkId } })} style={btnGhost}>Ligar</button>
          </div>
        )}
      </div>
    );
  }

  const status = cardLine({ ...client, stage: "proposta" });
  const link = `${window.location.origin}/proposta/${p.slug}`;
  const services = servicesQuery.data || [];
  const chosen = (id) => lines.some((l) => l.source_id === id);
  const toggle = (sv) => saveLines(chosen(sv.id) ? lines.filter((l) => l.source_id !== sv.id) : [...lines, { source_id: sv.id, name: sv.name, detail: sv.detail, price_cents: sv.price_cents }]);
  const savePhases = (next) => { setPhases(next); save.mutate({ phases: next }); };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ ...sans, fontSize: 14.5, color: TONE()[status.tone] }}>{status.text}</div>

      <div style={{ display: "grid", gridTemplateColumns: "var(--bb-split, minmax(0, 1fr) minmax(0, 1fr))", gap: 16 }}>
        <div>
          <div style={{ ...serif, fontSize: 17, color: c.ink, marginBottom: 4 }}>Fases</div>
          <div style={{ ...sans, fontSize: 13.5, color: c.mist, marginBottom: 10 }}>O caminho que propões, por passos. Dá para mudar.</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {phases.map((ph, i) => (
              <div key={i} style={{ borderLeft: `3px solid ${c.boss}`, paddingLeft: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", gap: 6 }}>
                  <input aria-label={`Fase ${i + 1}`} value={ph.title} onChange={(e) => setPhases(phases.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} onBlur={() => savePhases(phases)} style={{ ...inputStyle, fontWeight: 600 }} />
                  <button type="button" aria-label="Tirar a fase" onClick={() => savePhases(phases.filter((_, j) => j !== i))} style={{ ...btnGhost, padding: "0 10px" }}><Trash2 size={14} /></button>
                </div>
                <textarea aria-label={`Descrição da fase ${i + 1}`} value={ph.description || ""} rows={2} onChange={(e) => setPhases(phases.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} onBlur={() => savePhases(phases)} style={{ ...inputStyle, resize: "vertical" }} />
              </div>
            ))}
            <button type="button" onClick={() => savePhases([...phases, { title: "Nova fase", description: "" }])} style={{ ...btnGhost, alignSelf: "flex-start" }}><Plus size={14} /> Juntar fase</button>
          </div>
        </div>

        <div>
          <div style={{ ...serif, fontSize: 17, color: c.ink, marginBottom: 4 }}>Preço</div>
          <div style={{ ...sans, fontSize: 13.5, color: c.mist, marginBottom: 10 }}>Escolhe dos teus serviços, em Serviços e preços. O valor de cada linha pode mudar-se aqui.</div>
          {servicesQuery.isSuccess && services.length === 0 && (
            <div style={{ ...sans, fontSize: 14, color: c.mist, marginBottom: 8 }}>Ainda não há serviços em Serviços e preços. Podes juntar linhas à mão.</div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {services.map((sv) => (
              <label key={sv.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 10px", border: `1px solid ${chosen(sv.id) ? c.boss : c.lineStrong}`, borderRadius: 3, cursor: "pointer" }}>
                <input type="checkbox" checked={chosen(sv.id)} onChange={() => toggle(sv)} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ ...sans, fontSize: 14.5, fontWeight: 600, color: c.ink, display: "block" }}>{sv.name}</span>
                  {sv.detail && <span style={{ ...sans, fontSize: 13, color: c.mist }}>{sv.detail}</span>}
                </span>
                <span style={{ ...sans, fontSize: 14.5, color: c.ink }}>{euro(sv.price_cents)}</span>
              </label>
            ))}
          </div>
          {lines.length > 0 && (
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ ...sans, fontSize: 13, color: c.mist }}>Na proposta</div>
              {lines.map((l, i) => (
                <div key={l.source_id || `m${i}`} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input aria-label="Serviço" value={l.name} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} onBlur={() => saveLines(lines)} style={{ ...inputStyle, flex: 2 }} />
                  <input aria-label="Valor em euros" type="number" min="0" step="1" value={l.price_cents != null ? l.price_cents / 100 : ""}
                    onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, price_cents: e.target.value === "" ? 0 : Math.round(Number(e.target.value) * 100) } : x)))}
                    onBlur={() => saveLines(lines)} style={{ ...inputStyle, flex: 1, minWidth: 80 }} />
                  <button type="button" aria-label="Tirar a linha" onClick={() => saveLines(lines.filter((_, j) => j !== i))} style={{ ...btnGhost, padding: "0 10px" }}><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          )}
          <button type="button" onClick={() => saveLines([...lines, { name: "Outro serviço", detail: "", price_cents: 0 }])} style={{ ...btnGhost, marginTop: 8 }}><Plus size={14} /> Juntar linha</button>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginTop: 14, paddingTop: 12, borderTop: `1px solid ${c.line}`, flexWrap: "wrap" }}>
            <div style={{ ...sans, fontSize: 15, fontWeight: 700, color: c.ink }}>Total</div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ ...display, fontSize: 22, color: c.ink }}>{euro(total)}</span>
              <select aria-label="Periodicidade" value={period} onChange={(e) => { setPeriod(e.target.value); saveLines(lines, e.target.value); }} style={{ ...inputStyle, width: "auto" }}>
                {Object.entries(PERIODS).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
              </select>
            </div>
          </div>
        </div>
      </div>

      {error && <div role="alert" style={{ ...sans, fontSize: 14, color: c.rose }}>{error}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {p.status === "draft" ? (
          <button type="button" onClick={() => save.mutate({ status: "sent" })} disabled={save.isPending || lines.length === 0} style={btnPrimary}
            title={lines.length === 0 ? "Escolhe pelo menos um serviço" : undefined}>Pronta: ver o link para enviar</button>
        ) : (
          <>
            <a href={link} target="_blank" rel="noreferrer" style={{ ...btnGhost, textDecoration: "none" }}><ExternalLink size={14} /> Ver como o cliente vê</a>
            <button type="button" onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800); }} style={btnGhost}>
              <Copy size={14} /> {copied ? "Copiado" : "Copiar link"}
            </button>
          </>
        )}
        {active && (
          <button type="button" onClick={() => accept.mutate()} disabled={accept.isPending} style={btnPrimary}>
            {p.status === "accepted" ? "Fazer o contrato" : "O cliente aceitou: fazer o contrato"}
          </button>
        )}
      </div>
      {p.status === "draft" && lines.length === 0 && <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>Escolhe pelo menos um serviço para a proposta ficar pronta.</div>}
      {p.accepted_by_name && <div style={{ ...sans, fontSize: 14, color: c.sage }}>Aceite por {p.accepted_by_name}{p.accepted_at ? ` a ${shortDate(p.accepted_at)}` : ""}.</div>}
    </div>
  );
}

// Texto do contrato a partir da proposta: o modelo de sempre com o objeto e o preço preenchidos.
function contractBody(client, proposal) {
  const lines = Array.isArray(proposal?.services) ? proposal.services : [];
  const objeto = lines.length
    ? `<ul>${lines.map((l) => `<li>${esc(l.name)}${l.detail ? `, ${esc(l.detail)}` : ""}</li>`).join("")}</ul>`
    : "<p>[Descrição dos serviços a prestar.]</p>";
  const preco = proposal?.total_cents != null
    ? `<p>${esc(euro(proposal.total_cents))} ${esc(PERIODS[proposal.period] || "")}. [Condições de pagamento.]</p>`
    : "<p>[Valor, periodicidade e condições de pagamento.]</p>";
  return STARTER_HTML
    .replace("[Nome do cliente]", esc(client.business_name))
    .replace("<p>[Descrição dos serviços a prestar.]</p>", objeto)
    .replace("<p>[Valor, periodicidade e condições de pagamento.]</p>", preco);
}

/* ---------- 3. Contrato ---------- */
function ContractStep({ client, agencyId, session, active, onOpenContract }) {
  const { update, refresh } = useClientWrite(agencyId);
  const ct = client.contracts;
  const unlinked = useUnlinked(agencyId, "contracts", !ct);
  const [linkId, setLinkId] = useState("");
  const [error, setError] = useState("");

  const create = useMutation({
    mutationFn: async () => {
      const { data, error: err } = await supabase.from("contracts").insert({
        agency_id: agencyId,
        title: `Contrato de prestação de serviços, ${client.business_name}`,
        body_html: contractBody(client, client.proposals),
        counterparty_name: client.person_name || client.business_name,
        counterparty_email: client.email || null,
        created_by: session.id || null,
      }).select("id").single();
      if (err) throw err;
      const { error: err2 } = await supabase.from("new_clients").update({ contract_id: data.id, updated_at: new Date().toISOString() }).eq("id", client.id);
      if (err2) throw err2;
      return data.id;
    },
    onSuccess: (id) => { refresh(); onOpenContract(id); },
    onError: (err) => setError(err.message || "Não foi possível criar o contrato."),
  });

  const next = () => update.mutate({ id: client.id, patch: { stage: "marca" } });

  if (!ct) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 600 }}>
        <div style={{ ...sans, fontSize: 15, color: c.ink }}>
          O contrato é feito a partir da proposta: serviços e preço já lá vão. Abre no editor de contratos para rever, assinar e enviar.
        </div>
        {error && <div role="alert" style={{ ...sans, fontSize: 14, color: c.rose }}>{error}</div>}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" onClick={() => create.mutate()} disabled={create.isPending} style={btnPrimary}>{create.isPending ? "A criar…" : "Fazer o contrato"}</button>
          {active && <button type="button" onClick={next} style={btnGhost}>Sem contrato no Big Boss: passar à frente</button>}
        </div>
        {(unlinked.data || []).length > 0 && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
            <div style={{ flex: "1 1 240px" }}>
              <label style={label} htmlFor="nc-link-ct">Ou ligar um contrato já feito</label>
              <select id="nc-link-ct" value={linkId} onChange={(e) => setLinkId(e.target.value)} style={inputStyle}>
                <option value="">Escolher</option>
                {unlinked.data.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
              </select>
            </div>
            <button type="button" disabled={!linkId} onClick={() => update.mutate({ id: client.id, patch: { contract_id: linkId } })} style={btnGhost}>Ligar</button>
          </div>
        )}
      </div>
    );
  }

  const signed = ct.status === "signed";
  const rows = [
    ["A agência", ct.agency_signed_at ? `Assinou a ${shortDate(ct.agency_signed_at)}` : "Ainda não assinou", !!ct.agency_signed_at],
    [ct.counterparty_name || client.person_name || client.business_name, ct.counterparty_signed_at ? `Assinou a ${shortDate(ct.counterparty_signed_at)}` : "Ainda não assinou", !!ct.counterparty_signed_at],
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 640 }}>
      <div style={{ ...serif, fontSize: 17, color: c.ink }}>{ct.title}</div>
      <div style={{ ...sans, fontSize: 14.5, color: TONE()[cardLine({ ...client, stage: "contrato" }).tone] }}>{cardLine({ ...client, stage: "contrato" }).text}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {rows.map(([who, text, ok]) => (
          <div key={who} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "8px 0", borderBottom: `1px solid ${c.line}`, flexWrap: "wrap" }}>
            <span style={{ ...sans, fontSize: 14.5, color: c.ink }}>{who}</span>
            <span style={{ ...sans, fontSize: 14.5, color: ok ? c.sage : c.mist }}>{text}</span>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" onClick={() => onOpenContract(ct.id)} style={btnGhost}>
          {ct.status === "draft" ? "Rever, assinar e enviar o contrato" : "Abrir o contrato"}
        </button>
        {active && signed && <button type="button" onClick={next} style={btnPrimary}>Já assinou: passar a criar a marca</button>}
        {active && !signed && <button type="button" onClick={next} style={btnGhost}>Passar à frente sem esperar</button>}
      </div>
    </div>
  );
}

/* ---------- 4. Criar a marca ---------- */
function BrandStep({ client, agencyId, onOpenBrand }) {
  const qc = useQueryClient();
  const p = client.proposals;
  const lines = Array.isArray(p?.services) ? p.services : [];
  const [name, setName] = useState(client.business_name || "");
  const [invite, setInvite] = useState(!!client.email);
  const [person, setPerson] = useState(client.person_name || "");
  const [email, setEmail] = useState(client.email || "");
  const [error, setError] = useState("");
  const [warn, setWarn] = useState("");

  const create = useMutation({
    mutationFn: async () => {
      const notes = [];
      const { data: brand, error: err } = await supabase.from("brands")
        .insert({ agency_id: agencyId, name: name.trim(), category: "outro", status: "green", goal: "Define aqui o objetivo desta marca." })
        .select("id").single();
      if (err) throw err;
      const { error: errClient } = await supabase.from("new_clients")
        .update({ brand_id: brand.id, stage: "ganho", won_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", client.id);
      if (errClient) throw errClient;
      if (lines.length || p?.total_cents != null) {
        const { error: errAg } = await supabase.from("brand_agreements").upsert({
          brand_id: brand.id,
          service: lines.map((l) => l.name).join(", ") || null,
          includes: lines.map((l) => (l.detail ? `${l.name}, ${l.detail}` : l.name)),
          price_cents: p?.total_cents ?? null,
          period: p?.period || "mes",
          start_date: new Date().toISOString().slice(0, 10),
        }, { onConflict: "brand_id" });
        if (errAg) notes.push("o acordo não ficou guardado (falta a migração 124?)");
      }
      if (client.contract_id) {
        const { error: errLink } = await supabase.rpc("new_client_link_contract", { p_client: client.id });
        if (errLink) notes.push("o contrato não ficou ligado à marca");
      }
      if (invite && email.trim()) {
        try {
          await invokeFunction("team-invite", { action: "invite", name: person.trim() || name.trim(), email: email.trim(), kind: "cliente", brandIds: [brand.id], agencyId });
        } catch (e) {
          notes.push(`o convite não foi enviado (${e.message})`);
        }
      }
      return { brandId: brand.id, notes };
    },
    onSuccess: ({ notes }) => {
      qc.invalidateQueries({ queryKey: ["brands"] });
      qc.invalidateQueries({ queryKey: ["new_clients", agencyId] });
      if (notes.length) setWarn(`A marca foi criada, mas ${notes.join("; ")}.`);
    },
    onError: (err) => setError(err.message || "Não foi possível criar a marca."),
  });

  if (client.stage === "ganho" && client.brand_id) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 600 }}>
        <div style={{ ...sans, fontSize: 15, color: c.sage, fontWeight: 600 }}>
          Marca criada{client.won_at ? ` a ${shortDate(client.won_at)}` : ""}.{client.email ? " Se pediste o convite, a cliente recebeu-o por email." : ""}
        </div>
        {warn && <div role="alert" style={{ ...sans, fontSize: 14, color: c.amber }}>{warn}</div>}
        <button type="button" onClick={() => onOpenBrand(client.brand_id)} style={{ ...btnPrimary, alignSelf: "flex-start" }}>Abrir a marca</button>
      </div>
    );
  }

  const submit = () => {
    setError("");
    if (!name.trim()) { setError("Dá um nome à marca."); return; }
    if (invite && !/^\S+@\S+\.\S+$/.test(email.trim())) { setError("Escreve o email da cliente para a convidar."); return; }
    create.mutate();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 640 }}>
      <div style={{ ...sans, fontSize: 14.5, color: c.mist }}>Tudo preenchido a partir da proposta e do contrato. Confirma e cria.</div>
      <div><label style={label} htmlFor="nc-brand-name">Nome da marca</label><input id="nc-brand-name" value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} /></div>
      <div style={{ padding: "12px 14px", border: `1px solid ${c.line}`, borderRadius: 3 }}>
        <div style={{ ...sans, fontSize: 13, color: c.mist, marginBottom: 4 }}>O que foi acordado</div>
        <div style={{ ...sans, fontSize: 15, color: c.ink }}>
          {lines.length ? `${lines.map((l) => l.name).join(", ")}.` : "Sem serviços na proposta."}
          {p?.total_cents != null ? ` ${valueLine(p).replace(/^./, (ch) => ch.toUpperCase())}.` : ""}
        </div>
        <div style={{ ...sans, fontSize: 13, color: c.mist, marginTop: 4 }}>Fica em Contrato e faturação da marca, em O que foi acordado.</div>
      </div>
      <label style={{ display: "flex", gap: 10, alignItems: "center", ...sans, fontSize: 15, color: c.ink, cursor: "pointer" }}>
        <input type="checkbox" checked={invite} onChange={(e) => setInvite(e.target.checked)} /> Convidar a cliente para o Big Boss
      </label>
      {invite && (
        <div style={{ display: "grid", gridTemplateColumns: "var(--bb-grid-2, 1fr 1fr)", gap: 10 }}>
          <div><label style={label} htmlFor="nc-inv-name">Nome</label><input id="nc-inv-name" value={person} onChange={(e) => setPerson(e.target.value)} style={inputStyle} /></div>
          <div><label style={label} htmlFor="nc-inv-email">Email</label><input id="nc-inv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} style={inputStyle} /></div>
        </div>
      )}
      {error && <div role="alert" style={{ ...sans, fontSize: 14, color: c.rose }}>{error}</div>}
      <button type="button" onClick={submit} disabled={create.isPending} style={{ ...btnPrimary, alignSelf: "flex-start" }}>
        {create.isPending ? "A criar…" : invite ? "Criar a marca e convidar a cliente" : "Criar a marca"}
      </button>
    </div>
  );
}

function ClosedList({ clients, agencyId, onSelect, onOpenBrand }) {
  const { update } = useClientWrite(agencyId);
  const sorted = useMemo(() => [...clients].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)), [clients]);
  if (sorted.length === 0) return <div style={{ ...sans, fontSize: 14, color: c.mist, marginTop: 10 }}>Ainda não há clientes ganhos nem perdidos.</div>;
  const backTo = (cl) => (cl.contract_id ? "contrato" : cl.proposal_id ? "proposta" : "reuniao");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
      {sorted.map((cl) => (
        <div key={cl.id} style={{ ...card, padding: "12px 14px", display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ ...sans, fontSize: 15, fontWeight: 700, color: c.ink }}>{cl.business_name}</div>
            <div style={{ ...sans, fontSize: 13.5, color: cl.stage === "ganho" ? c.sage : c.mist }}>
              {cl.stage === "ganho" ? `Ganho${cl.won_at ? ` a ${shortDate(cl.won_at)}` : ""}${cl.brands?.name ? `, marca ${cl.brands.name}` : ""}` : `Não avançou${cl.lost_reason ? `: ${cl.lost_reason}` : ""}`}
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {cl.stage === "ganho" && cl.brand_id && <button type="button" onClick={() => onOpenBrand(cl.brand_id)} style={btnGhost}>Abrir a marca</button>}
            {cl.stage === "perdido" && (
              <button type="button" onClick={() => update.mutate({ id: cl.id, patch: { stage: backTo(cl), lost_reason: null } }, { onSuccess: () => onSelect(cl.id) })} style={btnGhost}>
                Voltar ao caminho
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
