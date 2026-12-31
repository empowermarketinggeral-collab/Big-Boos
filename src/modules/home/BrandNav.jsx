import { useEffect, useState } from "react";
import { c, sans, serif } from "../../shared/theme.jsx";
import {
  Home, Kanban, Zap, MessageCircle, Calendar, Image as ImageIcon, Star, Euro, ArrowLeft, ChevronDown, Search,
  LayoutGrid, X, LogOut, BookMarked,
} from "lucide-react";
import { useBrandSignals, signalsFor } from "./brandSignals.js";
import { visibleAreas, areaOfModule, CLIENT_ROLES } from "./navAreas.js";

/* ---------------------------------------------------------
   MENU DENTRO DE UMA MARCA
   - BrandRuler: a régua (computador), no lugar do menu da agência.
   - AreaTabs: separadores da área quando ela junta vários módulos.
   - MobileBar: barra em baixo no telemóvel, com "Mais".
--------------------------------------------------------- */

export const AREA_ICONS = { inicio: Home, crm: Kanban, automacoes: Zap, comunicacao: MessageCircle, agendamento: Calendar, conteudo: ImageIcon, marca: Star, faturacao: Euro };

// Números nos itens do menu (o que está por fazer em cada área).
export function useAreaBadges(brand, role) {
  const isClient = CLIENT_ROLES.includes(role);
  const q = useBrandSignals(!!brand);
  const s = signalsFor(q.data, brand?.id);
  return {
    comunicacao: isClient ? 0 : s.unread,
    conteudo: isClient ? s.pendingApproval : s.pendingApproval + s.changesRequested,
    faturacao: s.overdueInvoices,
    marca: isClient ? s.creativesWaiting : 0,
  };
}

function Badge({ n }) {
  if (!n) return null;
  return (
    <span style={{ ...sans, flex: "none", minWidth: 22, height: 22, padding: "0 6px", borderRadius: 999, background: c.roseSolid, color: c.onBoss,
      fontSize: 12.5, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{n > 99 ? "99+" : n}</span>
  );
}

// Abre a área: Início, ou o primeiro módulo que esta pessoa vê nela.
export const openArea = (area, onOpenSub) => onOpenSub(area.key === "inicio" ? null : area.modules[0].key);

export function BrandRuler({ brand, brands, session, sub, onOpenSub, onOpenBrand, onAllBrands, onNavigate }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const areas = visibleAreas(brand, session.role);
  const current = areaOfModule(sub);
  const badges = useAreaBadges(brand, session.role);
  const isClient = CLIENT_ROLES.includes(session.role);
  const others = brands.filter((b) => b.name.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <>
      {(!isClient || brands.length > 1) && (
        <button type="button" className="bb-nav-item" onClick={onAllBrands} style={{ marginBottom: 6 }}>
          <ArrowLeft size={16} strokeWidth={1.8} /> Todas as marcas
        </button>
      )}
      <div style={{ position: "relative", marginBottom: 10 }}>
        <button type="button" onClick={() => brands.length > 1 && setOpen((v) => !v)} aria-expanded={open}
          style={{ ...sans, display: "flex", width: "100%", alignItems: "center", gap: 10, padding: "8px 10px", background: "var(--bb-regua-ativo)",
            border: "1px solid var(--bb-regua-hover)", borderRadius: 3, color: "var(--bb-regua-texto)", cursor: brands.length > 1 ? "pointer" : "default", textAlign: "left" }}>
          <span style={{ flex: "none", width: 32, height: 32, borderRadius: 3, background: c.boss, color: c.onBoss, display: "inline-flex", alignItems: "center", justifyContent: "center", ...serif, fontSize: 15 }}>{brand.initial}</span>
          <span style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{brand.name}</span>
          {brands.length > 1 && <ChevronDown size={16} />}
        </button>
        {open && (
          <div style={{ marginTop: 4, padding: 8, background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 6, padding: "0 8px", minHeight: 38, border: `1px solid ${c.lineStrong}`, borderRadius: 6, color: c.mistLight }}>
              <Search size={15} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar marca" autoFocus
                style={{ ...sans, flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", color: c.ink, fontSize: 14 }} />
            </label>
            <div style={{ maxHeight: 280, overflowY: "auto", marginTop: 4 }}>
              {others.map((b) => (
                <button key={b.id} type="button" onClick={() => { setOpen(false); setQ(""); onOpenBrand(b.id); }}
                  style={{ ...sans, display: "flex", width: "100%", alignItems: "center", gap: 10, minHeight: 42, padding: "0 6px", background: b.id === brand.id ? c.bossSoft : "none",
                    border: "none", borderRadius: 3, color: c.ink, fontSize: 14.5, fontWeight: 600, cursor: "pointer", textAlign: "left" }}>
                  <span style={{ flex: "none", width: 26, height: 26, borderRadius: 3, background: c.boss, color: c.onBoss, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13 }}>{b.initial}</span>
                  {b.name}
                </button>
              ))}
              {!others.length && <div style={{ ...sans, padding: 8, fontSize: 14, color: c.mist }}>Nenhuma marca com esse nome.</div>}
            </div>
          </div>
        )}
      </div>
      <div style={{ height: 1, background: "var(--bb-regua-hover)", margin: "4px 0 10px" }} />
      {areas.map((a) => {
        const Icon = AREA_ICONS[a.key];
        return (
          <button key={a.key} type="button" className="bb-nav-item" onClick={() => openArea(a, onOpenSub)} aria-current={current === a.key ? "page" : undefined}>
            <Icon size={17} strokeWidth={1.8} />
            <span style={{ flex: 1 }}>{a.label}</span>
            <Badge n={badges[a.key]} />
          </button>
        );
      })}
      {isClient && brands.length <= 1 && (
        <button type="button" className="bb-nav-item" onClick={() => onNavigate("conhecimento")} style={{ marginTop: 14 }}>
          <BookMarked size={17} strokeWidth={1.8} /> Base de conhecimento
        </button>
      )}
    </>
  );
}

// Separadores de uma área com vários módulos (ex.: Comunicação: conversas, WhatsApp, Email, SMS).
export function AreaTabs({ brand, session, sub, onOpenSub }) {
  const area = visibleAreas(brand, session.role).find((a) => a.key === areaOfModule(sub));
  const badges = useAreaBadges(brand, session.role);
  if (!area || area.modules.length < 2) return null;
  return (
    <div className="bb-area-tabs" role="tablist" aria-label={area.label}
      style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "8px 40px 4px", maxWidth: 1280 }}>
      {area.modules.map((m) => {
        // WhatsApp, Email e SMS abrem-se a partir de "Canais e saldo".
        const on = m.key === sub || (m.key === "canais" && ["whatsapp", "email", "sms"].includes(sub));
        return (
          <button key={m.key} type="button" role="tab" aria-selected={on} onClick={() => onOpenSub(m.key)}
            style={{ ...sans, minHeight: 40, padding: "0 16px", borderRadius: 999, fontSize: 14.5, fontWeight: 700, cursor: "pointer",
              border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.boss : c.folha, color: on ? c.onBoss : c.ink }}>
            {m.label}
            {m.key === "inbox" && badges.comunicacao > 0 && <span style={{ marginLeft: 8 }}><Badge n={badges.comunicacao} /></span>}
          </button>
        );
      })}
    </div>
  );
}

/* Barra do telemóvel. `tabs` = os 4 atalhos; `sheet` = secções do "Mais". */
export function MobileBar({ tabs, sheetTitle, sheet, onLogout }) {
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (!more) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setMore(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [more]);
  const tabStyle = (on) => ({
    ...sans, flex: 1, position: "relative", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2,
    minHeight: 58, padding: "4px 2px", background: "none", border: "none", cursor: "pointer", fontSize: 12.5, fontWeight: 700,
    color: on ? c.bossText : c.mist,
  });
  return (
    <>
      <nav className="bb-mobilebar" aria-label="Atalhos">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.key} type="button" onClick={t.onClick} style={tabStyle(t.active)} aria-current={t.active ? "page" : undefined}>
              <Icon size={21} strokeWidth={t.active ? 2.2 : 1.8} />
              {t.label}
              {t.badge ? <span style={{ position: "absolute", top: 4, left: "calc(50% + 6px)" }}><Badge n={t.badge} /></span> : null}
            </button>
          );
        })}
        <button type="button" onClick={() => setMore(true)} style={tabStyle(false)} aria-expanded={more}>
          <LayoutGrid size={21} strokeWidth={1.8} />
          Mais
        </button>
      </nav>
      {more && (
        <>
          <div onClick={() => setMore(false)} style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(8, 5, 14, 0.5)" }} aria-hidden="true" />
          <div role="dialog" aria-label={sheetTitle}
            style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 71, maxHeight: "86vh", overflowY: "auto", padding: "16px 16px 24px", background: c.folha, borderRadius: "12px 12px 0 0" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <h2 style={{ ...serif, fontWeight: 400, fontSize: 21, margin: 0, color: c.ink }}>{sheetTitle}</h2>
              <button type="button" onClick={() => setMore(false)} aria-label="Fechar"
                style={{ width: 44, height: 44, display: "inline-flex", alignItems: "center", justifyContent: "center", background: c.folha, border: `1px solid ${c.lineStrong}`, borderRadius: 6, color: c.ink, cursor: "pointer" }}>
                <X size={18} />
              </button>
            </div>
            {sheet.map((sec) => (
              <div key={sec.title || "main"} style={{ marginTop: 10 }}>
                {sec.title && <div style={{ ...sans, fontSize: 13.5, color: c.mistLight, margin: "10px 0 2px" }}>{sec.title}</div>}
                {sec.items.map((it) => {
                  const Icon = it.icon;
                  return (
                    <button key={it.key} type="button" onClick={() => { setMore(false); it.onClick(); }}
                      style={{ ...sans, display: "flex", width: "100%", alignItems: "center", gap: 12, minHeight: 48, padding: "0 4px", background: it.active ? c.bossSoft : "none",
                        border: "none", borderBottom: `1px solid ${c.line}`, color: c.ink, fontSize: 15, fontWeight: 600, cursor: "pointer", textAlign: "left" }}>
                      {Icon ? <Icon size={18} color={c.bossText} /> : <span style={{ flex: "none", width: 26, height: 26, borderRadius: 3, background: c.boss, color: c.onBoss, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13 }}>{it.initial}</span>}
                      <span style={{ flex: 1 }}>{it.label}</span>
                      <Badge n={it.badge} />
                    </button>
                  );
                })}
              </div>
            ))}
            <button type="button" onClick={onLogout}
              style={{ ...sans, display: "flex", alignItems: "center", gap: 10, marginTop: 16, minHeight: 44, padding: "0 4px", background: "none", border: "none", color: c.mist, fontSize: 15, fontWeight: 600, cursor: "pointer" }}>
              <LogOut size={18} /> Sair
            </button>
          </div>
        </>
      )}
    </>
  );
}
