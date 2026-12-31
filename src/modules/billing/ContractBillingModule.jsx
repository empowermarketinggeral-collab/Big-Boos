import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, serif, display, inputStyle, btnPrimary, btnGhost, CAN_MANAGE_ROLES } from "../../shared/theme.jsx";
import { useUrlState } from "../../shared/urlState.js";
import BrandContractsModule from "../contracts/BrandContractsModule.jsx";
import { SubscriptionCard, InvoicesPanel } from "./BillingModule.jsx";
import InvoiceLinksPanel from "./InvoiceLinksPanel.jsx";
import MessagingCostsPanel from "./MessagingCostsPanel.jsx";
import { MessagingCreditPanel } from "../../shared/MessagingCredit.jsx";

/* ---------------------------------------------------------
   CONTRATO E FATURAÇÃO — a parte administrativa da marca, num só sítio.
   Separadores: O que foi acordado (brand_agreements, migração 124; o texto
   antigo de brands.contract_scope aparece enquanto não houver acordo),
   Contratos (o módulo de sempre), Faturas (subscrição, links de faturas e
   faturas de serviços) e Mensagens (saldo e gastos). A cliente vê tudo e
   só lê. ?m=billing abre direto em Faturas.
--------------------------------------------------------- */

const TABS = [["acordo", "O que foi acordado"], ["contratos", "Contratos"], ["faturas", "Faturas"], ["mensagens", "Mensagens"]];
const PERIODS = { mes: "por mês", ano: "por ano", unico: "pagamento único" };

const euro = (cents) => new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", minimumFractionDigits: cents % 100 ? 2 : 0 }).format((cents || 0) / 100);
const longDate = (iso) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString("pt-PT", { day: "numeric", month: "long", year: "numeric" }) : "");

function useAgreement(brandId) {
  return useQuery({
    queryKey: ["brand_agreement", brandId],
    queryFn: async () => {
      const [{ data, error }, brandRes] = await Promise.all([
        supabase.from("brand_agreements").select("*").eq("brand_id", brandId).maybeSingle(),
        supabase.from("brands").select("contract_scope").eq("id", brandId).maybeSingle(),
      ]);
      const missing = !!error && /brand_agreements/.test(error.message || "");
      if (error && !missing) throw error;
      return { agreement: data || null, legacy: brandRes.data?.contract_scope || "", missing };
    },
  });
}

const card = { background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 20 };
const label = { ...sans, fontSize: 13, fontWeight: 700, color: c.mist, display: "block", marginBottom: 4 };

function AgreementTab({ brand, session, canManage }) {
  const qc = useQueryClient();
  const q = useAgreement(brand.id);
  const a = q.data?.agreement;
  const legacy = q.data?.legacy || "";
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState(null);
  const [newItem, setNewItem] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (editing) return;
    setF({
      service: a?.service || "",
      includes: a?.includes || [],
      excludes: a?.excludes || "",
      price: a?.price_cents != null ? String(a.price_cents / 100).replace(".", ",") : "",
      period: a?.period || "mes",
      start_date: a?.start_date || "",
      renew_date: a?.renew_date || "",
      notes: a?.notes ?? (!a && legacy ? legacy : ""),
    });
  }, [a, legacy, editing]);

  const save = useMutation({
    mutationFn: async () => {
      const price = f.price.trim() ? Math.round(Number(f.price.replace(/\s/g, "").replace(",", ".")) * 100) : null;
      if (f.price.trim() && !Number.isFinite(price)) throw new Error("O valor tem de ser um número, por exemplo 450 ou 450,50.");
      const row = {
        brand_id: brand.id, service: f.service.trim() || null, includes: f.includes, excludes: f.excludes.trim() || null,
        price_cents: price, period: f.period, start_date: f.start_date || null, renew_date: f.renew_date || null,
        notes: f.notes.trim() || null, updated_by: session.id, updated_at: new Date().toISOString(),
      };
      const { error: err } = await supabase.from("brand_agreements").upsert(row, { onConflict: "brand_id" });
      if (err) throw err;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["brand_agreement", brand.id] }); setEditing(false); setError(""); },
    onError: (err) => setError(/brand_agreements/.test(err.message || "") ? "Falta correr a migração 124 no Supabase." : err.message),
  });

  if (q.isLoading || !f) return <div style={{ ...sans, color: c.mist }}>A carregar…</div>;
  if (q.data?.missing && canManage) {
    return <div style={{ ...sans, fontSize: 14, color: c.amber }}>Falta correr a migração 124 no Supabase para guardar o que foi acordado.{legacy ? ` O que estava escrito antes: ${legacy}` : ""}</div>;
  }

  if (editing) {
    const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
    return (
      <div style={{ ...card, display: "flex", flexDirection: "column", gap: 12 }}>
        <label style={label}>Serviço<input value={f.service} onChange={set("service")} placeholder="Ex.: Gestão de redes e Agendamento" style={inputStyle} /></label>
        <div>
          <span style={label}>Inclui</span>
          {f.includes.map((it, i) => (
            <div key={i} style={{ display: "flex", gap: 8, marginBottom: 6 }}>
              <input value={it} onChange={(e) => setF((x) => ({ ...x, includes: x.includes.map((y, j) => (j === i ? e.target.value : y)) }))} style={inputStyle} />
              <button type="button" title="Tirar" onClick={() => setF((x) => ({ ...x, includes: x.includes.filter((_, j) => j !== i) }))} style={{ background: "none", border: "none", cursor: "pointer" }}><Trash2 size={15} color={c.mist} /></button>
            </div>
          ))}
          <form onSubmit={(e) => { e.preventDefault(); if (newItem.trim()) { setF((x) => ({ ...x, includes: [...x.includes, newItem.trim()] })); setNewItem(""); } }} style={{ display: "flex", gap: 8 }}>
            <input value={newItem} onChange={(e) => setNewItem(e.target.value)} placeholder="Ex.: 12 publicações por mês" style={inputStyle} />
            <button type="submit" style={btnGhost}><Plus size={14} /> Juntar</button>
          </form>
        </div>
        <label style={label}>Não inclui<textarea value={f.excludes} onChange={set("excludes")} rows={2} placeholder="Ex.: anúncios pagos (orçamento à parte), sessões fotográficas" style={{ ...inputStyle, resize: "vertical" }} /></label>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
          <label style={label}>Valor (€)<input value={f.price} onChange={set("price")} inputMode="decimal" placeholder="450" style={inputStyle} /></label>
          <label style={label}>Pagamento<select value={f.period} onChange={set("period")} style={inputStyle}>{Object.entries(PERIODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label style={label}>Desde<input type="date" value={f.start_date} onChange={set("start_date")} style={inputStyle} /></label>
          <label style={label}>Renova a<input type="date" value={f.renew_date} onChange={set("renew_date")} style={inputStyle} /></label>
        </div>
        <label style={label}>Notas<textarea value={f.notes} onChange={set("notes")} rows={3} style={{ ...inputStyle, resize: "vertical" }} /></label>
        {error && <div role="alert" style={{ ...sans, fontSize: 14, color: c.rose }}>{error}</div>}
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" onClick={() => setEditing(false)} style={btnGhost}>Cancelar</button>
          <button type="button" onClick={() => save.mutate()} disabled={save.isPending} style={btnPrimary}>{save.isPending ? "A guardar…" : "Guardar"}</button>
        </div>
      </div>
    );
  }

  if (!a) {
    return (
      <div style={{ ...card, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ ...sans, fontSize: 14.5, color: c.mist }}>Ainda não está escrito o que foi acordado com esta marca.</div>
        {legacy && (
          <div>
            <div style={label}>O que estava escrito antes</div>
            <div style={{ ...sans, fontSize: 14.5, color: c.ink, whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{legacy}</div>
          </div>
        )}
        {canManage && <div><button type="button" onClick={() => setEditing(true)} style={btnPrimary}><Pencil size={14} /> Escrever o acordo</button></div>}
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "var(--bb-split, 2fr 1fr)", gap: 14, alignItems: "start" }}>
      <div style={{ ...card, display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
          <div>
            <div style={label}>Serviço</div>
            <div style={{ ...serif, fontSize: 20, color: c.ink }}>{a.service || "Por escrever"}</div>
          </div>
          {canManage && <button type="button" onClick={() => setEditing(true)} style={btnGhost}><Pencil size={14} /> Editar</button>}
        </div>
        {a.includes?.length > 0 && (
          <div>
            <div style={label}>Inclui</div>
            <ul style={{ ...sans, fontSize: 14.5, color: c.ink, margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>{a.includes.map((it, i) => <li key={i}>{it}</li>)}</ul>
          </div>
        )}
        {a.excludes && <div><div style={label}>Não inclui</div><div style={{ ...sans, fontSize: 14.5, color: c.ink, whiteSpace: "pre-wrap" }}>{a.excludes}</div></div>}
        {a.notes && <div><div style={label}>Notas</div><div style={{ ...sans, fontSize: 14.5, color: c.ink, whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{a.notes}</div></div>}
      </div>
      <div style={{ ...card, display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={label}>Valor</div>
        <div style={{ ...display, fontSize: 28, color: c.ink }}>{a.price_cents != null ? euro(a.price_cents) : "Por definir"}</div>
        {a.price_cents != null && <div style={{ ...sans, fontSize: 14, color: c.mist }}>{PERIODS[a.period] || ""}</div>}
        {(a.start_date || a.renew_date) && (
          <div style={{ ...sans, fontSize: 14, color: c.ink, marginTop: 6 }}>
            {a.start_date && <>Desde {longDate(a.start_date)}.</>} {a.renew_date && <>Renova a {longDate(a.renew_date)}.</>}
          </div>
        )}
      </div>
    </div>
  );
}

export default function ContractBillingModule({ brand, session, onBack, defaultTab = "acordo" }) {
  const canManage = CAN_MANAGE_ROLES.includes(session.role);
  const isClient = !canManage;
  const [rawTab, setTab] = useUrlState("aba", defaultTab);
  const tab = TABS.some(([k]) => k === rawTab) ? rawTab : defaultTab;

  return (
    <div className="bb-page" style={{ padding: "8px 40px 60px", maxWidth: 1080 }}>
      <button onClick={onBack} style={{ ...sans, display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: c.mist, background: "none", border: "none", cursor: "pointer", marginBottom: 16 }}>
        <ArrowLeft size={14} /> Voltar à marca
      </button>
      <h1 style={{ ...display, fontSize: 24, color: c.ink, margin: "0 0 6px" }}>Contrato e faturação</h1>
      <div style={{ ...sans, fontSize: 14.5, color: c.mist, marginBottom: 14 }}>{canManage ? "A parte administrativa da marca. A cliente vê tudo, mas só lê." : "O que foi acordado, os contratos, as faturas e o saldo de mensagens."}</div>

      <div role="tablist" style={{ display: "flex", gap: 6, overflowX: "auto", marginBottom: 18, paddingBottom: 2 }}>
        {TABS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            style={{ ...sans, fontSize: 14, fontWeight: 700, borderRadius: 999, padding: "8px 16px", cursor: "pointer", border: "none", background: tab === k ? c.boss : c.folha, color: tab === k ? c.onBoss : c.ink, whiteSpace: "nowrap" }}>
            {l}
          </button>
        ))}
      </div>

      {tab === "acordo" && <AgreementTab brand={brand} session={session} canManage={canManage} />}
      {tab === "contratos" && <BrandContractsModule brand={brand} session={session} onBack={onBack} embedded />}
      {tab === "faturas" && (
        <>
          <SubscriptionCard brandId={brand.id} isClient={isClient} />
          <InvoiceLinksPanel brandId={brand.id} isClient={isClient} userId={session?.id} />
          <InvoicesPanel brandId={brand.id} isClient={isClient} />
        </>
      )}
      {tab === "mensagens" && (
        <>
          <MessagingCreditPanel brandId={brand.id} />
          <MessagingCostsPanel brandIds={[brand.id]} isClient={isClient} />
        </>
      )}
    </div>
  );
}
