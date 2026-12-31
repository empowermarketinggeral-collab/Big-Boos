// EMPOWER OS — avisa a cliente de que a marcação mudou (nova hora,
// profissional ou serviços). Chamado pela agenda da equipa (botão
// "Avisar a cliente" depois de arrastar ou editar uma marcação).
// Verify JWT: LIGADO.
//
// Segurança: primeiro confirma com a sessão de quem pede (userClient,
// RLS) que vê a marca e a marcação; só depois usa a service role para
// enviar. O canal é o da mensagem de confirmação da marca (se estiver
// ligada); senão WhatsApp, SMS ou email, por esta ordem, conforme o que
// a marca tem ligado e os dados da cliente.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function sendWhatsappText(admin, brandId, toPhone, body) {
  const { data: account } = await admin.from("whatsapp_accounts").select("provider, phone_number_id, twilio_account_sid, access_token_ref").eq("brand_id", brandId).maybeSingle();
  if (!account) throw new Error("Esta marca não tem WhatsApp ligado.");
  const { data: token } = await admin.rpc("vault_read_secret", { p_id: account.access_token_ref });
  if (!token) throw new Error("Não foi possível obter o token de acesso.");

  let { data: conversation } = await admin.from("whatsapp_conversations").select("id").eq("brand_id", brandId).eq("wa_contact_phone", toPhone).maybeSingle();
  if (!conversation) {
    const { data: created } = await admin.from("whatsapp_conversations").insert({ brand_id: brandId, wa_contact_phone: toPhone }).select("id").single();
    conversation = created;
  }

  let ok, msgId, errMsg;
  if (account.provider === "twilio") {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account.twilio_account_sid}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${btoa(`${account.twilio_account_sid}:${token}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ From: `whatsapp:${account.phone_number_id}`, To: `whatsapp:${toPhone}`, Body: body }),
    });
    const data = await res.json();
    ok = res.ok; msgId = data?.sid || null; errMsg = data?.message;
  } else {
    const res = await fetch(`https://graph.facebook.com/v20.0/${account.phone_number_id}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: toPhone, type: "text", text: { body } }),
    });
    const data = await res.json();
    ok = res.ok; msgId = data?.messages?.[0]?.id || null; errMsg = data?.error?.message;
  }

  await admin.from("whatsapp_messages").insert({
    brand_id: brandId, conversation_id: conversation.id, direction: "outbound",
    wa_message_id: msgId, type: "text", body, status: ok ? "sent" : "failed",
  });
  if (!ok) throw new Error(errMsg || "Falha ao enviar WhatsApp.");
}

async function sendSmsText(admin, brandId, toPhone, body, contactId) {
  const { data: account } = await admin.from("sms_accounts").select("account_sid, from_number, auth_token_ref").eq("brand_id", brandId).maybeSingle();
  if (!account) throw new Error("Esta marca não tem SMS ligado.");
  const { data: token } = await admin.rpc("vault_read_secret", { p_id: account.auth_token_ref });
  if (!token) throw new Error("Não foi possível obter o token de acesso.");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account.account_sid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${account.account_sid}:${token}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ From: account.from_number, To: toPhone, Body: body }),
  });
  const data = await res.json();
  await admin.from("sms_messages").insert({
    brand_id: brandId, contact_id: contactId || null, to_number: toPhone, body, direction: "outbound",
    provider_ref: data?.sid || null, status: res.ok ? "sent" : "failed",
  });
  if (!res.ok) throw new Error(data?.message || "Falha ao enviar SMS.");
}

async function sendEmail(admin, brandId, toEmail, subject, html, contactId) {
  const { data: domain } = await admin.from("email_domains").select("from_name, from_email, api_key_ref").eq("brand_id", brandId).maybeSingle();
  if (!domain) throw new Error("Esta marca não tem email ligado.");
  const { data: apiKey } = await admin.rpc("vault_read_secret", { p_id: domain.api_key_ref });
  if (!apiKey) throw new Error("Não foi possível obter a chave de envio.");
  const from = domain.from_name ? `${domain.from_name} <${domain.from_email}>` : domain.from_email;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: toEmail, subject, html }),
  });
  const data = await res.json();

  // email_sends.contact_id é obrigatório — sem contacto CRM ligado à
  // marcação (ex: cliente convidado, sem ficha), não há onde registar
  // o envio; envia-se na mesma, só não fica esse registo de tracking.
  if (contactId) {
    await admin.from("email_sends").insert({
      brand_id: brandId,
      contact_id: contactId,
      provider_ref: data?.id || null,
      status: res.ok ? "sent" : "failed",
      error: res.ok ? null : data?.message || data?.error || JSON.stringify(data),
      sent_at: res.ok ? new Date().toISOString() : null,
    });
  }
  if (!res.ok) throw new Error(data?.message || "Falha ao enviar email.");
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
  const { brandId, appointmentId } = payload || {};
  if (!UUID.test(String(brandId || "")) || !UUID.test(String(appointmentId || ""))) return json({ error: "Faltam a marca ou a marcação." }, 400);

  // 1) Quem pede vê esta marca e esta marcação (RLS).
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: brand } = await userClient.from("brands").select("id").eq("id", brandId).maybeSingle();
  if (!brand) return json({ error: "Sem acesso a esta marca." }, 403);
  const { data: mine } = await userClient.from("booking_appointments").select("id").eq("id", appointmentId).eq("brand_id", brandId).maybeSingle();
  if (!mine) return json({ error: "Marcação não encontrada nesta marca." }, 404);

  // 2) A partir daqui, service role.
  const admin = createClient(supabaseUrl, serviceRoleKey);
  const { data: appt } = await admin.from("booking_appointments").select("*, booking_services(name)").eq("id", appointmentId).eq("brand_id", brandId).maybeSingle();
  if (!appt) return json({ error: "Marcação não encontrada." }, 404);
  if (appt.status === "cancelled") return json({ error: "A marcação está desmarcada." }, 400);

  // Visita com várias partes: junta os serviços e usa a primeira hora.
  let parts = [appt];
  if (appt.visit_id) {
    const { data: all } = await admin.from("booking_appointments").select("*, booking_services(name)")
      .eq("brand_id", brandId).eq("visit_id", appt.visit_id).neq("status", "cancelled").order("starts_at");
    if (all?.length) parts = all;
  }
  const first = parts[0];
  const names = parts.flatMap((p) => [p.booking_services?.name, ...(Array.isArray(p.extra_services) ? p.extra_services.map((x) => x?.name) : [])]).filter(Boolean);
  const vars = {
    primeiro_nome: String(first.customer_name || "").trim().split(/\s+/)[0] || "",
    servico: names.join(" + ") || "a sua marcação",
    data: new Date(first.starts_at).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon", weekday: "long", day: "numeric", month: "long" }),
    hora: new Date(first.starts_at).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit" }),
  };
  const text = `Olá ${vars.primeiro_nome}, a sua marcação foi alterada: ${vars.servico}, ${vars.data} às ${vars.hora}. Se não lhe der jeito, responda a esta mensagem.`;

  // Canal: o da confirmação da marca, senão o primeiro que der.
  const [{ data: setting }, { data: wa }, { data: sms }, { data: mail }] = await Promise.all([
    admin.from("booking_reminder_settings").select("channel").eq("brand_id", brandId).eq("type", "confirmation").eq("enabled", true).maybeSingle(),
    admin.from("whatsapp_accounts").select("id").eq("brand_id", brandId).maybeSingle(),
    admin.from("sms_accounts").select("id").eq("brand_id", brandId).maybeSingle(),
    admin.from("email_domains").select("id").eq("brand_id", brandId).maybeSingle(),
  ]);
  const can = {
    whatsapp: !!wa && !!first.customer_phone,
    sms: !!sms && !!first.customer_phone,
    email: !!mail && !!first.customer_email,
  };
  const channel = setting?.channel && can[setting.channel] ? setting.channel : ["whatsapp", "sms", "email"].find((ch) => can[ch]);
  if (!channel) return json({ error: "Sem forma de avisar: falta um canal ligado ou o contacto da cliente." }, 400);

  try {
    if (channel === "whatsapp") await sendWhatsappText(admin, brandId, first.customer_phone, text);
    if (channel === "sms") await sendSmsText(admin, brandId, first.customer_phone, text, first.contact_id);
    if (channel === "email") await sendEmail(admin, brandId, first.customer_email, "A sua marcação foi alterada", text, first.contact_id);
  } catch (err) {
    return json({ error: String(err?.message || err) }, 502);
  }
  return json({ ok: true, channel });
});
