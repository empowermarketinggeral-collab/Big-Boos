import { useState } from "react";
import { c, sans, display, Modal, btnPrimary, btnGhost, CAN_MANAGE_ROLES } from "../../shared/theme.jsx";
import { setParams } from "../../shared/urlState.js";
import { useMessagingSummary, MessagingCreditPanel } from "../../shared/MessagingCredit.jsx";
import CampaignsModule, { useChannelAccounts } from "../campaigns/CampaignsModule.jsx";
import ConversasView from "./ConversasView.jsx";
import ChannelsView from "./ChannelsView.jsx";
import { Wallet } from "lucide-react";

/* ---------------------------------------------------------
   COMUNICAÇÃO — Conversas, Campanhas e Canais e saldo, com o saldo de
   mensagens sempre no topo. Só junta o que já existia: os módulos de
   WhatsApp, Email e SMS continuam a abrir (?m=whatsapp|email|sms) a
   partir de "Canais e saldo".
--------------------------------------------------------- */

const eur = (v) => new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(Number(v) || 0);

function CreditBar({ brandId }) {
  const q = useMessagingSummary(brandId);
  const [open, setOpen] = useState(false);
  const s = q.data;
  if (!s) return null;
  const low = !!s.low;
  const hasBalance = s.balance != null;
  return (
    <>
      <div style={{ display: "inline-flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "6px 6px 6px 14px", borderRadius: 999,
        border: `1px solid ${low ? c.amber : c.lineStrong}`, background: low ? `color-mix(in srgb, ${c.amber} 8%, transparent)` : c.folha }}>
        <Wallet size={16} color={low ? c.amber : c.bossText} />
        <span style={{ ...sans, fontSize: 14.5, color: c.ink }}>
          {hasBalance ? <>Saldo de mensagens <b style={{ color: s.balance < 0 ? c.rose : c.ink }}>{eur(s.balance)}</b></> : <>Este mês <b>{eur(s.monthSpent)}</b> em mensagens</>}
        </span>
        <button type="button" onClick={() => setOpen(true)} style={{ ...(low ? btnPrimary : btnGhost), padding: "6px 14px", fontSize: 14, borderRadius: 999 }}>Carregar</button>
      </div>
      {open && (
        <Modal title="Saldo de mensagens" onClose={() => setOpen(false)} width={640}>
          <MessagingCreditPanel brandId={brandId} />
        </Modal>
      )}
    </>
  );
}

const TITLES = { inbox: "Conversas", campanhas: "Campanhas", canais: "Canais e saldo" };

export default function ComunicacaoModule({ brand, session, tab, onOpenSub }) {
  const accountsQ = useChannelAccounts(brand.id);
  const accounts = accountsQ.data;
  const hasTwilio = !!accounts?.sms || accounts?.whatsapp?.provider === "twilio";
  const isClient = !CAN_MANAGE_ROLES.includes(session?.role);

  const openContact = (id) => {
    onOpenSub("crm");
    setParams({ contacto: id, conversa: null });
  };

  return (
    <div className="bb-page" style={{ padding: "8px 40px 60px", maxWidth: 1280 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
        <h1 style={{ ...display, fontSize: 28, color: c.ink, margin: 0 }}>{TITLES[tab]}</h1>
        {hasTwilio && tab !== "canais" && <CreditBar brandId={brand.id} />}
      </div>
      {tab === "inbox" && (
        <ConversasView brand={brand} onOpenContact={openContact} onOpenBooking={() => onOpenSub("agendamento")}
          hasWhatsapp={!!accounts?.whatsapp} hasSms={!!accounts?.sms} />
      )}
      {tab === "campanhas" && <CampaignsModule brand={brand} onOpenSub={onOpenSub} />}
      {tab === "canais" && (
        <ChannelsView brand={brand} accounts={accounts} loading={accountsQ.isLoading} onOpenSub={onOpenSub}
          onConnected={() => accountsQ.refetch()} isClient={isClient} />
      )}
      {!accountsQ.isLoading && tab !== "canais" && accounts && !accounts.whatsapp && !accounts.email && !accounts.sms && (
        <div style={{ ...sans, fontSize: 14.5, color: c.mist, marginTop: 16 }}>
          Ainda não há nenhum canal ligado. <button type="button" onClick={() => onOpenSub("canais")} style={{ ...sans, background: "none", border: "none", color: c.bossText, fontWeight: 700, cursor: "pointer", padding: 0, fontSize: 14.5 }}>Ligar em Canais e saldo</button>
        </div>
      )}
    </div>
  );
}
