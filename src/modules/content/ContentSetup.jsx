import { useEffect, useState } from "react";
import { c, sans, serif, inputStyle, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import SetupSteps from "../booking/SetupSteps.jsx";
import { NETWORKS, NETWORK_LABEL, useSaveSettings, useBirthdays, metricool } from "./contentData.js";
import { useQueryClient } from "@tanstack/react-query";

/* ---------------------------------------------------------
   CONFIGURAR — o que se configura uma vez: Metricool, aprovação,
   aniversários, tipos e redes; e, para quem não usa o Metricool,
   a ligação direta às redes (módulo de sempre).
--------------------------------------------------------- */

const TYPE_OPTIONS = [
  { key: "post", label: "Post", hint: "Imagem única" },
  { key: "carrossel", label: "Carrossel", hint: "Várias imagens" },
  { key: "reel", label: "Reel", hint: "Vídeo, com roteiro" },
  { key: "stories", label: "Stories", hint: "No plano semanal" },
];

function Toggle({ on, onChange, title, sub, disabled }) {
  return (
    <label style={{ display: "flex", gap: 12, alignItems: "flex-start", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.6 : 1 }}>
      <input type="checkbox" checked={!!on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} style={{ width: 18, height: 18, marginTop: 2, accentColor: "var(--bb-boss)" }} />
      <span>
        <span style={{ ...sans, display: "block", fontSize: 14.5, fontWeight: 600, color: c.ink }}>{title}</span>
        {sub && <span style={{ ...sans, display: "block", fontSize: 13, color: c.mist }}>{sub}</span>}
      </span>
    </label>
  );
}

const chip = (on) => ({
  ...sans, fontSize: 13.5, fontWeight: 700, borderRadius: 999, padding: "6px 12px", cursor: "pointer",
  border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.bossSoft : c.folha, color: on ? c.bossText : c.ink,
});

function MetricoolStep({ brand, settings }) {
  const qc = useQueryClient();
  const save = useSaveSettings(brand.id);
  const [userId, setUserId] = useState("");
  const [token, setToken] = useState("");
  const [profiles, setProfiles] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [time, setTime] = useState(String(settings.default_time || "18:00").slice(0, 5));
  useEffect(() => setTime(String(settings.default_time || "18:00").slice(0, 5)), [settings.default_time]);
  const connected = !!settings.metricool_user_id;
  const refresh = () => qc.invalidateQueries({ queryKey: ["content_settings", brand.id] });

  const run = async (fn) => {
    setBusy(true); setError("");
    try { await fn(); } catch (err) { setError(err.message); }
    setBusy(false);
  };
  const connect = () => run(async () => {
    const out = await metricool("connect", brand.id, { userId: userId.trim(), token: token.trim() });
    setToken("");
    setProfiles(out.profiles || []);
    refresh();
  });
  const loadBrands = () => run(async () => { const out = await metricool("brands", brand.id); setProfiles(out.profiles || []); });
  const choose = (blogId) => run(async () => { await metricool("choose", brand.id, { blogId }); setProfiles(null); refresh(); });
  const disconnect = () => run(async () => { await metricool("disconnect", brand.id); setProfiles(null); refresh(); });

  const networks = settings.metricool_networks || [];
  const wanted = settings.networks || [];
  const missing = wanted.filter((n) => !networks.includes(n));

  return (
    <>
      <div style={{ ...sans, fontSize: 14, color: c.mist }}>Onde se agenda e publica. O que a cliente aprova vai para lá sozinho.</div>
      {settings.metricool_blog_id ? (
        <div style={{ ...sans, fontSize: 14.5, color: c.ink, border: `1px solid ${c.sage}`, borderRadius: 3, padding: "10px 12px" }}>
          Metricool ligado: marca «{settings.metricool_blog_name || settings.metricool_blog_id}»
        </div>
      ) : connected ? (
        <div style={{ ...sans, fontSize: 14, color: c.amber }}>Conta ligada. Falta escolher a marca do Metricool.</div>
      ) : null}

      {settings.metricool_blog_id && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ ...serif, fontSize: 15, color: c.ink }}>Redes ligadas no Metricool</div>
          {NETWORKS.filter((n) => networks.includes(n.key) || wanted.includes(n.key)).map((n) => (
            <div key={n.key} style={{ ...sans, fontSize: 14, display: "flex", justifyContent: "space-between", gap: 10, borderBottom: `1px solid ${c.line}`, padding: "6px 0" }}>
              <span>{n.label}</span>
              <span style={{ fontWeight: 700, color: networks.includes(n.key) ? c.sage : c.amber }}>{networks.includes(n.key) ? "Ligado" : "Não está ligado"}</span>
            </div>
          ))}
          {missing.length > 0 && (
            <div style={{ ...sans, fontSize: 13.5, color: c.amber }}>
              {missing.map((n) => NETWORK_LABEL[n]).join(", ")} não {missing.length === 1 ? "está ligado" : "estão ligados"}: o que for para lá não sai. Ligue no Metricool e carregue em «Ver marcas» para atualizar.
            </div>
          )}
        </div>
      )}

      {connected && (
        <>
          <Toggle on={settings.auto_schedule} onChange={(v) => save.mutate({ auto_schedule: v })} title="Agendar sozinho no Metricool quando a cliente aprova" sub="Na data e hora do calendário. Mudar a data no calendário muda no Metricool." />
          <label style={{ ...sans, fontSize: 14, color: c.ink, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            Hora por omissão, para conteúdos sem hora marcada
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} onBlur={() => time && save.mutate({ default_time: time })} style={{ ...inputStyle, width: 120 }} />
          </label>
        </>
      )}

      {profiles && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ ...serif, fontSize: 15, color: c.ink }}>Escolha a marca do Metricool</div>
          {profiles.map((p) => (
            <button key={p.id} type="button" disabled={busy} onClick={() => choose(p.id)} style={{ ...btnGhost, justifyContent: "space-between", border: `1px solid ${p.id === settings.metricool_blog_id ? c.boss : c.lineStrong}` }}>
              <span>{p.name}</span>
              <span style={{ fontSize: 12.5, color: c.mist }}>{p.networks.map((n) => NETWORK_LABEL[n] || n).join(", ")}</span>
            </button>
          ))}
        </div>
      )}

      {connected ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" disabled={busy} onClick={loadBrands} style={btnGhost}>{settings.metricool_blog_id ? "Ver marcas" : "Escolher a marca"}</button>
          <button type="button" disabled={busy} onClick={disconnect} style={{ ...btnGhost, color: c.rose }}>Desligar</button>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, border: `1px solid ${c.line}`, borderRadius: 3, padding: 12 }}>
          <div style={{ ...serif, fontSize: 15, color: c.ink }}>Como ligar a conta do Metricool</div>
          <div style={{ ...sans, fontSize: 14, color: c.ink, lineHeight: 1.55 }}>
            1. No Metricool, abra as definições da conta, no separador da API, e copie o código de acesso e o número de utilizador (userId).
          </div>
          <a href="https://app.metricool.com/" target="_blank" rel="noreferrer" style={{ ...sans, fontSize: 13.5, color: c.bossText }}>Abrir o Metricool (noutro separador)</a>
          <div style={{ ...sans, fontSize: 14, color: c.ink }}>2. Cole aqui e escolha a marca.</div>
          <input value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="Número de utilizador (userId)" inputMode="numeric" style={inputStyle} />
          <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="Código de acesso (API)" type="password" autoComplete="off" style={inputStyle} />
          <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>O código fica guardado em cofre e não volta a aparecer aqui. A API do Metricool está nos planos Advanced e Custom.</div>
          <div><button type="button" disabled={busy || !userId.trim() || !token.trim()} onClick={connect} style={btnPrimary}>{busy ? "A ligar…" : "Ligar"}</button></div>
        </div>
      )}
      {error && <div style={{ ...sans, fontSize: 13.5, color: c.rose }}>{error}</div>}
    </>
  );
}

function ApprovalStep({ settings, save }) {
  const [name, setName] = useState(settings.approver_name || "");
  const [phone, setPhone] = useState(settings.approver_phone || "");
  useEffect(() => { setName(settings.approver_name || ""); setPhone(settings.approver_phone || ""); }, [settings.approver_name, settings.approver_phone]);
  return (
    <>
      <div style={{ ...sans, fontSize: 14, color: c.mist }}>Quem aprova e como fica a saber.</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
        <label style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.mist }}>Quem aprova
          <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== (settings.approver_name || "") && save.mutate({ approver_name: name.trim() || null })} placeholder="Nome" style={{ ...inputStyle, marginTop: 4 }} />
        </label>
        <label style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.mist }}>Telemóvel (para o WhatsApp)
          <input value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={() => phone !== (settings.approver_phone || "") && save.mutate({ approver_phone: phone.trim() || null })} placeholder="912 345 678" inputMode="tel" style={{ ...inputStyle, marginTop: 4 }} />
        </label>
      </div>
      <Toggle on={settings.link_approval} onChange={(v) => save.mutate({ link_approval: v })} title="Aprovar pelo link, sem login" sub="Um link fixo com tudo o que está à espera dela. Desligado, o link deixa de abrir." />
      <Toggle on={settings.scripts_need_approval} onChange={(v) => save.mutate({ scripts_need_approval: v })} title="Roteiros também precisam de aprovação" sub={settings.scripts_need_approval ? "Ligado: os roteiros vão para a fila antes de se gravar." : "Desligado: a equipa grava logo."} />
      <label style={{ ...sans, fontSize: 14, color: c.ink, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        Avisar a equipa se a cliente não responder em
        <select value={settings.remind_after_days} onChange={(e) => save.mutate({ remind_after_days: Number(e.target.value) })} style={{ ...inputStyle, width: 140 }}>
          <option value={0}>Nunca</option>
          {[1, 2, 3, 5, 7].map((d) => <option key={d} value={d}>{d} {d === 1 ? "dia" : "dias"}</option>)}
        </select>
      </label>
      <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>O aviso aparece no sino, com o botão «Lembrar a cliente» no conteúdo (abre o WhatsApp com a mensagem e o link).</div>
    </>
  );
}

export default function ContentSetup({ brand, settings, birthdaysEl, onOpenLegacy }) {
  const save = useSaveSettings(brand.id);
  const birthdaysQ = useBirthdays(brand.id);
  const s = settings;
  if (s.missing) {
    return <div style={{ ...sans, fontSize: 14, color: c.amber }}>Falta correr a migração 123 no Supabase para guardar as definições do Conteúdo.</div>;
  }
  const types = s.content_types || [];
  const nets = s.networks || [];
  const toggleIn = (list, key) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);
  const bdays = (birthdaysQ.data || []).length;

  const steps = [
    {
      key: "metricool", title: "Metricool",
      state: s.metricool_blog_id ? "done" : "todo",
      summary: s.metricool_blog_id ? `Ligado à marca «${s.metricool_blog_name || s.metricool_blog_id}»` : "Ligar para agendar sozinho o que a cliente aprova.",
      content: <MetricoolStep brand={brand} settings={s} />,
    },
    {
      key: "aprovacao", title: "Aprovação",
      state: s.approver_name ? "done" : "todo",
      summary: s.approver_name ? `${s.approver_name}${s.link_approval ? ", pelo link" : ""}` : "Diga quem aprova os conteúdos.",
      content: <ApprovalStep settings={s} save={save} />,
    },
    {
      key: "aniversarios", title: "Aniversários",
      state: bdays ? "done" : "optional",
      summary: bdays ? `${bdays} ${bdays === 1 ? "pessoa" : "pessoas"} na lista` : "Opcional: a lista das pessoas e quando avisar para publicar.",
      content: (
        <>
          <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>Os aniversários são só lembretes no calendário. Com «Criar publicação» nasce um conteúdo nesse dia.</div>
          {birthdaysEl}
        </>
      ),
    },
    {
      key: "tipos", title: "Tipos e redes",
      state: types.length && nets.length ? "done" : "todo",
      summary: `${types.length} ${types.length === 1 ? "tipo" : "tipos"}, ${nets.map((n) => NETWORK_LABEL[n] || n).join(", ") || "sem redes"}`,
      content: (
        <>
          <div style={{ ...sans, fontSize: 14, color: c.mist }}>O que esta marca publica e onde.</div>
          <div style={{ ...serif, fontSize: 15, color: c.ink }}>Tipos de conteúdo</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {TYPE_OPTIONS.map((t) => <button key={t.key} type="button" title={t.hint} onClick={() => save.mutate({ content_types: toggleIn(types, t.key) })} style={chip(types.includes(t.key))}>{t.label}</button>)}
          </div>
          <div style={{ ...serif, fontSize: 15, color: c.ink }}>Redes desta marca</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {NETWORKS.map((n) => <button key={n.key} type="button" onClick={() => save.mutate({ networks: toggleIn(nets, n.key) })} style={chip(nets.includes(n.key))}>{n.label}</button>)}
          </div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>As redes escolhidas vêm marcadas em cada conteúdo novo.</div>
        </>
      ),
    },
    {
      key: "direto", title: "Publicar sem Metricool",
      state: "optional",
      summary: "Ligação direta às redes, para quem não usa o Metricool.",
      content: (
        <>
          <div style={{ ...sans, fontSize: 14, color: c.ink }}>Só para marcas sem Metricool. Liga cada rede e o Big Boss publica sozinho à hora marcada, quando o conteúdo é aprovado.</div>
          <div><button type="button" onClick={() => onOpenLegacy("social")} style={btnGhost}>Ligar as redes diretamente</button></div>
        </>
      ),
    },
  ];

  return <SetupSteps steps={steps} defaultOpen={steps.find((x) => x.state === "todo")?.key} />;
}

export function setupProgress(settings, birthdays) {
  if (!settings || settings.missing) return null;
  const done = [settings.metricool_blog_id, settings.approver_name, true, (settings.content_types || []).length && (settings.networks || []).length, true].filter(Boolean).length;
  return { done, total: 5, birthdays };
}
