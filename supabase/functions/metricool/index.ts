// EMPOWER OS — ligação ao Metricool (Conteúdo → Configurar e calendário).
// Verify JWT: LIGADO.
//
// Ações (POST, corpo JSON):
//   { action: "connect",    brandId, userId, token }  guarda a chave no Vault e devolve as marcas do Metricool
//   { action: "brands",     brandId }                 marcas do Metricool da conta ligada
//   { action: "choose",     brandId, blogId }         escolhe a marca do Metricool para esta marca
//   { action: "disconnect", brandId }
//   { action: "schedule",   brandId, contentId }      agenda (ou volta a agendar) um conteúdo aprovado
//   { action: "unschedule", brandId, contentId }      retira o conteúdo do Metricool
//
// Segurança: primeiro confirma com a sessão de quem pede (userClient, RLS)
// que vê a marca e o conteúdo; ligar/escolher/desligar/retirar só a equipa
// (can_manage_brand). Só depois usa a service role. A chave do Metricool
// fica no Vault (content_metricool_secrets), nunca volta ao browser.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const API = "https://app.metricool.com/api";
const NETWORK_KEYS = { instagram: "instagram", facebook: "facebook", tiktok: "tiktok", youtube: "youtube", threads: "threads", linkedinCompany: "linkedin", linkedin: "linkedin", twitter: "twitter", pinterest: "pinterest", gmb: "gmb", bluesky: "bluesky" };

async function mc(token, method, path, params, body) {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${API}${path}${qs ? `?${qs}` : ""}`, {
    method,
    headers: { "X-Mc-Auth": token, "Content-Type": "application/json", Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { ok: res.ok, status: res.status, data };
}

function mcError(r, fallback) {
  if (r.status === 401 || r.status === 403) return "O Metricool recusou a chave. Confirme o código de acesso (API) e o número de utilizador.";
  const d = r.data;
  const msg = (d && typeof d === "object" && (d.message || d.error || d.detail)) || (typeof d === "string" ? d.slice(0, 300) : "");
  return msg ? `${fallback} (${msg})` : fallback;
}

function profilesFrom(data) {
  const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
  return list
    .filter((p) => p && (p.id != null || p.blogId != null))
    .map((p) => {
      const networks = new Set();
      for (const [key, net] of Object.entries(NETWORK_KEYS)) if (p[key]) networks.add(net);
      return { id: String(p.id ?? p.blogId), name: String(p.label || p.title || p.name || `Marca ${p.id ?? p.blogId}`).slice(0, 120), networks: [...networks] };
    });
}

async function loadToken(admin, brandId) {
  const { data: secret } = await admin.from("content_metricool_secrets").select("token_ref").eq("brand_id", brandId).maybeSingle();
  if (!secret?.token_ref) return null;
  const { data: token } = await admin.rpc("vault_read_secret", { p_id: secret.token_ref });
  return token || null;
}

function lisbonNowParts() {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// O que o Metricool precisa para cada rede, a partir do tipo do conteúdo.
function buildPost(content, settings) {
  const time = String(content.scheduled_time || settings?.default_time || "18:00").slice(0, 5);
  const dateTime = `${content.scheduled_date}T${time}:00`;
  const media = (content.media_urls || []).filter((u) => typeof u === "string" && /^https:\/\//.test(u));
  const isVideo = (u) => /\.(mp4|mov|webm)(\?|$)/i.test(u);
  const hasVideo = media.some(isVideo);
  const kind = content.type === "reel" ? "REEL" : "POST";
  const networks = (content.platform || []).filter((n) => ["instagram", "facebook", "tiktok", "linkedin", "threads", "youtube"].includes(n));

  const post = {
    publicationDate: { dateTime, timezone: "Europe/Lisbon" },
    text: content.caption || "",
    providers: networks.map((network) => ({ network })),
    media,
    autoPublish: true,
    draft: false,
    shortener: false,
    firstCommentText: "",
    descendants: [],
    hasNotReadNotes: false,
    mediaAltText: [],
  };
  if (networks.includes("instagram")) post.instagramData = { type: kind, showReelOnFeed: true };
  if (networks.includes("facebook")) post.facebookData = { type: kind };
  if (networks.includes("tiktok")) post.tiktokData = { privacyOption: "PUBLIC_TO_EVERYONE" };
  if (networks.includes("linkedin")) post.linkedinData = { type: "post", previewIncluded: true, publishImagesAsPDF: false };
  if (networks.includes("threads")) post.threadsData = {};
  if (networks.includes("youtube")) post.youtubeData = { title: String(content.title || "Vídeo").slice(0, 100), type: "short", privacy: "public", madeForKids: false };

  let problem = null;
  if (!content.scheduled_date) problem = "Falta a data no calendário.";
  else if (`${content.scheduled_date}T${time}` <= lisbonNowParts()) problem = "A data e a hora já passaram. Mude o dia no calendário.";
  else if (!networks.length) problem = "Escolha pelo menos uma rede no conteúdo.";
  else if ((networks.includes("instagram") || networks.includes("tiktok")) && !media.length) problem = "O Instagram e o TikTok precisam de imagem ou vídeo.";
  else if ((kind === "REEL" || networks.includes("youtube")) && !hasVideo) problem = "Reels e YouTube precisam de um vídeo.";
  return { post, problem };
}

async function removeRemote(token, settings, postId) {
  if (!postId) return { ok: true };
  const r = await mc(token, "DELETE", `/v2/scheduler/posts/${encodeURIComponent(postId)}`, { blogId: settings.metricool_blog_id, userId: settings.metricool_user_id });
  return { ok: r.ok || r.status === 404, r };
}

async function schedule(admin, brandId, contentId) {
  const [{ data: settings }, { data: content }] = await Promise.all([
    admin.from("content_settings").select("*").eq("brand_id", brandId).maybeSingle(),
    admin.from("contents").select("*").eq("id", contentId).eq("brand_id", brandId).maybeSingle(),
  ]);
  if (!content) return { status: 404, body: { error: "Conteúdo não encontrado." } };
  if (!["approved", "scheduled"].includes(content.approval_status)) return { status: 400, body: { error: "Só se agenda depois de aprovado." } };
  if (!settings?.metricool_blog_id || !settings?.metricool_user_id) return { status: 400, body: { error: "Ligue o Metricool em Conteúdo, Configurar." } };
  const token = await loadToken(admin, brandId);
  if (!token) return { status: 400, body: { error: "Ligue o Metricool em Conteúdo, Configurar." } };

  const { post, problem } = buildPost(content, settings);
  if (problem) {
    await admin.from("contents").update({ metricool_status: "error", metricool_error: problem }).eq("id", contentId);
    return { status: 400, body: { error: problem } };
  }

  // Volta a agendar: retira o anterior e cria de novo (a data ou o texto podem ter mudado).
  if (content.metricool_post_id) await removeRemote(token, settings, content.metricool_post_id);

  const r = await mc(token, "POST", "/v2/scheduler/posts", { blogId: settings.metricool_blog_id, userId: settings.metricool_user_id }, post);
  if (!r.ok) {
    const error = mcError(r, "O Metricool não aceitou o conteúdo.");
    await admin.from("contents").update({ metricool_status: "error", metricool_error: error.slice(0, 500), metricool_post_id: null, metricool_uuid: null }).eq("id", contentId);
    return { status: 502, body: { error } };
  }
  const saved = r.data?.data ?? r.data ?? {};
  const postId = saved.id != null ? String(saved.id) : null;
  const postUuid = saved.uuid != null ? String(saved.uuid) : null;
  await admin.from("contents").update({
    metricool_post_id: postId, metricool_uuid: postUuid, metricool_status: "scheduled", metricool_error: null,
    approval_status: "scheduled",
  }).eq("id", contentId);
  return { status: 200, body: { ok: true, postId } };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) return json({ error: "Sem sessão." }, 401);

  let payload;
  try { payload = await req.json(); } catch { return json({ error: "Pedido inválido." }, 400); }
  const { action, brandId } = payload || {};
  if (!UUID.test(String(brandId || ""))) return json({ error: "Falta a marca." }, 400);

  // 1) Quem pede vê esta marca (RLS); a equipa pode mexer na ligação.
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: brand } = await userClient.from("brands").select("id").eq("id", brandId).maybeSingle();
  if (!brand) return json({ error: "Sem acesso a esta marca." }, 403);
  const { data: isTeam } = await userClient.rpc("can_manage_brand", { target_brand: brandId });

  let contentId = null;
  if (action === "schedule" || action === "unschedule") {
    contentId = String(payload.contentId || "");
    if (!UUID.test(contentId)) return json({ error: "Falta o conteúdo." }, 400);
    const { data: mine } = await userClient.from("contents").select("id").eq("id", contentId).eq("brand_id", brandId).maybeSingle();
    if (!mine) return json({ error: "Conteúdo não encontrado nesta marca." }, 404);
  }
  if (["connect", "brands", "choose", "disconnect", "unschedule"].includes(action) && !isTeam) {
    return json({ error: "Só a equipa pode fazer isto." }, 403);
  }

  // 2) A partir daqui, service role.
  const admin = createClient(supabaseUrl, serviceRoleKey);

  if (action === "connect") {
    const userId = String(payload.userId || "").trim();
    const token = String(payload.token || "").trim();
    if (!/^\d{1,20}$/.test(userId)) return json({ error: "O número de utilizador do Metricool só tem algarismos." }, 400);
    if (token.length < 10 || token.length > 300 || /\s/.test(token)) return json({ error: "O código de acesso não parece certo." }, 400);
    const r = await mc(token, "GET", "/admin/simpleProfiles", { userId });
    if (!r.ok) return json({ error: mcError(r, "Não foi possível ligar ao Metricool.") }, 400);
    const profiles = profilesFrom(r.data);
    if (!profiles.length) return json({ error: "Esta conta do Metricool não tem marcas." }, 400);

    const { data: ref, error: vaultError } = await admin.rpc("vault_upsert_secret", { p_name: `metricool_token_${brandId}`, p_secret: token });
    if (vaultError || !ref) return json({ error: "Não foi possível guardar a chave." }, 500);
    await admin.from("content_metricool_secrets").upsert({ brand_id: brandId, token_ref: ref, updated_at: new Date().toISOString() });
    const only = profiles.length === 1 ? profiles[0] : null;
    await admin.from("content_settings").upsert({
      brand_id: brandId, metricool_user_id: userId,
      metricool_blog_id: only ? only.id : null, metricool_blog_name: only ? only.name : null,
      metricool_networks: only ? only.networks : [],
      metricool_connected_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
    return json({ ok: true, profiles, chosen: only?.id || null });
  }

  const { data: settings } = await admin.from("content_settings").select("*").eq("brand_id", brandId).maybeSingle();

  if (action === "brands" || action === "choose") {
    const token = await loadToken(admin, brandId);
    if (!token || !settings?.metricool_user_id) return json({ error: "Ligue primeiro a conta do Metricool." }, 400);
    const r = await mc(token, "GET", "/admin/simpleProfiles", { userId: settings.metricool_user_id });
    if (!r.ok) return json({ error: mcError(r, "Não foi possível ler as marcas do Metricool.") }, 502);
    const profiles = profilesFrom(r.data);
    if (action === "brands") return json({ ok: true, profiles, chosen: settings.metricool_blog_id || null });
    const chosen = profiles.find((p) => p.id === String(payload.blogId || ""));
    if (!chosen) return json({ error: "Essa marca não existe nesta conta do Metricool." }, 400);
    await admin.from("content_settings").update({
      metricool_blog_id: chosen.id, metricool_blog_name: chosen.name, metricool_networks: chosen.networks, updated_at: new Date().toISOString(),
    }).eq("brand_id", brandId);
    return json({ ok: true, chosen: chosen.id });
  }

  if (action === "disconnect") {
    await admin.from("content_metricool_secrets").delete().eq("brand_id", brandId);
    await admin.from("content_settings").update({
      metricool_user_id: null, metricool_blog_id: null, metricool_blog_name: null, metricool_networks: [], metricool_connected_at: null, updated_at: new Date().toISOString(),
    }).eq("brand_id", brandId);
    return json({ ok: true });
  }

  if (action === "schedule") {
    const out = await schedule(admin, brandId, contentId);
    return json(out.body, out.status);
  }

  if (action === "unschedule") {
    const { data: content } = await admin.from("contents").select("id, approval_status, metricool_post_id").eq("id", contentId).eq("brand_id", brandId).maybeSingle();
    if (!content) return json({ error: "Conteúdo não encontrado." }, 404);
    const token = await loadToken(admin, brandId);
    if (content.metricool_post_id && token && settings?.metricool_blog_id) {
      const { ok, r } = await removeRemote(token, settings, content.metricool_post_id);
      if (!ok) return json({ error: mcError(r, "O Metricool não deixou retirar o conteúdo.") }, 502);
    }
    await admin.from("contents").update({
      metricool_post_id: null, metricool_uuid: null, metricool_status: "removed", metricool_error: null,
      approval_status: content.approval_status === "scheduled" ? "approved" : content.approval_status,
    }).eq("id", contentId);
    return json({ ok: true });
  }

  return json({ error: "Ação desconhecida." }, 400);
});
