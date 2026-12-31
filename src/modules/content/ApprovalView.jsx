import { useState } from "react";
import { Copy, Check } from "lucide-react";
import { c, sans, serif, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import {
  TYPE_LABEL, longDate, sinceLabel, statusOf, todayIso, addDays, useOldScripts, useDecide, useShareLink, useCreateShareLink, shareUrl, whatsappLink,
} from "./contentData.js";
import ApprovalReview from "./ApprovalReview.jsx";

/* ---------------------------------------------------------
   PARA APROVAR — uma só fila do que espera pela cliente
   (publicações, roteiros e roteiros antigos), o que voltou para a
   equipa com pedidos e o que já está aprovado. A cliente vê o mesmo
   pelo link fixo, sem entrar no Big Boss.
--------------------------------------------------------- */

function Row({ title, sub, right, color, onClick }) {
  return (
    <button type="button" onClick={onClick} style={{ ...sans, display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left", background: c.folha, border: `1px solid ${c.line}`, borderLeft: `3px solid ${color}`, borderRadius: 3, padding: "10px 12px", cursor: "pointer", color: c.ink }}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 14.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</span>
        {sub && <span style={{ display: "block", fontSize: 13, color: c.mist }}>{sub}</span>}
      </span>
      {right && <span style={{ fontSize: 12.5, fontWeight: 700, color, whiteSpace: "nowrap" }}>{right}</span>}
    </button>
  );
}

function Section({ title, count, children, empty }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ ...serif, fontSize: 17, color: c.ink }}>{title}{count != null ? `: ${count}` : ""}</div>
      {count === 0 && empty ? <div style={{ ...sans, fontSize: 14, color: c.mist }}>{empty}</div> : children}
    </div>
  );
}

function LinkBox({ brand, session, settings }) {
  const linkQ = useShareLink(brand.id);
  const create = useCreateShareLink(brand.id);
  const [copied, setCopied] = useState(false);
  const url = shareUrl(linkQ.data?.token);
  const text = `Olá${settings?.approver_name ? ` ${settings.approver_name.split(" ")[0]}` : ""}, aqui pode ver e aprovar os conteúdos de ${brand.name}: ${url}`;

  return (
    <div style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ ...serif, fontSize: 16, color: c.ink }}>Link da cliente para aprovar</div>
      <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>Não precisa de login. Mostra só o que está à espera dela e o que já aprovou.</div>
      {linkQ.data?.missing && <div style={{ ...sans, fontSize: 13.5, color: c.amber }}>Falta correr a migração 123 no Supabase para criar o link.</div>}
      {settings?.link_approval === false && <div style={{ ...sans, fontSize: 13.5, color: c.amber }}>A aprovação pelo link está desligada em Configurar.</div>}
      {!linkQ.isLoading && !linkQ.data?.missing && !url && (
        <div>
          <button type="button" disabled={create.isPending} onClick={() => create.mutate(session.id)} style={btnPrimary}>Criar o link</button>
          {create.error && <div style={{ ...sans, fontSize: 13.5, color: c.rose, marginTop: 6 }}>{create.error.message}</div>}
        </div>
      )}
      {url && (
        <>
          <div style={{ ...sans, fontSize: 13.5, color: c.ink, background: c.paper, border: `1px solid ${c.line}`, borderRadius: 3, padding: "7px 10px", wordBreak: "break-all" }}>{url}</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* sem acesso à área de transferência */ } }} style={{ ...btnGhost, minHeight: 36, padding: "6px 12px" }}>
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copiado" : "Copiar link"}
            </button>
            <a href={whatsappLink(settings?.approver_phone, text)} target="_blank" rel="noreferrer" style={{ ...btnGhost, minHeight: 36, padding: "6px 12px", textDecoration: "none" }}>Enviar por WhatsApp</a>
            <a href={url} target="_blank" rel="noreferrer" style={{ ...btnGhost, minHeight: 36, padding: "6px 12px", textDecoration: "none" }}>Ver como a cliente vê</a>
          </div>
        </>
      )}
    </div>
  );
}

export default function ApprovalView({ brand, session, contents, settings, canManage, onOpen, onOpenLegacy }) {
  const oldScriptsQ = useOldScripts(brand.id);
  const decide = useDecide(brand.id);
  const [reviewing, setReviewing] = useState(null);
  const [error, setError] = useState("");
  const today = todayIso();
  const fromDate = addDays(today, -7);

  const pending = contents.filter((x) => x.status === "pending").sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
  const current = pending.filter((x) => !x.date || x.date >= fromDate);
  const stale = pending.filter((x) => x.date && x.date < fromDate);
  const scripts = contents.filter((x) => x.scriptStatus === "pending" && x.status !== "pending");
  const oldScripts = (oldScriptsQ.data || []).filter((s) => s.status === "pending");
  const waitingTeam = contents.filter((x) => x.status === "rejected" || x.scriptStatus === "rejected");
  const approved = contents.filter((x) => ["approved", "scheduled"].includes(x.status) && x.date && x.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 20);
  const queueCount = current.length + scripts.length + oldScripts.length;

  const sub = (x) => [TYPE_LABEL[x.type], x.date ? longDate(x.date) : "sem dia", x.sentAt ? `enviado ${sinceLabel(x.sentAt)}` : null].filter(Boolean).join(", ");

  // A cliente com login: o roteiro antigo decide-se aqui (as publicações abrem no cartão).
  if (reviewing) {
    return (
      <div style={{ maxWidth: 560 }}>
        <button type="button" onClick={() => setReviewing(null)} style={{ ...btnGhost, marginBottom: 12 }}>Voltar à lista</button>
        <ApprovalReview
          item={reviewing}
          brandName={brand.name}
          logoUrl={brand.logo_url || null}
          busy={decide.isPending}
          error={error}
          onDecide={async ({ decision, comment }) => {
            setError("");
            try { await decide.mutateAsync({ id: reviewing.id, kind: "oldscript", decision, note: comment }); setReviewing(null); }
            catch (err) { setError(err.message); }
          }}
        />
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "var(--bb-split, minmax(0, 1fr) minmax(0, 360px))", gap: 20, alignItems: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 20, minWidth: 0 }}>
        <div style={{ ...sans, fontSize: 14, color: c.mist }}>
          {canManage ? "Tudo o que espera pela cliente: publicações, vídeos e roteiros. Ela vê esta mesma lista pelo link, sem entrar no Big Boss." : "O que a equipa preparou e espera pela sua resposta."}
        </div>

        <Section title="À espera da cliente" count={queueCount} empty="Está tudo aprovado.">
          {current.map((x) => <Row key={x.id} title={x.title} sub={sub(x)} right={canManage ? sinceLabel(x.sentAt) : "Ver e aprovar"} color={c.amber} onClick={() => onOpen(x.id)} />)}
          {scripts.map((x) => <Row key={`s${x.id}`} title={`Roteiro: ${x.title}`} sub={sub(x)} right={canManage ? sinceLabel(x.sentAt) : "Ver e aprovar"} color={c.amber} onClick={() => onOpen(x.id)} />)}
          {oldScripts.map((s) => (
            <Row key={`o${s.id}`} title={`Roteiro: ${s.title}`} sub="Roteiro antigo" right={canManage ? "Abrir nos roteiros" : "Ver e aprovar"} color={c.amber}
              onClick={() => (canManage ? onOpenLegacy?.("roteiros") : setReviewing({ kind: "oldscript", id: s.id, title: s.title, type: "Roteiro", script: s.content || "", comments: [] }))} />
          ))}
        </Section>

        {canManage && stale.length > 0 && (
          <Section title="À espera, com a data já passada" count={stale.length}>
            <div style={{ ...sans, fontSize: 13, color: c.mist }}>Não aparecem no link da cliente. Mude o dia ou marque como publicado.</div>
            {stale.map((x) => <Row key={x.id} title={x.title} sub={sub(x)} color={c.mist} onClick={() => onOpen(x.id)} />)}
          </Section>
        )}

        <Section title={canManage ? "À espera da equipa" : "Com a equipa, a corrigir"} count={waitingTeam.length} empty="Nenhum pedido de alteração.">
          {waitingTeam.map((x) => (
            <Row key={x.id} title={x.scriptStatus === "rejected" && x.status !== "rejected" ? `Roteiro: ${x.title}` : x.title} sub={(x.status === "rejected" ? x.note : x.scriptNote) || sub(x)} right="Alterações pedidas" color={c.rose} onClick={() => onOpen(x.id)} />
          ))}
        </Section>

        <Section title="Aprovados" count={approved.length} empty="Ainda nada aprovado para os próximos dias.">
          {approved.map((x) => <Row key={x.id} title={x.title} sub={`${statusOf(x.status).label}, ${longDate(x.date)}`} color={statusOf(x.status).color()} onClick={() => onOpen(x.id)} />)}
          {canManage && <div style={{ ...sans, fontSize: 13, color: c.mist }}>O que a cliente aprova vai sozinho para o Metricool, na data do calendário{settings?.metricool_blog_id ? "" : ", quando o Metricool estiver ligado"}.</div>}
        </Section>
      </div>

      {canManage && <LinkBox brand={brand} session={session} settings={settings} />}
    </div>
  );
}
