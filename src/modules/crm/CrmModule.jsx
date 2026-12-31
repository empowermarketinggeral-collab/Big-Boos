import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase, fetchAll } from "../../lib/supabaseClient.js";
import { c, sans, serif, Eyebrow, Modal, inputStyle, btnPrimary, btnGhost, display } from "../../shared/theme.jsx";
import {
  ArrowLeft, Plus, X, Trash2, Pencil, Phone, Mail, Search, GripVertical, Download, Upload, Link2, ShoppingBag, Flame,
  MessageCircle, Smartphone, MoreHorizontal,
} from "lucide-react";
import ContactCard, { sourceLabel } from "./ContactCard.jsx";
import LeadIntakeModal from "./LeadIntakeModal.jsx";
import HotmartModal from "./HotmartModal.jsx";
import { parseCsv, findColumn, normalizePhone } from "../../shared/csv.js";
import TagsView from "./TagsView.jsx";
import { useUrlState, setParams } from "../../shared/urlState.js";

/* ---------------------------------------------------------
   CRM — Contactos + Pipeline (Kanban) + Negócios
   Módulo do EMPOWER OS. Ver docs/EMPOWER_OS_ARCHITECTURE_STRATEGY.md.
   Ao contrário dos módulos operacionais da Big Boss, aqui o cliente
   (aprovador_marca/agencia_aprovador) tem acesso total — é a
   ferramenta de trabalho dele, não algo que só aprova. Por isso
   nenhuma ação aqui é gated por CAN_MANAGE_ROLES: quem chega a este
   módulo (via RLS + is_brand_member) pode geri-lo por completo.
--------------------------------------------------------- */

const money = (v) =>
  v == null ? "—" : new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v);

const initials = (name) =>
  (name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

/* ---------------------------------------------------------
   DATA — contactos e tags
--------------------------------------------------------- */
function mapContactRow(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email || "",
    phone: row.phone || "",
    source: row.source || "",
    optedInWhatsapp: !!row.opted_in_whatsapp,
    optedInEmail: !!row.opted_in_email,
    optedInSms: !!row.opted_in_sms,
    customFields: row.custom_fields || {},
    birthDate: row.birth_date || "",
    referredBy: row.referred_by || "",
    leadScore: row.lead_score || 0,
    lifecycle: row.custom_fields?.ciclo_vida || "",
    tags: (row.contact_tags || []).map((ct) => ct.tags).filter(Boolean),
    createdAt: row.created_at,
  };
}

function useContacts(brandId) {
  return useQuery({
    queryKey: ["crm_contacts", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      const data = await fetchAll(() => supabase
        .from("contacts")
        .select("*, contact_tags(tag_id, tags(id,name,color))")
        .eq("brand_id", brandId)
        .order("created_at", { ascending: false })
        .order("id"));
      return data.map(mapContactRow);
    },
  });
}

// Email ou telefone já usados noutro contacto da marca: diz qual, em português.
function friendlyContactError(error) {
  const msg = String(error?.message || "");
  if (msg.includes("idx_contacts_brand_email")) return new Error("Já existe outro contacto com este email. Procure-o na lista ou use outro email.");
  if (msg.includes("idx_contacts_brand_phone")) return new Error("Já existe outro contacto com este telemóvel. Procure-o na lista ou use outro número.");
  return error;
}

function useSaveContact(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, name, email: rawEmail, phone: rawPhone, source, optedInEmail, optedInWhatsapp, birthDate, referredBy, createdBy }) => {
      const extra = { birth_date: birthDate || null, referred_by: referredBy || null };
      // Vazio fica null: o email e o telefone são únicos por marca, e dois
      // contactos com "" contavam como repetidos (e a ficha não gravava).
      const email = String(rawEmail || "").trim() || null;
      const phone = String(rawPhone || "").trim() || null;
      if (id) {
        const { error } = await supabase
          .from("contacts")
          .update({ name, email, phone, source, opted_in_email: optedInEmail, opted_in_whatsapp: optedInWhatsapp, ...extra })
          .eq("id", id);
        if (error) throw friendlyContactError(error);
        return id;
      }
      const { data, error } = await supabase
        .from("contacts")
        .insert({ brand_id: brandId, name, email, phone, source, opted_in_email: optedInEmail, opted_in_whatsapp: optedInWhatsapp, ...extra, created_by: createdBy })
        .select()
        .single();
      if (error) throw friendlyContactError(error);
      return data.id;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_contacts", brandId] }),
  });
}

function useDeleteContact(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id) => {
      const { error } = await supabase.from("contacts").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_contacts", brandId] }),
  });
}

// Um a um, não em lote — assim um duplicado (telefone/email já existem,
// ver 21_crm_core.sql) só salta essa linha em vez de rejeitar o ficheiro inteiro.
function useImportContacts(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (rows) => {
      let created = 0, skipped = 0, failed = 0;
      // Tags da coluna "Tags" do ficheiro: reaproveita as que já existem (pelo nome) e cria as que faltam.
      const { data: existingTags } = await supabase.from("tags").select("id, name").eq("brand_id", brandId);
      const tagIds = new Map((existingTags || []).map((t) => [t.name.toLowerCase(), t.id]));
      const tagIdFor = async (name) => {
        const key = name.toLowerCase();
        if (tagIds.has(key)) return tagIds.get(key);
        const { data } = await supabase.from("tags").insert({ brand_id: brandId, name }).select("id").single();
        if (data) tagIds.set(key, data.id);
        return data?.id || null;
      };
      for (const row of rows) {
        if (!row.name) { skipped++; continue; }
        const { data: contact, error } = await supabase.from("contacts").insert({
          brand_id: brandId,
          name: row.name,
          email: row.email || null,
          phone: row.phone || null,
          ...(row.birthDate ? { birth_date: row.birthDate } : {}),
          source: "importacao",
        }).select("id").single();
        if (error) {
          if (error.code === "23505") skipped++;
          else failed++;
          continue;
        }
        created++;
        for (const tagName of row.tags || []) {
          const tagId = await tagIdFor(tagName);
          if (tagId) await supabase.from("contact_tags").insert({ brand_id: brandId, contact_id: contact.id, tag_id: tagId });
        }
      }
      return { created, skipped, failed };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_contacts", brandId] }),
  });
}

// Aceita os nomes de coluna mais comuns (Excel, Google Contacts, programas
// de marcações). Telefones ficam em +351…, como no resto da plataforma, para
// a mesma cliente ser reconhecida quando marca pelo link ou pela app.
function toIsoDate(raw) {
  const s = String(raw || "").trim();
  let m = s.match(/^(d{4})-(d{2})-(d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(d{1,2})[/.-](d{1,2})[/.-](d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

function csvToContactRows(text) {
  const rows = parseCsv(text);
  if (rows.length === 0) return [];
  const header = rows[0];
  const idx = {
    name: findColumn(header, ["nome", "name", "nome completo", "cliente", "full name"]),
    first: findColumn(header, ["primeiro nome", "first name", "given name"]),
    last: findColumn(header, ["apelido", "ultimo nome", "last name", "family name", "sobrenome"]),
    email: findColumn(header, ["email", "e-mail", "correio eletronico", "e-mail 1 - value"]),
    phone: findColumn(header, ["telefone", "telemovel", "phone", "telemóvel", "mobile", "contacto", "whatsapp", "phone 1 - value"]),
    birth: findColumn(header, ["data de nascimento", "nascimento", "aniversario", "birthday", "birth date", "birth_date"]),
    tags: findColumn(header, ["tags", "tag", "etiquetas", "etiqueta"]),
  };
  const cell = (r, i) => (i >= 0 ? String(r[i] || "").trim() : "");
  return rows
    .slice(1)
    .filter((r) => r.length > 1 || r[0])
    .map((r) => {
      const rawPhone = cell(r, idx.phone);
      return {
        name: cell(r, idx.name) || [cell(r, idx.first), cell(r, idx.last)].filter(Boolean).join(" "),
        email: cell(r, idx.email).toLowerCase(),
        phone: normalizePhone(rawPhone) || rawPhone,
        birthDate: toIsoDate(cell(r, idx.birth)),
        tags: cell(r, idx.tags).split(/[,;]/).map((t) => t.trim()).filter(Boolean),
      };
    });
}

function contactsToCsv(contacts) {
  const escape = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [["Nome", "Email", "Telefone", "Origem", "Tags"].join(",")];
  for (const ct of contacts) {
    lines.push([ct.name, ct.email, ct.phone, ct.source, ct.tags.map((t) => t.name).join(";")].map(escape).join(","));
  }
  return lines.join("\n");
}

function downloadCsv(filename, csvText) {
  const blob = new Blob(["﻿" + csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function useTags(brandId) {
  return useQuery({
    queryKey: ["crm_tags", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      const { data, error } = await supabase.from("tags").select("*").eq("brand_id", brandId).order("name");
      if (error) throw error;
      return data;
    },
  });
}

function useCreateTag(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (name) => {
      const { data, error } = await supabase.from("tags").insert({ brand_id: brandId, name }).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_tags", brandId] }),
  });
}

function useToggleContactTag(brandId, contactId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ tagId, active }) => {
      if (active) {
        const { error } = await supabase.from("contact_tags").upsert(
          { brand_id: brandId, contact_id: contactId, tag_id: tagId },
          { onConflict: "contact_id,tag_id", ignoreDuplicates: true }
        );
        if (error) throw error;
      } else {
        const { error } = await supabase.from("contact_tags").delete().eq("contact_id", contactId).eq("tag_id", tagId);
        if (error) throw error;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_contacts", brandId] }),
  });
}

// Pôr ou tirar uma tag a vários contactos de uma vez. Pôr ignora quem já a
// tem (não duplica e não volta a disparar automações de "tag adicionada").
function useBulkTag(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ contactIds, tagId, add }) => {
      for (let i = 0; i < contactIds.length; i += 200) {
        const chunk = contactIds.slice(i, i + 200);
        const { error } = add
          ? await supabase.from("contact_tags").upsert(
              chunk.map((contact_id) => ({ brand_id: brandId, contact_id, tag_id: tagId })),
              { onConflict: "contact_id,tag_id", ignoreDuplicates: true }
            )
          : await supabase.from("contact_tags").delete().eq("tag_id", tagId).in("contact_id", chunk);
        if (error) throw error;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_contacts", brandId] }),
  });
}

function BulkTagBar({ brandId, selectedIds, onClear }) {
  const tagsQuery = useTags(brandId);
  const createTag = useCreateTag(brandId);
  const bulkTag = useBulkTag(brandId);
  const [tagId, setTagId] = useState("");
  const [newName, setNewName] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const tags = tagsQuery.data || [];

  const run = async (add) => {
    setError(""); setMessage("");
    try {
      let id = tagId;
      if (id === "__new__") {
        if (!newName.trim()) { setError("Escreve o nome da tag nova."); return; }
        const created = await createTag.mutateAsync(newName.trim());
        id = created.id;
        setTagId(id); setNewName("");
      }
      if (!id) { setError("Escolhe uma tag."); return; }
      await bulkTag.mutateAsync({ contactIds: selectedIds, tagId: id, add });
      const name = tags.find((t) => t.id === id)?.name || newName.trim();
      setMessage(add ? `Tag "${name}" posta em ${selectedIds.length} contactos.` : `Tag "${name}" tirada de ${selectedIds.length} contactos.`);
    } catch (err) {
      setError(err.message || "Não foi possível guardar.");
    }
  };
  const busy = bulkTag.isPending || createTag.isPending;

  return (
    <div style={{ position: "sticky", top: 8, zIndex: 5, background: c.folha, border: `1px solid ${c.lineStrong}`, borderRadius: 3, padding: "10px 14px", marginBottom: 12, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ ...sans, fontSize: 14, fontWeight: 700, color: c.ink }}>{selectedIds.length} selecionados</span>
        <select value={tagId} onChange={(e) => setTagId(e.target.value)} style={{ ...inputStyle, width: "auto", minWidth: 160, padding: "6px 9px" }}>
          <option value="">Escolher tag…</option>
          {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          <option value="__new__">+ Tag nova</option>
        </select>
        {tagId === "__new__" && (
          <input style={{ ...inputStyle, width: 160, padding: "6px 9px" }} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nome da tag" />
        )}
        <button onClick={() => run(true)} disabled={busy} style={{ ...btnPrimary, padding: "7px 12px" }}><Plus size={13} /> Pôr tag</button>
        <button onClick={() => run(false)} disabled={busy || tagId === "__new__"} style={{ ...btnGhost, padding: "7px 12px" }}>Tirar tag</button>
        <button onClick={onClear} style={{ ...sans, fontSize: 13, color: c.mist, background: "none", border: "none", cursor: "pointer", textDecoration: "underline" }}>Limpar seleção</button>
      </div>
      {message && <div style={{ ...sans, fontSize: 13, color: c.sage }}>{message}</div>}
      {error && <div style={{ ...sans, fontSize: 13, color: c.rose }}>{error}</div>}
      <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>Pôr uma tag pode arrancar automações ligadas a essa tag para estes contactos.</div>
    </div>
  );
}

/* ---------------------------------------------------------
   DATA — pipeline, fases, negócios
--------------------------------------------------------- */
const DEFAULT_STAGES = [
  { name: "Novo Lead", position: 0 },
  { name: "Contactado", position: 1 },
  { name: "Qualificado", position: 2 },
  { name: "Proposta", position: 3 },
  { name: "Ganho", position: 4, is_won: true },
  { name: "Perdido", position: 5, is_lost: true },
];

function usePipelines(brandId) {
  return useQuery({
    queryKey: ["crm_pipelines", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      const { data, error } = await supabase.from("pipelines").select("*").eq("brand_id", brandId).order("created_at");
      if (error) throw error;
      return data;
    },
  });
}

function useCreateDefaultPipeline(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data: pipeline, error } = await supabase
        .from("pipelines")
        .insert({ brand_id: brandId, name: "Pipeline", is_default: true })
        .select()
        .single();
      if (error) throw error;
      const { error: stagesError } = await supabase
        .from("pipeline_stages")
        .insert(DEFAULT_STAGES.map((s) => ({ ...s, brand_id: brandId, pipeline_id: pipeline.id })));
      if (stagesError) throw stagesError;
      return pipeline;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_pipelines", brandId] }),
  });
}

function usePipelineStages(pipelineId) {
  return useQuery({
    queryKey: ["crm_pipeline_stages", pipelineId],
    enabled: !!pipelineId,
    queryFn: async () => {
      const { data, error } = await supabase.from("pipeline_stages").select("*").eq("pipeline_id", pipelineId).order("position");
      if (error) throw error;
      return data;
    },
  });
}

function useCreatePipeline(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (name) => {
      const { data: pipeline, error } = await supabase
        .from("pipelines")
        .insert({ brand_id: brandId, name, is_default: false })
        .select()
        .single();
      if (error) throw error;
      const { error: stagesError } = await supabase
        .from("pipeline_stages")
        .insert(DEFAULT_STAGES.map((s) => ({ ...s, brand_id: brandId, pipeline_id: pipeline.id })));
      if (stagesError) throw stagesError;
      return pipeline;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_pipelines", brandId] }),
  });
}

function useUpdatePipeline(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, name }) => {
      const { error } = await supabase.from("pipelines").update({ name }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_pipelines", brandId] }),
  });
}

function useDeletePipeline(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id) => {
      const { error } = await supabase.from("pipelines").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_pipelines", brandId] }),
  });
}

function useCreateStage(brandId, pipelineId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, position }) => {
      const { error } = await supabase.from("pipeline_stages").insert({ brand_id: brandId, pipeline_id: pipelineId, name, position });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_pipeline_stages", pipelineId] }),
  });
}

function useUpdateStage(pipelineId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, name }) => {
      const { error } = await supabase.from("pipeline_stages").update({ name }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_pipeline_stages", pipelineId] }),
  });
}

function useDeleteStage(pipelineId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id) => {
      const { error } = await supabase.from("pipeline_stages").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crm_pipeline_stages", pipelineId] });
      qc.invalidateQueries({ queryKey: ["crm_deals", pipelineId] });
    },
  });
}

function mapDealRow(row) {
  return {
    id: row.id,
    stageId: row.stage_id,
    contactId: row.contact_id,
    contactName: row.contacts?.name || "",
    title: row.title,
    value: row.value,
    status: row.status,
    lostReason: row.lost_reason || "",
    createdAt: row.created_at,
    // Migração 121; antes dela conta desde a criação.
    stageChangedAt: row.stage_changed_at || row.created_at,
  };
}

function useDeals(pipelineId) {
  return useQuery({
    queryKey: ["crm_deals", pipelineId],
    enabled: !!pipelineId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deals")
        .select("*, contacts(id,name)")
        .eq("pipeline_id", pipelineId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data.map(mapDealRow);
    },
  });
}

function useCreateDeal(brandId, pipelineId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ stageId, title, value, contactId, ownerId }) => {
      const { error } = await supabase
        .from("deals")
        .insert({ brand_id: brandId, pipeline_id: pipelineId, stage_id: stageId, title, value: value || null, contact_id: contactId || null, owner_id: ownerId });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_deals", pipelineId] }),
  });
}

function useUpdateDealStage(pipelineId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, stage, lostReason }) => {
      const status = stage.is_won ? "won" : stage.is_lost ? "lost" : "open";
      const patch = { stage_id: stage.id, status };
      if (lostReason !== undefined) patch.lost_reason = lostReason || null;
      const { error } = await supabase.from("deals").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_deals", pipelineId] }),
  });
}

function useDeleteDeal(pipelineId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id) => {
      const { error } = await supabase.from("deals").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_deals", pipelineId] }),
  });
}

function useDealActivities(dealId) {
  return useQuery({
    queryKey: ["crm_deal_activities", dealId],
    enabled: !!dealId,
    queryFn: async () => {
      const { data, error } = await supabase.from("activities").select("*").eq("deal_id", dealId).order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}

function useAddDealNote(brandId, dealId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ body, createdBy }) => {
      const { error } = await supabase.from("activities").insert({ brand_id: brandId, deal_id: dealId, type: "note", body, created_by: createdBy });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm_deal_activities", dealId] }),
  });
}

/* ---------------------------------------------------------
   UI — primitivos partilhados
--------------------------------------------------------- */
/* ---------------------------------------------------------
   CONTACTOS
--------------------------------------------------------- */
function ContactFormModal({ brandId, contact, contacts, onClose, session }) {
  const [birthDate, setBirthDate] = useState(contact?.birthDate || "");
  const [referredBy, setReferredBy] = useState(contact?.referredBy || "");
  const [name, setName] = useState(contact?.name || "");
  const [email, setEmail] = useState(contact?.email || "");
  const [phone, setPhone] = useState(contact?.phone || "");
  const [source, setSource] = useState(contact?.source || "manual");
  const [optedInEmail, setOptedInEmail] = useState(contact?.optedInEmail ?? false);
  const [optedInWhatsapp, setOptedInWhatsapp] = useState(contact?.optedInWhatsapp ?? true);
  const [newTag, setNewTag] = useState("");
  const saveContact = useSaveContact(brandId);
  const createTag = useCreateTag(brandId);
  const toggleTag = useToggleContactTag(brandId, contact?.id);
  const tagsQuery = useTags(brandId);
  const [error, setError] = useState("");

  // As tags gravam-se logo ao tocar; o estado local mostra-as já postas.
  const [activeTagIds, setActiveTagIds] = useState(() => new Set((contact?.tags || []).map((t) => t.id)));
  const setTag = (tagId, active) => {
    setError("");
    setActiveTagIds((prev) => { const next = new Set(prev); if (active) next.add(tagId); else next.delete(tagId); return next; });
    toggleTag.mutate({ tagId, active }, {
      onError: (err) => {
        setActiveTagIds((prev) => { const next = new Set(prev); if (active) next.delete(tagId); else next.add(tagId); return next; });
        setError(`Não foi possível ${active ? "pôr" : "tirar"} a tag: ${err.message}`);
      },
    });
  };

  const save = async () => {
    if (!name.trim()) { setError("O nome é obrigatório."); return; }
    try {
      await saveContact.mutateAsync({ id: contact?.id, name, email, phone, source, optedInEmail, optedInWhatsapp, birthDate, referredBy, createdBy: session.id });
      onClose();
    } catch (err) {
      setError(err.message || "Não foi possível guardar.");
    }
  };

  const addTag = async () => {
    if (!newTag.trim()) return;
    // Se a tag já existe (mesmo nome), usa essa em vez de dar erro.
    const existing = (tagsQuery.data || []).find((t) => t.name.trim().toLowerCase() === newTag.trim().toLowerCase());
    let tag = existing;
    if (!tag) {
      try {
        tag = await createTag.mutateAsync(newTag.trim());
      } catch (err) {
        setError(`Não foi possível criar a tag: ${err.message}`);
        return;
      }
    }
    if (contact?.id) setTag(tag.id, true);
    setNewTag("");
  };

  return (
    <Modal title={contact ? "Editar contacto" : "Novo contacto"} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Nome</div>
          <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do contacto" />
        </div>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Telefone (WhatsApp)</div>
          <input style={inputStyle} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+351 912 345 678" />
        </div>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Email</div>
          <input style={inputStyle} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@exemplo.com" />
        </div>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Origem</div>
          <select style={inputStyle} value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="manual">Manual</option>
            <option value="formulario">Formulário</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="importacao">Importação</option>
            <option value="lead_magnet">Lead magnet</option>
            <option value="funil">Funil</option>
            <option value="landing_page">Landing page</option>
          </select>
        </div>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Data de nascimento (para automações de aniversário)</div>
          <input style={inputStyle} type="date" value={birthDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setBirthDate(e.target.value)} />
        </div>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Indicado por</div>
          <select style={inputStyle} value={referredBy} onChange={(e) => setReferredBy(e.target.value)}>
            <option value="">— ninguém —</option>
            {(contacts || []).filter((ct) => ct.id !== contact?.id).map((ct) => (
              <option key={ct.id} value={ct.id}>{ct.name}{ct.phone ? `, ${ct.phone}` : ""}</option>
            ))}
          </select>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label style={{ ...sans, fontSize: 14, color: c.ink, display: "flex", alignItems: "center", gap: 7 }}>
            <input type="checkbox" checked={optedInEmail} onChange={(e) => setOptedInEmail(e.target.checked)} />
            Consentimento para receber email
          </label>
          <label style={{ ...sans, fontSize: 14, color: c.ink, display: "flex", alignItems: "center", gap: 7 }}>
            <input type="checkbox" checked={optedInWhatsapp} onChange={(e) => setOptedInWhatsapp(e.target.checked)} />
            Consentimento para receber WhatsApp
          </label>
        </div>

        {contact?.id && (
          <div>
            <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 6 }}>Tags</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              {(tagsQuery.data || []).map((tag) => {
                const active = activeTagIds.has(tag.id);
                return (
                  <button
                    key={tag.id}
                    onClick={() => setTag(tag.id, !active)}
                    style={{
                      ...sans, fontSize: 12.5, fontWeight: 600, padding: "5px 10px", borderRadius: 999, cursor: "pointer",
                      border: `1px solid ${active ? tag.color : c.line}`,
                      color: active ? "#fff" : c.mist,
                      background: active ? tag.color : c.folha,
                    }}
                  >
                    {tag.name}
                  </button>
                );
              })}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <input style={{ ...inputStyle, fontSize: 13.5 }} value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="Nova tag…" />
              <button onClick={addTag} style={btnGhost}><Plus size={13} /></button>
            </div>
          </div>
        )}

        {error && <div style={{ ...sans, fontSize: 13.5, color: c.rose }}>{error}</div>}

        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button onClick={save} disabled={saveContact.isPending} style={btnPrimary}>
            {saveContact.isPending ? "A guardar…" : "Guardar"}
          </button>
          <button onClick={onClose} style={btnGhost}>Cancelar</button>
        </div>
      </div>
    </Modal>
  );
}

// Última interação e próxima marcação de cada contacto (migração 121).
// Sem a migração devolve vazio e a lista funciona na mesma.
function useContactOverview(brandId) {
  return useQuery({
    queryKey: ["crm_overview", brandId],
    enabled: !!brandId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("crm_contact_overview", { p_brand: brandId });
      if (error) return new Map();
      return new Map((data || []).map((r) => [r.contact_id, r]));
    },
  });
}

const DAY_MS = 86400000;
const agoLabel = (iso) => {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / DAY_MS);
  if (d <= 0) return "Hoje";
  if (d === 1) return "Ontem";
  if (d < 30) return `Há ${d} dias`;
  const m = Math.floor(d / 30);
  return m < 12 ? `Há ${m} ${m === 1 ? "mês" : "meses"}` : `Há mais de ${Math.floor(m / 12)} ${m < 24 ? "ano" : "anos"}`;
};
const nextLabel = (iso) => new Date(iso).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
// "Leads quentes" usa a pontuação, que nunca aparece no ecrã.
const HOT_SCORE = 60;
const STALE_DAYS = 60;

const CONTACT_VIEWS = [
  { key: "todos", label: "Todos" },
  { key: "quentes", label: "Leads quentes" },
  { key: "novos", label: "Novos esta semana" },
  { key: "parados", label: `Sem interação há ${STALE_DAYS} dias` },
  { key: "sem-consentimento", label: "Sem consentimento" },
];

function lastInteraction(ct, overview) {
  return overview?.get(ct.id)?.last_at || null;
}

function inView(view, ct, overview) {
  const now = Date.now();
  if (view === "quentes") return ct.leadScore >= HOT_SCORE;
  if (view === "novos") return now - new Date(ct.createdAt).getTime() < 7 * DAY_MS;
  if (view === "parados") {
    const last = lastInteraction(ct, overview) || ct.createdAt;
    return now - new Date(last).getTime() > STALE_DAYS * DAY_MS;
  }
  if (view === "sem-consentimento") return !ct.optedInWhatsapp && !ct.optedInEmail && !ct.optedInSms;
  return true;
}

function ConsentIcons({ ct }) {
  const items = [
    ["WhatsApp", ct.optedInWhatsapp, MessageCircle],
    ["Email", ct.optedInEmail, Mail],
    ["SMS", ct.optedInSms, Smartphone],
  ];
  return (
    <span style={{ display: "inline-flex", gap: 6 }}>
      {items.map(([label, ok, Icon]) => (
        <span key={label} title={`${label}: ${ok ? "pode receber" : "não autorizou"}`} aria-label={`${label}: ${ok ? "pode receber" : "não autorizou"}`}
          style={{ display: "inline-flex", width: 26, height: 26, borderRadius: 999, alignItems: "center", justifyContent: "center",
            background: ok ? c.sageSoft : "transparent", color: ok ? c.sage : c.lineStrong, border: ok ? "none" : `1px solid ${c.line}` }}>
          <Icon size={13} />
        </span>
      ))}
    </span>
  );
}

function MoreMenu({ items }) {
  const [open, setOpen] = useState(false);
  return (
    <span style={{ position: "relative" }}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} style={btnGhost}>
        <MoreHorizontal size={14} /> Mais
      </button>
      {open && (
        <>
          <button type="button" aria-label="Fechar" onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, background: "transparent", border: "none", zIndex: 19, cursor: "default" }} />
          <div role="menu" style={{ position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 20, minWidth: 220, padding: 6, background: c.folha, border: `1px solid ${c.lineStrong}`, borderRadius: 6 }}>
            {items.filter(Boolean).map((it) => (
              <button key={it.label} type="button" role="menuitem" disabled={it.disabled}
                onClick={() => { setOpen(false); it.onClick(); }}
                style={{ ...sans, display: "flex", alignItems: "center", gap: 8, width: "100%", minHeight: 40, padding: "0 10px", background: "none", border: "none", textAlign: "left", fontSize: 14.5, color: it.disabled ? c.mistLight : c.ink, cursor: it.disabled ? "default" : "pointer" }}>
                <it.icon size={15} color={c.mist} /> {it.label}
              </button>
            ))}
          </div>
        </>
      )}
    </span>
  );
}

const pillSelect = { ...inputStyle, width: "auto", minWidth: 150, maxWidth: 240, minHeight: 40, padding: "6px 10px" };

function ContactsView({ brand, session }) {
  const contactsQuery = useContacts(brand.id);
  const overviewQuery = useContactOverview(brand.id);
  const overview = overviewQuery.data;
  const deleteContact = useDeleteContact(brand.id);
  const importContacts = useImportContacts(brand.id);
  const fileInputRef = useRef(null);
  const [openId, setOpenIdState] = useUrlState("contacto", "");
  // Abrir uma ficha cria uma entrada no histórico: o "Voltar" do browser regressa à lista.
  const setOpenId = (id) => {
    if (id) setParams({ contacto: id }, { push: true });
    setOpenIdState(id);
  };
  const [view, setView] = useUrlState("lista", "todos");
  const [query, setQuery] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [consentFilter, setConsentFilter] = useState("");
  const [editing, setEditing] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [showHotmart, setShowHotmart] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [importError, setImportError] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [limit, setLimit] = useState(100);
  const toggleSelected = (id) => setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const all = contactsQuery.data || [];
  const filterTags = [...new Map(all.flatMap((ct) => ct.tags).map((t) => [t.id, t])).values()]
    .sort((a, b) => a.name.localeCompare(b.name, "pt"));
  const sources = [...new Set(all.map((ct) => ct.source).filter(Boolean))].sort();

  const matches = (ct) => {
    if (tagFilter && !ct.tags.some((t) => t.id === tagFilter)) return false;
    if (sourceFilter && ct.source !== sourceFilter) return false;
    if (consentFilter === "whatsapp" && !ct.optedInWhatsapp) return false;
    if (consentFilter === "email" && !ct.optedInEmail) return false;
    if (consentFilter === "sms" && !ct.optedInSms) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return ct.name.toLowerCase().includes(q) || ct.email.toLowerCase().includes(q) || ct.phone.includes(q)
      || ct.tags.some((t) => t.name.toLowerCase().includes(q));
  };
  const counts = Object.fromEntries(CONTACT_VIEWS.map((v) => [v.key, all.filter((ct) => inView(v.key, ct, overview)).length]));
  const contacts = all.filter((ct) => inView(view, ct, overview) && matches(ct));
  // Leads quentes: a pontuação ordena, mas não aparece.
  if (view === "quentes") contacts.sort((a, b) => b.leadScore - a.leadScore);
  const filtered = query.trim() || tagFilter || sourceFilter || consentFilter || view !== "todos";

  const onFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImportError("");
    try {
      const text = await file.text();
      const rows = csvToContactRows(text);
      const result = await importContacts.mutateAsync(rows);
      setImportResult(result);
    } catch (err) {
      setImportError(err.message || "Não foi possível ler o ficheiro.");
    }
  };

  const open = openId ? all.find((ct) => ct.id === openId) : null;

  const modals = (
    <>
      {showForm && (
        <ContactFormModal
          brandId={brand.id}
          contact={editing}
          contacts={contactsQuery.data}
          session={session}
          onClose={() => { setShowForm(false); setEditing(null); }}
        />
      )}
      {showHotmart && <HotmartModal brand={brand} onClose={() => setShowHotmart(false)} />}
      {confirmingDelete && (
        <Modal title="Apagar contacto" onClose={() => setConfirmingDelete(null)} width={380}>
          <div style={{ ...sans, fontSize: 14.5, color: c.ink, marginBottom: 16 }}>
            Apagar {confirmingDelete.name}? A ficha, as tags e o histórico desta pessoa saem do CRM. Não dá para desfazer.
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={() => deleteContact.mutate(confirmingDelete.id, { onSuccess: () => { setConfirmingDelete(null); setOpenId(""); } })}
              style={{ ...btnPrimary, background: c.roseSolid }}
            >
              Apagar
            </button>
            <button onClick={() => setConfirmingDelete(null)} style={btnGhost}>Cancelar</button>
          </div>
        </Modal>
      )}
    </>
  );

  if (openId && (open || contactsQuery.isLoading)) {
    return (
      <div>
        {open ? (
          <ContactCard
            brand={brand}
            contact={open}
            session={session}
            onBack={() => setOpenId("")}
            onEdit={() => { setEditing(open); setShowForm(true); }}
            onDelete={() => setConfirmingDelete(open)}
          />
        ) : <div style={{ ...sans, fontSize: 14.5, color: c.mist }}>A carregar…</div>}
        {modals}
      </div>
    );
  }

  const exportRows = selected.size ? all.filter((ct) => selected.has(ct.id)) : all;

  return (
    <div>
      <div role="tablist" aria-label="Vistas" style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
        {CONTACT_VIEWS.map((v) => {
          const on = view === v.key;
          return (
            <button key={v.key} type="button" role="tab" aria-selected={on} onClick={() => { setView(v.key); setLimit(100); }}
              style={{ ...sans, display: "inline-flex", alignItems: "center", gap: 8, minHeight: 38, padding: "0 14px", borderRadius: 999, fontSize: 14, fontWeight: 700, cursor: "pointer",
                border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.boss : c.folha, color: on ? c.onBoss : c.ink }}>
              {v.label}
              <span style={{ fontSize: 12.5, fontWeight: 700, color: on ? c.onBoss : c.mist }}>{counts[v.key] ?? 0}</span>
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
        <div style={{ position: "relative", flex: "1 1 220px", minWidth: 0, maxWidth: 340 }}>
          <Search size={15} color={c.mist} style={{ position: "absolute", left: 11, top: 12 }} />
          <input
            style={{ ...inputStyle, paddingLeft: 34, minHeight: 40 }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Procurar contactos"
            aria-label="Procurar contactos"
          />
        </div>
        <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} aria-label="Filtrar por tag" style={pillSelect}>
          <option value="">Tag: todas</option>
          {filterTags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <select value={consentFilter} onChange={(e) => setConsentFilter(e.target.value)} aria-label="Filtrar por consentimento" style={pillSelect}>
          <option value="">Pode receber: tudo</option>
          <option value="whatsapp">Pode receber WhatsApp</option>
          <option value="email">Pode receber email</option>
          <option value="sms">Pode receber SMS</option>
        </select>
        {sources.length > 1 && (
          <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} aria-label="Filtrar por origem" style={pillSelect}>
            <option value="">Origem: todas</option>
            {sources.map((s) => <option key={s} value={s}>{sourceLabel(s)}</option>)}
          </select>
        )}
        <div style={{ display: "flex", gap: 8, marginLeft: "auto", flexWrap: "wrap" }}>
          <input ref={fileInputRef} type="file" accept=".csv,text/csv" style={{ display: "none" }} onChange={onFileSelected} />
          <MoreMenu items={[
            { label: importContacts.isPending ? "A importar…" : "Importar de CSV", icon: Upload, onClick: () => fileInputRef.current?.click(), disabled: importContacts.isPending },
            { label: selected.size ? `Exportar os ${selected.size} escolhidos` : "Exportar todos (CSV)", icon: Download, disabled: !all.length,
              onClick: () => downloadCsv(`${brand.name}-contactos.csv`, contactsToCsv(exportRows)) },
            { label: "Hotmart", icon: ShoppingBag, onClick: () => setShowHotmart(true) },
          ]} />
          <button onClick={() => { setEditing(null); setShowForm(true); }} style={btnPrimary}>
            <Plus size={14} /> Novo contacto
          </button>
        </div>
      </div>

      {importError && <div style={{ ...sans, fontSize: 14, color: c.rose, marginBottom: 12 }}>{importError}</div>}

      {importResult && (
        <Modal title="Importação concluída" onClose={() => setImportResult(null)} width={360}>
          <div style={{ ...sans, fontSize: 14.5, color: c.ink, lineHeight: 1.8 }}>
            <div>{importResult.created} contacto(s) criado(s)</div>
            <div>{importResult.skipped} ignorado(s) (duplicados ou sem nome)</div>
            {importResult.failed > 0 && <div style={{ color: c.rose }}>{importResult.failed} falharam</div>}
          </div>
          <button onClick={() => setImportResult(null)} style={{ ...btnGhost, marginTop: 16 }}>Fechar</button>
        </Modal>
      )}

      {modals}

      {contactsQuery.isLoading && <div style={{ ...sans, fontSize: 14.5, color: c.mist }}>A carregar…</div>}

      {selected.size > 0 && <BulkTagBar brandId={brand.id} selectedIds={[...selected]} onClear={() => setSelected(new Set())} />}

      {contacts.length > 0 && (
        <div className="bb-crm-list" style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3 }}>
          <div className="bb-crm-row bb-crm-head" style={{ ...sans, fontSize: 13, color: c.mist, borderBottom: `1px solid ${c.line}` }}>
            <input
              type="checkbox"
              aria-label={filtered ? `Escolher os ${contacts.length} desta vista` : `Escolher todos (${contacts.length})`}
              checked={contacts.every((ct) => selected.has(ct.id))}
              onChange={(e) => setSelected((prev) => {
                const next = new Set(prev);
                contacts.forEach((ct) => (e.target.checked ? next.add(ct.id) : next.delete(ct.id)));
                return next;
              })}
            />
            <span>{contacts.length} {contacts.length === 1 ? "contacto" : "contactos"}</span>
            <span className="bb-crm-tags">Tags</span>
            <span className="bb-crm-col">Última interação</span>
            <span className="bb-crm-col">Próxima marcação</span>
            <span className="bb-crm-col">Pode receber</span>
          </div>
          {contacts.slice(0, limit).map((ct) => {
            const ov = overview?.get(ct.id);
            const last = ov?.last_at;
            const stale = last && Date.now() - new Date(last).getTime() > STALE_DAYS * DAY_MS;
            return (
              <div key={ct.id} className="bb-crm-row" onClick={() => setOpenId(ct.id)}
                style={{ cursor: "pointer", borderBottom: `1px solid ${c.line}`, background: selected.has(ct.id) ? c.bossSoft : "transparent" }}>
                <input type="checkbox" checked={selected.has(ct.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggleSelected(ct.id)} aria-label={`Escolher ${ct.name}`} />
                <span style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                  <span style={{ flex: "none", width: 36, height: 36, borderRadius: 999, background: c.bossSoft, color: c.bossText, display: "inline-flex", alignItems: "center", justifyContent: "center", ...sans, fontSize: 14, fontWeight: 700 }}>
                    {initials(ct.name)}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <button type="button" onClick={(e) => { e.stopPropagation(); setOpenId(ct.id); }}
                      style={{ ...sans, display: "block", maxWidth: "100%", padding: 0, background: "none", border: "none", fontSize: 15, fontWeight: 700, color: c.ink, textAlign: "left", cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {ct.name}
                    </button>
                    <span style={{ ...sans, display: "block", fontSize: 13, color: c.mist, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {[sourceLabel(ct.source), ct.phone || ct.email].filter(Boolean).join(", ")}
                    </span>
                  </span>
                </span>
                <span className="bb-crm-tags" style={{ display: "flex", flexWrap: "wrap", gap: 4, minWidth: 0 }}>
                  {ct.tags.slice(0, 3).map((tag) => (
                    <span key={tag.id} style={{ ...sans, fontSize: 12.5, fontWeight: 700, color: c.bossText, background: c.bossSoft, borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap", maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis" }}>
                      {tag.name}
                    </span>
                  ))}
                  {ct.tags.length > 3 && <span style={{ ...sans, fontSize: 12.5, color: c.mist, padding: "2px 4px" }}>+{ct.tags.length - 3}</span>}
                </span>
                <span className="bb-crm-col" style={{ ...sans, fontSize: 14, color: stale ? c.rose : c.ink }}>
                  {last ? agoLabel(last) : <span style={{ color: c.mistLight }}>Sem registo</span>}
                </span>
                <span className="bb-crm-col" style={{ ...sans, fontSize: 14, color: ov?.next_booking_at ? c.ink : c.mistLight }}>
                  {ov?.next_booking_at ? nextLabel(ov.next_booking_at) : "Sem marcação"}
                </span>
                <span className="bb-crm-col"><ConsentIcons ct={ct} /></span>
              </div>
            );
          })}
          {contacts.length > limit && (
            <div style={{ padding: 12, textAlign: "center" }}>
              <button type="button" onClick={() => setLimit((n) => n + 200)} style={btnGhost}>Mostrar mais ({contacts.length - limit})</button>
            </div>
          )}
        </div>
      )}
      {!contactsQuery.isLoading && contacts.length === 0 && (
        <div style={{ ...sans, fontSize: 14.5, color: c.mist, textAlign: "center", padding: "40px 0" }}>
          {all.length === 0 ? "Ainda não há contactos." : "Ninguém nesta vista com estes filtros."}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------
   PIPELINE (KANBAN)
--------------------------------------------------------- */
function NewDealModal({ brandId, pipelineId, stageId, contacts, onClose, session }) {
  const [title, setTitle] = useState("");
  const [value, setValue] = useState("");
  const [contactId, setContactId] = useState("");
  const createDeal = useCreateDeal(brandId, pipelineId);
  const [error, setError] = useState("");

  const save = async () => {
    if (!title.trim()) { setError("O título é obrigatório."); return; }
    try {
      await createDeal.mutateAsync({ stageId, title, value: value ? Number(value) : null, contactId: contactId || null, ownerId: session.id });
      onClose();
    } catch (err) {
      setError(err.message || "Não foi possível criar o negócio.");
    }
  };

  return (
    <Modal title="Novo negócio" onClose={onClose} width={380}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Título</div>
          <input style={inputStyle} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex: Pacote redes sociais" />
        </div>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Valor (€)</div>
          <input style={inputStyle} type="number" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0" />
        </div>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Contacto</div>
          <select style={inputStyle} value={contactId} onChange={(e) => setContactId(e.target.value)}>
            <option value="">Sem contacto associado</option>
            {contacts.map((ct) => <option key={ct.id} value={ct.id}>{ct.name}</option>)}
          </select>
        </div>
        {error && <div style={{ ...sans, fontSize: 13.5, color: c.rose }}>{error}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
          <button onClick={save} disabled={createDeal.isPending} style={btnPrimary}>
            {createDeal.isPending ? "A criar…" : "Criar negócio"}
          </button>
          <button onClick={onClose} style={btnGhost}>Cancelar</button>
        </div>
      </div>
    </Modal>
  );
}

// Motivos de perda: alimentam os fluxos de resgate (preço, timing…).
const LOST_REASONS = ["Preço", "Timing", "Sem tempo", "Escolheu outra formação", "Sem resposta", "Não qualificada", "Outro"];

const daysIn = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
const STUCK_DAYS = 7;

function useIsNarrow(px = 860) {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(`(max-width: ${px}px)`).matches);
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${px}px)`);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [px]);
  return narrow;
}

function DealDrawer({ deal, stages, pipelineId, brandId, onClose, session, onOpenContact }) {
  const updateStage = useUpdateDealStage(pipelineId);
  const deleteDeal = useDeleteDeal(pipelineId);
  const activitiesQuery = useDealActivities(deal.id);
  const addNote = useAddDealNote(brandId, deal.id);
  const [note, setNote] = useState("");

  const sendNote = async () => {
    if (!note.trim()) return;
    await addNote.mutateAsync({ body: note, createdBy: session.id });
    setNote("");
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(23,21,31,0.35)", zIndex: 60, display: "flex", justifyContent: "flex-end" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: c.folha, width: "100%", maxWidth: 420, height: "100%", padding: 24, overflowY: "auto" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 18 }}>
          <div>
            <div style={{ ...serif, fontSize: 18, color: c.ink }}>{deal.title}</div>
            {deal.contactName && (
              <button type="button" onClick={() => onOpenContact?.(deal.contactId)} disabled={!deal.contactId || !onOpenContact}
                style={{ ...sans, display: "block", fontSize: 14, color: c.bossText, background: "none", border: "none", padding: 0, marginTop: 4, cursor: "pointer", textDecoration: "underline" }}>
                {deal.contactName}: abrir a ficha
              </button>
            )}
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: c.mist, padding: 4 }}><X size={18} /></button>
        </div>

        <div style={{ ...display, fontSize: 22, color: c.bossText, marginBottom: 6 }}>{money(deal.value)}</div>
        <div style={{ ...sans, fontSize: 14, color: deal.status === "open" && daysIn(deal.stageChangedAt) > STUCK_DAYS ? c.amber : c.mist, marginBottom: 18 }}>
          Nesta fase há {daysIn(deal.stageChangedAt)} {daysIn(deal.stageChangedAt) === 1 ? "dia" : "dias"}
          {(activitiesQuery.data || [])[0] ? `. Última nota: ${new Date(activitiesQuery.data[0].created_at).toLocaleDateString("pt-PT", { day: "numeric", month: "short" })}` : ""}
        </div>

        <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 6 }}>Mudar de fase</div>
        <select
          style={{ ...inputStyle, marginBottom: 18 }}
          value={deal.stageId}
          onChange={(e) => {
            const stage = stages.find((s) => s.id === e.target.value);
            if (stage) updateStage.mutate({ id: deal.id, stage });
          }}
        >
          {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>

        {stages.find((s) => s.id === deal.stageId)?.is_lost && (
          <>
            <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 6 }}>Motivo da perda</div>
            <select
              style={{ ...inputStyle, marginBottom: 18, borderColor: deal.lostReason ? c.lineStrong : c.rose }}
              value={LOST_REASONS.includes(deal.lostReason) || !deal.lostReason ? deal.lostReason : "Outro"}
              onChange={(e) => {
                const stage = stages.find((s) => s.id === deal.stageId);
                updateStage.mutate({ id: deal.id, stage, lostReason: e.target.value });
              }}
            >
              <option value="">Escolhe o motivo</option>
              {LOST_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </>
        )}

        <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 8 }}>Notas</div>
        <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
          <input style={inputStyle} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Escrever uma nota…" onKeyDown={(e) => e.key === "Enter" && sendNote()} />
          <button onClick={sendNote} style={btnGhost}><Plus size={13} /></button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 24 }}>
          {(activitiesQuery.data || []).map((a) => (
            <div key={a.id} style={{ background: c.paper, borderRadius: 6, padding: "8px 12px" }}>
              <div style={{ ...sans, fontSize: 14, color: c.ink }}>{a.body}</div>
              <div style={{ ...sans, fontSize: 12.5, color: c.mistLight, marginTop: 3 }}>{new Date(a.created_at).toLocaleString("pt-PT")}</div>
            </div>
          ))}
        </div>

        <button
          onClick={() => deleteDeal.mutate(deal.id, { onSuccess: onClose })}
          style={{ ...sans, display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: c.rose, background: "none", border: `1px solid ${c.line}`, borderRadius: 6, padding: "9px 14px", cursor: "pointer" }}
        >
          <Trash2 size={13} /> Eliminar negócio
        </button>
      </div>
    </div>
  );
}

function DealCard({ deal, onOpen }) {
  const days = daysIn(deal.stageChangedAt);
  const stuck = deal.status === "open" && days > STUCK_DAYS;
  return (
    <div
      draggable
      onDragStart={(e) => e.dataTransfer.setData("text/plain", deal.id)}
      onClick={onOpen}
      style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 6, padding: "10px 12px", cursor: "grab" }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
        <GripVertical size={13} color={c.mistLight} style={{ marginTop: 2, flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <div style={{ ...sans, fontSize: 14.5, fontWeight: 600, color: c.ink }}>{deal.title}</div>
          {deal.contactName && <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginTop: 2 }}>{deal.contactName}</div>}
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 5 }}>
            <span style={{ ...sans, fontSize: 13.5, fontWeight: 600, color: c.bossText }}>{money(deal.value)}</span>
            <span style={{ ...sans, fontSize: 12.5, fontWeight: stuck ? 700 : 400, color: stuck ? c.amber : c.mistLight }}>{days === 0 ? "Hoje" : `${days} ${days === 1 ? "dia" : "dias"}`}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function PipelineTab({ pipeline, active, onSelect, onRename, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(pipeline.name);

  const save = () => {
    setEditing(false);
    const trimmed = name.trim();
    if (trimmed && trimmed !== pipeline.name) onRename(trimmed);
    else setName(pipeline.name);
  };

  if (editing) {
    return (
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") { setName(pipeline.name); setEditing(false); }
        }}
        style={{ ...sans, fontSize: 14, fontWeight: 600, padding: "7px 10px", borderRadius: 7, border: `1px solid ${c.boss}`, outline: "none", width: 140 }}
      />
    );
  }

  return (
    <div style={{ display: "flex", alignItems: "center", borderRadius: 7, background: active ? c.boss : "transparent" }}>
      <button
        onClick={onSelect}
        style={{ ...sans, fontSize: 14, fontWeight: 600, padding: "7px 12px", border: "none", background: "transparent", color: active ? "#fff" : c.mist, cursor: "pointer" }}
      >
        {pipeline.name}
      </button>
      {active && (
        <>
          <button onClick={() => setEditing(true)} style={{ background: "none", border: "none", cursor: "pointer", color: "#fff", opacity: 0.85, padding: "7px 6px" }}>
            <Pencil size={11} />
          </button>
          <button onClick={onDelete} style={{ background: "none", border: "none", cursor: "pointer", color: "#fff", opacity: 0.85, padding: "7px 10px" }}>
            <Trash2 size={11} />
          </button>
        </>
      )}
    </div>
  );
}

function NewPipelineModal({ onCreate, onClose, isPending }) {
  const [name, setName] = useState("");
  return (
    <Modal title="Novo pipeline" onClose={onClose} width={360}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div>
          <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginBottom: 5 }}>Nome</div>
          <input
            autoFocus
            style={inputStyle}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex: Pipeline de Vendas"
            onKeyDown={(e) => e.key === "Enter" && name.trim() && onCreate(name.trim())}
          />
        </div>
        <div style={{ ...sans, fontSize: 12.5, color: c.mist }}>Começa com as fases: Novo Lead, Contactado, Qualificado, Proposta, Ganho, Perdido — todas editáveis depois.</div>
        <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
          <button onClick={() => name.trim() && onCreate(name.trim())} disabled={isPending} style={btnPrimary}>
            {isPending ? "A criar…" : "Criar pipeline"}
          </button>
          <button onClick={onClose} style={btnGhost}>Cancelar</button>
        </div>
      </div>
    </Modal>
  );
}

function StageHeader({ stage, count, total, onRename, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(stage.name);

  const save = () => {
    setEditing(false);
    const trimmed = name.trim();
    if (trimmed && trimmed !== stage.name) onRename(trimmed);
    else setName(stage.name);
  };

  return (
    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 6 }}>
      <div style={{ minWidth: 0, flex: 1 }}>
        {editing ? (
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") { setName(stage.name); setEditing(false); } }}
            style={{ ...sans, fontSize: 14, fontWeight: 700, padding: "3px 6px", borderRadius: 6, border: `1px solid ${c.boss}`, outline: "none", width: "100%" }}
          />
        ) : (
          <div onClick={() => setEditing(true)} style={{ ...sans, fontSize: 14, fontWeight: 700, color: c.ink, cursor: "text" }} title="Clicar para renomear">
            {stage.name}
          </div>
        )}
        <div style={{ ...sans, fontSize: 12.5, color: c.mist, marginTop: 1 }}>{count}, {money(total)}</div>
      </div>
      <button onClick={onDelete} style={{ background: "none", border: "none", cursor: "pointer", color: c.mistLight, padding: 4, flexShrink: 0 }}>
        <Trash2 size={12} />
      </button>
    </div>
  );
}

function AddStageColumn({ onAdd }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");

  const save = () => {
    if (name.trim()) onAdd(name.trim());
    setName("");
    setAdding(false);
  };

  if (adding) {
    return (
      <div style={{ background: c.paper, borderRadius: 3, padding: 12, minWidth: 200, flexShrink: 0, alignSelf: "flex-start" }}>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setAdding(false); }}
          onBlur={save}
          placeholder="Nome da fase…"
          style={{ ...sans, width: "100%", fontSize: 14, border: `1px solid ${c.boss}`, borderRadius: 7, padding: "7px 10px", outline: "none" }}
        />
      </div>
    );
  }

  return (
    <button
      onClick={() => setAdding(true)}
      style={{
        ...sans, display: "flex", alignItems: "center", gap: 6, fontSize: 14, fontWeight: 600, color: c.mist,
        background: "transparent", border: `1.5px dashed ${c.line}`, borderRadius: 3, padding: "12px 16px",
        minWidth: 150, flexShrink: 0, cursor: "pointer", alignSelf: "flex-start",
      }}
    >
      <Plus size={14} /> Nova fase
    </button>
  );
}

function PipelineStat({ label, value, tone }) {
  return (
    <div style={{ background: c.folha, border: `1px solid ${c.line}`, borderRadius: 3, padding: "10px 14px" }}>
      <div style={{ ...sans, fontSize: 13, color: c.mist }}>{label}</div>
      <div style={{ ...serif, fontSize: 22, color: tone || c.ink, marginTop: 2 }}>{value}</div>
    </div>
  );
}

function PipelineView({ brand, session, onOpenContact }) {
  const pipelinesQuery = usePipelines(brand.id);
  const createDefaultPipeline = useCreateDefaultPipeline(brand.id);
  const creatingRef = useRef(false);
  const [selectedPipelineId, setSelectedPipelineId] = useState(null);
  const [addingPipeline, setAddingPipeline] = useState(false);
  const [confirmDeletePipeline, setConfirmDeletePipeline] = useState(null);
  const [confirmDeleteStage, setConfirmDeleteStage] = useState(null);

  useEffect(() => {
    if (pipelinesQuery.data && pipelinesQuery.data.length === 0 && !creatingRef.current) {
      creatingRef.current = true;
      createDefaultPipeline.mutate();
    }
  }, [pipelinesQuery.data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!pipelinesQuery.data || pipelinesQuery.data.length === 0) return;
    const stillExists = pipelinesQuery.data.some((p) => p.id === selectedPipelineId);
    if (!stillExists) {
      const def = pipelinesQuery.data.find((p) => p.is_default) || pipelinesQuery.data[0];
      setSelectedPipelineId(def.id);
    }
  }, [pipelinesQuery.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const pipeline = pipelinesQuery.data?.find((p) => p.id === selectedPipelineId);
  const stagesQuery = usePipelineStages(pipeline?.id);
  const dealsQuery = useDeals(pipeline?.id);
  const contactsQuery = useContacts(brand.id);
  const [addingToStage, setAddingToStage] = useState(null);
  const [openDeal, setOpenDeal] = useState(null);
  const updateDealStage = useUpdateDealStage(pipeline?.id);
  const [onlyStuck, setOnlyStuck] = useState(false);
  const [mobileStage, setMobileStage] = useState(null);
  const narrow = useIsNarrow();

  const createPipeline = useCreatePipeline(brand.id);
  const updatePipeline = useUpdatePipeline(brand.id);
  const deletePipeline = useDeletePipeline(brand.id);
  const createStage = useCreateStage(brand.id, pipeline?.id);
  const updateStageName = useUpdateStage(pipeline?.id);
  const deleteStage = useDeleteStage(pipeline?.id);

  if (pipelinesQuery.isLoading || (pipelinesQuery.data?.length === 0) || !pipeline) {
    return <div style={{ ...sans, fontSize: 14.5, color: c.mist }}>A preparar o pipeline…</div>;
  }

  const stages = stagesQuery.data || [];
  const allDeals = dealsQuery.data || [];
  const pipelines = pipelinesQuery.data || [];
  const isStuck = (d) => d.status === "open" && daysIn(d.stageChangedAt) > STUCK_DAYS;
  const deals = onlyStuck ? allDeals.filter(isStuck) : allDeals;
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const wonMonth = allDeals.filter((d) => d.status === "won" && new Date(d.stageChangedAt) >= monthStart);
  const closed = allDeals.filter((d) => d.status !== "open");
  const closeRate = closed.length ? Math.round((closed.filter((d) => d.status === "won").length / closed.length) * 100) : null;
  const openValue = allDeals.filter((d) => d.status === "open").reduce((sum, d) => sum + (d.value || 0), 0);
  const stuckCount = allDeals.filter(isStuck).length;
  const currentMobileStage = stages.find((st) => st.id === mobileStage) || stages[0];

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap", marginBottom: 16 }}>
        {pipelines.map((p) => (
          <PipelineTab
            key={p.id}
            pipeline={p}
            active={p.id === pipeline.id}
            onSelect={() => setSelectedPipelineId(p.id)}
            onRename={(name) => updatePipeline.mutate({ id: p.id, name })}
            onDelete={() => setConfirmDeletePipeline(p)}
          />
        ))}
        <button onClick={() => setAddingPipeline(true)} style={{ ...btnGhost, padding: "7px 12px" }}>
          <Plus size={12} /> Pipeline
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginBottom: 14 }}>
        <PipelineStat label="Em aberto" value={money(openValue)} />
        <PipelineStat label="Ganho este mês" value={`${money(wonMonth.reduce((sum, d) => sum + (d.value || 0), 0))}`} tone={wonMonth.length ? c.sage : undefined} />
        <PipelineStat label="Taxa de fecho" value={closeRate == null ? "Sem fechos" : `${closeRate}%`} />
        <PipelineStat label={`Parados há mais de ${STUCK_DAYS} dias`} value={stuckCount} tone={stuckCount ? c.amber : undefined} />
      </div>

      <label style={{ ...sans, display: "inline-flex", alignItems: "center", gap: 8, minHeight: 40, fontSize: 14.5, color: c.ink, cursor: "pointer", marginBottom: 10 }}>
        <input type="checkbox" checked={onlyStuck} onChange={(e) => setOnlyStuck(e.target.checked)} />
        Só os parados há mais de {STUCK_DAYS} dias
      </label>

      {narrow && currentMobileStage && (
        <div>
          <div role="tablist" aria-label="Fases" style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 8 }}>
            {stages.map((st) => {
              const on = st.id === currentMobileStage.id;
              const n = deals.filter((d) => d.stageId === st.id).length;
              return (
                <button key={st.id} type="button" role="tab" aria-selected={on} onClick={() => setMobileStage(st.id)}
                  style={{ ...sans, flex: "none", minHeight: 38, padding: "0 12px", borderRadius: 999, fontSize: 14, fontWeight: 700, cursor: "pointer",
                    border: `1px solid ${on ? c.boss : c.lineStrong}`, background: on ? c.boss : c.folha, color: on ? c.onBoss : c.ink }}>
                  {st.name} <span style={{ fontWeight: 400 }}>{n}</span>
                </button>
              );
            })}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 6 }}>
            {deals.filter((d) => d.stageId === currentMobileStage.id).map((deal) => (
              <DealCard key={deal.id} deal={deal} onOpen={() => setOpenDeal(deal)} />
            ))}
            {!deals.some((d) => d.stageId === currentMobileStage.id) && (
              <div style={{ ...sans, fontSize: 14.5, color: c.mist, padding: "16px 0" }}>Nenhum negócio nesta fase.</div>
            )}
            <button onClick={() => setAddingToStage(currentMobileStage.id)} style={{ ...btnGhost, justifyContent: "center", minHeight: 44 }}>
              <Plus size={14} /> Negócio em {currentMobileStage.name}
            </button>
          </div>
        </div>
      )}

      {!narrow && <div style={{ display: "flex", gap: 14, overflowX: "auto", paddingBottom: 12 }}>
        {stages.map((stage) => {
          const stageDeals = deals.filter((d) => d.stageId === stage.id);
          const total = stageDeals.reduce((sum, d) => sum + (d.value || 0), 0);
          return (
            <div
              key={stage.id}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const dealId = e.dataTransfer.getData("text/plain");
                if (dealId) updateDealStage.mutate({ id: dealId, stage });
              }}
              style={{ background: c.paper, borderRadius: 3, padding: 12, minWidth: 250, flexShrink: 0, display: "flex", flexDirection: "column", gap: 10 }}
            >
              <StageHeader
                stage={stage}
                count={stageDeals.length}
                total={total}
                onRename={(name) => updateStageName.mutate({ id: stage.id, name })}
                onDelete={() => setConfirmDeleteStage({ stage, count: stageDeals.length })}
              />
              <div style={{ display: "flex", flexDirection: "column", gap: 8, minHeight: 40 }}>
                {stageDeals.map((deal) => (
                  <DealCard key={deal.id} deal={deal} onOpen={() => setOpenDeal(deal)} />
                ))}
              </div>
              <button onClick={() => setAddingToStage(stage.id)} style={{ ...sans, display: "flex", alignItems: "center", gap: 5, fontSize: 13.5, color: c.bossText, background: "none", border: "none", cursor: "pointer", padding: "4px 2px" }}>
                <Plus size={13} /> Negócio
              </button>
            </div>
          );
        })}
        <AddStageColumn onAdd={(name) => createStage.mutate({ name, position: stages.length })} />
      </div>}

      {addingToStage && (
        <NewDealModal
          brandId={brand.id}
          pipelineId={pipeline.id}
          stageId={addingToStage}
          contacts={contactsQuery.data || []}
          session={session}
          onClose={() => setAddingToStage(null)}
        />
      )}

      {openDeal && (
        <DealDrawer
          deal={allDeals.find((d) => d.id === openDeal.id) || openDeal}
          stages={stages}
          pipelineId={pipeline.id}
          brandId={brand.id}
          session={session}
          onOpenContact={onOpenContact}
          onClose={() => setOpenDeal(null)}
        />
      )}

      {addingPipeline && (
        <NewPipelineModal
          isPending={createPipeline.isPending}
          onCreate={(name) => createPipeline.mutate(name, { onSuccess: () => setAddingPipeline(false) })}
          onClose={() => setAddingPipeline(false)}
        />
      )}

      {confirmDeletePipeline && (
        <Modal title="Eliminar pipeline" onClose={() => setConfirmDeletePipeline(null)} width={380}>
          <div style={{ ...sans, fontSize: 14.5, color: c.ink, marginBottom: 16, lineHeight: 1.5 }}>
            Vais eliminar <strong>{confirmDeletePipeline.name}</strong>, incluindo todas as fases e negócios lá dentro. Esta ação não pode ser desfeita.
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={() => deletePipeline.mutate(confirmDeletePipeline.id, { onSuccess: () => setConfirmDeletePipeline(null) })}
              style={{ ...btnPrimary, background: c.roseSolid }}
            >
              Eliminar pipeline
            </button>
            <button onClick={() => setConfirmDeletePipeline(null)} style={btnGhost}>Cancelar</button>
          </div>
        </Modal>
      )}

      {confirmDeleteStage && (
        <Modal title="Eliminar fase" onClose={() => setConfirmDeleteStage(null)} width={380}>
          <div style={{ ...sans, fontSize: 14.5, color: c.ink, marginBottom: 16, lineHeight: 1.5 }}>
            Vais eliminar a fase <strong>{confirmDeleteStage.stage.name}</strong>
            {confirmDeleteStage.count > 0 ? <> e os <strong>{confirmDeleteStage.count}</strong> negócio(s) que lá estão</> : ""}. Esta ação não pode ser desfeita.
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={() => deleteStage.mutate(confirmDeleteStage.stage.id, { onSuccess: () => setConfirmDeleteStage(null) })}
              style={{ ...btnPrimary, background: c.roseSolid }}
            >
              Eliminar fase
            </button>
            <button onClick={() => setConfirmDeleteStage(null)} style={btnGhost}>Cancelar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ---------------------------------------------------------
   MÓDULO
--------------------------------------------------------- */
export default function CrmModule({ brand, onBack, session }) {
  const [tab, setTab] = useUrlState("aba", "contactos");
  // Do pipeline para a ficha: o contacto vai para o endereço e o separador muda.
  const openContact = (contactId) => {
    if (!contactId) return;
    setParams({ contacto: contactId }, { push: true });
    setTab("contactos");
  };

  return (
    <div className="bb-page" style={{ padding: "8px 40px 60px", maxWidth: 1180 }}>
      <button onClick={onBack} style={{ ...sans, display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: c.mist, background: "none", border: "none", cursor: "pointer", marginBottom: 16 }}>
        <ArrowLeft size={14} /> {brand.name}
      </button>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 18, flexWrap: "wrap", gap: 12 }}>
        <h1 style={{ ...display, fontSize: 27, color: c.ink, margin: 0 }}>CRM</h1>
        <div role="tablist" aria-label="CRM" style={{ display: "flex", gap: 2, background: c.paper, borderRadius: 6, padding: 3 }}>
          {[{ key: "contactos", label: "Contactos" }, { key: "pipeline", label: "Pipeline" }, { key: "tags", label: "Tags" }].map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => { if (t.key !== "contactos") setParams({ contacto: null, lista: null }); setTab(t.key); }}
              style={{
                ...sans, fontSize: 14, fontWeight: 600, minHeight: 36, padding: "0 16px", borderRadius: 6, border: "none", cursor: "pointer",
                color: tab === t.key ? c.onBoss : c.mist, background: tab === t.key ? c.boss : "transparent",
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === "pipeline" && <PipelineView brand={brand} session={session} onOpenContact={openContact} />}
      {tab === "contactos" && <ContactsView brand={brand} session={session} />}
      {tab === "tags" && <TagsView brand={brand} />}
    </div>
  );
}
