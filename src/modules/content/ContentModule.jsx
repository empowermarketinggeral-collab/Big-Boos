import { useEffect, useMemo } from "react";
import { ArrowLeft, Plus } from "lucide-react";
import { c, sans, display, btnPrimary, CAN_MANAGE_ROLES } from "../../shared/theme.jsx";
import { useUrlState, setParams } from "../../shared/urlState.js";
import { useContents, useContentSettings, useShareLink, DEFAULT_SETTINGS } from "./contentData.js";
import CalendarView from "./CalendarView.jsx";
import ApprovalView from "./ApprovalView.jsx";
import MonthPlanView from "./MonthPlanView.jsx";
import ContentSetup, { setupProgress } from "./ContentSetup.jsx";
import ContentPanel from "./ContentPanel.jsx";

/* ---------------------------------------------------------
   CONTEÚDO — um só módulo em vez de cinco (Conteúdos, Stories,
   Roteiros, Aniversários, Social Media). Separadores: Calendário,
   Para aprovar, Plano do mês e Configurar (só a equipa).
   ?conteudo=<id> abre o cartão; ?conteudo=novo abre um novo.
   Os ?aba= antigos (lista, calendario, planeamento) abrem no sítio novo.
--------------------------------------------------------- */

const TABS = [["calendario", "Calendário"], ["aprovar", "Para aprovar"], ["plano", "Plano do mês"], ["configurar", "Configurar"]];
const OLD_TABS = { lista: "calendario", planeamento: "plano" };

export default function ContentModule({ brand, session, onBack, onOpenLegacy, legacyPlanning, birthdaysEl }) {
  const canManage = CAN_MANAGE_ROLES.includes(session.role);
  const [rawTab, setTab] = useUrlState("aba", "calendario");
  const [openParam, setOpenParam] = useUrlState("conteudo", "");
  const contentsQ = useContents(brand.id);
  const settingsQ = useContentSettings(brand.id, canManage);
  const linkQ = useShareLink(brand.id, canManage);
  const settings = canManage ? settingsQ.data || DEFAULT_SETTINGS : DEFAULT_SETTINGS;
  const contents = contentsQ.data || [];

  useEffect(() => { if (OLD_TABS[rawTab]) setTab(OLD_TABS[rawTab]); }, [rawTab, setTab]);
  const tabs = TABS.filter(([k]) => canManage || k !== "configurar");
  const tab = OLD_TABS[rawTab] || (tabs.some(([k]) => k === rawTab) ? rawTab : "calendario");

  // Conteúdo novo: o rascunho vem de quem o pediu (dia, plano, aniversário).
  const newDraft = useMemo(() => {
    if (!openParam.startsWith("novo")) return null;
    try { return JSON.parse(sessionStorage.getItem("bb-content-new") || "{}"); } catch { return {}; }
  }, [openParam]);
  const openItem = openParam && !newDraft ? contents.find((x) => x.id === openParam) : null;

  const openNew = (draft = {}) => {
    try { sessionStorage.setItem("bb-content-new", JSON.stringify(draft)); } catch { /* sem armazenamento */ }
    setParams({ conteudo: `novo${Date.now() % 100000}` }, { push: true });
  };
  const open = (id) => setParams({ conteudo: id }, { push: true });
  const close = () => setOpenParam("");

  const waiting = contents.filter((x) => x.status === "pending" || x.scriptStatus === "pending").length;
  const progress = canManage ? setupProgress(settingsQ.data) : null;

  useEffect(() => {
    // Um id que já não existe (apagado noutro lado) fecha o cartão.
    if (openParam && !openParam.startsWith("novo") && contentsQ.isSuccess && !contentsQ.isFetching && !contents.some((x) => x.id === openParam)) setOpenParam("");
  }, [openParam, contentsQ.isSuccess, contentsQ.isFetching, contents, setOpenParam]);

  return (
    <div className="bb-page" style={{ padding: "8px 40px 60px", maxWidth: 1180 }}>
      <button onClick={onBack} style={{ ...sans, display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: c.mist, background: "none", border: "none", cursor: "pointer", marginBottom: 16 }}>
        <ArrowLeft size={14} /> Voltar à marca
      </button>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
        <h1 style={{ ...display, fontSize: 24, color: c.ink, margin: 0 }}>Conteúdo</h1>
        {canManage && <button type="button" onClick={() => openNew({})} style={btnPrimary}><Plus size={15} /> Novo conteúdo</button>}
      </div>

      <div style={{ display: "flex", gap: 6, overflowX: "auto", marginBottom: 18, paddingBottom: 2 }}>
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            style={{ ...sans, fontSize: 14, fontWeight: 700, borderRadius: 999, padding: "8px 16px", cursor: "pointer", border: "none", background: tab === key ? c.boss : c.folha, color: tab === key ? c.onBoss : c.ink, whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: 8 }}
          >
            {label}
            {key === "aprovar" && waiting > 0 && (
              <span style={{ fontSize: 12.5, fontWeight: 700, borderRadius: 999, padding: "1px 8px", background: tab === key ? c.onBoss : c.amberSolid, color: tab === key ? c.bossText : c.onBoss }}>{waiting}</span>
            )}
            {key === "configurar" && progress && progress.done < progress.total && (
              <span style={{ fontSize: 12.5, fontWeight: 700, borderRadius: 999, padding: "1px 8px", background: tab === key ? c.onBoss : c.amberSolid, color: tab === key ? c.bossText : c.onBoss }}>{progress.done} de {progress.total}</span>
            )}
          </button>
        ))}
      </div>

      {contentsQ.isLoading && <div style={{ ...sans, fontSize: 14.5, color: c.mist }}>A carregar…</div>}
      {contentsQ.error && <div style={{ ...sans, fontSize: 14.5, color: c.rose }}>{contentsQ.error.message}</div>}

      {!contentsQ.isLoading && tab === "calendario" && (
        <CalendarView brand={brand} contents={contents} canManage={canManage} onOpen={open} onNew={openNew} onOpenPlan={() => setTab("plano")} />
      )}
      {!contentsQ.isLoading && tab === "aprovar" && (
        <ApprovalView brand={brand} session={session} contents={contents} settings={settings} canManage={canManage} onOpen={open} onOpenLegacy={onOpenLegacy} />
      )}
      {!contentsQ.isLoading && tab === "plano" && (
        <MonthPlanView brand={brand} contents={contents} canManage={canManage} onOpen={open} onNew={openNew} legacyPlanning={legacyPlanning} />
      )}
      {tab === "configurar" && canManage && settingsQ.data && (
        <ContentSetup brand={brand} settings={settingsQ.data} birthdaysEl={birthdaysEl} onOpenLegacy={onOpenLegacy} />
      )}

      {(openItem || newDraft) && (
        <ContentPanel
          key={openParam}
          brand={brand}
          session={session}
          item={openItem || { ...newDraft, networks: newDraft.networks }}
          settings={settings}
          shareToken={linkQ.data?.token || null}
          onClose={close}
          onEdited={(id) => { if (!openItem) setParams({ conteudo: id }); }}
        />
      )}
    </div>
  );
}

