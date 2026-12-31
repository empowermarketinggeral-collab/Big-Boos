import { useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, serif, display, inputStyle, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import {
  ArrowLeft, Pencil, Trash2, Plus, X, MessageCircle, Mail, MousePointerClick, Calendar, StickyNote, Handshake, Zap, Tag as TagIcon,
  ClipboardList, UserPlus, Package, Search,
} from "lucide-react";

/* ---------------------------------------------------------
   FICHA DA CLIENTE
   Tudo sobre uma pessoa numa página: tags, consentimentos, o que está
   em curso (marcação, automação, negócio, pack), os dados e a linha
   do tempo (conversas, emails, marcações, formulários, negócios,
   notas, automações). Só lê, exceto tags e notas.
--------------------------------------------------------- */

const TZ = "Europe/Lisbon";
const fmtDay = (iso) => new Date(iso).toLocaleDateString("pt-PT", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
const fmtWhen = (iso) => new Date(iso).toLocaleString("pt-PT", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const fmtTime = (iso) => new Date(iso).toLocaleTimeString("pt-PT", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const ymd = (iso) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
const money = (v) => (v == null ? "" : new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v));
const daysSince = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
const initials = (name) => (name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

export const SOURCE_LABELS = {
  manual: "Criado à mão", formulario: "Formulário", whatsapp: "WhatsApp", importacao: "Importação", lead_magnet: "Lead magnet",
  funil: "Funil", landing_page: "Landing page", google_ads: "Google Ads", meta: "Meta", hotmart: "Hotmart", agendamento: "Agendamento",
  app: "App das clientes", instagram: "Instagram",
};
export const sourceLabel = (s) => (s ? SOURCE_LABELS[s] || s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ") : "");

const STEP_LABELS = {
  wait: "Esperar", send_email: "Enviar email", send_whatsapp: "Enviar WhatsApp", send_sms: "Enviar SMS", add_tag: "Pôr tag",
  remove_tag: "Tirar tag", update_contact: "Atualizar a ficha", create_deal: "Criar negócio", move_pipeline_stage: "Mudar de fase",
  notify_team: "Avisar a equipa", condition: "Condição", action: "Ação",
};

const KIND = {
  conv: { icon: MessageCircle, bg: c.sageSoft, fg: c.sage },
  email: { icon: Mail, bg: c.bossSoft, fg: c.bossText },
  click: { icon: MousePointerClick, bg: c.bossSoft, fg: c.bossText },
  book: { icon: Calendar, bg: c.infoSoft, fg: c.info },
  note: { icon: StickyNote, bg: c.amberSoft, fg: c.amber },
  deal: { icon: Handshake, bg: c.infoSoft, fg: c.info },
  auto: { icon: Zap, bg: c.bossSoft, fg: c.bossText },
  tag: { icon: TagIcon, bg: c.bossSoft, fg: c.bossText },
  form: { icon: ClipboardList, bg: c.bossSoft, fg: c.bossText },
  created: { icon: UserPlus, bg: c.folha2, fg: c.mist },
};
const FILTERS = [
  ["all", "Tudo"], ["conv", "Conversas"], ["email", "Emails"], ["book", "Marcações"], ["form", "Formulários"],
  ["deal", "Negócios"], ["note", "Notas"], ["auto", "Automações"],
];
const BOOKING_STATUS = { confirmed: "Confirmada", pending_payment: "À espera do sinal", completed: "Concluída", cancelled: "Cancelada", no_show: "Faltou" };
const EMAIL_STATUS = { queued: "Na fila", sent: "Enviado", delivered: "Entregue", opened: "Abriu", clicked: "Clicou", bounced: "Não chegou", failed: "Falhou" };

async function safe(promise) {
  try {
    const { data, error } = await promise;
    return error ? [] : data || [];
  } catch {
    return [];
  }
}

function useCardData(brandId, contact) {
  return useQuery({
    queryKey: ["crm_card", contact.id],
    queryFn: async () => {
      const convs = await safe(supabase.from("whatsapp_conversations").select("id").eq("contact_id", contact.id));
      const convIds = convs.map((x) => x.id);
      const [msgs, emails, bookings, forms, acts, deals, runs, ctags, packs, referrer] = await Promise.all([
        convIds.length
          ? safe(supabase.from("whatsapp_messages").select("id, direction, type, body, template_name, created_at").in("conversation_id", convIds).order("created_at", { ascending: false }).limit(60))
          : [],
        safe(supabase.from("email_sends").select("id, status, sent_at, created_at, error, email_campaigns(name, subject), automation_steps(config, automations(name))")
          .eq("contact_id", contact.id).order("created_at", { ascending: false }).limit(40)),
        safe(supabase.from("booking_appointments").select("id, starts_at, status, booking_services(name), booking_staff(name)")
          .eq("brand_id", brandId).eq("contact_id", contact.id).order("starts_at", { ascending: false }).limit(40)),
        safe(supabase.from("form_submissions").select("id, submitted_at, answers, forms(name)").eq("contact_id", contact.id).order("submitted_at", { ascending: false }).limit(30)),
        safe(supabase.from("activities").select("id, type, body, created_at, deal_id").eq("contact_id", contact.id).order("created_at", { ascending: false }).limit(80)),
        safe(supabase.from("deals").select("id, title, value, status, created_at, stage_changed_at, pipelines(name), pipeline_stages(name)").eq("contact_id", contact.id).order("created_at", { ascending: false })),
        safe(supabase.from("automation_runs").select("id, status, next_run_at, created_at, automations(name), automation_steps(type, action_type)").eq("contact_id", contact.id).order("created_at", { ascending: false }).limit(30)),
        safe(supabase.from("contact_tags").select("created_at, tags(name)").eq("contact_id", contact.id)),
        safe(supabase.from("client_packs").select("id, name, sessions_total, sessions_used, expires_at, status").eq("contact_id", contact.id).eq("status", "active")),
        contact.referredBy ? safe(supabase.from("contacts").select("name").eq("id", contact.referredBy)) : [],
      ]);
      return { msgs, emails, bookings, forms, acts, deals, runs, ctags, packs, referrer: referrer[0]?.name || "" };
    },
  });
}

function buildTimeline(d, contact) {
  const out = [];
  for (const m of d.msgs) {
    out.push({ kind: "conv", at: m.created_at, title: m.direction === "inbound" ? "WhatsApp recebido" : m.type === "template" ? "WhatsApp enviado (modelo)" : "WhatsApp enviado",
      quote: m.body || (m.template_name ? `Modelo ${m.template_name}` : m.type !== "text" ? "Ficheiro" : "") });
  }
  for (const e of d.emails) {
    const subject = e.email_campaigns?.subject || e.email_campaigns?.name || e.automation_steps?.config?.subject || "email";
    const via = e.email_campaigns ? `Campanha ${e.email_campaigns.name}` : e.automation_steps?.automations?.name ? `Automação ${e.automation_steps.automations.name}` : "";
    out.push({ kind: e.status === "clicked" ? "click" : "email", filter: "email", at: e.sent_at || e.created_at,
      title: `${e.status === "opened" ? "Abriu o email" : e.status === "clicked" ? "Clicou no email" : "Email"} ${subject}`,
      detail: [EMAIL_STATUS[e.status] && e.status !== "opened" && e.status !== "clicked" ? EMAIL_STATUS[e.status] : "", via, e.error].filter(Boolean).join(". ") });
  }
  for (const b of d.bookings) {
    out.push({ kind: "book", at: b.starts_at, title: `Marcação: ${b.booking_services?.name || "serviço"}`,
      detail: [fmtWhen(b.starts_at), b.booking_staff?.name && `com ${b.booking_staff.name}`, BOOKING_STATUS[b.status]].filter(Boolean).join(", ") });
  }
  for (const f of d.forms) {
    const n = Object.keys(f.answers || {}).length;
    out.push({ kind: "form", at: f.submitted_at, title: `Respondeu ao formulário ${f.forms?.name || ""}`.trim(), detail: n ? `${n} ${n === 1 ? "resposta" : "respostas"}` : "" });
  }
  for (const a of d.acts) {
    if (a.type === "note") out.push({ kind: "note", at: a.created_at, title: "Nota", quote: a.body });
    else if (a.type === "stage_change") out.push({ kind: "deal", at: a.created_at, title: "Negócio mudou de fase", detail: a.body });
    else out.push({ kind: a.deal_id ? "deal" : "note", at: a.created_at, title: { task: "Tarefa", call: "Chamada", meeting: "Reunião", email: "Email", whatsapp: "WhatsApp", system: "Registo" }[a.type] || "Registo", detail: a.body });
  }
  for (const dl of d.deals) {
    out.push({ kind: "deal", at: dl.created_at, title: `Negócio criado: ${dl.title}`, detail: [money(dl.value), dl.pipelines?.name && `Pipeline ${dl.pipelines.name}`].filter(Boolean).join(", ") });
  }
  for (const r of d.runs) {
    out.push({ kind: "auto", at: r.created_at, title: `Entrou na automação ${r.automations?.name || ""}`.trim(),
      detail: { running: "A correr", waiting: "À espera do próximo passo", completed: "Terminou", failed: "Falhou", cancelled: "Parou" }[r.status] || "" });
  }
  for (const t of d.ctags) if (t.created_at && t.tags?.name) out.push({ kind: "tag", filter: "none", at: t.created_at, title: `Tag posta: ${t.tags.name}` });
  out.push({ kind: "created", filter: "none", at: contact.createdAt, title: "Contacto criado", detail: contact.source ? `Veio de: ${sourceLabel(contact.source)}` : "" });
  return out.filter((x) => x.at).sort((a, b) => new Date(b.at) - new Date(a.at));
}

function useTagActions(brandId, contactId) {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["crm_contacts", brandId] });
    qc.invalidateQueries({ queryKey: ["crm_card", contactId] });
  };
  const toggle = useMutation({
    mutationFn: async ({ tagId, active }) => {
      const { error } = active
        ? await supabase.from("contact_tags").upsert({ brand_id: brandId, contact_id: contactId, tag_id: tagId }, { onConflict: "contact_id,tag_id", ignoreDuplicates: true })
        : await supabase.from("contact_tags").delete().eq("contact_id", contactId).eq("tag_id", tagId);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
  const create = useMutation({
    mutationFn: async (name) => {
      const { data, error } = await supabase.from("tags").insert({ brand_id: brandId, name }).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_tags", brandId] }),
  });
  return { toggle, create };
}

function TagPicker({ brandId, have, onPick, onCreate, onClose }) {
  const [q, setQ] = useState("");
  const tagsQ = useQuery({
    queryKey: ["crm_tags", brandId],
    queryFn: async () => {
      const { data, error } = await supabase.from("tags").select("*").eq("brand_id", brandId).order("name");
      if (error) throw error;
      return data;
    },
  });
  const list = (tagsQ.data || []).filter((t) => !have.has(t.id) && t.name.toLowerCase().includes(q.trim().toLowerCase()));
  const exact = (tagsQ.data || []).some((t) => t.name.toLowerCase() === q.trim().toLowerCase());
  return (
    <div style={{ position: "absolute", zIndex: 20, top: "calc(100% + 6px)", left: 0, width: 280, maxWidth: "80vw", padding: 8, background: c.folha, border: `1px solid ${c.lineStrong}`, borderRadius: 6 }}>
      <label style={{ display: "flex", alignItems: "center", gap: 6, padding: "0 8px", minHeight: 40, border: `1px solid ${c.lineStrong}`, borderRadius: 6, color: c.mistLight }}>
        <Search size={15} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar ou criar tag"
          onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
          style={{ ...sans, flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", color: c.ink, fontSize: 14 }} />
      </label>
      <div style={{ maxHeight: 240, overflowY: "auto", marginTop: 4 }}>
        {list.slice(0, 50).map((t) => (
          <button key={t.id} type="button" onClick={() => onPick(t)}
            style={{ ...sans, display: "block", width: "100%", minHeight: 38, padding: "0 8px", background: "none", border: "none", textAlign: "left", fontSize: 14.5, color: c.ink, cursor: "pointer" }}>
            {t.name}
          </button>
        ))}
        {q.trim() && !exact && (
          <button type="button" onClick={() => onCreate(q.trim())}
            style={{ ...sans, display: "flex", alignItems: "center", gap: 6, width: "100%", minHeight: 38, padding: "0 8px", background: "none", border: "none", textAlign: "left", fontSize: 14.5, fontWeight: 700, color: c.bossText, cursor: "pointer" }}>
            <Plus size={14} /> Criar a tag "{q.trim()}"
          </button>
        )}
        {!list.length && !q.trim() && <div style={{ ...sans, padding: 8, fontSize: 14, color: c.mist }}>Já tem todas as tags.</div>}
      </div>
    </div>
  );
}

const box = { background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "14px 16px" };
const h2 = { ...serif, fontWeight: 400, fontSize: 20, margin: 0, color: c.ink };
const lbl = { ...sans, fontSize: 13, color: c.mistLight };
const val = { ...sans, fontSize: 14.5, color: c.ink, overflowWrap: "anywhere" };

export default function ContactCard({ brand, contact, session, onBack, onEdit, onDelete }) {
  const qc = useQueryClient();
  const dataQ = useCardData(brand.id, contact);
  const d = dataQ.data;
  const { toggle, create } = useTagActions(brand.id, contact.id);
  const [picker, setPicker] = useState(false);
  const [filter, setFilter] = useState("all");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const noteRef = useRef(null);

  const timeline = useMemo(() => (d ? buildTimeline(d, contact) : []), [d, contact]);
  const shown = timeline.filter((it) => filter === "all" || (it.filter || it.kind) === filter || (filter === "email" && it.kind === "click"));

  const addNote = useMutation({
    mutationFn: async (body) => {
      const { error } = await supabase.from("activities").insert({ brand_id: brand.id, contact_id: contact.id, type: "note", body, created_by: session.id });
      if (error) throw error;
    },
    onSuccess: () => { setNote(""); qc.invalidateQueries({ queryKey: ["crm_card", contact.id] }); },
  });

  const have = new Set(contact.tags.map((t) => t.id));
  const pick = async (t) => {
    setErr(""); setPicker(false);
    try { await toggle.mutateAsync({ tagId: t.id, active: true }); } catch (e) { setErr(e.message); }
  };
  const createAndPick = async (name) => {
    setErr(""); setPicker(false);
    try { const t = await create.mutateAsync(name); await toggle.mutateAsync({ tagId: t.id, active: true }); } catch (e) { setErr(e.code === "23505" ? "Já existe uma tag com esse nome." : e.message); }
  };
  const removeTag = async (t) => {
    setErr("");
    try { await toggle.mutateAsync({ tagId: t.id, active: false }); } catch (e) { setErr(e.message); }
  };

  const now = Date.now();
  const nextBooking = d?.bookings.filter((b) => new Date(b.starts_at).getTime() > now && ["confirmed", "pending_payment"].includes(b.status))
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at))[0];
  const runsOn = (d?.runs || []).filter((r) => r.status === "running" || r.status === "waiting");
  const dealsOpen = (d?.deals || []).filter((x) => x.status === "open");
  const custom = Object.entries(contact.customFields || {}).filter(([, v]) => v !== null && v !== "" && typeof v !== "object");
  const consent = [["WhatsApp", contact.optedInWhatsapp], ["Email", contact.optedInEmail], ["SMS", contact.optedInSms]];
  const birth = contact.birthDate ? new Date(`${contact.birthDate}T12:00:00Z`).toLocaleDateString("pt-PT", { day: "numeric", month: "long", timeZone: "UTC" }) : "";

  let lastDay = "";
  return (
    <div>
      <button type="button" onClick={onBack} style={{ ...sans, display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, fontSize: 14, color: c.mist, background: "none", border: "none", padding: 0, cursor: "pointer" }}>
        <ArrowLeft size={15} /> Contactos
      </button>

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 16, marginTop: 8 }}>
        <span style={{ flex: "none", width: 64, height: 64, borderRadius: 999, background: c.bossSoft, color: c.bossText, display: "inline-flex", alignItems: "center", justifyContent: "center", ...sans, fontSize: 22, fontWeight: 700 }}>
          {initials(contact.name)}
        </span>
        <div style={{ flex: "1 1 260px", minWidth: 0 }}>
          <h1 style={{ ...display, fontSize: 28, color: c.ink, margin: 0 }}>{contact.name}</h1>
          <div style={{ ...sans, fontSize: 14, color: c.mist, marginTop: 4 }}>
            No CRM desde {fmtDay(contact.createdAt)}{contact.source ? `, veio de: ${sourceLabel(contact.source).toLowerCase()}` : ""}.
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 10, position: "relative" }}>
            {contact.tags.map((t) => (
              <span key={t.id} style={{ ...sans, display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 6px 3px 10px", borderRadius: 999, background: c.bossSoft, color: c.bossText, fontSize: 13, fontWeight: 700 }}>
                {t.name}
                <button type="button" onClick={() => removeTag(t)} aria-label={`Tirar a tag ${t.name}`}
                  style={{ display: "inline-flex", width: 22, height: 22, alignItems: "center", justifyContent: "center", background: "none", border: "none", color: c.bossText, cursor: "pointer", padding: 0 }}>
                  <X size={13} />
                </button>
              </span>
            ))}
            <span style={{ position: "relative" }}>
              <button type="button" onClick={() => setPicker((v) => !v)}
                style={{ ...sans, padding: "4px 12px", borderRadius: 999, background: "transparent", border: `1px dashed ${c.lineStrong}`, color: c.mist, fontSize: 13.5, fontWeight: 700, cursor: "pointer" }}>
                + Tag
              </button>
              {picker && <TagPicker brandId={brand.id} have={have} onPick={pick} onCreate={createAndPick} onClose={() => setPicker(false)} />}
            </span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", marginTop: 10 }}>
            {consent.map(([label, ok]) => (
              <span key={label} style={{ ...sans, display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13.5, color: c.mist }}>
                <span style={{ width: 8, height: 8, borderRadius: 999, background: ok ? c.sage : c.lineStrong }} />
                {label}: <b style={{ color: ok ? c.sage : c.mist }}>{ok ? "pode receber" : "não autorizou"}</b>
              </span>
            ))}
          </div>
          {err && <div role="alert" style={{ ...sans, marginTop: 8, fontSize: 14, color: c.rose }}>{err}</div>}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button type="button" onClick={onEdit} style={btnGhost}><Pencil size={14} /> Editar dados</button>
          <button type="button" onClick={() => noteRef.current?.focus()} style={btnGhost}><StickyNote size={14} /> Nota</button>
          <button type="button" onClick={onDelete} style={{ ...btnGhost, color: c.rose }}><Trash2 size={14} /> Apagar</button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "var(--bb-split, minmax(0, 340px) minmax(0, 1fr))", gap: 16, marginTop: 18, alignItems: "start" }}>
        <div style={{ display: "grid", gap: 12 }}>
          <section style={box}>
            <h2 style={{ ...h2, marginBottom: 8 }}>Próxima marcação</h2>
            {nextBooking ? (
              <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                <span style={{ flex: "none", width: 42, height: 42, borderRadius: 6, background: c.infoSoft, color: c.info, display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Calendar size={20} /></span>
                <div>
                  <div style={{ ...sans, fontSize: 15, fontWeight: 700, color: c.ink }}>{fmtWhen(nextBooking.starts_at)}</div>
                  <div style={{ ...sans, fontSize: 14, color: c.mist }}>
                    {[nextBooking.booking_services?.name, nextBooking.booking_staff?.name && `com ${nextBooking.booking_staff.name}`, nextBooking.status === "pending_payment" ? "à espera do sinal" : ""].filter(Boolean).join(", ")}
                  </div>
                </div>
              </div>
            ) : <div style={{ ...sans, fontSize: 14.5, color: c.mist }}>{dataQ.isLoading ? "A carregar…" : "Sem marcação."}</div>}
          </section>

          {(runsOn.length > 0 || dealsOpen.length > 0 || (d?.packs || []).length > 0) && (
            <section style={box}>
              <h2 style={{ ...h2, marginBottom: 4 }}>Em curso</h2>
              {runsOn.map((r) => (
                <div key={r.id} style={{ padding: "8px 0", borderTop: `1px solid ${c.line}` }}>
                  <div style={lbl}>Automação</div>
                  <div style={val}>
                    <b>{r.automations?.name || "Automação"}</b>
                    {r.automation_steps && <><br />Último passo feito: {STEP_LABELS[r.automation_steps.action_type || r.automation_steps.type] || "passo"}</>}
                    {r.status === "waiting" && r.next_run_at && <><br /><span style={{ color: c.mist }}>Próximo passo: {fmtWhen(r.next_run_at)}</span></>}
                  </div>
                </div>
              ))}
              {dealsOpen.map((x) => (
                <div key={x.id} style={{ padding: "8px 0", borderTop: `1px solid ${c.line}` }}>
                  <div style={lbl}>Negócio</div>
                  <div style={val}>
                    <b>{x.title}</b>{x.value != null ? `, ${money(x.value)}` : ""}
                    <br /><span style={{ color: c.mist }}>
                      {[x.pipelines?.name && `Pipeline ${x.pipelines.name}`, x.pipeline_stages?.name && `fase ${x.pipeline_stages.name}`, x.stage_changed_at && `há ${daysSince(x.stage_changed_at)} dias`].filter(Boolean).join(", ")}
                    </span>
                  </div>
                </div>
              ))}
              {(d?.packs || []).map((p) => (
                <div key={p.id} style={{ padding: "8px 0", borderTop: `1px solid ${c.line}` }}>
                  <div style={lbl}><Package size={12} /> Pack</div>
                  <div style={val}><b>{p.name}</b>: {p.sessions_used} de {p.sessions_total} usadas{p.expires_at ? `. Válido até ${fmtDay(p.expires_at)}` : ""}</div>
                  <div style={{ height: 6, borderRadius: 999, background: c.folha2, border: `1px solid ${c.line}`, marginTop: 6, overflow: "hidden" }}>
                    <div style={{ width: `${Math.min(100, Math.round((p.sessions_used / p.sessions_total) * 100))}%`, height: "100%", background: c.info }} />
                  </div>
                </div>
              ))}
            </section>
          )}

          <section style={box}>
            <h2 style={{ ...h2, marginBottom: 4 }}>Sobre {contact.name.split(" ")[0]}</h2>
            {[
              ["Telemóvel", contact.phone], ["Email", contact.email], ["Aniversário", birth], ["Indicada por", d?.referrer],
              ["Origem", sourceLabel(contact.source)],
              ...custom.map(([k, v]) => [k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, " "), String(v)]),
            ].filter(([, v]) => v).map(([l, v]) => (
              <div key={l} style={{ padding: "8px 0", borderTop: `1px solid ${c.line}` }}>
                <div style={lbl}>{l}</div>
                <div style={val}>{v}</div>
              </div>
            ))}
          </section>
        </div>

        <section style={box}>
          <h2 style={{ ...h2, marginBottom: 10 }}>Linha do tempo</h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-start" }}>
            <label style={{ flex: "1 1 280px", minWidth: 0 }}>
              <span style={{ position: "absolute", left: -9999 }}>Nota para a equipa</span>
              <textarea ref={noteRef} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Escrever uma nota para a equipa"
                style={{ ...inputStyle, resize: "vertical" }} />
            </label>
            <button type="button" onClick={() => note.trim() && addNote.mutate(note.trim())} disabled={!note.trim() || addNote.isPending} style={{ ...btnPrimary, minHeight: 44 }}>
              {addNote.isPending ? "A guardar…" : "Guardar nota"}
            </button>
          </div>
          {addNote.error && <div style={{ ...sans, fontSize: 14, color: c.rose, marginTop: 6 }}>{addNote.error.message}</div>}
          <div role="tablist" aria-label="Filtrar a linha do tempo" style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "12px 0 4px" }}>
            {FILTERS.map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
                style={{ ...sans, minHeight: 36, padding: "0 12px", borderRadius: 999, fontSize: 13.5, fontWeight: 700, cursor: "pointer",
                  border: `1px solid ${filter === k ? c.boss : c.lineStrong}`, background: filter === k ? c.boss : c.folha, color: filter === k ? c.onBoss : c.ink }}>
                {label}
              </button>
            ))}
          </div>
          {dataQ.isLoading && <div style={{ ...sans, padding: "16px 0", color: c.mist }}>A carregar…</div>}
          {!dataQ.isLoading && shown.length === 0 && <div style={{ ...sans, padding: "16px 0", fontSize: 14.5, color: c.mist }}>Nada deste tipo ainda.</div>}
          {shown.map((it, i) => {
            const k = KIND[it.kind] || KIND.created;
            const Icon = k.icon;
            const dayKey = ymd(it.at);
            const showDay = dayKey !== lastDay;
            lastDay = dayKey;
            return (
              <div key={`${it.kind}-${it.at}-${i}`}>
                {showDay && <div style={{ ...serif, fontSize: 16, color: c.ink, margin: "16px 0 4px" }}>{fmtDay(it.at)}</div>}
                <div style={{ display: "flex", gap: 12, padding: "10px 0", borderTop: `1px solid ${c.line}` }}>
                  <span style={{ flex: "none", width: 34, height: 34, borderRadius: 6, background: k.bg, color: k.fg, display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon size={17} /></span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                      <b style={{ ...sans, fontSize: 14.5, color: c.ink }}>{it.title}</b>
                      <span style={{ ...sans, fontSize: 13, color: c.mistLight }}>{fmtTime(it.at)}</span>
                    </div>
                    {it.detail && <div style={{ ...sans, fontSize: 14, color: c.mist, marginTop: 2 }}>{it.detail}</div>}
                    {it.quote && <div style={{ ...sans, marginTop: 6, padding: "8px 12px", background: c.folha2, borderRadius: 6, fontSize: 14.5, color: c.ink, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{it.quote}</div>}
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
}
