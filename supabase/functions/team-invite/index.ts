// EMPOWER OS — Equipa e acessos: convidar e gerir pessoas dentro do Big Boss.
//
//   POST { action: "invite", name, email, kind, brandIds?, allBrands?, agencyId? }
//   POST { action: "update", userId, kind, brandIds?, allBrands?, name? }
//   POST { action: "resend", userId }
//   POST { action: "remove", userId }
//
// kind: "admin" (administra a agência), "equipa" (equipa da agência),
// "cliente" (só vê as marcas escolhidas).
//
// Quem pode: admin_geral (qualquer agência) e agencia_admin (só a sua).
// O convite usa o email de convite do Supabase Auth: a pessoa abre o link,
// entra no Big Boss e escolhe a palavra-passe. A linha em profiles é criada
// aqui com a service role. O limite de utilizadores do plano continua a ser
// imposto pelo trigger da migração 58. Precisa da migração 120.
//
// "Verify JWT" LIGADO.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

const appBase = () => {
  const raw = String(Deno.env.get("APP_URL") || "https://big-boos.vercel.app").trim();
  try { return new URL(raw).origin; } catch { return "https://big-boos.vercel.app"; }
};

const UUID = /^[0-9a-f-]{36}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CLIENT_ROLES = ["aprovador_marca", "agencia_aprovador"];
const TEAM_ROLES = ["membro", "agencia_membro"];
const ADMIN_ROLES = ["admin_geral", "agencia_admin"];

// Papel guardado em profiles a partir do tipo escolhido e da agência.
function roleFor(kind, isRoot) {
  if (kind === "cliente") return isRoot ? "aprovador_marca" : "agencia_aprovador";
  if (kind === "equipa") return isRoot ? "membro" : "agencia_membro";
  if (kind === "admin") return isRoot ? "admin_geral" : "agencia_admin";
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  let body = {};
  try { body = await req.json(); } catch { return json({ error: "Corpo do pedido inválido." }, 400); }
  const action = String(body?.action || "");

  // 1. Quem está a pedir (pela sessão do próprio pedido).
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: auth } = await userClient.auth.getUser();
  if (!auth?.user) return json({ error: "Sem sessão." }, 401);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: me } = await admin.from("profiles").select("id, role, agency_id").eq("id", auth.user.id).maybeSingle();
  if (!me || !ADMIN_ROLES.includes(me.role)) return json({ error: "Só quem administra a agência pode gerir acessos." }, 403);
  const isBoss = me.role === "admin_geral";

  const getAgency = async (id) => {
    if (!id || !UUID.test(id)) return null;
    const { data } = await admin.from("agencies").select("id, name, is_root").eq("id", id).maybeSingle();
    return data;
  };

  // Marcas pedidas têm de ser todas desta agência.
  const checkBrands = async (agencyId, ids) => {
    const list = [...new Set((Array.isArray(ids) ? ids : []).map(String).filter((x) => UUID.test(x)))];
    if (list.length === 0) return [];
    const { data } = await admin.from("brands").select("id").eq("agency_id", agencyId).in("id", list);
    if ((data || []).length !== list.length) return null;
    return list;
  };

  // Uma pessoa está ao alcance de quem pede?
  const inScope = async (target) => {
    if (!target) return false;
    if (isBoss) return true;
    if (["admin_geral", "membro", "aprovador_marca"].includes(target.role) && target.agency_id !== me.agency_id) return false;
    if (target.agency_id === me.agency_id) return true;
    if (CLIENT_ROLES.includes(target.role) && (target.brand_ids || []).length) {
      const { data } = await admin.from("brands").select("id").eq("agency_id", me.agency_id).in("id", target.brand_ids);
      return (data || []).length > 0;
    }
    return false;
  };

  // Calcula role/brand_ids/team_brand_ids a partir do pedido.
  const accessFor = async (agency, kind, brandIds, allBrands) => {
    const role = roleFor(kind, !!agency.is_root);
    if (!role) return { error: "Escolhe o que esta pessoa é." };
    if (role === "admin_geral" && !isBoss) return { error: "Só a Biamelo pode criar administradores da plataforma." };
    if (kind === "cliente") {
      const list = await checkBrands(agency.id, brandIds);
      if (list === null) return { error: "Há marcas que não são desta agência." };
      if (list.length === 0) return { error: "Escolhe pelo menos uma marca para a cliente." };
      return { role, brand_ids: list, team_brand_ids: null };
    }
    if (kind === "equipa" && !allBrands) {
      const list = await checkBrands(agency.id, brandIds);
      if (list === null) return { error: "Há marcas que não são desta agência." };
      if (list.length === 0) return { error: "Escolhe as marcas ou liga “Todas as marcas da agência”." };
      return { role, brand_ids: [], team_brand_ids: list };
    }
    return { role, brand_ids: [], team_brand_ids: null };
  };

  const friendly = (message) => {
    const m = String(message || "");
    if (/Limite de utilizadores/i.test(m)) return m;
    if (/rate limit|too many/i.test(m)) return "Foram enviados demasiados emails seguidos. Tenta daqui a uns minutos.";
    return m || "Não foi possível concluir.";
  };

  const sendInvite = async (email, name) => {
    return await admin.auth.admin.inviteUserByEmail(email, { data: { name }, redirectTo: `${appBase()}/` });
  };
  // Para quem já tem conta no Supabase Auth: email para escolher a palavra-passe.
  const sendPasswordEmail = async (email) => {
    const anon = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
    return await anon.auth.resetPasswordForEmail(email, { redirectTo: `${appBase()}/` });
  };

  // ---------------- convidar ----------------
  if (action === "invite") {
    const name = String(body?.name || "").trim().slice(0, 120);
    const email = String(body?.email || "").trim().toLowerCase();
    if (!name) return json({ error: "Falta o nome." }, 400);
    if (!EMAIL.test(email)) return json({ error: "O email não parece válido." }, 400);

    const agency = await getAgency(isBoss ? String(body?.agencyId || me.agency_id || "") : me.agency_id);
    if (!agency) return json({ error: "Escolhe a agência." }, 400);

    const access = await accessFor(agency, String(body?.kind || ""), body?.brandIds, !!body?.allBrands);
    if (access.error) return json({ error: access.error }, 400);

    const { data: already } = await admin.from("profiles").select("id").ilike("email", email.replace(/[%_\\]/g, "\\$&")).limit(1);
    if (already && already.length) return json({ error: "Esta pessoa já tem acesso ao Big Boss. Usa “Mudar acesso” na lista." }, 409);

    // Já existe no Supabase Auth sem perfil (ex.: conta da app das clientes)?
    const { data: existingId } = await admin.rpc("team_auth_user_id", { p_email: email });
    let userId = existingId || null;
    let created = false;
    if (!userId) {
      const { data: inv, error: invErr } = await sendInvite(email, name);
      if (invErr || !inv?.user) return json({ error: friendly(invErr?.message) }, 400);
      userId = inv.user.id;
      created = true;
    }

    const { error: profErr } = await admin.from("profiles").insert({
      id: userId, name, email, role: access.role, agency_id: agency.id,
      brand_ids: access.brand_ids, team_brand_ids: access.team_brand_ids,
    });
    if (profErr) {
      if (created) await admin.auth.admin.deleteUser(userId);
      return json({ error: friendly(profErr.message) }, 400);
    }
    if (!created) {
      const { error: mailErr } = await sendPasswordEmail(email);
      if (mailErr) return json({ ok: true, warning: "O acesso foi criado, mas o email não saiu. Usa “Reenviar” mais tarde." });
    }
    return json({ ok: true, userId });
  }

  // As outras ações são sobre uma pessoa que já existe.
  const userId = String(body?.userId || "");
  if (!UUID.test(userId)) return json({ error: "Falta a pessoa." }, 400);
  const { data: target } = await admin.from("profiles").select("id, name, email, role, agency_id, brand_ids").eq("id", userId).maybeSingle();
  if (!(await inScope(target))) return json({ error: "Sem acesso a esta pessoa." }, 403);
  if (target.role === "admin_geral" && !isBoss) return json({ error: "Sem acesso a esta pessoa." }, 403);

  // ---------------- mudar acesso ----------------
  if (action === "update") {
    if (userId === me.id) return json({ error: "Não podes mudar o teu próprio acesso." }, 400);
    const agency = await getAgency(target.agency_id || me.agency_id);
    if (!agency) return json({ error: "Esta pessoa não tem agência." }, 400);
    const access = await accessFor(agency, String(body?.kind || ""), body?.brandIds, !!body?.allBrands);
    if (access.error) return json({ error: access.error }, 400);
    const patch = { role: access.role, brand_ids: access.brand_ids, team_brand_ids: access.team_brand_ids, agency_id: agency.id };
    const name = String(body?.name || "").trim().slice(0, 120);
    if (name) patch.name = name;
    const { error } = await admin.from("profiles").update(patch).eq("id", userId);
    if (error) return json({ error: friendly(error.message) }, 400);
    return json({ ok: true });
  }

  // ---------------- reenviar convite ----------------
  if (action === "resend") {
    const email = String(target.email || "").trim();
    if (!EMAIL.test(email)) return json({ error: "Esta pessoa não tem email." }, 400);
    const { error: invErr } = await sendInvite(email, target.name || "");
    if (invErr) {
      const { error: mailErr } = await sendPasswordEmail(email);
      if (mailErr) return json({ error: friendly(mailErr.message) }, 400);
    }
    return json({ ok: true });
  }

  // ---------------- tirar acesso ----------------
  if (action === "remove") {
    if (userId === me.id) return json({ error: "Não podes tirar o teu próprio acesso." }, 400);
    const { error } = await admin.from("profiles").delete().eq("id", userId);
    if (error) return json({ error: friendly(error.message) }, 400);
    // Se não usa a app das clientes, a conta deixa de existir (não volta a entrar).
    const { data: portal } = await admin.from("client_accounts").select("user_id").eq("user_id", userId).limit(1);
    if (!portal || portal.length === 0) await admin.auth.admin.deleteUser(userId);
    return json({ ok: true });
  }

  return json({ error: "Ação desconhecida." }, 400);
});
