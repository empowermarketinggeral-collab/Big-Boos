import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, serif, display, inputStyle, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import { ShieldCheck } from "lucide-react";

// Código em 2 passos (app autenticadora: Google Authenticator, Microsoft
// Authenticator, 1Password…). O Supabase Auth trata do código; a base de
// dados (migração 129) só dá acesso aos dados a quem já o introduziu, se o
// tiver ativado ou se a agência o exigir.

const TEAM_ROLES = ["admin_geral", "membro", "agencia_admin", "agencia_membro"];

function cleanCode(v) {
  return String(v || "").replace(/\D/g, "").slice(0, 6);
}

function friendlyError(err) {
  const m = String(err?.message || err || "");
  if (/invalid totp code|invalid code|code.*expired/i.test(m)) return "O código não está certo ou já mudou. Usa o que aparece agora na app.";
  if (/mfa.*disabled|not enabled|totp.*disabled/i.test(m)) return "O código em 2 passos está desligado no Supabase (Authentication, Multi-Factor). Pede a quem gere o Big Boss.";
  if (/aal2/i.test(m)) return "Para isto tens de ter entrado com o código.";
  return m || "Não foi possível. Tenta outra vez.";
}

async function readAal() {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) throw error;
  return data; // { currentLevel, nextLevel }
}

// Estado da conta: fatores, nível da sessão e se a agência obriga.
export function useTwoStep(enabled = true) {
  return useQuery({
    queryKey: ["two-step"],
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const [{ data: factors, error: fErr }, aal, status] = await Promise.all([
        supabase.auth.mfa.listFactors(),
        readAal(),
        supabase.rpc("my_mfa_status"),
      ]);
      if (fErr) throw fErr;
      const verified = (factors?.totp || []).filter((f) => f.status === "verified");
      return {
        verified,
        factor: verified[0] || null,
        currentLevel: aal?.currentLevel || "aal1",
        nextLevel: aal?.nextLevel || "aal1",
        // Sem a migração 129 a função não existe: tratamos como "não obriga".
        agencyRequires: !!status?.data?.agencyRequires,
      };
    },
  });
}

// Mostra o código QR e pede o primeiro código. Limpa tentativas antigas por
// acabar (um fator por confirmar impede outro com o mesmo nome).
function Enroll({ onDone, onCancel }) {
  const [enroll, setEnroll] = useState(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { data: list } = await supabase.auth.mfa.listFactors();
        for (const f of (list?.all || []).filter((f) => f.status !== "verified")) {
          await supabase.auth.mfa.unenroll({ factorId: f.id });
        }
        const { data, error: err } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Big Boss ${new Date().toISOString().slice(0, 10)}` });
        if (err) throw err;
        if (live) setEnroll(data);
      } catch (e) {
        if (live) setError(friendlyError(e));
      }
    })();
    return () => { live = false; };
  }, []);

  const confirm = async () => {
    if (!enroll || cleanCode(code).length !== 6) return setError("Escreve os 6 números que aparecem na app.");
    setBusy(true); setError("");
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId: enroll.id, code: cleanCode(code) });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    onDone();
  };

  return (
    <div>
      <ol style={{ ...sans, fontSize: 14.5, color: c.ink, lineHeight: 1.55, margin: "0 0 14px", paddingLeft: 20 }}>
        <li>Instala uma app autenticadora no telemóvel (Google Authenticator, Microsoft Authenticator ou 1Password).</li>
        <li>Na app, escolhe adicionar conta e aponta a câmara para o código abaixo.</li>
        <li>Escreve aqui os 6 números que a app mostra.</li>
      </ol>
      {!enroll && !error && <div style={{ ...sans, color: c.mist, fontSize: 14.5 }}>A preparar…</div>}
      {enroll && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center" }}>
          {/* O QR tem de ficar sempre em fundo branco para a câmara o ler. */}
          <span className="bb-force-light" style={{ display: "inline-block", background: c.folha, padding: 8, borderRadius: 3, border: `1px solid ${c.line}`, lineHeight: 0 }}>
            <img src={enroll.totp.qr_code} alt="Código QR para a app autenticadora" width={168} height={168} />
          </span>
          <div style={{ flex: "1 1 220px", minWidth: 0 }}>
            <div style={{ ...sans, fontSize: 13.5, color: c.mist, marginBottom: 4 }}>Sem câmara? Escreve esta chave na app:</div>
            <code style={{ ...sans, display: "block", fontSize: 14, color: c.ink, wordBreak: "break-all", background: c.paper, padding: "8px 10px", borderRadius: 3, userSelect: "all" }}>{enroll.totp.secret}</code>
          </div>
        </div>
      )}
      {enroll && (
        <label style={{ display: "block", marginTop: 14 }}>
          <span style={{ ...sans, display: "block", fontSize: 13, color: c.mistLight, marginBottom: 4 }}>Código de 6 números</span>
          <input value={code} onChange={(e) => setCode(cleanCode(e.target.value))} inputMode="numeric" autoComplete="one-time-code"
            onKeyDown={(e) => e.key === "Enter" && confirm()} style={{ ...inputStyle, maxWidth: 200, fontSize: 18, letterSpacing: 4 }} />
        </label>
      )}
      {error && <div role="alert" style={{ ...sans, marginTop: 12, padding: "10px 12px", background: c.roseSoft, color: c.rose, borderRadius: 6, fontSize: 14, fontWeight: 600 }}>{error}</div>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 14 }}>
        <button type="button" onClick={confirm} disabled={!enroll || busy} style={{ ...btnPrimary, minHeight: 44 }}>
          {busy ? "A confirmar…" : "Ativar"}
        </button>
        {onCancel && <button type="button" onClick={onCancel} style={{ ...btnGhost, minHeight: 44 }}>Agora não</button>}
      </div>
    </div>
  );
}

function CodePrompt({ factorId, onDone }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (cleanCode(code).length !== 6) return setError("Escreve os 6 números que aparecem na app.");
    setBusy(true); setError("");
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: cleanCode(code) });
    setBusy(false);
    if (err) { setCode(""); return setError(friendlyError(err)); }
    onDone();
  };
  return (
    <div>
      <label style={{ display: "block" }}>
        <span style={{ ...sans, display: "block", fontSize: 13, color: c.mistLight, marginBottom: 4 }}>Código de 6 números da app autenticadora</span>
        <input value={code} onChange={(e) => setCode(cleanCode(e.target.value))} inputMode="numeric" autoComplete="one-time-code" autoFocus
          onKeyDown={(e) => e.key === "Enter" && submit()} style={{ ...inputStyle, fontSize: 20, letterSpacing: 6, textAlign: "center" }} />
      </label>
      {error && <div role="alert" style={{ ...sans, marginTop: 12, padding: "10px 12px", background: c.roseSoft, color: c.rose, borderRadius: 6, fontSize: 14, fontWeight: 600 }}>{error}</div>}
      <button type="button" onClick={submit} disabled={busy} style={{ ...btnPrimary, width: "100%", minHeight: 44, marginTop: 14 }}>
        {busy ? "A confirmar…" : "Entrar"}
      </button>
    </div>
  );
}

function GateShell({ fonts, title, text, children }) {
  return (
    <div style={{ minHeight: "100vh", background: c.paper, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, ...sans }}>
      {fonts && <style>{fonts}</style>}
      <div style={{ width: "100%", maxWidth: 460, background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 28 }}>
        <h1 style={{ ...display, fontSize: 26, color: c.ink, margin: "0 0 6px" }}>{title}</h1>
        <p style={{ ...sans, fontSize: 14.5, color: c.mist, margin: "0 0 16px", lineHeight: 1.5 }}>{text}</p>
        {children}
        <button type="button" onClick={() => supabase.auth.signOut()} style={{ ...btnGhost, width: "100%", minHeight: 40, marginTop: 10 }}>Sair</button>
      </div>
    </div>
  );
}

// Fica entre o login e o Big Boss: pede o código a quem o tem ativado e
// obriga a ativá-lo quando a agência o exige. Devolve o ecrã a mostrar, ou
// null para seguir. É um hook para se chamar antes dos "return" do
// componente principal. Erros na leitura (ex.: o Supabase sem MFA) deixam
// seguir; a base de dados continua a decidir o que se vê.
export function useTwoStepGate(session, fonts) {
  const qc = useQueryClient();
  const active = !!session && !session.profileMissing;
  const q = useTwoStep(active);
  if (!active || q.isError) return null;
  const done = async () => {
    await supabase.auth.refreshSession().catch(() => {});
    await qc.invalidateQueries();
  };
  if (q.isLoading) {
    return (
      <div style={{ minHeight: "100vh", background: c.paper, display: "flex", alignItems: "center", justifyContent: "center", ...sans }}>
        {fonts && <style>{fonts}</style>}
        <div style={{ color: c.mist, fontSize: 14.5 }}>A carregar…</div>
      </div>
    );
  }
  const s = q.data;
  if (s.factor && s.currentLevel !== "aal2") {
    return (
      <GateShell fonts={fonts} title="Código de confirmação" text="A tua conta tem o código em 2 passos. Abre a app autenticadora e escreve o código do Big Boss.">
        <CodePrompt factorId={s.factor.id} onDone={done} />
      </GateShell>
    );
  }
  if (!s.factor && s.agencyRequires && TEAM_ROLES.includes(session.role)) {
    return (
      <GateShell fonts={fonts} title="Ativa o código em 2 passos" text="A tua agência pede que a equipa entre com um código do telemóvel, além da palavra-passe. Demora um minuto.">
        <Enroll onDone={done} />
      </GateShell>
    );
  }
  return null;
}

// Painel em "Equipa e acessos": ativar/desativar na própria conta e, para
// quem administra, obrigar a equipa da agência.
export function TwoStepPanel({ session }) {
  const qc = useQueryClient();
  const q = useTwoStep(true);
  const [mode, setMode] = useState(null); // null | "enroll"
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const canRequire = ["admin_geral", "agencia_admin"].includes(session.role) && !!session.agency_id;

  const agencyQ = useQuery({
    queryKey: ["agency-require-mfa", session.agency_id],
    enabled: canRequire,
    queryFn: async () => {
      const { data, error: err } = await supabase.from("agencies").select("require_mfa").eq("id", session.agency_id).maybeSingle();
      if (err) return { available: false, on: false };
      return { available: true, on: !!data?.require_mfa };
    },
  });

  const refresh = async () => {
    await supabase.auth.refreshSession().catch(() => {});
    await qc.invalidateQueries({ queryKey: ["two-step"] });
    await qc.invalidateQueries({ queryKey: ["agency-require-mfa"] });
  };

  const turnOff = async () => {
    const s = q.data;
    if (!s?.factor) return;
    if (agencyQ.data?.on) return setError("A agência obriga a usar o código. Desliga primeiro a obrigação, se quiseres mesmo tirar.");
    if (!window.confirm("Desligar o código em 2 passos? A conta passa a entrar só com a palavra-passe.")) return;
    setBusy(true); setError(""); setNotice("");
    const { error: err } = await supabase.auth.mfa.unenroll({ factorId: s.factor.id });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setNotice("Código em 2 passos desligado.");
    refresh();
  };

  const toggleRequire = async () => {
    const on = !agencyQ.data?.on;
    if (on && !q.data?.factor) return setError("Ativa primeiro o código na tua conta.");
    if (on && !window.confirm("Obrigar toda a equipa da agência a usar o código? Quem ainda não o tiver tem de o ativar ao entrar.")) return;
    setBusy(true); setError(""); setNotice("");
    const { error: err } = await supabase.rpc("agency_set_require_mfa", { p_agency: session.agency_id, p_on: on });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setNotice(on ? "A equipa passa a ter de usar o código." : "O código deixou de ser obrigatório.");
    refresh();
  };

  const s = q.data;
  const card = { background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "16px 18px", marginTop: 14 };
  return (
    <section style={card}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <ShieldCheck size={20} color={s?.factor ? c.sage : c.mist} />
        <div style={{ flex: "1 1 240px", minWidth: 0 }}>
          <div style={{ ...serif, fontSize: 17, color: c.ink }}>Código em 2 passos</div>
          <div style={{ ...sans, fontSize: 14, color: c.mist, marginTop: 2 }}>
            {q.isLoading ? "A ver…" : q.isError ? "Não foi possível ler o estado." : s.factor
              ? "Ativo na tua conta. Ao entrar, o Big Boss pede o código da app autenticadora."
              : "Além da palavra-passe, um código do telemóvel. Uma palavra-passe roubada deixa de chegar para entrar."}
          </div>
        </div>
        {s && !s.factor && mode !== "enroll" && (
          <button type="button" onClick={() => { setMode("enroll"); setError(""); setNotice(""); }} style={{ ...btnPrimary, minHeight: 40 }}>Ativar</button>
        )}
        {s?.factor && (
          <button type="button" onClick={turnOff} disabled={busy} style={{ ...btnGhost, minHeight: 40 }}>Desligar</button>
        )}
      </div>
      {mode === "enroll" && (
        <div style={{ marginTop: 14, borderTop: `1px solid ${c.line}`, paddingTop: 14 }}>
          <Enroll onCancel={() => setMode(null)} onDone={() => { setMode(null); setNotice("Código em 2 passos ativo."); refresh(); }} />
        </div>
      )}
      {canRequire && agencyQ.data?.available && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 14, borderTop: `1px solid ${c.line}`, paddingTop: 12 }}>
          <div style={{ flex: "1 1 240px", ...sans, fontSize: 14.5, color: c.ink }}>
            Obrigar a equipa da agência
            <div style={{ fontSize: 13.5, color: c.mist, marginTop: 2 }}>As clientes não são afetadas.</div>
          </div>
          <button type="button" role="switch" aria-checked={!!agencyQ.data.on} onClick={toggleRequire} disabled={busy}
            style={{ background: "none", border: "none", padding: 4, cursor: "pointer" }}>
            <span style={{ display: "inline-block", width: 44, height: 25, borderRadius: 999, background: agencyQ.data.on ? c.boss : c.lineStrong, position: "relative" }}>
              <span style={{ position: "absolute", top: 3, left: agencyQ.data.on ? 22 : 3, width: 19, height: 19, borderRadius: 999, background: c.folha }} />
            </span>
          </button>
        </div>
      )}
      {notice && <div role="status" style={{ ...sans, marginTop: 12, padding: "10px 12px", background: c.sageSoft, color: c.sage, borderRadius: 6, fontSize: 14, fontWeight: 700 }}>{notice}</div>}
      {error && <div role="alert" style={{ ...sans, marginTop: 12, padding: "10px 12px", background: c.roseSoft, color: c.rose, borderRadius: 6, fontSize: 14, fontWeight: 600 }}>{error}</div>}
    </section>
  );
}
