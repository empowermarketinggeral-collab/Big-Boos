import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { invokeFunction } from "../../lib/supabaseClient.js";
import { c, sans, serif, display, inputStyle } from "../../shared/theme.jsx";
import ApprovalReview from "./ApprovalReview.jsx";
import { longDate } from "./contentData.js";

/* ---------------------------------------------------------
   PÁGINA DA CLIENTE PARA APROVAR — /aprovar/:token (sem login).
   Lê e decide pela função content-share. Um conteúdo de cada vez,
   o que já aprovou em baixo. Sempre clara, tratamento formal.
--------------------------------------------------------- */

const NAME_KEY = "bb-aprovar-nome";

function Shell({ children }) {
  return (
    <div className="bb-force-light" style={{ minHeight: "100vh", background: c.paper, ...sans }}>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "24px 16px 72px" }}>{children}</div>
    </div>
  );
}

export default function ContentApprovalPage() {
  const { token } = useParams();
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [index, setIndex] = useState(0);
  const [name, setName] = useState(() => { try { return localStorage.getItem(NAME_KEY) || ""; } catch { return ""; } });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  useEffect(() => {
    document.title = "Conteúdos para aprovar";
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await invokeFunction("content-share", { action: "view", token });
      setState({ loading: false, error: "", data });
    } catch (err) {
      setState((prev) => (prev.data ? prev : { loading: false, error: err.message || "Não foi possível abrir esta página.", data: null }));
    }
  }, [token]);
  useEffect(() => { load(); }, [load]);

  if (state.loading) return <Shell><div style={{ fontSize: 14.5, color: c.mist }}>A abrir…</div></Shell>;
  if (state.error) {
    return (
      <Shell>
        <div style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 28, textAlign: "center" }}>
          <div style={{ ...serif, fontSize: 19, color: c.ink, marginBottom: 6 }}>Não foi possível abrir esta página</div>
          <div style={{ fontSize: 14.5, color: c.mist }}>{state.error}</div>
        </div>
      </Shell>
    );
  }

  const { brand, pending, approved } = state.data;
  const current = pending[Math.min(index, pending.length - 1)] || null;
  const initials = String(brand.name || "?").split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

  const decide = async ({ decision, comment, pins }) => {
    setError("");
    if (name.trim().length < 2) { setError("Escreva o seu nome em cima, para a equipa saber quem respondeu."); return; }
    setBusy(true);
    try {
      try { localStorage.setItem(NAME_KEY, name.trim()); } catch { /* sem armazenamento */ }
      await invokeFunction("content-share", { action: "decide", token, kind: current.kind, id: current.id, decision, name: name.trim(), comment, pins });
      setToast(decision === "approved" ? "Aprovado. Obrigada!" : "Enviado à equipa. Obrigada!");
      setTimeout(() => setToast(""), 3000);
      await load();
      setIndex((i) => Math.max(0, Math.min(i, pending.length - 2)));
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  return (
    <Shell>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
        {brand.logoUrl
          ? <img src={brand.logoUrl} alt="" style={{ height: 38, width: 38, objectFit: "contain", borderRadius: 999 }} />
          : <span style={{ width: 38, height: 38, borderRadius: 999, background: c.boss, color: c.onBoss, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700 }}>{initials}</span>}
        <div style={{ ...serif, fontSize: 16, color: c.ink }}>{brand.name}</div>
      </div>
      <h1 style={{ ...display, fontSize: 26, color: c.ink, margin: "0 0 6px" }}>Conteúdos para aprovar</h1>
      <div style={{ fontSize: 14.5, color: c.mist, marginBottom: 16 }}>
        {pending.length ? `${pending.length} ${pending.length === 1 ? "conteúdo à espera" : "conteúdos à espera"} da sua resposta.` : "Está tudo aprovado. Obrigada!"}
      </div>

      {pending.length > 0 && (
        <>
          <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: c.mist, marginBottom: 14 }}>O seu nome
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Para a equipa saber quem respondeu" style={{ ...inputStyle, marginTop: 4 }} />
          </label>

          {pending.length > 1 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
              {pending.map((p, i) => (
                <button key={`${p.kind}${p.id}`} type="button" onClick={() => { setIndex(i); setError(""); }} style={{ fontSize: 13, fontWeight: 700, borderRadius: 999, padding: "4px 11px", cursor: "pointer", border: `1px solid ${i === index ? c.boss : c.line}`, background: i === index ? c.bossSoft : c.folha, color: i === index ? c.bossText : c.ink, ...sans }}>
                  {i + 1}
                </button>
              ))}
            </div>
          )}

          {current && (
            <div style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 16 }}>
              <div style={{ fontSize: 13, color: c.mist, marginBottom: 8 }}>{Math.min(index, pending.length - 1) + 1} de {pending.length}</div>
              <ApprovalReview key={`${current.kind}${current.id}`} item={current} brandName={brand.name} logoUrl={brand.logoUrl} busy={busy} error={error} onDecide={decide} />
            </div>
          )}
        </>
      )}

      {approved.length > 0 && (
        <div style={{ marginTop: 24 }}>
          <div style={{ ...serif, fontSize: 17, color: c.ink, marginBottom: 8 }}>Já aprovados</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {approved.map((a) => (
              <div key={a.id} style={{ background: c.folha, border: `1px solid ${c.line}`, borderLeft: `3px solid ${c.sage}`, borderRadius: 3, padding: "8px 12px" }}>
                <div style={{ fontSize: 14.5, fontWeight: 600, color: c.ink }}>{a.title}</div>
                <div style={{ fontSize: 13, color: c.mist }}>{a.type}, sai {longDate(a.date)}{a.time ? `, às ${a.time}` : ""}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {toast && (
        <div role="status" style={{ position: "fixed", left: "50%", bottom: 24, transform: "translateX(-50%)", background: c.ink, color: c.folha, borderRadius: 3, padding: "10px 16px", fontSize: 14.5, zIndex: 50 }}>{toast}</div>
      )}
    </Shell>
  );
}
