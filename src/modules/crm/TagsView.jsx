import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabaseClient.js";
import { c, sans, serif, Modal, inputStyle, btnPrimary, btnGhost } from "../../shared/theme.jsx";
import { Plus, Pencil, Trash2, Search, Check, X } from "lucide-react";

/* ---------------------------------------------------------
   TAGS COM SIGNIFICADO — as tags da marca arrumadas por grupo
   (estado, origem, interesse, postas sozinhas, do sistema), cada uma
   com o que quer dizer, quantas pessoas a têm e onde é usada
   (automações, formulários). As que ninguém usa ficam à parte.
   A pontuação das leads quentes configura-se aqui mas nunca aparece.
--------------------------------------------------------- */

const TAG_COLORS = ["#7C52A8", "#3B82F6", "#14B8A6", "#10B981", "#25D366", "#F59E0B", "#EF4444", "#EC4899", "#8B5CF6", "#6B7280"];
const DEFAULT_COLOR = TAG_COLORS[0];

function friendlyError(err) {
  if (err?.code === "23505") return "Já existe uma tag com esse nome.";
  return err?.message || "Não foi possível guardar.";
}

// Grupos das tags (tags.category, migração 121). Sem grupo escolhido, as
// tags da Hotmart e as regras do Big Boss arrumam-se sozinhas.
const GROUPS = [
  { key: "estado", label: "Estado da cliente", hint: "Em que ponto está a pessoa: lead, cliente, cliente antiga." },
  { key: "origem", label: "Origem", hint: "Por onde chegou." },
  { key: "interesse", label: "Interesse", hint: "O que lhe interessa ou o que pediu." },
  { key: "auto", label: "Postas sozinhas", hint: "Postas pela Hotmart, pelo Agendamento ou pelas leads quentes. Não precisas de mexer." },
  { key: "sistema", label: "Do sistema", hint: "Regras do Big Boss. Não se apagam." },
  { key: "", label: "Sem grupo", hint: "Escolhe um grupo ao editar para ficarem arrumadas." },
];
const GROUP_OPTIONS = GROUPS.filter((g) => g.key && g.key !== "sistema");

function autoGroup(tag) {
  if (tag.category) return tag.category;
  const n = tag.name.toLowerCase();
  if (n === "rgpd:opt-out") return "sistema";
  if (/^(comprou|carrinho|reembolso|evento):/.test(n) || tag.level !== null) return "auto";
  return "";
}

function useManagedTags(brandId) {
  return useQuery({
    queryKey: ["tags_manage", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      // Com a migração 121 lê também grupo e descrição; sem ela, só o resto.
      let tagsRes = await supabase.from("tags").select("id, name, color, category, description, created_at, contact_tags(count)").eq("brand_id", brandId).order("name");
      const hasMeaning = !tagsRes.error;
      if (!hasMeaning) tagsRes = await supabase.from("tags").select("id, name, color, created_at, contact_tags(count)").eq("brand_id", brandId).order("name");
      const [autosRes, stepsRes, rulesRes, levelsRes, formsRes] = await Promise.all([
        supabase.from("automations").select("id, name, trigger_config").eq("brand_id", brandId),
        supabase.from("automation_steps").select("automation_id, config").eq("brand_id", brandId),
        supabase.from("lead_score_rules").select("tag_id, points, reset").eq("brand_id", brandId),
        supabase.from("lead_score_levels").select("tag_id, min_score").eq("brand_id", brandId),
        supabase.from("forms").select("id, name, on_submit_tags").eq("brand_id", brandId),
      ]);
      // Sem a migração 86 estas duas tabelas não existem: as tags funcionam na mesma.
      const rules = new Map((rulesRes.data || []).map((r) => [r.tag_id, r]));
      const levels = new Map((levelsRes.data || []).map((l) => [l.tag_id, l.min_score]));
      if (tagsRes.error) throw tagsRes.error;
      if (autosRes.error) throw autosRes.error;
      if (stepsRes.error) throw stepsRes.error;

      // tag → automações que a usam (gatilho, tag de paragem ou passo)
      const usage = new Map();
      const addUse = (tagId, auto) => {
        if (!tagId) return;
        if (!usage.has(tagId)) usage.set(tagId, new Map());
        usage.get(tagId).set(auto.id, auto.name);
      };
      const autoById = new Map(autosRes.data.map((a) => [a.id, a]));
      for (const a of autosRes.data) {
        addUse(a.trigger_config?.tagId, a);
        for (const stopId of a.trigger_config?.stopTagIds || []) addUse(stopId, a);
      }
      for (const st of stepsRes.data) {
        const auto = autoById.get(st.automation_id);
        if (auto) addUse(st.config?.tagId, auto);
      }
      // tag → formulários que a põem ao responder
      const formUse = new Map();
      for (const f of formsRes.data || []) {
        for (const tagId of f.on_submit_tags || []) {
          if (!formUse.has(tagId)) formUse.set(tagId, []);
          formUse.get(tagId).push(f.name);
        }
      }

      const list = tagsRes.data.map((t) => ({
        id: t.id,
        name: t.name,
        color: t.color || DEFAULT_COLOR,
        category: t.category || "",
        description: t.description || "",
        contactCount: t.contact_tags?.[0]?.count ?? 0,
        automations: [...(usage.get(t.id)?.values() || [])],
        forms: formUse.get(t.id) || [],
        points: rules.get(t.id)?.points ?? 0,
        resetScore: !!rules.get(t.id)?.reset,
        level: levels.get(t.id) ?? null,
      }));
      return { list, hasMeaning };
    },
  });
}

function useTagMutations(brandId) {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["tags_manage", brandId] });
    qc.invalidateQueries({ queryKey: ["crm_tags", brandId] });
    qc.invalidateQueries({ queryKey: ["crm_contacts", brandId] });
  };
  const create = useMutation({
    mutationFn: async ({ name, color, category, description, hasMeaning }) => {
      const row = { brand_id: brandId, name, color };
      if (hasMeaning) Object.assign(row, { category: category || null, description: description || null });
      const { error } = await supabase.from("tags").insert(row);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: async ({ id, name, color, category, description, hasMeaning, points, resetScore }) => {
      const patch = { name, color };
      if (hasMeaning) Object.assign(patch, { category: category || null, description: description || null });
      const { error } = await supabase.from("tags").update(patch).eq("id", id);
      if (error) throw error;
      // Leads quentes: a tag soma (ou tira) pontos a quem a recebe, ou repõe a 0.
      // A pontuação trabalha por trás; nunca aparece nas listas.
      if (points === undefined) return;
      const res = points || resetScore
        ? await supabase.from("lead_score_rules").upsert({ brand_id: brandId, tag_id: id, points: points || 0, reset: !!resetScore }, { onConflict: "tag_id" })
        : await supabase.from("lead_score_rules").delete().eq("tag_id", id);
      if (res.error) throw res.error;
    },
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: async (id) => {
      const { error } = await supabase.from("tags").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
  return { create, update, remove };
}

function ColorPicker({ value, onChange }) {
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {TAG_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          onClick={() => onChange(color)}
          aria-label={`Cor ${color}`}
          style={{
            width: 28, height: 28, borderRadius: 999, background: color, cursor: "pointer", padding: 0,
            border: value === color ? `2px solid ${c.ink}` : "2px solid transparent",
            outline: value === color ? `2px solid ${c.folha}` : "none", outlineOffset: -4,
          }}
        />
      ))}
    </div>
  );
}

function usedWhere(tag) {
  const parts = [];
  if (tag.automations.length) parts.push(`${tag.automations.length === 1 ? "Automação" : "Automações"}: ${tag.automations.slice(0, 3).join(", ")}${tag.automations.length > 3 ? ` e mais ${tag.automations.length - 3}` : ""}`);
  if (tag.forms.length) parts.push(`${tag.forms.length === 1 ? "Formulário" : "Formulários"}: ${tag.forms.slice(0, 2).join(", ")}${tag.forms.length > 2 ? ` e mais ${tag.forms.length - 2}` : ""}`);
  if (tag.level !== null) parts.push("Posta sozinha às leads quentes");
  return parts;
}

function TagRow({ tag, group, hasMeaning, onSave, onDelete, saving }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(tag.name);
  const [color, setColor] = useState(tag.color);
  const [category, setCategory] = useState(tag.category);
  const [description, setDescription] = useState(tag.description);
  const [points, setPoints] = useState(String(tag.points || ""));
  const [resetScore, setResetScore] = useState(tag.resetScore);
  const [error, setError] = useState("");
  const system = group === "sistema";

  const startEdit = () => {
    setName(tag.name); setColor(tag.color); setCategory(tag.category); setDescription(tag.description);
    setPoints(String(tag.points || "")); setResetScore(tag.resetScore); setError(""); setEditing(true);
  };
  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) { setError("O nome é obrigatório."); return; }
    const pts = Number(points) || 0;
    if (pts < -100 || pts > 100) { setError("Os pontos vão de -100 a 100."); return; }
    try {
      const scoreChanged = Math.round(pts) !== (tag.points || 0) || resetScore !== tag.resetScore;
      await onSave({ id: tag.id, name: trimmed, color, category, description: description.trim(), hasMeaning, ...(scoreChanged ? { points: Math.round(pts), resetScore } : {}) });
      setEditing(false);
    } catch (err) {
      setError(friendlyError(err));
    }
  };

  const box = { background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "12px 16px" };
  const lbl = { ...sans, fontSize: 13.5, color: c.mist, display: "flex", flexDirection: "column", gap: 4 };

  if (editing) {
    return (
      <div style={box}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <label style={lbl}>Nome
            <input style={inputStyle} value={name} maxLength={60} disabled={system} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} autoFocus />
          </label>
          {hasMeaning && (
            <>
              <label style={lbl}>O que quer dizer
                <textarea style={{ ...inputStyle, resize: "vertical" }} rows={2} maxLength={240} value={description} onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ex: Fez a primeira marcação mas ainda não voltou." />
              </label>
              {!system && (
                <label style={lbl}>Grupo
                  <select style={{ ...inputStyle, maxWidth: 280 }} value={category} onChange={(e) => setCategory(e.target.value)}>
                    <option value="">Sem grupo</option>
                    {GROUP_OPTIONS.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
                  </select>
                </label>
              )}
            </>
          )}
          <div style={lbl}>Cor<ColorPicker value={color} onChange={setColor} /></div>
          <details>
            <summary style={{ ...sans, fontSize: 14, color: c.mist, cursor: "pointer", minHeight: 32 }}>Conta para as leads quentes</summary>
            <div style={{ ...sans, fontSize: 13.5, color: c.mist, margin: "8px 0", maxWidth: 520 }}>
              Quem recebe esta tag fica mais (ou menos) perto das "Leads quentes" nos Contactos. Os pontos não aparecem em lado nenhum.
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <label style={{ ...sans, fontSize: 13.5, color: c.mist, display: "flex", alignItems: "center", gap: 6 }}>
                Pontos ao receber
                <input style={{ ...inputStyle, width: 80 }} type="number" value={points} disabled={resetScore} onChange={(e) => setPoints(e.target.value)} placeholder="0" />
              </label>
              <label style={{ ...sans, fontSize: 13.5, color: c.mist, display: "flex", alignItems: "center", gap: 6 }}>
                <input type="checkbox" checked={resetScore} onChange={(e) => setResetScore(e.target.checked)} /> Volta ao início (deixa de ser quente)
              </label>
            </div>
          </details>
          {error && <div style={{ ...sans, fontSize: 13.5, color: c.rose }}>{error}</div>}
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={save} disabled={saving} style={btnPrimary}><Check size={13} /> Guardar</button>
            <button onClick={() => setEditing(false)} style={btnGhost}><X size={13} /> Cancelar</button>
          </div>
        </div>
      </div>
    );
  }

  const where = usedWhere(tag);
  return (
    <div style={{ ...box, display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
      <span style={{ width: 12, height: 12, borderRadius: 999, background: tag.color, flexShrink: 0, marginTop: 5 }} />
      <div style={{ flex: "1 1 220px", minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <span style={{ ...serif, fontSize: 15.5, color: c.ink, wordBreak: "break-word" }}>{tag.name}</span>
          <span style={{ ...sans, fontSize: 13, color: c.mist }}>{tag.contactCount} {tag.contactCount === 1 ? "pessoa" : "pessoas"}</span>
        </div>
        {tag.description
          ? <div style={{ ...sans, fontSize: 14, color: c.ink, marginTop: 3 }}>{tag.description}</div>
          : hasMeaning && !system && <div style={{ ...sans, fontSize: 13.5, color: c.mistLight, marginTop: 3 }}>Sem descrição.</div>}
        {where.length > 0 && <div style={{ ...sans, fontSize: 13, color: c.mist, marginTop: 4 }}>{where.join(". ")}</div>}
      </div>
      <div style={{ display: "flex", gap: 2, flexShrink: 0 }}>
        <button onClick={startEdit} aria-label={`Editar ${tag.name}`} style={{ background: "none", border: "none", cursor: "pointer", color: c.mist, padding: 8 }}>
          <Pencil size={15} />
        </button>
        {!system && (
          <button onClick={() => onDelete(tag)} aria-label={`Apagar ${tag.name}`} style={{ background: "none", border: "none", cursor: "pointer", color: c.mist, padding: 8 }}>
            <Trash2 size={15} />
          </button>
        )}
      </div>
    </div>
  );
}

export default function TagsView({ brand }) {
  const tagsQuery = useManagedTags(brand.id);
  const { create, update, remove } = useTagMutations(brand.id);
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(DEFAULT_COLOR);
  const [newCategory, setNewCategory] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [createError, setCreateError] = useState("");
  const [query, setQuery] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const [showUnused, setShowUnused] = useState(false);

  const all = tagsQuery.data?.list || [];
  const hasMeaning = !!tagsQuery.data?.hasMeaning;
  const q = query.trim().toLowerCase();
  const tags = all.filter((t) => t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q));
  const isUnused = (t) => t.contactCount === 0 && !t.automations.length && !t.forms.length && t.level === null && autoGroup(t) !== "sistema";
  const unused = tags.filter(isUnused);
  const used = tags.filter((t) => !isUnused(t));

  const createTag = async () => {
    const name = newName.trim();
    if (!name) { setCreateError("Escreve o nome da tag."); return; }
    try {
      await create.mutateAsync({ name, color: newColor, category: newCategory, hasMeaning });
      setNewName("");
      setCreateError("");
      setShowNew(false);
    } catch (err) {
      setCreateError(friendlyError(err));
    }
  };

  const doDelete = async () => {
    setDeleteError("");
    try {
      await remove.mutateAsync(confirmDelete.id);
      setConfirmDelete(null);
    } catch (err) {
      setDeleteError(friendlyError(err));
    }
  };

  const row = (tag) => (
    <TagRow
      key={tag.id}
      tag={tag}
      group={autoGroup(tag)}
      hasMeaning={hasMeaning}
      saving={update.isPending}
      onSave={(patch) => update.mutateAsync(patch)}
      onDelete={(t) => { setDeleteError(""); setConfirmDelete(t); }}
    />
  );

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
        <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 340 }}>
          <Search size={15} color={c.mist} style={{ position: "absolute", left: 11, top: 12 }} />
          <input style={{ ...inputStyle, paddingLeft: 34, minHeight: 40 }} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Procurar tags" aria-label="Procurar tags" />
        </div>
        {!showNew && (
          <button onClick={() => setShowNew(true)} style={{ ...btnPrimary, marginLeft: "auto" }}>
            <Plus size={14} /> Nova tag
          </button>
        )}
      </div>

      {!hasMeaning && tagsQuery.data && (
        <div style={{ ...sans, fontSize: 14, color: c.amber, background: c.amberSoft, borderRadius: 3, padding: "10px 14px", marginBottom: 14 }}>
          Para dar grupo e descrição às tags, corre a migração 121 no Supabase. Até lá funcionam como antes.
        </div>
      )}

      {showNew && (
        <div style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: 16, marginBottom: 18, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input
              style={{ ...inputStyle, flex: "1 1 200px" }}
              value={newName}
              maxLength={60}
              autoFocus
              onChange={(e) => { setNewName(e.target.value); setCreateError(""); }}
              onKeyDown={(e) => e.key === "Enter" && createTag()}
              placeholder="Nome da tag, ex: Interesse formação"
              aria-label="Nome da tag"
            />
            {hasMeaning && (
              <select style={{ ...inputStyle, width: "auto", minWidth: 180 }} value={newCategory} onChange={(e) => setNewCategory(e.target.value)} aria-label="Grupo">
                <option value="">Sem grupo</option>
                {GROUP_OPTIONS.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
              </select>
            )}
          </div>
          <ColorPicker value={newColor} onChange={setNewColor} />
          {createError && <div style={{ ...sans, fontSize: 13.5, color: c.rose }}>{createError}</div>}
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={createTag} disabled={create.isPending} style={btnPrimary}>
              <Plus size={14} /> {create.isPending ? "A criar…" : "Criar tag"}
            </button>
            <button onClick={() => setShowNew(false)} style={btnGhost}>Cancelar</button>
          </div>
        </div>
      )}

      {tagsQuery.isLoading && <div style={{ ...sans, fontSize: 14.5, color: c.mist }}>A carregar…</div>}
      {tagsQuery.isError && <div style={{ ...sans, fontSize: 14, color: c.rose }}>Não foi possível carregar as tags.</div>}
      {tagsQuery.data && all.length === 0 && (
        <div style={{ ...sans, fontSize: 14.5, color: c.mist }}>Ainda não há tags nesta marca.</div>
      )}
      {all.length > 0 && tags.length === 0 && (
        <div style={{ ...sans, fontSize: 14.5, color: c.mist }}>Nenhuma tag corresponde à pesquisa.</div>
      )}

      {GROUPS.map((g) => {
        const list = used.filter((t) => autoGroup(t) === g.key);
        if (!list.length) return null;
        return (
          <section key={g.key || "none"} style={{ marginBottom: 22 }}>
            <h2 style={{ ...serif, fontWeight: 400, fontSize: 20, color: c.ink, margin: 0 }}>{g.label} <span style={{ ...sans, fontSize: 14, color: c.mist }}>{list.length}</span></h2>
            <div style={{ ...sans, fontSize: 14, color: c.mist, margin: "2px 0 10px" }}>{g.hint}</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{list.map(row)}</div>
          </section>
        );
      })}

      {unused.length > 0 && (
        <section style={{ marginBottom: 22 }}>
          <button type="button" onClick={() => setShowUnused((v) => !v)} aria-expanded={showUnused}
            style={{ ...serif, fontSize: 20, color: c.ink, background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left" }}>
            Sem uso <span style={{ ...sans, fontSize: 14, color: c.mist }}>{unused.length}</span>
          </button>
          <div style={{ ...sans, fontSize: 14, color: c.mist, margin: "2px 0 10px" }}>
            Ninguém tem estas tags e nenhuma automação ou formulário as usa. Podes apagá-las sem medo. {showUnused ? "" : "Toca no título para ver."}
          </div>
          {showUnused && <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{unused.map(row)}</div>}
        </section>
      )}

      {confirmDelete && (
        <Modal title="Apagar tag" onClose={() => setConfirmDelete(null)} width={400}>
          <div style={{ ...sans, fontSize: 14.5, color: c.ink, lineHeight: 1.6, marginBottom: 14 }}>
            Apagar a tag <b>{confirmDelete.name}</b>? Sai de {confirmDelete.contactCount} {confirmDelete.contactCount === 1 ? "contacto" : "contactos"}. Esta ação não pode ser desfeita.
            {(confirmDelete.automations.length > 0 || confirmDelete.forms.length > 0) && (
              <div style={{ marginTop: 10, color: c.rose }}>
                Atenção: é usada em {usedWhere(confirmDelete).join(". ")}. Isso deixa de funcionar como esperado até escolheres outra tag.
              </div>
            )}
          </div>
          {deleteError && <div style={{ ...sans, fontSize: 13.5, color: c.rose, marginBottom: 10 }}>{deleteError}</div>}
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={doDelete} disabled={remove.isPending} style={{ ...btnPrimary, background: c.roseSolid }}>
              {remove.isPending ? "A apagar…" : "Apagar"}
            </button>
            <button onClick={() => setConfirmDelete(null)} style={btnGhost}>Cancelar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
