import { useState } from "react";
import { c, sans, serif, display, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import { setParams } from "../../shared/urlState.js";
import { ConnectWhatsappForm } from "../whatsapp/WhatsappModule.jsx";
import { ConnectEmailForm } from "../email/EmailModule.jsx";
import { ConnectSmsForm } from "../sms/SmsModule.jsx";
import { MessagingCreditPanel } from "../../shared/MessagingCredit.jsx";
import TwilioHealth from "../../shared/TwilioHealth.jsx";
import { MessageCircle, Mail, MessageSquare, ArrowLeft, ExternalLink, CheckCircle2, Clock } from "lucide-react";

/* ---------------------------------------------------------
   CANAIS E SALDO — o estado de cada canal, ligar passo a passo e o
   saldo de mensagens. Ligar usa os formulários de sempre (funções
   whatsapp-connect, email-connect, sms-connect); "Abrir" leva ao módulo
   completo do canal (modelos, perguntas com botões, custos, remetente).
--------------------------------------------------------- */

const EMAIL_HOSTS = {
  PTisp: "Na área de cliente: Domínios, escolhe o domínio e abre Gestão de DNS.",
  Amen: "Em Os meus produtos, escolhe o domínio e depois Zona DNS.",
  GoDaddy: "Em Os meus produtos, junto ao domínio, carrega em DNS.",
  Cloudflare: "Escolhe o domínio e vai a DNS, Registos. Deixa a nuvem cinzenta (só DNS) nos registos do email.",
  Hostinger: "Em Domínios, escolhe o domínio e abre Registos DNS.",
  Outro: "Procura no painel onde compraste o domínio por DNS, Zona DNS ou Registos.",
};

function ExtLink({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" style={{ ...sans, display: "inline-flex", alignItems: "center", gap: 6, color: c.bossText, fontWeight: 700, fontSize: 14.5 }}>
      {children} <ExternalLink size={14} />
    </a>
  );
}

function EmailHostPicker() {
  const [host, setHost] = useState("");
  return (
    <div>
      <div style={{ ...sans, fontSize: 14.5, fontWeight: 700, color: c.ink, margin: "12px 0 8px" }}>Onde compraste o domínio?</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {Object.keys(EMAIL_HOSTS).map((h) => {
          const on = host === h;
          return (
            <button key={h} type="button" aria-pressed={on} onClick={() => setHost(h)}
              style={{ ...sans, minHeight: 36, padding: "0 14px", borderRadius: 999, fontSize: 14, fontWeight: 700, cursor: "pointer",
                border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.boss : c.folha, color: on ? c.onBoss : c.ink }}>{h}</button>
          );
        })}
      </div>
      {host && <p style={{ ...sans, fontSize: 14.5, color: c.ink, lineHeight: 1.55, margin: "10px 0 0" }}>{EMAIL_HOSTS[host]} Cria lá cada registo que o Resend mostra (Tipo, Nome, Valor e, no MX, Prioridade), tal e qual.</p>}
    </div>
  );
}

const GUIDES = {
  whatsapp: {
    time: "Cerca de 20 minutos, mais 1 a 3 dias para a Meta aprovar o nome.",
    steps: [
      { title: "Criar a conta na Twilio", body: <>Cria a conta (ou entra) e carrega saldo. A Twilio é quem leva as mensagens até ao WhatsApp.<div style={{ marginTop: 10 }}><ExtLink href="https://console.twilio.com/">Abrir a Twilio</ExtLink></div></> },
      { title: "Pedir o número de WhatsApp", body: <>Na Twilio vai a Messaging, Senders, WhatsApp senders e regista o número da marca. A Meta confirma o nome que aparece às clientes; enquanto isso, o número fica à espera.<div style={{ marginTop: 10 }}><ExtLink href="https://console.twilio.com/us1/develop/sms/senders/whatsapp-senders">Abrir os WhatsApp senders</ExtLink></div></> },
      { title: "Copiar o Account SID e o Auth Token", body: <>Estão na página inicial da consola da Twilio, em Account Info. Vais colá-los no passo seguinte; o Auth Token fica guardado em cofre, ninguém o volta a ver.</> },
      { title: "Ligar ao Big Boss", form: (brandId) => <ConnectWhatsappForm brandId={brandId} /> },
    ],
  },
  email: {
    time: "Cerca de 15 minutos, mais até umas horas para o DNS ficar ativo.",
    steps: [
      { title: "Adicionar o domínio no Resend", body: <>Cria a conta no Resend e, em Domains, carrega em Add Domain com o domínio da marca (o mesmo do site, por exemplo marca.pt). Domínios vercel.app não servem.<div style={{ marginTop: 10 }}><ExtLink href="https://resend.com/domains">Abrir o Resend</ExtLink></div></> },
      { title: "Copiar os registos para o DNS", body: <>O Resend mostra uma tabela de registos. Copia-os para o sítio onde compraste o domínio.<EmailHostPicker /></> },
      { title: "Confirmar no Resend", body: <>Volta ao Resend e carrega em Verify DNS Records. Quando todos ficarem verdes, o domínio está pronto. Se algum ficar à espera, tenta outra vez dentro de uma hora.</> },
      { title: "Criar a chave", body: <>Em API Keys, carrega em Create API Key, com permissão Sending access. A chave começa por re_ e só aparece uma vez: copia-a já.<div style={{ marginTop: 10 }}><ExtLink href="https://resend.com/api-keys">Abrir as API Keys</ExtLink></div></> },
      { title: "Ligar ao Big Boss", form: (brandId, onDone) => <ConnectEmailForm brandId={brandId} onConnected={onDone} /> },
    ],
  },
  sms: {
    time: "Cerca de 10 minutos.",
    steps: [
      { title: "Criar a conta na Twilio", body: <>Podes usar a mesma conta do WhatsApp. Confirma que tem saldo.<div style={{ marginTop: 10 }}><ExtLink href="https://console.twilio.com/">Abrir a Twilio</ExtLink></div></> },
      { title: "Comprar um número com SMS", body: <>Em Phone Numbers, Buy a number, escolhe um número com a opção SMS. Para Portugal pode ser preciso um nome de remetente alfanumérico; a Twilio explica o que falta.<div style={{ marginTop: 10 }}><ExtLink href="https://console.twilio.com/us1/develop/phone-numbers/manage/search">Procurar números</ExtLink></div></> },
      { title: "Copiar o Account SID e o Auth Token", body: <>Estão na página inicial da consola, em Account Info.</> },
      { title: "Ligar ao Big Boss", form: (brandId) => <ConnectSmsForm brandId={brandId} /> },
    ],
  },
};

const CHANNEL_META = {
  whatsapp: { label: "WhatsApp", icon: MessageCircle },
  email: { label: "Email", icon: Mail },
  sms: { label: "SMS", icon: MessageSquare },
};

function ConnectGuide({ brandId, channel, onBack }) {
  const guide = GUIDES[channel];
  const [step, setStep] = useState(0);
  const s = guide.steps[step];
  const last = step === guide.steps.length - 1;
  return (
    <div style={{ maxWidth: 640 }}>
      <button type="button" onClick={onBack} style={{ ...sans, display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, fontSize: 14, color: c.mist, background: "none", border: "none", padding: 0, cursor: "pointer" }}>
        <ArrowLeft size={15} /> Canais e saldo
      </button>
      <h1 style={{ ...display, fontSize: 26, color: c.ink, margin: "6px 0 4px" }}>Ligar o {CHANNEL_META[channel].label}</h1>
      <div style={{ ...sans, fontSize: 14, color: c.mist, display: "flex", alignItems: "center", gap: 6, marginBottom: 16 }}><Clock size={14} /> {guide.time}</div>
      <div style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 20 }}>
        <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>Passo {step + 1} de {guide.steps.length}</div>
        <div style={{ height: 4, background: c.paper, borderRadius: 999, margin: "8px 0 14px", overflow: "hidden" }}>
          <div style={{ width: `${((step + 1) / guide.steps.length) * 100}%`, height: "100%", background: c.boss }} />
        </div>
        {!s.form && <h2 style={{ ...serif, fontWeight: 400, fontSize: 20, color: c.ink, margin: "0 0 8px" }}>{s.title}</h2>}
        {s.body && <div style={{ ...sans, fontSize: 14.5, color: c.ink, lineHeight: 1.6 }}>{s.body}</div>}
        {s.form && s.form(brandId, onBack)}
        <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
          {step > 0 && <button type="button" onClick={() => setStep(step - 1)} style={btnGhost}>Anterior</button>}
          {!last && <button type="button" onClick={() => setStep(step + 1)} style={btnPrimary}>Seguinte</button>}
        </div>
      </div>
    </div>
  );
}

function ChannelCard({ channel, account, onConnect, onOpen, links }) {
  const meta = CHANNEL_META[channel];
  const Icon = meta.icon;
  const connected = !!account && account.status !== "disconnected";
  const waiting = channel === "email" && account && account.verified === false;
  const line = !account ? "Ainda não ligado."
    : channel === "whatsapp" ? `Envia de ${account.display_phone || "número ligado"}${account.provider === "meta" ? " (Meta direta)" : ""}`
    : channel === "email" ? `Sai de ${account.from_email || account.domain}`
    : `Envia de ${account.from_number}`;
  return (
    <div style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ width: 38, height: 38, borderRadius: 6, background: c.bossSoft, color: c.bossText, display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon size={18} /></span>
        <div style={{ flex: 1 }}>
          <div style={{ ...serif, fontSize: 18, color: c.ink }}>{meta.label}</div>
          <div style={{ ...sans, fontSize: 13.5, fontWeight: 700, color: !account ? c.mist : waiting ? c.amber : connected ? c.sage : c.rose, display: "flex", alignItems: "center", gap: 5 }}>
            {connected && !waiting && <CheckCircle2 size={13} />}
            {!account ? "Por ligar" : waiting ? "À espera do DNS" : connected ? "Ligado" : "Com erro"}
          </div>
        </div>
      </div>
      <div style={{ ...sans, fontSize: 14, color: c.mist, minHeight: 20 }}>{line}</div>
      {account ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          <button type="button" onClick={() => onOpen()} style={{ ...btnGhost, padding: "7px 14px" }}>Abrir o {meta.label}</button>
          {links.map(([label, aba]) => (
            <button key={aba} type="button" onClick={() => onOpen(aba)} style={{ ...sans, padding: "7px 10px", background: "none", border: "none", color: c.bossText, fontWeight: 700, fontSize: 14, cursor: "pointer" }}>{label}</button>
          ))}
        </div>
      ) : (
        <button type="button" onClick={onConnect} style={{ ...btnPrimary, alignSelf: "flex-start" }}>Ligar o {meta.label}</button>
      )}
    </div>
  );
}

export default function ChannelsView({ brand, accounts, loading, onOpenSub, onConnected, isClient }) {
  const [guide, setGuide] = useState(null);
  if (guide) return <ConnectGuide brandId={brand.id} channel={guide} onBack={() => { setGuide(null); onConnected?.(); }} />;

  const open = (channel) => (aba) => {
    onOpenSub(channel);
    if (aba) setParams({ aba });
  };
  const hasTwilio = accounts?.sms || accounts?.whatsapp?.provider === "twilio";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {loading ? <div style={{ ...sans, color: c.mist }}>A verificar os canais…</div> : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
          <ChannelCard channel="whatsapp" account={accounts?.whatsapp} onConnect={() => setGuide("whatsapp")} onOpen={open("whatsapp")}
            links={[["Modelos", "templates"], ["Perguntas com botões", "perguntas"], ["Custos", "custos"]]} />
          <ChannelCard channel="email" account={accounts?.email} onConnect={() => setGuide("email")} onOpen={open("email")} links={[]} />
          <ChannelCard channel="sms" account={accounts?.sms} onConnect={() => setGuide("sms")} onOpen={open("sms")} links={[["Enviados", "envios"]]} />
        </div>
      )}
      {isClient && <div style={{ ...sans, fontSize: 14, color: c.mist }}>Não sabes como ligar um canal? Pede à agência: ligam por ti.</div>}
      {accounts?.whatsapp?.provider === "twilio" && <TwilioHealth brandId={brand.id} channel="whatsapp" />}
      {accounts?.sms && <TwilioHealth brandId={brand.id} channel="sms" />}
      {hasTwilio && (
        <div style={{ maxWidth: 720 }}>
          <MessagingCreditPanel brandId={brand.id} />
        </div>
      )}
    </div>
  );
}
