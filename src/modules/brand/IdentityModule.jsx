import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Pencil, Plus, Trash2, Upload, Check } from "lucide-react";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, serif, display, inputStyle, btnPrimary, btnGhost, CAN_MANAGE_ROLES, PAGE_FONT_OPTIONS, DEFAULT_PAGE_STYLE } from "../../shared/theme.jsx";

/* ---------------------------------------------------------
   IDENTIDADE (antes Brand Book) — a cara da marca num só sítio:
   logótipos, cores com nome e uso, letras, texturas e como a marca fala.
   Guarda em brands.brand_book (o mesmo campo de sempre; o formato antigo
   — cores só em hex, "diretrizes" em texto — continua a ler-se) e em
   brands.logo_url. "Aplicar às páginas da marca" copia cores, letras e
   logótipo para a página de marcação e a app (booking_style) e para os
   formulários da marca, sem mexer no resto das definições de cada um.
--------------------------------------------------------- */

const ROLES = [
  { key: "accent", label: "Botões e destaques" },
  { key: "background", label: "Fundos" },
  { key: "ink", label: "Texto" },
  { key: "detail", label: "Pormenores" },
  { key: "", label: "Outro" },
];
const ROLE_LABEL = Object.fromEntries(ROLES.map((r) => [r.key, r.label]));
const HEX = /^#[0-9a-f]{6}$/i;

// Lê o brand_book em qualquer dos formatos (antigo e novo).
export function readIdentity(row) {
  const bb = row?.brand_book || {};
  const colors = (bb.colors || []).map((x) => (typeof x === "string" ? { hex: x, name: "", role: "" } : { hex: x.hex || "", name: x.name || "", role: x.role || "" })).filter((x) => HEX.test(x.hex));
  return {
    logoUrl: row?.logo_url || "",
    logoDark: bb.logos?.dark || "",
    colors,
    heading: bb.typography?.heading || "",
    body: bb.typography?.body || "",
    textures: bb.textures || [],
    tone: bb.voice?.tone || "",
    wordsUse: bb.voice?.use || "",
    wordsAvoid: bb.voice?.avoid || "",
    guidelines: bb.guidelines || "",
  };
}

function writeIdentity(prev, id) {
  return {
    ...(prev || {}),
    colors: id.colors.map(({ hex, name, role }) => ({ hex, name: name.trim(), role })),
    typography: { heading: id.heading.trim(), body: id.body.trim() },
    textures: id.textures,
    guidelines: id.guidelines,
    logos: { ...(prev?.logos || {}), dark: id.logoDark || "" },
    voice: { tone: id.tone.trim(), use: id.wordsUse.trim(), avoid: id.wordsAvoid.trim() },
  };
}

function useIdentityRow(brandId) {
  return useQuery({
    queryKey: ["brand_identity", brandId],
    queryFn: async () => {
      const { data, error } = await supabase.from("brands").select("id, name, logo_url, brand_book, booking_style").eq("id", brandId).maybeSingle();
      if (error) throw error;
      return data || {};
    },
  });
}

function useFormsCount(brandId, enabled) {
  return useQuery({
    queryKey: ["brand_forms_style", brandId],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from("forms").select("id, style").eq("brand_id", brandId);
      if (error) throw error;
      return data || [];
    },
  });
}

function useApprovedIdentity(brandId) {
  return useQuery({
    queryKey: ["brand_identity_creative", brandId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("creative_options")
        .select("id, title, decided_at, creative_projects!inner(kind, title)")
        .eq("brand_id", brandId)
        .eq("status", "approved")
        .eq("creative_projects.kind", "brand_identity")
        .order("decided_at", { ascending: false })
        .limit(1);
      if (error) return null;
      return data?.[0] || null;
    },
  });
}

async function uploadLogo(brandId, file, prefix) {
  const ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = `${brandId}/${prefix}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from("brand-logos").upload(path, file, { upsert: true });
  if (error) throw error;
  return supabase.storage.from("brand-logos").getPublicUrl(path).data.publicUrl;
}

const card = { background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 20 };
const h2 = { ...serif, fontSize: 18, color: c.ink, margin: "0 0 12px" };
const label = { ...sans, fontSize: 13, fontWeight: 700, color: c.mist, display: "block", marginBottom: 4 };
const fontOf = (name) => (name ? `'${name}', var(--bb-font-corpo)` : undefined);

function LogoTile({ title, url, dark, editing, busy, onPick, onClear }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ height: 110, borderRadius: 3, border: `1px solid ${c.line}`, display: "flex", alignItems: "center", justifyContent: "center", padding: 12, background: dark ? "color-mix(in srgb, black 82%, transparent)" : "white" }}>
        {url ? <img src={url} alt="" style={{ maxHeight: 84, maxWidth: "100%", objectFit: "contain" }} /> : <span style={{ ...sans, fontSize: 13, color: dark ? "white" : c.mist }}>Sem ficheiro</span>}
      </div>
      <div style={{ ...sans, fontSize: 13.5, color: c.mist, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span>{title}</span>
        {editing ? (
          <span style={{ display: "flex", gap: 8 }}>
            <label style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.bossText, cursor: "pointer" }}>
              {busy ? "A carregar…" : url ? "Trocar" : "Carregar"}
              <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" style={{ display: "none" }} disabled={busy} onChange={(e) => e.target.files?.[0] && onPick(e.target.files[0])} />
            </label>
            {url && <button type="button" onClick={onClear} style={{ ...sans, fontSize: 13, color: c.rose, background: "none", border: "none", cursor: "pointer", padding: 0 }}>Tirar</button>}
          </span>
        ) : url ? <a href={url} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: c.bossText }}>Descarregar</a> : null}
      </div>
    </div>
  );
}

function FontSelect({ value, onChange }) {
  const known = PAGE_FONT_OPTIONS.some((f) => f.key === value);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} style={inputStyle}>
      <option value="">Escolher</option>
      {!known && value && <option value={value}>{value} (escrito antes)</option>}
      {PAGE_FONT_OPTIONS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
    </select>
  );
}

export default function IdentityModule({ brand, session, onBack, onOpenSub }) {
  const canManage = CAN_MANAGE_ROLES.includes(session.role);
  const qc = useQueryClient();
  const rowQ = useIdentityRow(brand.id);
  const formsQ = useFormsCount(brand.id, canManage);
  const creativeQ = useApprovedIdentity(brand.id);
  const row = rowQ.data;
  const saved = useMemo(() => readIdentity(row), [row]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(saved);
  const [busyLogo, setBusyLogo] = useState("");
  const [error, setError] = useState("");
  const [applied, setApplied] = useState("");
  const [newColor, setNewColor] = useState("#8F5A66");
  const [newTexture, setNewTexture] = useState("");
  useEffect(() => { if (!editing) setDraft(saved); }, [saved, editing]);
  const id = editing ? draft : saved;
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));

  const save = useMutation({
    mutationFn: async () => {
      const { error: err } = await supabase.from("brands").update({ logo_url: draft.logoUrl || null, brand_book: writeIdentity(row?.brand_book, draft) }).eq("id", brand.id);
      if (err) throw err;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["brand_identity", brand.id] });
      qc.invalidateQueries({ queryKey: ["brands"] });
      setEditing(false);
    },
    onError: (err) => setError(err.message || "Não foi possível guardar."),
  });

  const pickLogo = async (which, file) => {
    setBusyLogo(which); setError("");
    try {
      const url = await uploadLogo(brand.id, file, which === "dark" ? "logo-escuro" : "logo");
      set(which === "dark" ? { logoDark: url } : { logoUrl: url });
    } catch (err) { setError(err.message || "Não foi possível carregar o ficheiro."); }
    setBusyLogo("");
  };

  // O que "Aplicar" vai pôr nas páginas da marca.
  const theme = useMemo(() => {
    const byRole = (r) => saved.colors.find((x) => x.role === r)?.hex || "";
    const t = {};
    if (byRole("accent")) t.accentColor = byRole("accent");
    if (byRole("background")) t.background = byRole("background");
    if (byRole("ink")) t.ink = byRole("ink");
    if (PAGE_FONT_OPTIONS.some((f) => f.key === saved.heading)) t.titleFont = saved.heading;
    if (PAGE_FONT_OPTIONS.some((f) => f.key === saved.body)) t.font = saved.body;
    if (saved.logoUrl) t.logoUrl = saved.logoUrl;
    return t;
  }, [saved]);
  const bookingStyle = { ...DEFAULT_PAGE_STYLE, ...(row?.booking_style || {}) };
  const bookingInSync = Object.keys(theme).length > 0 && Object.entries(theme).every(([k, v]) => bookingStyle[k] === v);
  const forms = formsQ.data || [];
  const formTheme = { ...(theme.accentColor ? { accentColor: theme.accentColor } : {}), ...(theme.font ? { font: theme.font } : {}), ...(theme.logoUrl ? { logoUrl: theme.logoUrl } : {}) };
  const formsOut = forms.filter((f) => Object.entries(formTheme).some(([k, v]) => (f.style || {})[k] !== v)).length;

  const apply = useMutation({
    mutationFn: async () => {
      const { error: e1 } = await supabase.from("brands").update({ booking_style: { ...(row?.booking_style || {}), ...theme } }).eq("id", brand.id);
      if (e1) throw e1;
      if (Object.keys(formTheme).length) {
        for (const f of forms) {
          const { error: e2 } = await supabase.from("forms").update({ style: { ...(f.style || {}), ...formTheme } }).eq("id", f.id);
          if (e2) throw e2;
        }
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["brand_identity", brand.id] });
      qc.invalidateQueries({ queryKey: ["brand_booking_style", brand.id] });
      qc.invalidateQueries({ queryKey: ["brand_forms_style", brand.id] });
      setApplied("Aplicado à página de marcação, à app e aos formulários.");
      setTimeout(() => setApplied(""), 4000);
    },
    onError: (err) => setError(err.message || "Não foi possível aplicar."),
  });

  if (rowQ.isLoading) return <div className="bb-page" style={{ padding: "8px 40px" }}><div style={{ ...sans, color: c.mist }}>A carregar…</div></div>;

  const empty = !id.logoUrl && !id.colors.length && !id.heading && !id.body && !id.tone;

  return (
    <div className="bb-page" style={{ padding: "8px 40px 60px", maxWidth: 1040 }}>
      <button onClick={onBack} style={{ ...sans, display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: c.mist, background: "none", border: "none", cursor: "pointer", marginBottom: 16 }}>
        <ArrowLeft size={14} /> Voltar à marca
      </button>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 6 }}>
        <h1 style={{ ...display, fontSize: 24, color: c.ink, margin: 0 }}>Identidade</h1>
        {canManage && (editing ? (
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={() => { setEditing(false); setError(""); }} style={btnGhost}>Cancelar</button>
            <button type="button" onClick={() => save.mutate()} disabled={save.isPending} style={btnPrimary}>{save.isPending ? "A guardar…" : "Guardar"}</button>
          </div>
        ) : (
          <button type="button" onClick={() => setEditing(true)} style={btnGhost}><Pencil size={14} /> Editar</button>
        ))}
      </div>
      <div style={{ ...sans, fontSize: 14.5, color: c.mist, marginBottom: 16 }}>A cara da marca, num só sítio: logótipo, cores, letras e como fala.</div>
      {error && <div role="alert" style={{ ...sans, fontSize: 14, color: c.rose, marginBottom: 12 }}>{error}</div>}

      {creativeQ.data && (
        <div style={{ ...card, padding: "12px 16px", marginBottom: 14, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div style={{ ...sans, fontSize: 14, color: c.ink }}>
            Veio da identidade visual aprovada nos Criativos{creativeQ.data.decided_at ? ` a ${new Date(creativeQ.data.decided_at).toLocaleDateString("pt-PT", { day: "numeric", month: "short" })}` : ""}.
          </div>
          <button type="button" onClick={() => onOpenSub("criativos")} style={btnGhost}>Ver nos Criativos</button>
        </div>
      )}

      {empty && !editing && (
        <div style={{ ...card, ...sans, fontSize: 14.5, color: c.mist, marginBottom: 14 }}>
          Ainda não há identidade desta marca.{canManage ? " Carregue em «Editar» para pôr o logótipo, as cores e as letras." : ""}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14, marginBottom: 14 }}>
        <div style={card}>
          <h2 style={h2}>Logótipo</h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <LogoTile title="Sobre claro" url={id.logoUrl} editing={editing} busy={busyLogo === "light"} onPick={(f) => pickLogo("light", f)} onClear={() => set({ logoUrl: "" })} />
            <LogoTile title="Sobre escuro" url={id.logoDark} dark editing={editing} busy={busyLogo === "dark"} onPick={(f) => pickLogo("dark", f)} onClear={() => set({ logoDark: "" })} />
          </div>
          {bookingStyle.appIconUrl && <div style={{ ...sans, fontSize: 13, color: c.mist, marginTop: 10, display: "flex", alignItems: "center", gap: 8 }}><img src={bookingStyle.appIconUrl} alt="" style={{ width: 28, height: 28, borderRadius: 6 }} /> Ícone da app (muda-se em Agendamento, App das clientes)</div>}
        </div>

        <div style={card}>
          <h2 style={h2}>Cores</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {id.colors.map((col, i) => (
              <div key={`${col.hex}${i}`} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ width: 40, height: 40, borderRadius: 3, background: col.hex, border: `1px solid ${c.line}`, flexShrink: 0 }} />
                {editing ? (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 6, flex: 1, minWidth: 0 }}>
                    <input value={col.name} onChange={(e) => set({ colors: draft.colors.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} placeholder={`Nome (${col.hex})`} style={inputStyle} />
                    <select value={col.role} onChange={(e) => set({ colors: draft.colors.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)) })} style={inputStyle}>
                      {ROLES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                    </select>
                    <button type="button" title="Tirar" onClick={() => set({ colors: draft.colors.filter((_, j) => j !== i) })} style={{ background: "none", border: "none", cursor: "pointer" }}><Trash2 size={15} color={c.mist} /></button>
                  </div>
                ) : (
                  <div style={{ ...sans, minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 600, color: c.ink }}>{col.name || col.hex}</div>
                    <div style={{ fontSize: 13, color: c.mist }}>{col.hex.toUpperCase()}{col.role ? `, ${ROLE_LABEL[col.role]}` : ""}</div>
                  </div>
                )}
              </div>
            ))}
            {!id.colors.length && <div style={{ ...sans, fontSize: 14, color: c.mist }}>Sem cores.</div>}
            {editing && (
              <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}>
                <input type="color" value={newColor} onChange={(e) => setNewColor(e.target.value)} style={{ width: 40, height: 36, border: `1px solid ${c.lineStrong}`, borderRadius: 3, padding: 2 }} />
                <button type="button" onClick={() => !draft.colors.some((x) => x.hex.toLowerCase() === newColor.toLowerCase()) && set({ colors: [...draft.colors, { hex: newColor, name: "", role: "" }] })} style={btnGhost}><Plus size={14} /> Juntar cor</button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14, marginBottom: 14 }}>
        <div style={card}>
          <h2 style={h2}>Letras</h2>
          {editing ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <label style={label}>Títulos<FontSelect value={draft.heading} onChange={(v) => set({ heading: v })} /></label>
              <label style={label}>Texto<FontSelect value={draft.body} onChange={(v) => set({ body: v })} /></label>
              <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>São as letras que as páginas da marca conseguem mostrar.</div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div>
                <div style={{ ...sans, fontSize: 13, color: c.mist }}>Títulos: {id.heading || "por escolher"}</div>
                <div style={{ fontFamily: fontOf(id.heading), fontSize: 26, color: c.ink, lineHeight: 1.2 }}>{brand.name}</div>
              </div>
              <div>
                <div style={{ ...sans, fontSize: 13, color: c.mist }}>Texto: {id.body || "por escolher"}</div>
                <div style={{ fontFamily: fontOf(id.body), fontSize: 15, color: c.ink, lineHeight: 1.6 }}>Marque o seu momento em menos de um minuto.</div>
              </div>
            </div>
          )}
        </div>

        <div style={card}>
          <h2 style={h2}>Texturas e elementos</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {id.textures.map((t, i) => (
              <div key={`${t}${i}`} style={{ ...sans, fontSize: 14.5, color: c.ink, display: "flex", justifyContent: "space-between", gap: 8, borderBottom: `1px solid ${c.line}`, padding: "6px 0" }}>
                <span>{t}</span>
                {editing && <button type="button" onClick={() => set({ textures: draft.textures.filter((_, j) => j !== i) })} style={{ background: "none", border: "none", cursor: "pointer" }}><Trash2 size={14} color={c.mist} /></button>}
              </div>
            ))}
            {!id.textures.length && <div style={{ ...sans, fontSize: 14, color: c.mist }}>Sem texturas.</div>}
            {editing && (
              <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                <input value={newTexture} onChange={(e) => setNewTexture(e.target.value)} placeholder="Ex.: papel de algodão, linhas finas douradas" style={inputStyle} />
                <button type="button" onClick={() => { if (newTexture.trim()) { set({ textures: [...draft.textures, newTexture.trim()] }); setNewTexture(""); } }} style={btnGhost}>Juntar</button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div style={{ ...card, marginBottom: 14 }}>
        <h2 style={h2}>Como falamos</h2>
        {editing ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 }}>
            <label style={label}>Tom de voz<textarea value={draft.tone} onChange={(e) => set({ tone: e.target.value })} rows={3} placeholder="Ex.: próxima e calma; trata por tu nas redes" style={{ ...inputStyle, resize: "vertical" }} /></label>
            <label style={label}>Palavras a usar<textarea value={draft.wordsUse} onChange={(e) => set({ wordsUse: e.target.value })} rows={3} placeholder="Ex.: momento, cuidar, tempo" style={{ ...inputStyle, resize: "vertical" }} /></label>
            <label style={label}>Palavras a evitar<textarea value={draft.wordsAvoid} onChange={(e) => set({ wordsAvoid: e.target.value })} rows={3} placeholder="Ex.: barato, promoção relâmpago" style={{ ...inputStyle, resize: "vertical" }} /></label>
            <label style={{ ...label, gridColumn: "1 / -1" }}>Outras diretrizes<textarea value={draft.guidelines} onChange={(e) => set({ guidelines: e.target.value })} rows={3} style={{ ...inputStyle, resize: "vertical" }} /></label>
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
            {[["Tom de voz", id.tone], ["Palavras a usar", id.wordsUse], ["Palavras a evitar", id.wordsAvoid]].map(([t, v]) => (
              <div key={t}>
                <div style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.mist, marginBottom: 4 }}>{t}</div>
                <div style={{ ...sans, fontSize: 14.5, color: v ? c.ink : c.mist, whiteSpace: "pre-wrap" }}>{v || "Por escrever."}</div>
              </div>
            ))}
            {id.guidelines && (
              <div style={{ gridColumn: "1 / -1" }}>
                <div style={{ ...sans, fontSize: 13, fontWeight: 700, color: c.mist, marginBottom: 4 }}>Outras diretrizes</div>
                <div style={{ ...sans, fontSize: 14.5, color: c.ink, whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{id.guidelines}</div>
              </div>
            )}
          </div>
        )}
      </div>

      {canManage && !editing && (
        <div style={card}>
          <h2 style={h2}>Onde se usa</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 0, marginBottom: 12 }}>
            {[
              ["Página de marcação e app das clientes", bookingInSync ? "Igual à identidade" : "Diferente da identidade", bookingInSync],
              ["Formulários", forms.length ? (formsOut ? `${formsOut} de ${forms.length} diferentes da identidade` : "Iguais à identidade") : "Ainda não há formulários", !formsOut],
              ["Link na bio e propostas", "Escolhe-se no próprio link ou proposta", null],
            ].map(([t, s, ok]) => (
              <div key={t} style={{ ...sans, fontSize: 14.5, display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", borderBottom: `1px solid ${c.line}`, padding: "8px 0" }}>
                <span style={{ color: c.ink }}>{t}</span>
                <span style={{ color: ok === null ? c.mist : ok ? c.sage : c.amber, fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>{ok && <Check size={14} />}{s}</span>
              </div>
            ))}
          </div>
          {Object.keys(theme).length ? (
            <>
              <div style={{ ...sans, fontSize: 13.5, color: c.mist, marginBottom: 10 }}>
                Aplicar copia {[theme.accentColor && "a cor dos botões", theme.background && "o fundo", theme.ink && "a cor do texto", (theme.titleFont || theme.font) && "as letras", theme.logoUrl && "o logótipo"].filter(Boolean).join(", ")}. O resto das definições de cada página fica como está.
              </div>
              <button type="button" disabled={apply.isPending || (bookingInSync && !formsOut)} onClick={() => apply.mutate()} style={btnPrimary}>
                {apply.isPending ? "A aplicar…" : bookingInSync && !formsOut ? "Tudo igual à identidade" : "Aplicar às páginas da marca"}
              </button>
            </>
          ) : (
            <div style={{ ...sans, fontSize: 13.5, color: c.mist }}>Para aplicar, dê a cada cor o seu uso (botões, fundos, texto) e escolha as letras.</div>
          )}
          {applied && <div role="status" style={{ ...sans, fontSize: 14, color: c.sage, marginTop: 10 }}>{applied}</div>}
        </div>
      )}
      {editing && <div style={{ ...sans, fontSize: 13, color: c.mist, display: "flex", alignItems: "center", gap: 6 }}><Upload size={13} /> Logótipos em PNG ou SVG com fundo transparente ficam melhor.</div>}
    </div>
  );
}
