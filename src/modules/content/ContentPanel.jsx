import { useState } from "react";
import { Pencil, Trash2, X, Upload } from "lucide-react";
import { c, sans, serif, inputStyle, btnPrimary, btnGhost, CAN_MANAGE_ROLES } from "../../shared/theme.jsx";
import {
  TYPES, TYPE_LABEL, NETWORKS, NETWORK_LABEL, STATUS, statusOf, longDate, sinceLabel, isVideoUrl, contentRow, uploadMedia,
  useSaveContent, useDeleteContent, useDecide, useComments, useAddComment, metricool, shareUrl, whatsappLink, monthStart, weekOfMonth,
  useInvalidateContent,
} from "./contentData.js";
import ApprovalReview from "./ApprovalReview.jsx";

/* ---------------------------------------------------------
   Cartão de um conteúdo: o que é, quando sai, imagens, legenda,
   roteiro e comentários, com a ação certa para o estado em que está.
   "Editar" abre o formulário no mesmo cartão.
--------------------------------------------------------- */

function Chip({ color, children }) {
  return <span style={{ ...sans, fontSize: 12.5, fontWeight: 700, color, border: `1px solid ${color}`, borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap" }}>{children}</span>;
}

function Label({ children }) {
  return <div style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.mist, marginBottom: 5 }}>{children}</div>;
}

const choice = (on) => ({
  ...sans, fontSize: 13.5, fontWeight: 700, borderRadius: 999, padding: "6px 12px", cursor: "pointer",
  border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.bossSoft : c.folha, color: on ? c.bossText : c.ink,
});

export function ContentEditor({ brand, session, item, settings, onDone, onCancel }) {
  const isNew = !item.id;
  const [draft, setDraft] = useState(() => ({
    type: item.type || "post",
    networks: item.networks?.length ? item.networks : (settings?.networks || ["instagram"]).filter((n) => NETWORKS.some((x) => x.key === n)),
    title: item.title === "Sem título" ? "" : item.title || "",
    date: item.date || "",
    time: item.time || "",
    caption: item.caption || "",
    media: item.media || [],
    script: item.script || "",
    inspiration: item.inspiration || "",
    status: item.status || (item.date ? "producing" : "idea"),
    planMonth: item.planMonth || null,
    planWeek: item.planWeek || null,
  }));
  const [files, setFiles] = useState([]);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = useSaveContent(brand.id);
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const allowed = TYPES.filter((t) => (settings?.content_types || []).includes(t.key) || t.key === draft.type);

  const submit = async () => {
    if (!draft.title.trim()) { setError("Dê um título ao conteúdo."); return; }
    setBusy(true);
    setError("");
    try {
      const uploaded = [];
      for (const f of files) uploaded.push(await uploadMedia(brand.id, f));
      const next = { ...draft, media: [...draft.media, ...uploaded], hadScript: !!item.script, hadInspiration: !!item.inspiration };
      // Com dia, a ideia fica no plano do mês e da semana desse dia.
      if (next.date) { next.planMonth = monthStart(next.date); next.planWeek = weekOfMonth(next.date); }
      const patch = contentRow(next);
      if (!isNew && patch.approval_status === item.status) delete patch.approval_status;
      if (!isNew && item.date !== (next.date || null) && item.metricoolStatus === "scheduled") patch.metricool_status = null;
      const id = await save.mutateAsync({ id: item.id, patch, createdBy: session.id });
      setBusy(false);
      onDone(id);
    } catch (err) {
      setBusy(false);
      setError(/plan_month|script|inspiration_url|approval_status_check/.test(err.message || "")
        ? "Falta correr a migração 123 no Supabase para guardar ideias e roteiros."
        : err.message || "Não foi possível guardar.");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <Label>Tipo</Label>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {allowed.map((t) => <button key={t.key} type="button" onClick={() => set({ type: t.key })} style={choice(draft.type === t.key)}>{t.label}</button>)}
        </div>
      </div>
      <div>
        <Label>Título</Label>
        <input value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="Ex.: Antes e depois da limpeza de pele" style={inputStyle} />
      </div>
      <div>
        <Label>Redes</Label>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {NETWORKS.map((n) => {
            const on = draft.networks.includes(n.key);
            return <button key={n.key} type="button" onClick={() => set({ networks: on ? draft.networks.filter((k) => k !== n.key) : [...draft.networks, n.key] })} style={choice(on)}>{n.label}</button>;
          })}
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
        <div>
          <Label>Dia</Label>
          <input type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} style={inputStyle} />
        </div>
        <div>
          <Label>Hora</Label>
          <input type="time" value={draft.time} onChange={(e) => set({ time: e.target.value })} placeholder={settings?.default_time?.slice(0, 5) || "18:00"} style={inputStyle} />
        </div>
        {!isNew && (
          <div>
            <Label>Estado</Label>
            <select value={draft.status} onChange={(e) => set({ status: e.target.value })} style={inputStyle}>
              {Object.entries(STATUS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
            </select>
          </div>
        )}
      </div>
      {!draft.time && <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginTop: -8 }}>Sem hora, sai às {String(settings?.default_time || "18:00").slice(0, 5)}.</div>}
      <div>
        <Label>Legenda</Label>
        <textarea value={draft.caption} onChange={(e) => set({ caption: e.target.value })} rows={4} style={{ ...inputStyle, resize: "vertical" }} />
      </div>
      <div>
        <Label>Imagens ou vídeo</Label>
        {draft.media.length > 0 && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
            {draft.media.map((m, i) => (
              <div key={m + i} style={{ position: "relative" }}>
                {isVideoUrl(m)
                  ? <video src={m} muted style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 3, border: `1px solid ${c.line}` }} />
                  : <img src={m} alt="" style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 3, border: `1px solid ${c.line}` }} />}
                <button type="button" aria-label="Tirar" onClick={() => set({ media: draft.media.filter((_, j) => j !== i) })} style={{ position: "absolute", top: -7, right: -7, width: 20, height: 20, borderRadius: 999, border: "2px solid #fff", background: c.roseSolid, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0 }}><X size={11} /></button>
              </div>
            ))}
          </div>
        )}
        <label style={{ ...btnGhost, display: "inline-flex", cursor: "pointer" }}>
          <Upload size={14} /> Escolher ficheiros
          <input type="file" multiple accept="image/*,video/*" onChange={(e) => setFiles(Array.from(e.target.files || []))} style={{ display: "none" }} />
        </label>
        {files.length > 0 && <span style={{ ...sans, fontSize: 13, color: c.mist, marginLeft: 10 }}>{files.length} {files.length === 1 ? "ficheiro escolhido" : "ficheiros escolhidos"}</span>}
        <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Ou cole um link de imagem ou vídeo" style={{ ...inputStyle, minHeight: 36 }} />
          <button type="button" disabled={!/^https?:\/\//.test(url.trim())} onClick={() => { set({ media: [...draft.media, url.trim()] }); setUrl(""); }} style={{ ...btnGhost, minHeight: 36, padding: "6px 12px" }}>Juntar</button>
        </div>
      </div>
      <div>
        <Label>Roteiro</Label>
        <textarea value={draft.script} onChange={(e) => set({ script: e.target.value })} rows={draft.type === "reel" ? 6 : 3} placeholder={draft.type === "reel" ? "O que se diz e o que se mostra." : "Opcional"} style={{ ...inputStyle, resize: "vertical" }} />
      </div>
      <div>
        <Label>Inspiração (link de um reel, opcional)</Label>
        <input value={draft.inspiration} onChange={(e) => set({ inspiration: e.target.value })} placeholder="https://" style={inputStyle} />
      </div>
      {error && <div style={{ ...sans, fontSize: 13.5, color: c.rose }}>{error}</div>}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button type="button" onClick={submit} disabled={busy} style={btnPrimary}>{busy ? "A guardar…" : isNew ? "Criar" : "Guardar"}</button>
        <button type="button" onClick={onCancel} style={btnGhost}>Cancelar</button>
      </div>
    </div>
  );
}

function Comments({ brand, session, item, canManage }) {
  const comments = useComments(item.id);
  const add = useAddComment(brand.id);
  const [text, setText] = useState("");
  const list = comments.data || [];
  const send = async () => {
    if (!text.trim()) return;
    try {
      await add.mutateAsync({ contentId: item.id, body: text.trim(), kind: canManage ? "team" : "client", authorId: session.id, authorName: session.name || session.email || "" });
      setText("");
    } catch { /* sem a migração 123 os comentários não gravam */ }
  };
  return (
    <div>
      <Label>Comentários</Label>
      {list.length === 0 && <div style={{ ...sans, fontSize: 13.5, color: c.mist, marginBottom: 8 }}>Ainda sem comentários.</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 8 }}>
        {list.map((m) => (
          <div key={m.id} style={{ ...sans, fontSize: 13.5, color: c.ink, background: c.paper, borderRadius: 3, padding: "7px 10px" }}>
            <b>{m.author_kind === "client" ? m.author_name || "Cliente" : m.author_name || "Equipa"}</b>
            {m.pin ? ` (marca ${m.pin.n}${(item.media || []).length > 1 ? `, imagem ${Number(m.pin.media) + 1}` : ""})` : ""}: {m.body}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} placeholder="Escrever um comentário" style={{ ...inputStyle, minHeight: 36 }} />
        <button type="button" onClick={send} disabled={!text.trim() || add.isPending} style={{ ...btnGhost, minHeight: 36, padding: "6px 12px" }}>Enviar</button>
      </div>
    </div>
  );
}

export default function ContentPanel({ brand, session, item, settings, shareToken, onClose, onEdited }) {
  const canManage = CAN_MANAGE_ROLES.includes(session.role);
  const [editing, setEditing] = useState(!item.id);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [slide, setSlide] = useState(0);
  const save = useSaveContent(brand.id);
  const del = useDeleteContent(brand.id);
  const decide = useDecide(brand.id);
  const addComment = useAddComment(brand.id);
  const invalidate = useInvalidateContent(brand.id);
  const st = statusOf(item.status);
  const hasMetricool = !!settings?.metricool_blog_id;
  const link = shareUrl(shareToken);

  const setStatus = async (status, extra = {}) => {
    setBusy(true); setMsg("");
    try {
      await save.mutateAsync({ id: item.id, patch: { approval_status: status, ...extra } });
    } catch (err) {
      setMsg(/approval_status_check|sent_for_approval_at|approval_reminded_at/.test(err.message || "") ? "Falta correr a migração 123 no Supabase." : err.message);
    }
    setBusy(false);
  };
  const sendForApproval = () => setStatus("pending", { sent_for_approval_at: new Date().toISOString(), approval_reminded_at: null });
  const sendScript = async () => {
    setBusy(true); setMsg("");
    try { await save.mutateAsync({ id: item.id, patch: { script_status: "pending", sent_for_approval_at: new Date().toISOString(), approval_reminded_at: null } }); }
    catch { setMsg("Falta correr a migração 123 no Supabase."); }
    setBusy(false);
  };
  const runMetricool = async (action) => {
    setBusy(true); setMsg("");
    try {
      await metricool(action, brand.id, { contentId: item.id });
      invalidate();
      setMsg(action === "schedule" ? "Agendado no Metricool." : "Retirado do Metricool.");
    } catch (err) { setMsg(err.message); }
    setBusy(false);
  };
  const teamApprove = async () => {
    setBusy(true); setMsg("");
    try {
      await decide.mutateAsync({ id: item.id, kind: "content", decision: "approved" });
      if (hasMetricool && settings.auto_schedule) {
        try { await metricool("schedule", brand.id, { contentId: item.id }); invalidate(); } catch (err) { setMsg(`Aprovado. O Metricool não agendou: ${err.message}`); }
      }
    } catch (err) { setMsg(err.message); }
    setBusy(false);
  };
  const remindText = `Olá${settings?.approver_name ? ` ${settings.approver_name.split(" ")[0]}` : ""}, tem conteúdos à espera da sua aprovação: ${link}`;

  if (editing) {
    return (
      <Shell title={item.id ? "Editar conteúdo" : "Novo conteúdo"} onClose={item.id ? () => setEditing(false) : onClose}>
        <ContentEditor brand={brand} session={session} item={item} settings={settings} onCancel={item.id ? () => setEditing(false) : onClose} onDone={(id) => { setEditing(false); onEdited?.(id); }} />
      </Shell>
    );
  }

  // A cliente com login decide aqui mesmo.
  if (!canManage && (item.status === "pending" || item.scriptStatus === "pending")) {
    const kind = item.status === "pending" ? "content" : "script";
    return (
      <Shell title="Para aprovar" onClose={onClose}>
        <ApprovalReview
          item={{ ...item, kind, platforms: item.networks, type: TYPE_LABEL[item.type], isVideo: item.type === "reel" }}
          brandName={brand.name}
          logoUrl={brand.logo_url || null}
          busy={busy}
          error={msg}
          onDecide={async ({ decision, comment, pins }) => {
            setBusy(true); setMsg("");
            try {
              for (const p of pins) await addComment.mutateAsync({ contentId: item.id, body: p.text || `Marca ${p.n}`, kind: "client", authorId: session.id, authorName: session.name || "", pin: { media: p.media, x: p.x, y: p.y, n: p.n } }).catch(() => {});
              await decide.mutateAsync({ id: item.id, kind, decision, note: comment });
              if (kind === "content" && decision === "approved") metricool("schedule", brand.id, { contentId: item.id }).then(invalidate).catch(() => {});
              onClose();
            } catch (err) { setMsg(err.message); }
            setBusy(false);
          }}
        />
      </Shell>
    );
  }

  const when = [item.date ? longDate(item.date) : "Sem dia", item.time || (item.date ? String(settings?.default_time || "18:00").slice(0, 5) : null)].filter(Boolean).join(", às ");
  const media = item.media || [];

  return (
    <Shell title={item.title} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <Chip color={c.ink}>{TYPE_LABEL[item.type] || item.type}</Chip>
          <Chip color={st.color()}>{st.label}</Chip>
          {item.scriptStatus === "pending" && <Chip color={c.amber}>Roteiro à espera</Chip>}
          {item.scriptStatus === "approved" && <Chip color={c.sage}>Roteiro aprovado</Chip>}
          {item.scriptStatus === "rejected" && <Chip color={c.rose}>Roteiro com alterações</Chip>}
        </div>
        <div style={{ ...sans, fontSize: 14, color: c.mist }}>
          {when}{item.networks.length ? `. ${item.networks.map((n) => NETWORK_LABEL[n] || n).join(", ")}` : ""}
        </div>

        {media.length > 0 ? (
          <div>
            <div style={{ position: "relative", background: c.paper, border: `1px solid ${c.line}`, borderRadius: 3, height: 280, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
              {isVideoUrl(media[slide])
                ? <video src={media[slide]} controls playsInline style={{ maxWidth: "100%", maxHeight: "100%" }} />
                : <img src={media[slide]} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />}
            </div>
            {media.length > 1 && (
              <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                {media.map((m, i) => (
                  <button key={m + i} type="button" onClick={() => setSlide(i)} style={{ ...sans, fontSize: 12.5, fontWeight: 700, borderRadius: 999, padding: "3px 10px", cursor: "pointer", border: `1px solid ${i === slide ? c.boss : c.line}`, background: i === slide ? c.bossSoft : c.folha, color: i === slide ? c.bossText : c.ink }}>{i + 1}</button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div style={{ ...sans, fontSize: 14, color: c.mist, background: c.paper, borderRadius: 3, padding: "16px 14px" }}>Ainda sem imagens.</div>
        )}

        <div>
          <Label>Legenda</Label>
          <div style={{ ...sans, fontSize: 14.5, color: item.caption ? c.ink : c.mist, lineHeight: 1.55, whiteSpace: "pre-wrap" }}>{item.caption || "Por escrever"}</div>
        </div>

        {(item.script || item.type === "reel") && (
          <div>
            <Label>Roteiro</Label>
            {item.script
              ? <div style={{ ...sans, fontSize: 14, color: c.ink, lineHeight: 1.55, background: c.paper, borderRadius: 3, padding: "10px 12px", whiteSpace: "pre-wrap" }}>{item.script}</div>
              : <div style={{ ...sans, fontSize: 14, color: c.mist }}>Roteiro por escrever.</div>}
            {item.scriptNote && item.scriptStatus === "rejected" && <div style={{ ...sans, fontSize: 13.5, color: c.rose, marginTop: 6 }}>A cliente pediu: {item.scriptNote}</div>}
            {item.inspiration && <a href={item.inspiration} target="_blank" rel="noreferrer" style={{ ...sans, fontSize: 13.5, color: c.bossText, display: "inline-block", marginTop: 6 }}>Ver a inspiração</a>}
          </div>
        )}

        {item.status === "rejected" && item.note && (
          <div style={{ ...sans, fontSize: 14, color: c.ink, border: `1px solid ${c.rose}`, background: `color-mix(in srgb, ${c.rose} 8%, transparent)`, borderRadius: 3, padding: "10px 12px" }}>
            <b>{item.decidedBy || "A cliente"} pediu:</b> {item.note}
          </div>
        )}

        <Comments brand={brand} session={session} item={item} canManage={canManage} />

        {item.metricoolStatus === "error" && item.metricoolError && (
          <div style={{ ...sans, fontSize: 13.5, color: c.rose }}>Metricool: {item.metricoolError}</div>
        )}
        {msg && <div style={{ ...sans, fontSize: 13.5, color: /Agendado|Retirado/.test(msg) ? c.sage : c.rose }}>{msg}</div>}

        {canManage && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, borderTop: `1px solid ${c.line}`, paddingTop: 14 }}>
            {item.status === "idea" && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button type="button" disabled={busy} onClick={() => setStatus("producing")} style={btnPrimary}>Começar a produzir</button>
                {item.script && settings?.scripts_need_approval && item.scriptStatus !== "pending" && item.scriptStatus !== "approved" && (
                  <button type="button" disabled={busy} onClick={sendScript} style={btnGhost}>Enviar roteiro para aprovar</button>
                )}
              </div>
            )}
            {item.status === "producing" && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button type="button" disabled={busy} onClick={sendForApproval} style={btnPrimary}>Enviar para aprovar</button>
                {item.script && settings?.scripts_need_approval && item.scriptStatus !== "pending" && item.scriptStatus !== "approved" && (
                  <button type="button" disabled={busy} onClick={sendScript} style={btnGhost}>Só o roteiro para aprovar</button>
                )}
              </div>
            )}
            {item.status === "pending" && (
              <>
                <div style={{ ...sans, fontSize: 14, color: c.amber, fontWeight: 700 }}>À espera da cliente {sinceLabel(item.sentAt || item.createdAt)}</div>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  {link && <a href={link} target="_blank" rel="noreferrer" style={{ ...btnGhost, textDecoration: "none" }}>Ver como a cliente vê</a>}
                  {link && <a href={whatsappLink(settings?.approver_phone, remindText)} target="_blank" rel="noreferrer" style={{ ...btnGhost, textDecoration: "none" }}>Lembrar a cliente</a>}
                  <button type="button" disabled={busy} onClick={teamApprove} style={btnGhost}>Marcar como aprovado</button>
                </div>
              </>
            )}
            {item.status === "rejected" && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button type="button" disabled={busy} onClick={sendForApproval} style={btnPrimary}>Corrigido, enviar de novo</button>
              </div>
            )}
            {item.status === "approved" && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {hasMetricool && <button type="button" disabled={busy} onClick={() => runMetricool("schedule")} style={btnPrimary}>Agendar no Metricool</button>}
                <button type="button" disabled={busy} onClick={() => setStatus("published")} style={btnGhost}>Marcar como publicado</button>
              </div>
            )}
            {item.status === "scheduled" && (
              <>
                <div style={{ ...sans, fontSize: 14, color: c.bossText, fontWeight: 700 }}>
                  {item.metricoolStatus === "scheduled" ? "Agendado no Metricool para esta data." : "Agendado."}
                </div>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  {item.metricoolStatus === "scheduled" && <button type="button" disabled={busy} onClick={() => runMetricool("unschedule")} style={btnGhost}>Retirar do Metricool</button>}
                  <button type="button" disabled={busy} onClick={() => setStatus("published")} style={btnGhost}>Marcar como publicado</button>
                </div>
              </>
            )}
            {item.status === "published" && <div style={{ ...sans, fontSize: 14, color: c.sage, fontWeight: 700 }}>Publicado.</div>}

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <button type="button" onClick={() => setEditing(true)} style={{ ...btnGhost, padding: "6px 12px", minHeight: 34 }}><Pencil size={13} /> Editar</button>
              {!confirmDelete ? (
                <button type="button" onClick={() => setConfirmDelete(true)} style={{ ...btnGhost, padding: "6px 12px", minHeight: 34, color: c.rose }}><Trash2 size={13} /> Apagar</button>
              ) : (
                <span style={{ ...sans, fontSize: 13.5, color: c.ink, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  Apagar este conteúdo?
                  <button type="button" onClick={async () => { await del.mutateAsync(item.id); onClose(); }} style={{ ...btnGhost, padding: "5px 12px", minHeight: 32, color: "#fff", background: c.roseSolid, border: "none" }}>Apagar</button>
                  <button type="button" onClick={() => setConfirmDelete(false)} style={{ ...btnGhost, padding: "5px 12px", minHeight: 32 }}>Não</button>
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}

// Painel à direita no computador; ecrã inteiro no telemóvel.
function Shell({ title, onClose, children }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(8,5,14,0.5)", zIndex: 60, display: "flex", justifyContent: "flex-end" }}>
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={typeof title === "string" ? title : undefined}
        style={{ background: c.folha, color: c.ink, width: "100%", maxWidth: 560, height: "100%", overflowY: "auto", padding: "20px 22px 40px", borderLeft: `1px solid ${c.line}`, boxSizing: "border-box" }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 14 }}>
          <div style={{ ...serif, fontSize: 21, color: c.ink, lineHeight: 1.25 }}>{title}</div>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: "none", border: "none", cursor: "pointer", color: c.mist, padding: 4 }}><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
