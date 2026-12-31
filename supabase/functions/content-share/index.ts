// EMPOWER OS — página da cliente para aprovar conteúdos, sem login
// (/aprovar/<token>). Verify JWT: DESLIGADO — a segurança vem do token
// (um por marca, só a equipa o lê em content_share_links).
//
// Ações (POST, corpo JSON):
//   { action: "view", token }
//   { action: "decide", token, kind: "content"|"script"|"oldscript", id,
//     decision: "approved"|"rejected", name, comment?, pins?: [{ media, x, y, text }] }
//
// Mostra só o que espera pela cliente (publicações, roteiros e roteiros
// antigos) e o que ela já aprovou. Ao aprovar uma publicação, e se a marca
// tiver o Metricool ligado com "Agendar sozinho", agenda-a logo na data
// do calendário. A equipa recebe um aviso no sino (área conteudos).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CLIENT_COMMENTS_PER_CONTENT = 100;
const TYPE_LABELS = { post: "Publicação", carrossel: "Carrossel", reel: "Reel" };

const API = "https://app.metricool.com/api";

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

// Agenda no Metricool (mesma lógica da função metricool).
async function scheduleInMetricool(admin, brandId, contentId) {
  const [{ data: settings }, { data: content }] = await Promise.all([
    admin.from("content_settings").select("*").eq("brand_id", brandId).maybeSingle(),
    admin.from("contents").select("*").eq("id", contentId).eq("brand_id", brandId).maybeSingle(),
  ]);
  if (!content || !settings?.auto_schedule || !settings?.metricool_blog_id || !settings?.metricool_user_id) return;
  const token = await loadToken(admin, brandId);
  if (!token) return;
  const { post, problem } = buildPost(content, settings);
  if (problem) {
    await admin.from("contents").update({ metricool_status: "error", metricool_error: problem }).eq("id", contentId);
    return;
  }
  if (content.metricool_post_id) await removeRemote(token, settings, content.metricool_post_id);
  const r = await mc(token, "POST", "/v2/scheduler/posts", { blogId: settings.metricool_blog_id, userId: settings.metricool_user_id }, post);
  if (!r.ok) {
    await admin.from("contents").update({ metricool_status: "error", metricool_error: mcError(r, "O Metricool não aceitou o conteúdo.").slice(0, 500), metricool_post_id: null, metricool_uuid: null }).eq("id", contentId);
    return;
  }
  const saved = r.data?.data ?? r.data ?? {};
  await admin.from("contents").update({
    metricool_post_id: saved.id != null ? String(saved.id) : null, metricool_uuid: saved.uuid != null ? String(saved.uuid) : null,
    metricool_status: "scheduled", metricool_error: null, approval_status: "scheduled",
  }).eq("id", contentId);
}

async function loadLink(admin, token) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{32,200}$/.test(token)) return null;
  const { data: link } = await admin.from("content_share_links").select("brand_id").eq("token", token).maybeSingle();
  if (!link) return null;
  const { data: settings } = await admin.from("content_settings").select("link_approval").eq("brand_id", link.brand_id).maybeSingle();
  if (settings && settings.link_approval === false) return null;
  return link;
}

async function notifyTeam(admin, brandId, message) {
  try {
    await admin.rpc("content_notify_team", { p_brand: brandId, p_message: message.slice(0, 500) });
  } catch (err) {
    console.error("content-share: não foi possível avisar a equipa", String(err?.message || err));
  }
}

const cleanName = (v) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
const safeUrls = (list) => (Array.isArray(list) ? list : []).filter((u) => typeof u === "string" && /^https?:\/\//.test(u)).slice(0, 20);

function lisbonToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function daysAgoIso(iso, days) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

async function view(admin, brandId) {
  const today = lisbonToday();
  const fromDate = daysAgoIso(today, 7);
  const { data: brand } = await admin.from("brands").select("name, logo_url, booking_style").eq("id", brandId).maybeSingle();
  const cols = "id, type, platform, title, approval_status, scheduled_date, scheduled_time, caption, media_urls, script, script_status, decided_at, client_note";
  const [{ data: pending }, { data: scripts }, { data: approved }, { data: oldScripts }] = await Promise.all([
    admin.from("contents").select(cols).eq("brand_id", brandId).eq("approval_status", "pending")
      .or(`scheduled_date.is.null,scheduled_date.gte.${fromDate}`).order("scheduled_date", { ascending: true, nullsFirst: false }).limit(60),
    admin.from("contents").select(cols).eq("brand_id", brandId).eq("script_status", "pending").neq("approval_status", "pending")
      .order("scheduled_date", { ascending: true, nullsFirst: false }).limit(40),
    admin.from("contents").select(cols).eq("brand_id", brandId).in("approval_status", ["approved", "scheduled", "published"])
      .gte("scheduled_date", fromDate).order("scheduled_date", { ascending: true }).limit(40),
    admin.from("scripts").select("id, title, content, status, created_at").eq("brand_id", brandId).eq("status", "pending").order("created_at", { ascending: true }).limit(40),
  ]);

  const ids = [...(pending || []), ...(scripts || [])].map((x) => x.id);
  const { data: comments } = ids.length
    ? await admin.from("content_comments").select("content_id, author_kind, author_name, body, pin, created_at").in("content_id", ids).order("created_at", { ascending: true }).limit(500)
    : { data: [] };

  const item = (row, kind) => ({
    kind,
    id: row.id,
    type: TYPE_LABELS[row.type] || "Publicação",
    isVideo: row.type === "reel",
    title: row.title || "Sem título",
    platforms: row.platform || [],
    date: row.scheduled_date,
    time: row.scheduled_time ? String(row.scheduled_time).slice(0, 5) : null,
    caption: kind === "script" ? "" : row.caption || "",
    media: kind === "script" ? [] : safeUrls(row.media_urls),
    script: row.script || "",
    comments: (comments || []).filter((c) => c.content_id === row.id).map((c) => ({
      fromClient: c.author_kind === "client", name: c.author_name || "", body: c.body, pin: c.pin || null, createdAt: c.created_at,
    })),
  });

  return {
    brand: { name: brand?.name || "", logoUrl: brand?.booking_style?.logoUrl || brand?.logo_url || null, accent: brand?.booking_style?.accentColor || null },
    pending: [
      ...(pending || []).map((r) => item(r, "content")),
      ...(scripts || []).map((r) => item(r, "script")),
      ...(oldScripts || []).map((s) => ({ kind: "oldscript", id: s.id, type: "Roteiro", isVideo: true, title: s.title || "Roteiro", platforms: [], date: null, time: null, caption: "", media: [], script: s.content || "", comments: [] })),
    ],
    approved: (approved || []).map((r) => ({ id: r.id, title: r.title || "Sem título", type: TYPE_LABELS[r.type] || "Publicação", date: r.scheduled_date, time: r.scheduled_time ? String(r.scheduled_time).slice(0, 5) : null, status: r.approval_status })),
  };
}

// Limite de tentativas (migrações 127 e 128). Se a migração ainda não
// correu, deixa passar (falha aberta).
async function withinLimit(admin, key, windowSeconds, max) {
  const { data, error } = await admin.rpc("rate_limit_hit", { p_key: key, p_window_seconds: windowSeconds, p_max: max });
  if (error) return true;
  return data !== false;
}

function requestIp(req) {
  const forwarded = req.headers.get("x-forwarded-for") || "";
  return forwarded.split(",")[0].trim() || req.headers.get("cf-connecting-ip") || "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  let body;
  try { body = await req.json(); } catch { return json({ error: "Pedido inválido." }, 400); }

  const admin = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  // Até 120 pedidos em 10 minutos por endereço: impede tentar ligações ao calhas.
  const ip = requestIp(req);
  if (ip && !(await withinLimit(admin, `share:content:${ip}`, 600, 120))) return json({ error: "Demasiados pedidos seguidos. Tente outra vez daqui a uns minutos." }, 429);
  const link = await loadLink(admin, body?.token);
  if (!link) return json({ error: "Esta ligação não existe ou foi desativada." }, 404);
  const brandId = link.brand_id;

  if (body.action === "view") return json(await view(admin, brandId));

  if (body.action !== "decide") return json({ error: "Ação desconhecida." }, 400);
  const id = String(body.id || "");
  if (!UUID.test(id)) return json({ error: "Conteúdo inválido." }, 400);
  if (body.decision !== "approved" && body.decision !== "rejected") return json({ error: "Decisão inválida." }, 400);
  const name = cleanName(body.name);
  if (name.length < 2) return json({ error: "Escreva o seu nome." }, 400);
  const text = String(body.comment ?? "").trim().slice(0, 2000);
  const pins = (Array.isArray(body.pins) ? body.pins : []).slice(0, 20).map((p, i) => ({
    media: Number.isInteger(p?.media) && p.media >= 0 && p.media < 20 ? p.media : 0,
    x: Math.min(1, Math.max(0, Number(p?.x) || 0)),
    y: Math.min(1, Math.max(0, Number(p?.y) || 0)),
    n: i + 1,
    text: String(p?.text ?? "").trim().slice(0, 1000),
  }));
  if (body.decision === "rejected" && !text && !pins.some((p) => p.text)) return json({ error: "Diga-nos o que mudar." }, 400);
  const verb = body.decision === "approved" ? "aprovou" : "pediu alterações a";

  // Roteiro antigo (tabela scripts).
  if (body.kind === "oldscript") {
    const { data: s } = await admin.from("scripts").select("id, title, status").eq("id", id).eq("brand_id", brandId).maybeSingle();
    if (!s || s.status !== "pending") return json({ error: "Este roteiro já não está à espera de aprovação." }, 409);
    const { error } = await admin.from("scripts").update({ status: body.decision, client_note: text || null }).eq("id", id);
    if (error) return json({ error: "Não foi possível guardar a decisão." }, 500);
    await notifyTeam(admin, brandId, `${name} ${verb} o roteiro «${s.title}».${text ? ` ${text}` : ""}`);
    return json({ ok: true });
  }

  const { data: content } = await admin.from("contents").select("id, title, approval_status, script_status").eq("id", id).eq("brand_id", brandId).maybeSingle();
  if (!content) return json({ error: "Conteúdo não encontrado." }, 404);
  const isScript = body.kind === "script";
  if (isScript ? content.script_status !== "pending" : content.approval_status !== "pending") {
    return json({ error: "Este conteúdo já não está à espera de aprovação." }, 409);
  }

  const { count } = await admin.from("content_comments").select("id", { count: "exact", head: true }).eq("content_id", id).eq("author_kind", "client");
  if ((count || 0) + pins.length + (text ? 1 : 0) > MAX_CLIENT_COMMENTS_PER_CONTENT) return json({ error: "Limite de comentários atingido. Fale diretamente com a equipa." }, 429);

  const rpc = isScript
    ? await admin.rpc("content_apply_script_decision", { p_id: id, p_status: body.decision, p_note: text || null })
    : await admin.rpc("content_apply_decision", { p_id: id, p_status: body.decision, p_note: text || null, p_name: name });
  if (rpc.error) return json({ error: "Não foi possível guardar a decisão." }, 500);

  const rows = [];
  for (const p of pins) rows.push({ brand_id: brandId, content_id: id, author_kind: "client", author_name: name, body: p.text || `Marca ${p.n}`, pin: { media: p.media, x: p.x, y: p.y, n: p.n } });
  if (text) rows.push({ brand_id: brandId, content_id: id, author_kind: "client", author_name: name, body: text, pin: null });
  if (rows.length) await admin.from("content_comments").insert(rows);

  const title = content.title || "Conteúdo";
  await notifyTeam(admin, brandId, `${name} ${verb} ${isScript ? "o roteiro " : ""}«${title}».${text ? ` ${text}` : ""}`);

  if (!isScript && body.decision === "approved") {
    try { await scheduleInMetricool(admin, brandId, id); } catch (err) { console.error("content-share: Metricool", String(err?.message || err)); }
  }
  return json({ ok: true });
});
