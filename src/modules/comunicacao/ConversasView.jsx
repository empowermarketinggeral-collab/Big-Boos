import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase, invokeFunction } from "../../lib/supabaseClient.js";
import { c, sans, inputStyle, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import { useUrlState } from "../../shared/urlState.js";
import { MessageBubble, StartConversationModal, useLiveWhatsapp, isUnread } from "../whatsapp/WhatsappModule.jsx";
import { SendSmsModal } from "../sms/SmsModule.jsx";
import { ArrowLeft, Search, Send, AlertCircle, CheckCircle2, Mail, MessageSquare, CalendarDays, Zap, UserRound } from "lucide-react";

/* ---------------------------------------------------------
   CONVERSAS — uma só caixa de entrada (Comunicação).
   Lê o que já existe: conversas e mensagens do WhatsApp, emails
   enviados (email_sends) e SMS (sms_messages). Só o WhatsApp tem ida e
   volta; email e SMS aparecem como histórico, porque as respostas por
   esses canais ainda não chegam ao Big Boss. As chaves de cache são as
   mesmas do módulo WhatsApp, por isso o "por ler" fica igual nos dois.
--------------------------------------------------------- */

const timeLabel = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Ontem";
  return d.toLocaleDateString("pt-PT", { day: "numeric", month: "short" });
};
const fullTime = (iso) => (iso ? new Date(iso).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
const initials = (name) => String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const CH_LABEL = { whatsapp: "WhatsApp", email: "Email", sms: "SMS" };

function useNarrow(query = "(max-width: 860px)") {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia?.(query).matches);
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return undefined;
    const onChange = () => setNarrow(media.matches);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, [query]);
  return narrow;
}

/* ---------------------------------------------------------
   DATA
--------------------------------------------------------- */
// Igual ao módulo WhatsApp (mesma chave, mesma forma).
function useConversations(brandId) {
  return useQuery({
    queryKey: ["whatsapp_conversations", brandId],
    enabled: !!brandId,
    refetchInterval: 8000,
    queryFn: async () => {
      const { data, error } = await supabase.from("whatsapp_conversations").select("*, contacts(id,name)").eq("brand_id", brandId).order("last_message_at", { ascending: false, nullsFirst: false });
      if (error) throw error;
      return data;
    },
  });
}

// Últimos emails e SMS de cada contacto (para quem ainda não tem conversa de WhatsApp).
function useOtherChannels(brandId) {
  return useQuery({
    queryKey: ["comm_inbox_others", brandId],
    enabled: !!brandId,
    refetchInterval: 60000,
    queryFn: async () => {
      const [em, sm] = await Promise.all([
        supabase.from("email_sends").select("contact_id, sent_at, created_at, email_campaigns(subject), contacts(id,name,email,phone)").eq("brand_id", brandId).not("contact_id", "is", null).order("created_at", { ascending: false }).limit(1000),
        supabase.from("sms_messages").select("contact_id, body, created_at, contacts(id,name,email,phone)").eq("brand_id", brandId).not("contact_id", "is", null).order("created_at", { ascending: false }).limit(1000),
      ]);
      return {
        email: (em.data || []).map((r) => ({ contactId: r.contact_id, contact: r.contacts, at: r.sent_at || r.created_at, text: r.email_campaigns?.subject ? `Email: ${r.email_campaigns.subject}` : "Email enviado" })),
        sms: (sm.data || []).map((r) => ({ contactId: r.contact_id, contact: r.contacts, at: r.created_at, text: r.body || "SMS enviado" })),
      };
    },
  });
}

function useMessages(conversationId) {
  return useQuery({
    queryKey: ["whatsapp_messages", conversationId],
    enabled: !!conversationId,
    refetchInterval: 5000,
    queryFn: async () => {
      const { data, error } = await supabase.from("whatsapp_messages").select("*").eq("conversation_id", conversationId).order("created_at", { ascending: true });
      if (error) throw error;
      return data;
    },
  });
}

function useTemplates(brandId) {
  return useQuery({
    queryKey: ["whatsapp_templates", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      const { data, error } = await supabase.from("whatsapp_templates").select("*").eq("brand_id", brandId).order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}

// Ficha resumida, emails/SMS enviados, próxima marcação e automação em curso.
function useContactSide(brandId, contactId) {
  return useQuery({
    queryKey: ["comm_contact_side", contactId],
    enabled: !!contactId,
    refetchInterval: 30000,
    queryFn: async () => {
      const safe = (p) => p.then((r) => r.data || null, () => null);
      const now = new Date().toISOString();
      const [contact, emails, sms, booking, runs] = await Promise.all([
        safe(supabase.from("contacts").select("id, name, email, phone, opted_in_email, opted_in_whatsapp, opted_in_sms").eq("id", contactId).maybeSingle()),
        safe(supabase.from("email_sends").select("id, status, sent_at, created_at, email_campaigns(subject), automation_steps(config)").eq("brand_id", brandId).eq("contact_id", contactId).order("created_at", { ascending: false }).limit(50)),
        safe(supabase.from("sms_messages").select("id, body, status, created_at").eq("brand_id", brandId).eq("contact_id", contactId).order("created_at", { ascending: false }).limit(50)),
        safe(supabase.from("booking_appointments").select("id, starts_at, status, booking_services(name)").eq("contact_id", contactId).in("status", ["confirmed", "pending_payment"]).gte("starts_at", now).order("starts_at").limit(1)),
        safe(supabase.from("automation_runs").select("id, status, automations(name)").eq("contact_id", contactId).eq("status", "running").limit(3)),
      ]);
      return {
        contact,
        emails: (emails || []).map((m) => ({ kind: "email", id: `e${m.id}`, at: m.sent_at || m.created_at, text: m.email_campaigns?.subject || m.automation_steps?.config?.subject || "Email", status: m.status })),
        sms: (sms || []).map((m) => ({ kind: "sms", id: `s${m.id}`, at: m.created_at, text: m.body, status: m.status })),
        nextBooking: (booking || [])[0] || null,
        runs: runs || [],
      };
    },
  });
}

/* ---------------------------------------------------------
   LISTA
--------------------------------------------------------- */
function buildEntries(conversations, others) {
  const map = new Map();
  for (const conv of conversations) {
    const key = conv.contact_id || `wa:${conv.id}`;
    map.set(key, {
      key, contactId: conv.contact_id || null, name: conv.contacts?.name || conv.wa_contact_phone, sub: conv.wa_contact_phone,
      lastAt: conv.last_message_at, lastChannel: "whatsapp", lastText: "WhatsApp", conv, unread: isUnread(conv),
      channels: new Set(["whatsapp"]),
    });
  }
  for (const ch of ["email", "sms"]) {
    for (const row of others?.[ch] || []) {
      if (!row.contact) continue;
      const key = row.contactId;
      const existing = map.get(key);
      if (existing) {
        existing.channels.add(ch);
        if (new Date(row.at) > new Date(existing.lastAt || 0)) Object.assign(existing, { lastAt: row.at, lastChannel: ch, lastText: row.text });
      } else {
        map.set(key, {
          key, contactId: key, name: row.contact.name || row.contact.email || row.contact.phone, sub: ch === "email" ? row.contact.email : row.contact.phone,
          lastAt: row.at, lastChannel: ch, lastText: row.text, conv: null, unread: false, channels: new Set([ch]),
        });
      }
    }
  }
  return [...map.values()].sort((a, b) => (b.unread - a.unread) || new Date(b.lastAt || 0) - new Date(a.lastAt || 0));
}

function EntryRow({ entry, active, onSelect }) {
  const unread = entry.unread && !active;
  return (
    <button type="button" onClick={onSelect}
      style={{ display: "flex", gap: 10, alignItems: "flex-start", width: "100%", textAlign: "left", padding: "12px 14px", border: "none", borderBottom: `1px solid ${c.line}`, cursor: "pointer",
        background: active ? c.bossSoft : unread ? `color-mix(in srgb, ${c.roseSolid} 7%, transparent)` : "transparent", boxShadow: unread ? `inset 3px 0 0 ${c.roseSolid}` : "none" }}>
      <span style={{ ...sans, flex: "none", width: 38, height: 38, borderRadius: 999, background: c.folha2, color: c.bossText, fontWeight: 700, fontSize: 13.5, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{initials(entry.name)}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <span style={{ ...sans, fontSize: 14.5, fontWeight: unread ? 700 : 600, color: c.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{entry.name}</span>
          <span style={{ ...sans, fontSize: 12.5, color: unread ? c.rose : c.mistLight, flex: "none" }}>{timeLabel(unread && entry.conv?.last_inbound_at ? entry.conv.last_inbound_at : entry.lastAt)}</span>
        </span>
        <span style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 2 }}>
          <span style={{ ...sans, fontSize: 13, color: c.mist, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{entry.lastText}</span>
          {unread && <span style={{ ...sans, fontSize: 12.5, fontWeight: 700, color: "#fff", background: c.roseSolid, borderRadius: 999, padding: "0 8px", flex: "none" }}>Nova</span>}
        </span>
      </span>
    </button>
  );
}

/* ---------------------------------------------------------
   CONVERSA ABERTA
--------------------------------------------------------- */
function HistoryBubble({ item }) {
  const Icon = item.kind === "email" ? Mail : MessageSquare;
  return (
    <div style={{ display: "flex", justifyContent: "flex-end" }}>
      <div style={{ maxWidth: "78%", padding: "8px 12px", borderRadius: 3, background: c.folha, border: `1px dashed ${c.lineStrong}`, color: c.ink }}>
        <div style={{ ...sans, fontSize: 12.5, color: c.mist, display: "flex", alignItems: "center", gap: 5, marginBottom: 3 }}>
          <Icon size={12} /> {item.kind === "email" ? "Email enviado" : "SMS enviado"}
        </div>
        <div style={{ ...sans, fontSize: 14.5, whiteSpace: "pre-wrap" }}>{item.text}</div>
        <div style={{ ...sans, fontSize: 12.5, marginTop: 4, color: c.mistLight, display: "flex", alignItems: "center", gap: 4 }}>
          {fullTime(item.at)}
          {item.status === "failed" || item.status === "bounced" ? <AlertCircle size={11} color={c.rose} /> : <CheckCircle2 size={11} />}
        </div>
      </div>
    </div>
  );
}

function Notice({ children, action, onAction, tone = "amber" }) {
  const color = tone === "amber" ? c.amber : c.mist;
  return (
    <div style={{ border: `1px solid ${color}`, background: `color-mix(in srgb, ${color} 8%, transparent)`, borderRadius: 3, padding: "10px 12px", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
      <AlertCircle size={15} color={color} style={{ flex: "none" }} />
      <div style={{ ...sans, flex: "1 1 220px", fontSize: 14, color: c.ink, lineHeight: 1.45 }}>{children}</div>
      {action && <button type="button" onClick={onAction} style={{ ...btnPrimary, padding: "8px 14px", fontSize: 14 }}>{action}</button>}
    </div>
  );
}

function ConversationPane({ brand, entry, onBack, onOpenContact, hasSms }) {
  const qc = useQueryClient();
  const conv = entry.conv;
  const messagesQ = useMessages(conv?.id);
  const templates = useTemplates(brand.id).data;
  const templatesByName = useMemo(() => new Map((templates || []).map((t) => [t.name, t])), [templates]);
  const sideQ = useContactSide(brand.id, entry.contactId);
  const side = sideQ.data;
  const contact = side?.contact;
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [modal, setModal] = useState(null);
  const bottomRef = useRef(null);

  // Abrir a conversa marca-a como lida (para toda a equipa).
  useEffect(() => {
    if (!conv || !isUnread(conv)) return;
    supabase.rpc("whatsapp_mark_read", { p_conversation: conv.id }).then(({ error: e }) => {
      if (!e) qc.invalidateQueries({ queryKey: ["whatsapp_conversations", brand.id] });
    });
  }, [conv?.id, conv?.last_inbound_at, conv?.read_at, brand.id, qc]);

  const items = useMemo(() => {
    const wa = (messagesQ.data || []).map((m) => ({ kind: "whatsapp", id: `w${m.id}`, at: m.created_at, message: m }));
    return [...wa, ...(side?.emails || []), ...(side?.sms || [])].sort((a, b) => new Date(a.at) - new Date(b.at));
  }, [messagesQ.data, side]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ block: "end" }); }, [items.length]);

  const windowOpen = !!conv?.window_expires_at && new Date(conv.window_expires_at) > new Date();
  const phone = contact?.phone || conv?.wa_contact_phone || "";
  const canWhatsapp = !!phone && (!!conv || contact?.opted_in_whatsapp);
  const canReceive = [contact?.opted_in_whatsapp && "WhatsApp", contact?.opted_in_email && "Email", contact?.opted_in_sms && "SMS"].filter(Boolean);

  const send = async () => {
    const body = text.trim();
    if (!body || !conv) return;
    setError(""); setSending(true); setText("");
    try {
      await invokeFunction("whatsapp-send", { conversationId: conv.id, body });
      qc.invalidateQueries({ queryKey: ["whatsapp_messages", conv.id] });
      qc.invalidateQueries({ queryKey: ["whatsapp_conversations", brand.id] });
    } catch (e) {
      setText(body);
      setError(e.message || "Não foi possível enviar.");
    } finally {
      setSending(false);
    }
  };

  let composer;
  if (conv && windowOpen) {
    composer = (
      <div style={{ display: "flex", gap: 8 }}>
        <input style={inputStyle} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} placeholder="Escrever pelo WhatsApp" aria-label="Mensagem" />
        <button type="button" onClick={send} disabled={sending || !text.trim()} aria-label="Enviar" style={{ ...btnPrimary, padding: "9px 14px" }}><Send size={15} /></button>
      </div>
    );
  } else if (canWhatsapp) {
    composer = (
      <Notice action="Escolher modelo aprovado" onAction={() => setModal("template")}>
        {conv ? "Passaram mais de 24 horas desde a última mensagem dela. O WhatsApp só deixa escrever com um modelo aprovado." : "Ainda não falaram pelo WhatsApp. A primeira mensagem tem de ser um modelo aprovado."}
      </Notice>
    );
  } else if (entry.lastChannel === "sms" && hasSms && contact?.phone) {
    composer = (
      <Notice action="Enviar SMS" onAction={() => setModal("sms")}>
        As respostas por SMS ainda não chegam ao Big Boss. Para lhe escrever, envia um SMS novo{contact?.opted_in_whatsapp ? " ou usa o WhatsApp" : ""}.
      </Notice>
    );
  } else if (contact && contact.opted_in_email && !contact.opted_in_whatsapp) {
    composer = <Notice tone="mist">Ela só deu consentimento para email. As mensagens de email saem pelas campanhas e automações.</Notice>;
  } else {
    composer = <Notice tone="mist">Sem forma de responder daqui: falta o telemóvel ou o consentimento para WhatsApp.</Notice>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div style={{ padding: "10px 16px", borderBottom: `1px solid ${c.lineStrong}`, background: c.folha, display: "flex", alignItems: "center", gap: 10 }}>
        {onBack && (
          <button type="button" onClick={onBack} style={{ ...sans, display: "flex", alignItems: "center", gap: 4, fontSize: 14, color: c.bossText, background: "none", border: "none", padding: "6px 4px 6px 0", cursor: "pointer", flex: "none" }}>
            <ArrowLeft size={16} /> Conversas
          </button>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ ...sans, fontSize: 15.5, fontWeight: 700, color: c.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{entry.name}</div>
          <div style={{ ...sans, fontSize: 13, color: c.mist }}>{contact ? (canReceive.length ? `Pode receber: ${canReceive.join(", ")}` : "Sem consentimento para mensagens") : entry.sub}</div>
        </div>
        {entry.contactId && <button type="button" onClick={() => onOpenContact(entry.contactId)} style={{ ...btnGhost, padding: "7px 12px", fontSize: 14 }}>Ficha</button>}
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 8, background: c.paper }}>
        {items.map((it) => (it.kind === "whatsapp"
          ? <MessageBubble key={it.id} message={it.message} template={it.message.template_name ? templatesByName.get(it.message.template_name) : null} />
          : <HistoryBubble key={it.id} item={it} />))}
        {!items.length && !messagesQ.isLoading && !sideQ.isLoading && <div style={{ ...sans, fontSize: 14, color: c.mist, textAlign: "center", padding: "30px 0" }}>Sem mensagens ainda.</div>}
        <div ref={bottomRef} />
      </div>

      <div style={{ padding: 12, borderTop: `1px solid ${c.line}`, background: c.folha }}>
        {error && <div role="alert" style={{ ...sans, fontSize: 13.5, color: c.rose, marginBottom: 8 }}>{error}</div>}
        {composer}
      </div>

      {modal === "template" && <StartConversationModal brandId={brand.id} initialContactId={entry.contactId || ""} initialPhone={phone} onClose={() => { setModal(null); qc.invalidateQueries({ queryKey: ["whatsapp_conversations", brand.id] }); }} />}
      {modal === "sms" && <SendSmsModal brandId={brand.id} initialContactId={entry.contactId || ""} initialPhone={contact?.phone || ""} onClose={() => { setModal(null); qc.invalidateQueries({ queryKey: ["comm_contact_side", entry.contactId] }); }} />}
    </div>
  );
}

function SidePanel({ brand, entry, onOpenContact, onOpenBooking }) {
  const side = useContactSide(brand.id, entry.contactId).data;
  const box = { background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 14 };
  const label = { ...sans, fontSize: 13, color: c.mist, display: "flex", alignItems: "center", gap: 6, marginBottom: 4 };
  if (!entry.contactId) {
    return <div style={{ ...box, ...sans, fontSize: 14, color: c.mist }}>Este número ainda não tem ficha no CRM.</div>;
  }
  const b = side?.nextBooking;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={box}>
        <div style={label}><CalendarDays size={14} /> Próxima marcação</div>
        <div style={{ ...sans, fontSize: 14.5, color: c.ink }}>
          {b ? `${new Date(b.starts_at).toLocaleString("pt-PT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" })}${b.booking_services?.name ? `, ${b.booking_services.name}` : ""}` : "Nenhuma marcada."}
        </div>
        {!b && onOpenBooking && <button type="button" onClick={onOpenBooking} style={{ ...btnGhost, marginTop: 8, padding: "6px 12px", fontSize: 13.5 }}>Marcar</button>}
      </div>
      <div style={box}>
        <div style={label}><Zap size={14} /> Automação em curso</div>
        <div style={{ ...sans, fontSize: 14.5, color: c.ink }}>{side?.runs?.length ? side.runs.map((r) => r.automations?.name || "Automação").join(", ") : "Nenhuma."}</div>
      </div>
      <button type="button" onClick={() => onOpenContact(entry.contactId)} style={{ ...btnGhost, display: "flex", alignItems: "center", gap: 6, justifyContent: "center" }}>
        <UserRound size={15} /> Abrir a ficha
      </button>
    </div>
  );
}

/* ---------------------------------------------------------
   VISTA
--------------------------------------------------------- */
export default function ConversasView({ brand, onOpenContact, onOpenBooking, hasWhatsapp, hasSms }) {
  const convQ = useConversations(hasWhatsapp ? brand.id : null);
  const othersQ = useOtherChannels(brand.id);
  useLiveWhatsapp(hasWhatsapp ? brand.id : null);
  const narrow = useNarrow();
  const wide = !useNarrow("(max-width: 1180px)");
  const [selectedKey, setSelectedKey] = useUrlState("conversa", "");
  const [filter, setFilter] = useState("todas");
  const [q, setQ] = useState("");
  const [startNew, setStartNew] = useState(false);

  const entries = useMemo(() => buildEntries(convQ.data || [], othersQ.data), [convQ.data, othersQ.data]);
  const unreadCount = entries.filter((e) => e.unread).length;
  const needle = q.trim().toLowerCase();
  const shown = entries.filter((e) => {
    if (filter === "porler" && !e.unread) return false;
    if (["whatsapp", "email", "sms"].includes(filter) && !e.channels.has(filter)) return false;
    if (needle && !`${e.name} ${e.sub || ""}`.toLowerCase().includes(needle)) return false;
    return true;
  });
  const selected = entries.find((e) => e.key === selectedKey) || (narrow ? null : shown[0]) || null;
  const loading = convQ.isLoading || othersQ.isLoading;

  const chips = [["todas", "Todas"], ["porler", unreadCount ? `Por ler (${unreadCount})` : "Por ler"], ...(hasWhatsapp ? [["whatsapp", "WhatsApp"]] : []), ["email", "Email"], ["sms", "SMS"]];

  const list = (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div style={{ padding: 10, borderBottom: `1px solid ${c.line}`, display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ position: "relative" }}>
          <Search size={15} color={c.mist} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)" }} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar" aria-label="Procurar conversas" style={{ ...inputStyle, paddingLeft: 32, minHeight: 38 }} />
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {chips.map(([k, l]) => {
            const on = filter === k;
            return (
              <button key={k} type="button" aria-pressed={on} onClick={() => setFilter(k)}
                style={{ ...sans, minHeight: 32, padding: "0 12px", borderRadius: 999, fontSize: 13.5, fontWeight: 700, cursor: "pointer",
                  border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.boss : c.folha, color: on ? c.onBoss : c.ink }}>{l}</button>
            );
          })}
        </div>
      </div>
      <div style={{ overflowY: "auto", flex: 1, minHeight: 0 }}>
        {shown.map((e) => <EntryRow key={e.key} entry={e} active={selected?.key === e.key} onSelect={() => setSelectedKey(e.key)} />)}
        {!loading && !shown.length && (
          <div style={{ ...sans, fontSize: 14.5, color: c.mist, textAlign: "center", padding: "40px 16px" }}>
            {filter === "porler" ? "Tudo lido." : entries.length ? "Nada com este filtro." : "Ainda não há conversas nem mensagens enviadas."}
          </div>
        )}
        {loading && <div style={{ ...sans, fontSize: 14, color: c.mist, padding: 16 }}>A carregar…</div>}
      </div>
    </div>
  );

  const pane = selected ? (
    <ConversationPane key={selected.key} brand={brand} entry={selected} onBack={narrow ? () => setSelectedKey("") : null} onOpenContact={onOpenContact} hasSms={hasSms} />
  ) : (
    <div style={{ ...sans, fontSize: 14.5, color: c.mist, padding: 24 }}>Escolhe uma conversa.</div>
  );

  return (
    <div>
      {hasWhatsapp && !(narrow && selected) && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}>
          <button type="button" onClick={() => setStartNew(true)} style={btnPrimary}>Nova conversa</button>
        </div>
      )}
      {narrow ? (
        <div style={{ height: "calc(100dvh - 400px)", minHeight: 380, border: `1px solid ${c.line}`, borderRadius: 3, overflow: "hidden", background: c.folha }}>
          {selected ? pane : list}
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: wide && selected ? "minmax(0, 1fr) 240px" : "minmax(0, 1fr)", gap: 14, height: "calc(100vh - 290px)", minHeight: 460 }}>
          <div style={{ display: "grid", gridTemplateColumns: "300px minmax(0, 1fr)", border: `1px solid ${c.line}`, borderRadius: 3, overflow: "hidden", background: c.folha, minHeight: 0 }}>
            <div style={{ borderRight: `1px solid ${c.line}`, minHeight: 0 }}>{list}</div>
            <div style={{ minHeight: 0 }}>{pane}</div>
          </div>
          {wide && selected && <SidePanel brand={brand} entry={selected} onOpenContact={onOpenContact} onOpenBooking={onOpenBooking} />}
        </div>
      )}
      {startNew && <StartConversationModal brandId={brand.id} onClose={() => setStartNew(false)} />}
    </div>
  );
}

export function useUnreadCount(brandId, enabled) {
  const q = useConversations(enabled ? brandId : null);
  return (q.data || []).filter(isUnread).length;
}
