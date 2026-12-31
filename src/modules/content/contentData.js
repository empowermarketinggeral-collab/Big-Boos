import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase, invokeFunction } from "../../lib/supabaseClient.js";
import { c } from "../../shared/theme.jsx";

/* ---------------------------------------------------------
   CONTEÚDO — dados. Tudo lê as tabelas de sempre (contents,
   story_week_plans, scripts, content_schedules, brand_birthdays);
   as colunas novas (migração 123) só se escrevem quando são precisas,
   para o módulo funcionar mesmo antes de a migração correr.
--------------------------------------------------------- */

export const TYPES = [
  { key: "post", label: "Post", hint: "Imagem única" },
  { key: "carrossel", label: "Carrossel", hint: "Várias imagens" },
  { key: "reel", label: "Reel", hint: "Vídeo, com roteiro" },
];
export const TYPE_LABEL = { post: "Post", carrossel: "Carrossel", reel: "Reel" };

export const NETWORKS = [
  { key: "instagram", label: "Instagram" },
  { key: "facebook", label: "Facebook" },
  { key: "tiktok", label: "TikTok" },
  { key: "linkedin", label: "LinkedIn" },
  { key: "youtube", label: "YouTube" },
  { key: "threads", label: "Threads" },
];
export const NETWORK_LABEL = Object.fromEntries(NETWORKS.map((n) => [n.key, n.label]));

// Estados, do primeiro ao último.
export const STATUS = {
  idea: { label: "Ideia", color: () => c.mist },
  producing: { label: "Em produção", color: () => c.info },
  pending: { label: "À espera da cliente", color: () => c.amber },
  rejected: { label: "Alterações pedidas", color: () => c.rose },
  approved: { label: "Aprovado", color: () => c.sage },
  scheduled: { label: "Agendado", color: () => c.bossText },
  published: { label: "Publicado", color: () => c.gold },
};
export const statusOf = (k) => STATUS[k] || STATUS.idea;

export const STORY_DAYS = [
  { key: "segunda", short: "Seg", label: "Segunda" },
  { key: "terca", short: "Ter", label: "Terça" },
  { key: "quarta", short: "Qua", label: "Quarta" },
  { key: "quinta", short: "Qui", label: "Quinta" },
  { key: "sexta", short: "Sex", label: "Sexta" },
  { key: "sabado", short: "Sáb", label: "Sábado" },
  { key: "domingo", short: "Dom", label: "Domingo" },
];

export const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const WEEKDAYS_SHORT = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

/* ---------- datas (sempre AAAA-MM-DD, sem fuso) ---------- */
export const pad = (n) => String(n).padStart(2, "0");
export const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const dateOf = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (iso, n) => { const d = dateOf(iso); d.setDate(d.getDate() + n); return isoOf(d); };
export const mondayOf = (iso) => { const d = dateOf(iso); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return isoOf(d); };
export const monthStart = (iso) => `${iso.slice(0, 7)}-01`;
export const addMonths = (iso, n) => { const d = dateOf(monthStart(iso)); d.setMonth(d.getMonth() + n); return isoOf(d); };
export const todayIso = () => isoOf(new Date());
export const weekdayIndex = (iso) => (dateOf(iso).getDay() + 6) % 7;
// Semana do mês (1 a 5) de um dia.
export const weekOfMonth = (iso) => {
  const first = dateOf(monthStart(iso));
  const offset = (first.getDay() + 6) % 7;
  return Math.min(5, Math.floor((dateOf(iso).getDate() - 1 + offset) / 7) + 1);
};
// Segunda-feira da semana n (1 a 5) de um mês.
export const mondayOfWeek = (month, n) => addDays(mondayOf(month), (n - 1) * 7);
export const shortDate = (iso) => {
  if (!iso) return "Sem dia";
  const d = dateOf(iso);
  return `${WEEKDAYS_SHORT[(d.getDay() + 6) % 7]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
};
export const longDate = (iso) => {
  if (!iso) return "Sem dia";
  const d = dateOf(iso);
  return `${["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][d.getDay()]}, ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
};
export const sinceLabel = (ts) => {
  if (!ts) return "";
  const days = Math.floor((Date.now() - new Date(ts).getTime()) / 86400000);
  if (days <= 0) return "desde hoje";
  if (days === 1) return "desde ontem";
  return `há ${days} dias`;
};

export const isVideoUrl = (u) => /\.(mp4|mov|webm)(\?|$)/i.test(u || "");

/* ---------- conteúdos ---------- */
export function mapContent(row) {
  return {
    id: row.id,
    type: row.type || "post",
    networks: row.platform || [],
    title: row.title || "Sem título",
    status: row.approval_status || "pending",
    date: row.scheduled_date || null,
    time: row.scheduled_time ? String(row.scheduled_time).slice(0, 5) : null,
    caption: row.caption || "",
    media: row.media_urls?.length ? row.media_urls : row.media_url ? [row.media_url] : [],
    note: row.client_note || "",
    script: row.script || "",
    scriptStatus: row.script_status || null,
    scriptNote: row.script_note || "",
    inspiration: row.inspiration_url || "",
    planMonth: row.plan_month || null,
    planWeek: row.plan_week || null,
    sentAt: row.sent_for_approval_at || null,
    decidedAt: row.decided_at || null,
    decidedBy: row.decided_by_name || "",
    metricoolStatus: row.metricool_status || null,
    metricoolError: row.metricool_error || "",
    createdAt: row.created_at,
  };
}

export function useContents(brandId) {
  return useQuery({
    queryKey: ["contents_all", brandId],
    queryFn: async () => {
      const { data, error } = await supabase.from("contents").select("*").eq("brand_id", brandId).order("scheduled_date", { ascending: true, nullsFirst: false }).limit(2000);
      if (error) throw error;
      return (data || []).map(mapContent);
    },
  });
}

export function useInvalidateContent(brandId) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["contents_all", brandId] });
    qc.invalidateQueries({ queryKey: ["contents", brandId] });
    qc.invalidateQueries({ queryKey: ["content_comments"] });
    qc.invalidateQueries({ queryKey: ["brand_signals"] });
  };
}

// Só manda as colunas novas quando têm valor (o módulo funciona antes da 123).
export function contentRow(draft) {
  const row = {
    type: draft.type || "post",
    platform: draft.networks || [],
    title: (draft.title || "").trim() || "Sem título",
    scheduled_date: draft.date || null,
    caption: draft.caption || "",
    media_urls: draft.media || [],
  };
  if (draft.time) row.scheduled_time = draft.time;
  if (draft.status) row.approval_status = draft.status;
  if (draft.script) row.script = draft.script;
  else if (draft.hadScript) row.script = null;
  if (draft.inspiration) row.inspiration_url = draft.inspiration;
  else if (draft.hadInspiration) row.inspiration_url = null;
  if (draft.planMonth) { row.plan_month = draft.planMonth; row.plan_week = draft.planWeek || null; }
  return row;
}

export function useSaveContent(brandId) {
  const invalidate = useInvalidateContent(brandId);
  return useMutation({
    mutationFn: async ({ id, patch, createdBy }) => {
      if (id) {
        const { error } = await supabase.from("contents").update(patch).eq("id", id).eq("brand_id", brandId);
        if (error) throw error;
        return id;
      }
      const { data, error } = await supabase.from("contents").insert({ ...patch, brand_id: brandId, created_by: createdBy || null }).select("id").single();
      if (error) throw error;
      return data.id;
    },
    onSuccess: invalidate,
  });
}

export function useDeleteContent(brandId) {
  const invalidate = useInvalidateContent(brandId);
  return useMutation({
    mutationFn: async (id) => {
      const { error } = await supabase.from("contents").delete().eq("id", id).eq("brand_id", brandId);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export async function uploadMedia(brandId, file) {
  const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = `${brandId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from("content-media").upload(path, file);
  if (error) throw error;
  return supabase.storage.from("content-media").getPublicUrl(path).data.publicUrl;
}

export function useDecide(brandId) {
  const invalidate = useInvalidateContent(brandId);
  return useMutation({
    mutationFn: async ({ id, kind, decision, note }) => {
      if (kind === "oldscript") {
        const { error } = await supabase.rpc("approve_script", { p_id: id, p_status: decision, p_note: note || null });
        if (error) throw error;
        return;
      }
      const fn = kind === "script" ? "approve_content_script" : "approve_content";
      const { error } = await supabase.rpc(fn, { p_id: id, p_status: decision, p_note: note || null });
      if (error) throw error;
    },
    onSuccess: () => { invalidate(); },
  });
}

/* ---------- comentários ---------- */
export function useComments(contentId) {
  return useQuery({
    queryKey: ["content_comments", contentId],
    enabled: !!contentId,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("content_comments").select("*").eq("content_id", contentId).order("created_at", { ascending: true });
      if (error) return [];
      return data || [];
    },
  });
}

export function useAddComment(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ contentId, body, kind, authorId, authorName, pin }) => {
      const { error } = await supabase.from("content_comments").insert({
        brand_id: brandId, content_id: contentId, author_kind: kind, author_id: authorId, author_name: authorName || null, body, pin: pin || null,
      });
      if (error) throw error;
    },
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: ["content_comments", v.contentId] }),
  });
}

/* ---------- roteiros antigos (tabela scripts) ---------- */
export function useOldScripts(brandId) {
  return useQuery({
    queryKey: ["scripts", brandId],
    queryFn: async () => {
      const { data, error } = await supabase.from("scripts").select("id, title, content, status, client_note, created_at").eq("brand_id", brandId).order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });
}

/* ---------- definições ---------- */
export const DEFAULT_SETTINGS = {
  approver_name: "", approver_phone: "", link_approval: true, scripts_need_approval: false, remind_after_days: 2,
  auto_schedule: true, default_time: "18:00", content_types: ["post", "carrossel", "reel", "stories"], networks: ["instagram", "facebook"],
  metricool_user_id: null, metricool_blog_id: null, metricool_blog_name: null, metricool_networks: [], metricool_connected_at: null,
};

export function useContentSettings(brandId, enabled = true) {
  return useQuery({
    queryKey: ["content_settings", brandId],
    enabled,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("content_settings").select("*").eq("brand_id", brandId).maybeSingle();
      if (error) return { ...DEFAULT_SETTINGS, missing: true };
      return { ...DEFAULT_SETTINGS, ...(data || {}), saved: !!data };
    },
  });
}

export function useSaveSettings(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch) => {
      const { error } = await supabase.from("content_settings").upsert({ brand_id: brandId, ...patch, updated_at: new Date().toISOString() });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["content_settings", brandId] }),
  });
}

export async function metricool(action, brandId, extra = {}) {
  return invokeFunction("metricool", { action, brandId, ...extra });
}

/* ---------- link da cliente ---------- */
function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function useShareLink(brandId, enabled = true) {
  return useQuery({
    queryKey: ["content_share_link", brandId],
    enabled,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("content_share_links").select("token").eq("brand_id", brandId).maybeSingle();
      if (error) return { missing: true };
      return { token: data?.token || null };
    },
  });
}

export function useCreateShareLink(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId) => {
      const { error } = await supabase.from("content_share_links").insert({ brand_id: brandId, token: randomToken(), created_by: userId || null });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["content_share_link", brandId] }),
  });
}

export const shareUrl = (token) => (token ? `${window.location.origin}/aprovar/${token}` : "");

/* ---------- plano do mês ---------- */
export function useMonthPlan(brandId, month) {
  return useQuery({
    queryKey: ["content_month_plan", brandId, month],
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("content_month_plans").select("*").eq("brand_id", brandId).eq("month", month).maybeSingle();
      if (error) return { missing: true, objective: "", goal: "", weeks: [] };
      return data ? { ...data, weeks: Array.isArray(data.weeks) ? data.weeks : [] } : { objective: "", goal: "", weeks: [] };
    },
  });
}

export function useSaveMonthPlan(brandId, month) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch) => {
      const { error } = await supabase.from("content_month_plans").upsert({ brand_id: brandId, month, ...patch, updated_at: new Date().toISOString() }, { onConflict: "brand_id,month" });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["content_month_plan", brandId, month] }),
  });
}

/* ---------- stories (story_week_plans, uma linha por semana) ---------- */
export function useStoryWeeks(brandId, from, to) {
  return useQuery({
    queryKey: ["story_weeks", brandId, from, to],
    queryFn: async () => {
      const { data, error } = await supabase.from("story_week_plans").select("id, week_start_date, objective, days, created_at")
        .eq("brand_id", brandId).gte("week_start_date", from).lte("week_start_date", to).order("created_at", { ascending: true });
      if (error) throw error;
      // Se houver duas linhas para a mesma semana, vale a mais recente.
      const byWeek = {};
      for (const r of data || []) byWeek[r.week_start_date] = { ...r, days: r.days || {} };
      return byWeek;
    },
  });
}

export function useSaveStoryWeek(brandId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, weekStart, days, objective }) => {
      if (id) {
        const { error } = await supabase.from("story_week_plans").update({ days }).eq("id", id).eq("brand_id", brandId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("story_week_plans").insert({ brand_id: brandId, week_start_date: weekStart, objective: objective || "", days });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["story_weeks", brandId] });
      qc.invalidateQueries({ queryKey: ["story_week_plan", brandId] });
    },
  });
}

// Dia (AAAA-MM-DD) de cada story de uma semana.
export function storiesByDate(weeks) {
  const out = {};
  for (const [weekStart, row] of Object.entries(weeks || {})) {
    STORY_DAYS.forEach((d, i) => {
      const list = Array.isArray(row.days?.[d.key]) ? row.days[d.key] : [];
      if (list.length) out[addDays(weekStart, i)] = list;
    });
  }
  return out;
}

/* ---------- aniversários (brand_birthdays) ---------- */
export function useBirthdays(brandId) {
  return useQuery({
    queryKey: ["brand_birthdays_cal", brandId],
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("brand_birthdays").select("id, name, birth_day, birth_month").eq("brand_id", brandId);
      if (error) return [];
      return data || [];
    },
  });
}

export function birthdaysOn(list, iso) {
  const d = dateOf(iso);
  const day = d.getDate();
  const month = d.getMonth() + 1;
  const year = d.getFullYear();
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return (list || []).filter((b) => (b.birth_month === month && b.birth_day === day) || (!leap && month === 2 && day === 28 && b.birth_month === 2 && b.birth_day === 29));
}

/* ---------- planeamentos antigos ---------- */
export function useOldSchedulesCount(brandId) {
  return useQuery({
    queryKey: ["content_schedules_count", brandId],
    queryFn: async () => {
      const { count, error } = await supabase.from("content_schedules").select("id", { count: "exact", head: true }).eq("brand_id", brandId);
      if (error) return 0;
      return count || 0;
    },
  });
}

export function whatsappLink(phone, text) {
  const digits = String(phone || "").replace(/[^\d]/g, "");
  const base = digits ? `https://wa.me/${digits.length === 9 ? `351${digits}` : digits}` : "https://wa.me/";
  return `${base}?text=${encodeURIComponent(text)}`;
}
