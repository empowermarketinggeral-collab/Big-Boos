import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase, invokeFunction } from "../../lib/supabaseClient.js";
import { c, sans, serif, display, inputStyle, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import { Plus, Send, X, Check } from "lucide-react";
import { TwoStepPanel } from "./TwoStep.jsx";

/* ---------------------------------------------------------
   EQUIPA E ACESSOS
   Quem entra no Big Boss: a equipa da agência e as clientes.
   Convida-se aqui (função team-invite): a pessoa recebe um email com
   um link, entra e escolhe a palavra-passe. Ninguém vai ao Supabase.
   Precisa da migração 120 (team_list, team_usage, team_brand_ids).
--------------------------------------------------------- */

const CLIENT_ROLES = ["aprovador_marca", "agencia_aprovador"];
const TEAM_ROLES = ["membro", "agencia_membro"];

const KINDS = [
  { key: "admin", label: "Administra a agência", sub: "Vê tudo, convida pessoas e trata da faturação da agência." },
  { key: "equipa", label: "Equipa da agência", sub: "Trabalha nas marcas que escolheres. Não mexe na faturação da agência." },
  { key: "cliente", label: "Cliente", sub: "Vê só as marcas dela: aprova conteúdos, vê resultados, conversas e agenda." },
];

function kindOf(role) {
  if (CLIENT_ROLES.includes(role)) return "cliente";
  if (TEAM_ROLES.includes(role)) return "equipa";
  return "admin";
}

function kindLabel(role) {
  if (role === "admin_geral") return "Administra a plataforma";
  return KINDS.find((k) => k.key === kindOf(role))?.label || role;
}

function initials(name, email) {
  const src = (name || email || "?").trim();
  const parts = src.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
}

function useTeam(agencyFilter) {
  return useQuery({
    queryKey: ["team_list", agencyFilter || "all"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("team_list", { p_agency: agencyFilter || null });
      if (error) throw error;
      return data || [];
    },
  });
}

function useTeamUsage(agencyId, enabled) {
  return useQuery({
    queryKey: ["team_usage", agencyId || "mine"],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("team_usage", { p_agency: agencyId || null });
      if (error) throw error;
      return data;
    },
  });
}

function useAgencyBrands() {
  return useQuery({
    queryKey: ["team_brands"],
    queryFn: async () => {
      const { data, error } = await supabase.from("brands").select("id, name, agency_id").order("name");
      if (error) throw error;
      return data || [];
    },
  });
}

function useAgencies(enabled) {
  return useQuery({
    queryKey: ["team_agencies"],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from("agencies").select("id, name, is_root").order("name");
      if (error) throw error;
      return data || [];
    },
  });
}

function useTeamAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body) => invokeFunction("team-invite", body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["team_list"] });
      qc.invalidateQueries({ queryKey: ["team_usage"] });
      qc.invalidateQueries({ queryKey: ["team_members"] });
    },
  });
}

function Pill({ on, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      style={{
        ...sans, minHeight: 40, padding: "0 14px", borderRadius: 999, cursor: "pointer", fontSize: 14, fontWeight: 700,
        border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.boss : c.folha, color: on ? c.onBoss : c.ink,
      }}
    >
      {children}
    </button>
  );
}

function Switch({ on, onClick, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onClick}
      style={{ ...sans, display: "flex", alignItems: "center", gap: 10, background: "none", border: "none", padding: "6px 0", cursor: "pointer", color: c.ink, fontSize: 14.5, fontWeight: 600 }}>
      <span style={{ flex: "none", width: 44, height: 25, borderRadius: 999, background: on ? c.boss : c.lineStrong, position: "relative" }}>
        <span style={{ position: "absolute", top: 3, left: on ? 22 : 3, width: 19, height: 19, borderRadius: 999, background: c.folha }} />
      </span>
      {label}
    </button>
  );
}

// Formulário de convite e de "Mudar acesso" (o mesmo, com ou sem pessoa).
function AccessForm({ person, isBoss, myAgencyId, agencies, brands, onClose, onDone }) {
  const editing = !!person;
  const action = useTeamAction();
  const [name, setName] = useState(person?.name || "");
  const [email, setEmail] = useState(person?.email || "");
  const [agencyId, setAgencyId] = useState(person?.agency_id || myAgencyId || agencies[0]?.id || "");
  const [kind, setKind] = useState(person ? kindOf(person.role) : "cliente");
  const startBrands = person ? (CLIENT_ROLES.includes(person.role) ? person.brand_ids : person.team_brand_ids) || [] : [];
  const [picked, setPicked] = useState(() => new Set(startBrands));
  const [allBrands, setAllBrands] = useState(person ? !(person.team_brand_ids || []).length : true);
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const boxRef = useRef(null);
  // No telemóvel o formulário fica por baixo da lista: leva a pessoa até ele.
  useEffect(() => {
    const el = boxRef.current;
    if (el && el.getBoundingClientRect().top > window.innerHeight * 0.6) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const agencyBrands = brands.filter((b) => b.agency_id === agencyId);
  const showBrands = kind === "cliente" || (kind === "equipa" && !allBrands);
  const toggle = (id) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const submit = async () => {
    setError("");
    const brandIds = [...picked].filter((id) => agencyBrands.some((b) => b.id === id));
    try {
      const res = editing
        ? await action.mutateAsync({ action: "update", userId: person.id, name: name.trim(), kind, brandIds, allBrands })
        : await action.mutateAsync({ action: "invite", name: name.trim(), email: email.trim(), kind, brandIds, allBrands, agencyId });
      onDone(editing ? "Acesso atualizado." : res?.warning || `Convite enviado a ${name.trim()}.`);
    } catch (e) {
      setError(e.message || "Não foi possível concluir.");
    }
  };

  const remove = async () => {
    setError("");
    try {
      await action.mutateAsync({ action: "remove", userId: person.id });
      onDone(`${person.name || person.email} deixou de ter acesso.`);
    } catch (e) {
      setError(e.message || "Não foi possível tirar o acesso.");
    }
  };

  const label = { ...sans, display: "block", fontSize: 13, color: c.mistLight, marginBottom: 4 };
  return (
    <section ref={boxRef} style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "18px 20px", scrollMarginTop: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <h2 style={{ ...serif, fontWeight: 400, fontSize: 21, margin: 0, color: c.ink }}>{editing ? "Mudar acesso" : "Convidar pessoa"}</h2>
        <button type="button" onClick={onClose} aria-label="Fechar" style={{ ...btnGhost, width: 44, minHeight: 44, padding: 0 }}><X size={18} /></button>
      </div>

      {isBoss && !editing && (
        <label style={{ display: "block", marginTop: 12 }}>
          <span style={label}>Agência</span>
          <select value={agencyId} onChange={(e) => { setAgencyId(e.target.value); setPicked(new Set()); }} style={inputStyle}>
            {agencies.map((a) => <option key={a.id} value={a.id}>{a.name}{a.is_root ? " (Biamelo)" : ""}</option>)}
          </select>
        </label>
      )}

      <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
        <label><span style={label}>Nome</span><input value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} autoComplete="off" /></label>
        <label>
          <span style={label}>Email</span>
          <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" readOnly={editing} style={{ ...inputStyle, color: editing ? c.mist : c.ink }} autoComplete="off" />
        </label>
      </div>

      <div style={{ ...sans, fontSize: 15, fontWeight: 700, color: c.ink, margin: "14px 0 6px" }}>O que esta pessoa é</div>
      <div style={{ display: "grid", gap: 6 }}>
        {KINDS.map((k) => (
          <button key={k.key} type="button" onClick={() => setKind(k.key)} aria-pressed={kind === k.key}
            style={{ ...sans, textAlign: "left", padding: "10px 12px", borderRadius: 3, cursor: "pointer", color: c.ink,
              background: kind === k.key ? c.bossSoft : c.folha, border: kind === k.key ? `2px solid ${c.boss}` : `1px solid ${c.line}` }}>
            <span style={{ display: "block", fontSize: 15, fontWeight: 700 }}>{k.label}</span>
            <span style={{ fontSize: 13.5, color: c.mist }}>{k.sub}</span>
          </button>
        ))}
      </div>

      {kind === "equipa" && <div style={{ marginTop: 6 }}><Switch on={allBrands} onClick={() => setAllBrands((v) => !v)} label="Todas as marcas da agência" /></div>}

      {showBrands && (
        <>
          <div style={{ ...sans, fontSize: 15, fontWeight: 700, color: c.ink, margin: "10px 0 6px" }}>Que marcas pode ver</div>
          {agencyBrands.length === 0
            ? <div style={{ ...sans, fontSize: 14, color: c.mist }}>Esta agência ainda não tem marcas.</div>
            : <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{agencyBrands.map((b) => <Pill key={b.id} on={picked.has(b.id)} onClick={() => toggle(b.id)}>{b.name}</Pill>)}</div>}
        </>
      )}

      {!editing && (
        <div style={{ ...sans, marginTop: 14, padding: "10px 12px", background: c.folha2, borderRadius: 6, fontSize: 13.5, color: c.mist }}>
          A pessoa recebe um email com um link para entrar e escolher a palavra-passe.
        </div>
      )}

      {error && <div role="alert" style={{ ...sans, marginTop: 12, padding: "10px 12px", background: c.roseSoft, color: c.rose, borderRadius: 6, fontSize: 14, fontWeight: 600 }}>{error}</div>}

      <button type="button" onClick={submit} disabled={action.isPending || !name.trim() || (!editing && !email.trim())}
        style={{ ...btnPrimary, width: "100%", minHeight: 44, marginTop: 12, opacity: action.isPending ? 0.7 : 1 }}>
        {!editing && <Send size={16} />}
        {action.isPending ? "A guardar…" : editing ? "Guardar" : "Enviar convite"}
      </button>

      {editing && (
        confirmRemove ? (
          <div style={{ ...sans, marginTop: 12, padding: "10px 12px", border: `1px solid ${c.line}`, borderRadius: 6, fontSize: 14, color: c.ink }}>
            {person.name || person.email} deixa de conseguir entrar no Big Boss. Os dados das marcas ficam todos.
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button type="button" onClick={remove} style={{ ...btnGhost, color: c.rose, borderColor: c.rose }}>Tirar o acesso</button>
              <button type="button" onClick={() => setConfirmRemove(false)} style={btnGhost}>Cancelar</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmRemove(true)}
            style={{ ...sans, marginTop: 10, background: "none", border: "none", padding: 0, color: c.rose, fontSize: 14, fontWeight: 600, textDecoration: "underline", cursor: "pointer" }}>
            Tirar o acesso
          </button>
        )
      )}
    </section>
  );
}

function PersonRow({ p, brandName, canEdit, onEdit, onResend, resending }) {
  const pending = !p.last_sign_in_at;
  const isClient = CLIENT_ROLES.includes(p.role);
  const scope = isClient
    ? (p.brand_ids || []).map(brandName).filter(Boolean).join(", ") || "Sem marcas"
    : TEAM_ROLES.includes(p.role) && (p.team_brand_ids || []).length
      ? p.team_brand_ids.map(brandName).filter(Boolean).join(", ")
      : p.role === "admin_geral" ? "Todas as agências" : "Todas as marcas";
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px", padding: "12px 14px", borderBottom: `1px solid ${c.line}` }}>
      <span style={{ flex: "none", width: 38, height: 38, borderRadius: 999, background: c.bossSoft, color: c.bossText, display: "inline-flex", alignItems: "center", justifyContent: "center", ...sans, fontWeight: 700, fontSize: 14 }}>
        {initials(p.name, p.email)}
      </span>
      <span style={{ flex: "1 1 170px", minWidth: 0 }}>
        <span style={{ ...sans, display: "block", fontSize: 15, fontWeight: 700, color: c.ink }}>{p.name || "Sem nome"}</span>
        <span style={{ ...sans, fontSize: 13.5, color: c.mist, overflowWrap: "anywhere" }}>{p.email}</span>
      </span>
      <span style={{ flex: "1 1 200px", minWidth: 0 }}>
        <span style={{ ...sans, display: "block", fontSize: 14, fontWeight: 700, color: c.ink }}>{kindLabel(p.role)}</span>
        <span style={{ ...sans, fontSize: 13.5, color: c.mist }}>{p.agency_name && !isClient ? `${p.agency_name}, ` : ""}{scope}</span>
      </span>
      <span style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        {pending && (
          <>
            <span style={{ ...sans, padding: "3px 10px", borderRadius: 999, background: c.amberSoft, color: c.amber, fontSize: 13, fontWeight: 700 }}>Convite enviado, ainda não entrou</span>
            {canEdit && <button type="button" onClick={onResend} disabled={resending} style={{ ...btnGhost, minHeight: 36 }}>{resending ? "A enviar…" : "Reenviar"}</button>}
          </>
        )}
        {canEdit && <button type="button" onClick={onEdit} style={{ ...btnGhost, minHeight: 36 }}>Mudar acesso</button>}
      </span>
    </div>
  );
}

export function TeamModule({ session }) {
  const isBoss = session.role === "admin_geral";
  const canManage = isBoss || session.role === "agencia_admin";
  const [agencyFilter, setAgencyFilter] = useState("");
  const [form, setForm] = useState(null); // null | { person: null | row }
  const [notice, setNotice] = useState("");
  const [resendingId, setResendingId] = useState(null);
  const [resendError, setResendError] = useState("");

  const team = useTeam(isBoss ? agencyFilter : "");
  const usage = useTeamUsage(isBoss ? agencyFilter || session.agency_id : session.agency_id, canManage);
  const brandsQ = useAgencyBrands();
  const agenciesQ = useAgencies(isBoss);
  const action = useTeamAction();

  const brands = brandsQ.data || [];
  const brandMap = useMemo(() => Object.fromEntries(brands.map((b) => [b.id, b.name])), [brands]);
  const people = team.data || [];

  if (!canManage) {
    return (
      <div className="bb-page" style={{ padding: "8px 40px 60px", maxWidth: 1040 }}>
        <h1 style={{ ...display, fontSize: 30, color: c.ink, margin: "0 0 8px" }}>Equipa e acessos</h1>
        <p style={{ ...sans, fontSize: 14.5, color: c.mist }}>Só quem administra a agência pode convidar pessoas e mudar acessos.</p>
        <TwoStepPanel session={session} />
      </div>
    );
  }

  const resend = async (p) => {
    setResendError(""); setResendingId(p.id);
    try {
      await action.mutateAsync({ action: "resend", userId: p.id });
      setNotice(`Convite reenviado a ${p.name || p.email}.`);
    } catch (e) {
      setResendError(e.message || "Não foi possível reenviar.");
    } finally {
      setResendingId(null);
    }
  };

  const u = usage.data;
  const card = { background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "12px 16px", flex: "1 1 200px" };
  return (
    <div className="bb-page" style={{ padding: "8px 40px 60px", maxWidth: 1280 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        <div style={{ flex: "1 1 260px" }}>
          <h1 style={{ ...display, fontSize: 30, color: c.ink, margin: 0 }}>Equipa e acessos</h1>
          <div style={{ ...sans, fontSize: 14.5, color: c.mist, marginTop: 4 }}>Quem entra no Big Boss: a tua equipa e as tuas clientes. Convida aqui e muda o acesso quando precisares.</div>
        </div>
        <button type="button" onClick={() => { setForm({ person: null }); setNotice(""); }} style={{ ...btnPrimary, minHeight: 44 }}>
          <Plus size={16} /> Convidar pessoa
        </button>
      </div>

      <TwoStepPanel session={session} />

      {u && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 14 }}>
          <div style={card}>
            <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>Utilizadores da equipa{u.plan ? ` no plano ${u.plan}` : ""}</div>
            <div style={{ ...sans, fontSize: 20, fontWeight: 700, color: c.ink }}>{u.limit == null ? `${u.used}, sem limite` : `${u.used} de ${u.limit}`}</div>
          </div>
          <div style={card}>
            <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>Clientes com acesso</div>
            <div style={{ ...sans, fontSize: 20, fontWeight: 700, color: c.ink }}>{u.clients}, não contam para o limite</div>
          </div>
        </div>
      )}

      {notice && (
        <div role="status" style={{ ...sans, display: "flex", alignItems: "center", gap: 8, marginTop: 12, padding: "10px 14px", background: c.sageSoft, color: c.sage, borderRadius: 6, fontSize: 14.5, fontWeight: 700 }}>
          <Check size={16} /> {notice}
        </div>
      )}
      {resendError && <div role="alert" style={{ ...sans, marginTop: 12, padding: "10px 14px", background: c.roseSoft, color: c.rose, borderRadius: 6, fontSize: 14, fontWeight: 600 }}>{resendError}</div>}

      <div style={{ display: "grid", gridTemplateColumns: form ? "var(--bb-split, minmax(0, 1fr) 400px)" : "minmax(0, 1fr)", gap: 16, alignItems: "start", marginTop: 14 }}>
        <div style={{ minWidth: 0 }}>
          {isBoss && (agenciesQ.data || []).length > 1 && (
            <label style={{ ...sans, display: "flex", alignItems: "center", gap: 8, marginBottom: 10, fontSize: 14, color: c.mist }}>
              Agência
              <select value={agencyFilter} onChange={(e) => setAgencyFilter(e.target.value)} style={{ ...inputStyle, width: "auto", minWidth: 220 }}>
                <option value="">Todas</option>
                {agenciesQ.data.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          )}
          <section style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3 }}>
            {team.isLoading && <div style={{ ...sans, padding: 16, color: c.mist }}>A carregar…</div>}
            {team.error && <div style={{ ...sans, padding: 16, color: c.rose }}>Não foi possível ler a equipa. Confirma que a migração 120 já foi corrida.</div>}
            {!team.isLoading && !team.error && people.length === 0 && <div style={{ ...sans, padding: 16, color: c.mist }}>Ainda não há ninguém. Convida a primeira pessoa.</div>}
            {people.map((p) => (
              <PersonRow key={p.id} p={p} brandName={(id) => brandMap[id]}
                canEdit={p.id !== session.id && (isBoss || p.role !== "admin_geral")}
                onEdit={() => { setForm({ person: p }); setNotice(""); }}
                onResend={() => resend(p)} resending={resendingId === p.id} />
            ))}
          </section>
        </div>
        {form && (
          <AccessForm key={form.person?.id || "new"} person={form.person} isBoss={isBoss} myAgencyId={session.agency_id}
            agencies={agenciesQ.data || []} brands={brands}
            onClose={() => setForm(null)} onDone={(msg) => { setForm(null); setNotice(msg); }} />
        )}
      </div>
    </div>
  );
}

// Depois de abrir o link do convite (ou de "Esqueci-me da palavra-passe")
// a pessoa já está com sessão iniciada: pede-se a palavra-passe nova.
export function SetPasswordScreen({ fonts, onDone }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setError("");
    if (pw.length < 8) return setError("A palavra-passe tem de ter pelo menos 8 caracteres.");
    if (pw !== pw2) return setError("As duas palavras-passe não são iguais.");
    setSaving(true);
    const { error: err } = await supabase.auth.updateUser({ password: pw });
    setSaving(false);
    if (err) return setError(err.message);
    onDone();
  };
  return (
    <div style={{ minHeight: "100vh", background: c.paper, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, ...sans }}>
      {fonts && <style>{fonts}</style>}
      <div style={{ width: "100%", maxWidth: 420, background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 28 }}>
        <h1 style={{ ...display, fontSize: 26, color: c.ink, margin: "0 0 6px" }}>Boas-vindas ao Big Boss</h1>
        <p style={{ fontSize: 14.5, color: c.mist, margin: "0 0 16px" }}>Escolhe a tua palavra-passe para entrares das próximas vezes.</p>
        <label style={{ display: "block", marginBottom: 10 }}>
          <span style={{ display: "block", fontSize: 13, color: c.mistLight, marginBottom: 4 }}>Palavra-passe nova</span>
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" style={inputStyle} />
        </label>
        <label style={{ display: "block" }}>
          <span style={{ display: "block", fontSize: 13, color: c.mistLight, marginBottom: 4 }}>Repete a palavra-passe</span>
          <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" style={inputStyle}
            onKeyDown={(e) => e.key === "Enter" && save()} />
        </label>
        {error && <div role="alert" style={{ marginTop: 12, padding: "10px 12px", background: c.roseSoft, color: c.rose, borderRadius: 6, fontSize: 14, fontWeight: 600 }}>{error}</div>}
        <button type="button" onClick={save} disabled={saving} style={{ ...btnPrimary, width: "100%", minHeight: 44, marginTop: 14 }}>
          {saving ? "A guardar…" : "Guardar e entrar"}
        </button>
      </div>
    </div>
  );
}
