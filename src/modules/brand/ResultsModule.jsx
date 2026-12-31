import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight, Plus, Trash2, Check, Download, Send } from "lucide-react";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, serif, display, inputStyle, btnPrimary, btnGhost, CAN_MANAGE_ROLES } from "../../shared/theme.jsx";
import { useUrlState } from "../../shared/urlState.js";

/* ---------------------------------------------------------
   RESULTADOS — o relatório do mês (brand_monthly_reports, migração 124).
   Os números do Big Boss chegam sozinhos (brand_month_stats); os das redes
   copiam-se do Metricool; a equipa escreve a leitura e os próximos passos.
   "Enviar à cliente" guarda os números desse momento e avisa-a no sino.
   A cliente só vê os relatórios enviados. Os relatórios antigos (tabela
   "reports") continuam em «Ver os relatórios antigos».
--------------------------------------------------------- */

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SOCIAL = [
  ["reach", "Pessoas alcançadas"],
  ["views", "Visualizações"],
  ["followers", "Seguidores novos"],
  ["interactions", "Interações"],
];
const POST_TYPES = ["Post", "Carrossel", "Reel", "Stories", "Vídeo"];

const pad = (n) => String(n).padStart(2, "0");
const monthIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
const shiftMonth = (iso, n) => { const [y, m] = iso.split("-").map(Number); return monthIso(new Date(y, m - 1 + n, 1)); };
const monthName = (iso) => { const [y, m] = iso.split("-").map(Number); return `${MONTHS[m - 1]} ${y}`; };
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const num = (v) => new Intl.NumberFormat("pt-PT").format(Math.round(Number(v) || 0));
const euro = (v) => new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(Number(v) || 0);

function compare(cur, prev, { abs = false } = {}) {
  if (prev == null || prev === "" || cur == null || cur === "") return "";
  const a = Number(cur), b = Number(prev);
  if (abs || !b) { const d = a - b; return d === 0 ? "igual ao mês anterior" : `${d > 0 ? "+" : ""}${num(d)} que o mês anterior`; }
  const pct = Math.round(((a - b) / b) * 100);
  return pct === 0 ? "igual ao mês anterior" : `${pct > 0 ? "+" : ""}${pct}% que o mês anterior`;
}

function useReport(brandId, month) {
  return useQuery({
    queryKey: ["brand_report", brandId, month],
    queryFn: async () => {
      const { data, error } = await supabase.from("brand_monthly_reports").select("*").eq("brand_id", brandId).in("month", [month, shiftMonth(month, -1)]);
      if (error) {
        if (/brand_monthly_reports/.test(error.message || "")) return { missing: true, cur: null, prev: null };
        throw error;
      }
      return { cur: (data || []).find((r) => r.month === month) || null, prev: (data || []).find((r) => r.month !== month) || null };
    },
  });
}

function useSentMonths(brandId) {
  return useQuery({
    queryKey: ["brand_report_months", brandId],
    queryFn: async () => {
      const { data, error } = await supabase.from("brand_monthly_reports").select("month, sent_at").eq("brand_id", brandId).order("month", { ascending: false });
      if (error) return [];
      return data || [];
    },
  });
}

function useStats(brandId, month, enabled) {
  return useQuery({
    queryKey: ["brand_month_stats", brandId, month],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("brand_month_stats", { p_brand: brandId, p_month: month });
      if (error) return null;
      return data;
    },
  });
}

function useMonthGoal(brandId, month) {
  return useQuery({
    queryKey: ["content_month_plan", brandId, month],
    queryFn: async () => {
      const { data, error } = await supabase.from("content_month_plans").select("objective, goal").eq("brand_id", brandId).eq("month", month).maybeSingle();
      if (error) return null;
      return data;
    },
  });
}

function useOldReportsCount(brandId) {
  return useQuery({
    queryKey: ["reports_count", brandId],
    queryFn: async () => {
      const { count, error } = await supabase.from("reports").select("id", { count: "exact", head: true }).eq("brand_id", brandId);
      if (error) return 0;
      return count || 0;
    },
  });
}

const card = { background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 18 };
const h2 = { ...serif, fontSize: 18, color: c.ink, margin: 0 };
const small = { ...sans, fontSize: 13, color: c.mist };

function Stat({ title, value, note, editing, input }) {
  return (
    <div style={{ ...card, padding: 14 }}>
      <div style={small}>{title}</div>
      {editing ? input : <div style={{ ...display, fontSize: 26, color: c.ink, margin: "2px 0" }}>{value}</div>}
      {note && <div style={{ ...sans, fontSize: 13, color: c.mist }}>{note}</div>}
    </div>
  );
}

export default function ResultsModule({ brand, session, onBack, legacyEl }) {
  const canManage = CAN_MANAGE_ROLES.includes(session.role);
  const qc = useQueryClient();
  const [month, setMonth] = useUrlState("mes", monthIso(new Date()));
  const [showOld, setShowOld] = useState(false);
  const reportQ = useReport(brand.id, month);
  const sentQ = useSentMonths(brand.id);
  const goalQ = useMonthGoal(brand.id, month);
  const oldQ = useOldReportsCount(brand.id);
  const report = reportQ.data?.cur || null;
  const prev = reportQ.data?.prev || null;
  const sent = !!report?.sent_at;
  const statsQ = useStats(brand.id, month, canManage);
  const business = sent && report.business ? report.business : statsQ.data;
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState("");
  const [busyPdf, setBusyPdf] = useState(false);
  const [newStep, setNewStep] = useState("");
  const printRef = useRef(null);

  useEffect(() => {
    setDraft({
      social: report?.social || {},
      reading: report?.reading || "",
      next_steps: report?.next_steps || [],
      goal_value: report?.goal_value ?? "",
    });
  }, [report?.id, report?.updated_at, month]); // eslint-disable-line react-hooks/exhaustive-deps

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["brand_report", brand.id, month] });
    qc.invalidateQueries({ queryKey: ["brand_report_months", brand.id] });
  };

  const save = useMutation({
    mutationFn: async (patch) => {
      const row = { brand_id: brand.id, month, ...patch, updated_at: new Date().toISOString() };
      const { error: err } = await supabase.from("brand_monthly_reports").upsert(row, { onConflict: "brand_id,month" });
      if (err) throw err;
    },
    onSuccess: invalidate,
    onError: (err) => setError(/brand_monthly_reports/.test(err.message || "") ? "Falta correr a migração 124 no Supabase." : err.message),
  });

  const send = useMutation({
    mutationFn: async () => {
      await save.mutateAsync({ social: draft.social, reading: draft.reading, next_steps: draft.next_steps, goal_value: draft.goal_value === "" ? null : Number(draft.goal_value) });
      const { data: rows } = await supabase.from("brand_monthly_reports").select("id").eq("brand_id", brand.id).eq("month", month).maybeSingle();
      const { error: err } = await supabase.rpc("brand_report_send", { p_id: rows?.id });
      if (err) throw err;
    },
    onSuccess: invalidate,
    onError: (err) => setError(err.message),
  });

  const pdf = async () => {
    if (!printRef.current) return;
    setBusyPdf(true);
    try {
      const { default: html2pdf } = await import("html2pdf.js");
      await html2pdf()
        .set({
          margin: [12, 12, 14, 12],
          filename: `Resultados ${brand.name} ${monthName(month)}.pdf`,
          image: { type: "jpeg", quality: 0.95 },
          html2canvas: { scale: 2, useCORS: true },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
          pagebreak: { mode: ["css", "legacy"], avoid: [".bb-avoid-break"] },
        })
        .from(printRef.current)
        .save();
    } catch (err) { setError(err.message || "Não foi possível criar o PDF."); }
    setBusyPdf(false);
  };

  if (showOld && legacyEl) {
    return (
      <div>
        <div className="bb-page" style={{ padding: "8px 40px 0" }}>
          <button type="button" onClick={() => setShowOld(false)} style={{ ...sans, display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: c.mist, background: "none", border: "none", cursor: "pointer" }}><ArrowLeft size={14} /> Voltar aos Resultados</button>
        </div>
        {legacyEl}
      </div>
    );
  }

  const editable = canManage && draft;
  const social = draft?.social || {};
  const prevSocial = prev?.social || {};
  const setSocial = (patch) => setDraft((d) => ({ ...d, social: { ...d.social, ...patch } }));
  const saveSocial = () => draft && save.mutate({ social: draft.social });
  const posts = social.bestPosts || [];
  const clientNoReport = !canManage && !report;
  const sentMonths = (sentQ.data || []).filter((r) => r.sent_at);

  const missing = reportQ.data?.missing;

  return (
    <div className="bb-page" style={{ padding: "8px 40px 60px", maxWidth: 1040 }}>
      <button onClick={onBack} style={{ ...sans, display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: c.mist, background: "none", border: "none", cursor: "pointer", marginBottom: 16 }}>
        <ArrowLeft size={14} /> Voltar à marca
      </button>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 6 }}>
        <h1 style={{ ...display, fontSize: 24, color: c.ink, margin: 0 }}>Resultados</h1>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {(report || canManage) && !clientNoReport && <button type="button" onClick={pdf} disabled={busyPdf} style={btnGhost}><Download size={14} /> {busyPdf ? "A criar…" : "PDF"}</button>}
          {canManage && !missing && (
            <button type="button" onClick={() => send.mutate()} disabled={send.isPending} style={btnPrimary}><Send size={14} /> {send.isPending ? "A enviar…" : sent ? "Enviar de novo" : "Enviar à cliente"}</button>
          )}
        </div>
      </div>
      <div style={{ ...sans, fontSize: 14.5, color: c.mist, marginBottom: 14 }}>
        {canManage ? "O relatório do mês. Os números do Big Boss chegam sozinhos; a equipa escreve a leitura e os próximos passos." : "O relatório do mês, escrito pela equipa."}
      </div>
      {missing && <div style={{ ...sans, fontSize: 14, color: c.amber, marginBottom: 12 }}>Falta correr a migração 124 no Supabase para guardar os relatórios.</div>}
      {error && <div role="alert" style={{ ...sans, fontSize: 14, color: c.rose, marginBottom: 12 }}>{error}</div>}
      {sent && canManage && <div role="status" style={{ ...sans, fontSize: 14, color: c.sage, marginBottom: 12, display: "flex", alignItems: "center", gap: 6 }}><Check size={15} /> Enviado a {new Date(report.sent_at).toLocaleDateString("pt-PT", { day: "numeric", month: "long" })}. A cliente vê-o aqui e recebeu um aviso.</div>}

      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        <button type="button" aria-label="Mês anterior" onClick={() => setMonth(shiftMonth(month, -1))} style={{ ...btnGhost, padding: 8, borderRadius: 999 }}><ChevronLeft size={16} /></button>
        <div style={{ ...display, fontSize: 21, color: c.ink, minWidth: 170, textAlign: "center" }}>{cap(monthName(month))}</div>
        <button type="button" aria-label="Mês seguinte" onClick={() => setMonth(shiftMonth(month, 1))} style={{ ...btnGhost, padding: 8, borderRadius: 999 }}><ChevronRight size={16} /></button>
        {!canManage && sentMonths.length > 0 && (
          <select value={month} onChange={(e) => setMonth(e.target.value)} style={{ ...inputStyle, width: "auto" }}>
            {!sentMonths.some((r) => r.month === month) && <option value={month}>{cap(monthName(month))}</option>}
            {sentMonths.map((r) => <option key={r.month} value={r.month}>{cap(monthName(r.month))}</option>)}
          </select>
        )}
      </div>

      {clientNoReport ? (
        <div style={{ ...card, ...sans, fontSize: 14.5, color: c.mist }}>
          Ainda não há relatório de {monthName(month)}.{sentMonths.length ? " Escolha outro mês em cima." : ""}
        </div>
      ) : (
        <div ref={printRef} style={{ display: "flex", flexDirection: "column", gap: 14, background: c.paper }}>
          {(goalQ.data?.objective || goalQ.data?.goal) && (
            <div className="bb-avoid-break" style={card}>
              <div style={small}>Objetivo de {monthName(month).split(" ")[0]}, do Plano do mês</div>
              <div style={{ ...serif, fontSize: 19, color: c.ink, margin: "4px 0" }}>{goalQ.data.objective || goalQ.data.goal}</div>
              <div style={{ ...sans, fontSize: 14.5, color: c.ink, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                {goalQ.data.goal && <span>Meta: {goalQ.data.goal}.</span>}
                {editable ? (
                  <label style={{ display: "flex", alignItems: "center", gap: 6 }}>Atingido:
                    <input type="number" value={draft.goal_value} onChange={(e) => setDraft((d) => ({ ...d, goal_value: e.target.value }))} onBlur={() => save.mutate({ goal_value: draft.goal_value === "" ? null : Number(draft.goal_value) })} style={{ ...inputStyle, width: 110 }} />
                  </label>
                ) : report?.goal_value != null ? <span style={{ fontWeight: 700 }}>Atingido: {num(report.goal_value)}</span> : null}
              </div>
            </div>
          )}

          <div className="bb-avoid-break">
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
              <h2 style={h2}>Redes sociais</h2>
              {editable && <span style={small}>Copie os números do Metricool deste mês.</span>}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
              {SOCIAL.map(([k, t]) => (
                <Stat key={k} title={t} editing={editable}
                  value={social[k] != null && social[k] !== "" ? num(social[k]) : "—"}
                  note={compare(social[k], prevSocial[k])}
                  input={<input type="number" min={0} value={social[k] ?? ""} onChange={(e) => setSocial({ [k]: e.target.value === "" ? "" : Number(e.target.value) })} onBlur={saveSocial} style={{ ...inputStyle, marginTop: 4 }} />} />
              ))}
            </div>
          </div>

          <div className="bb-avoid-break">
            <h2 style={{ ...h2, marginBottom: 8 }}>Negócio</h2>
            {business ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
                <Stat title="Marcações" value={num(business.visits)} note={compare(business.visits, business.visitsPrev)} />
                <Stat title="Contactos novos" value={num(business.leads)} note={compare(business.leads, business.leadsPrev)} />
                <Stat title="Valor das marcações concluídas" value={euro(business.revenue)} note={compare(business.revenue, business.revenuePrev)} />
                <Stat title="Faltas" value={num(business.noShows)} note={compare(business.noShows, business.noShowsPrev, { abs: true })} />
              </div>
            ) : (
              <div style={{ ...card, ...sans, fontSize: 14, color: c.mist }}>{canManage ? (statsQ.isLoading ? "A contar…" : "Os números do Big Boss aparecem depois de correr a migração 124.") : "Sem números deste mês."}</div>
            )}
            {canManage && !sent && business && <div style={{ ...small, marginTop: 6 }}>Ficam fixos no relatório quando o enviar.</div>}
          </div>

          {(editable || posts.length > 0 || social.bestTimes || social.audience) && (
            <div className="bb-avoid-break" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
              <div style={card}>
                <h2 style={{ ...h2, marginBottom: 10 }}>Melhores publicações</h2>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {posts.map((p, i) => (
                    <div key={i} style={{ borderLeft: `3px solid ${c.boss}`, paddingLeft: 10 }}>
                      {editable ? (
                        <div style={{ display: "grid", gridTemplateColumns: "110px 1fr auto", gap: 6 }}>
                          <select value={p.type} onChange={(e) => setSocial({ bestPosts: posts.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)) })} onBlur={saveSocial} style={inputStyle}>{POST_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
                          <input value={p.title} placeholder="Título" onChange={(e) => setSocial({ bestPosts: posts.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} onBlur={saveSocial} style={inputStyle} />
                          <button type="button" title="Tirar" onClick={() => { const next = posts.filter((_, j) => j !== i); setSocial({ bestPosts: next }); save.mutate({ social: { ...social, bestPosts: next } }); }} style={{ background: "none", border: "none", cursor: "pointer" }}><Trash2 size={14} color={c.mist} /></button>
                          <input value={p.stat} placeholder="Ex.: 8 400 visualizações, 52 guardaram" onChange={(e) => setSocial({ bestPosts: posts.map((x, j) => (j === i ? { ...x, stat: e.target.value } : x)) })} onBlur={saveSocial} style={{ ...inputStyle, gridColumn: "1 / -1" }} />
                        </div>
                      ) : (
                        <>
                          <div style={small}>{p.type}</div>
                          <div style={{ ...sans, fontSize: 14.5, fontWeight: 600, color: c.ink }}>{p.title}</div>
                          {p.stat && <div style={small}>{p.stat}</div>}
                        </>
                      )}
                    </div>
                  ))}
                  {!posts.length && <div style={small}>Sem publicações escolhidas.</div>}
                  {editable && posts.length < 3 && <button type="button" onClick={() => setSocial({ bestPosts: [...posts, { type: "Reel", title: "", stat: "" }] })} style={{ ...btnGhost, alignSelf: "flex-start" }}><Plus size={14} /> Juntar publicação</button>}
                </div>
              </div>
              <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12 }}>
                {[["bestTimes", "Melhores horas para publicar", "Ex.: terças e quintas, das 18:00 às 20:00"], ["audience", "Quem vê", "Ex.: 88% mulheres, dos 25 aos 44 anos, de Lisboa"]].map(([k, t, ph]) => (
                  <div key={k}>
                    <h2 style={{ ...h2, fontSize: 16, marginBottom: 4 }}>{t}</h2>
                    {editable
                      ? <textarea value={social[k] || ""} onChange={(e) => setSocial({ [k]: e.target.value })} onBlur={saveSocial} rows={2} placeholder={ph} style={{ ...inputStyle, resize: "vertical" }} />
                      : <div style={{ ...sans, fontSize: 14.5, color: social[k] ? c.ink : c.mist }}>{social[k] || "Sem dados."}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bb-avoid-break" style={card}>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
              <h2 style={h2}>Leitura do mês</h2>
              <span style={small}>Escrita pela equipa</span>
            </div>
            {editable
              ? <textarea value={draft.reading} onChange={(e) => setDraft((d) => ({ ...d, reading: e.target.value }))} onBlur={() => save.mutate({ reading: draft.reading })} rows={5} placeholder="O que correu bem, o que não correu e porquê." style={{ ...inputStyle, resize: "vertical", lineHeight: 1.6 }} />
              : <div style={{ ...sans, fontSize: 15, color: report?.reading ? c.ink : c.mist, whiteSpace: "pre-wrap", lineHeight: 1.65 }}>{report?.reading || "Por escrever."}</div>}
          </div>

          <div className="bb-avoid-break" style={card}>
            <h2 style={{ ...h2, marginBottom: 8 }}>Próximos passos</h2>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {(editable ? draft.next_steps : report?.next_steps || []).map((s, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <button type="button" disabled={!editable} onClick={() => { const next = draft.next_steps.map((x, j) => (j === i ? { ...x, done: !x.done } : x)); setDraft((d) => ({ ...d, next_steps: next })); save.mutate({ next_steps: next }); }}
                    style={{ width: 22, height: 22, borderRadius: 999, border: `1.5px solid ${s.done ? c.sage : c.lineStrong}`, background: s.done ? c.sageSolid : "transparent", display: "flex", alignItems: "center", justifyContent: "center", cursor: editable ? "pointer" : "default", flexShrink: 0, padding: 0 }}>
                    {s.done && <Check size={13} color="#fff" />}
                  </button>
                  <span style={{ ...sans, fontSize: 14.5, color: s.done ? c.mist : c.ink, textDecoration: s.done ? "line-through" : "none", flex: 1 }}>{s.text}</span>
                  {editable && <button type="button" title="Tirar" onClick={() => { const next = draft.next_steps.filter((_, j) => j !== i); setDraft((d) => ({ ...d, next_steps: next })); save.mutate({ next_steps: next }); }} style={{ background: "none", border: "none", cursor: "pointer" }}><Trash2 size={14} color={c.mist} /></button>}
                </div>
              ))}
              {!(editable ? draft.next_steps : report?.next_steps || []).length && <div style={small}>Sem passos.</div>}
              {editable && (
                <form onSubmit={(e) => { e.preventDefault(); if (!newStep.trim()) return; const next = [...draft.next_steps, { text: newStep.trim(), done: false }]; setDraft((d) => ({ ...d, next_steps: next })); save.mutate({ next_steps: next }); setNewStep(""); }} style={{ display: "flex", gap: 8, marginTop: 4 }}>
                  <input value={newStep} onChange={(e) => setNewStep(e.target.value)} placeholder="Novo passo" style={inputStyle} />
                  <button type="submit" style={btnGhost}><Plus size={14} /> Juntar</button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {legacyEl && (oldQ.data || 0) > 0 && (
        <button type="button" onClick={() => setShowOld(true)} style={{ ...btnGhost, marginTop: 18 }}>Ver os relatórios antigos ({oldQ.data})</button>
      )}
    </div>
  );
}

export { monthName };
