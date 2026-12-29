// EMPOWER OS: workshop "Ninguém percebe o que vendes" (Bia Melo, 16/2/2027).
// Pagamento no Stripe → CRM da marca Bia Melo → emails.
//
// Precisa de "Verify JWT" DESLIGADO. É chamada de duas formas:
//   1. Stripe (cabeçalho stripe-signature, verificado). Endpoint próprio, com
//      os eventos checkout.session.completed,
//      checkout.session.async_payment_succeeded (Multibanco) e charge.refunded.
//   2. pg_cron de 5 em 5 minutos, com a service role (migração 117): envia os
//      emails com data marcada, repete os que falharam e avisa do que falta.
//
// Edge Function Secrets:
//   WORKSHOP_STRIPE_WEBHOOK_SECRET  segredo (whsec_…) do endpoint
//   MEET_URL       link do Google Meet. Sem ele, os emails 3 e 4 esperam.
//   BOOKING_URL    agendamento da hora individual. Sem ele, 1b e 5b esperam.
//   MATERIAL_URL   material do workshop. Sem ele, o email 5 espera.
//   WORKSHOP_NOTIFY_EMAIL  para onde vão os avisos à Bia (por omissão, o
//                  "Responder para" do email da marca).
// Os emails saem pelo email ligado à marca Empower (módulo Email).
// São transacionais: não dependem do consentimento de marketing.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const BRAND_ID = "dfd749c2-73ab-4e0d-a68e-8b63388fa72f"; // Bia Melo
// A marca Bia Melo não tem email próprio: os emails saem pelo da Empower, em nome da Bia.
const EMAIL_BRAND_ID = "a3079b0a-9f31-445e-8226-5a90a561a856"; // Empower
const FROM_NAME = "Bia Melo";
// O metadata dos Payment Links não passa para a sessão: é o link que diz o bilhete.
// Os links de 16/2 substituem os de 2/2 (desativados); os antigos ficam por segurança.
const TICKETS = {
  plink_1Us1412KIRM9GY4lgNfyAtgz: "97",
  plink_1Us1452KIRM9GY4lnlVNaPwv: "147",
  plink_1UprWi2KIRM9GY4l23kq7QWI: "97",
  plink_1UprWo2KIRM9GY4lk0nUVWpo: "147",
};
const CAPACITY = { "97": 15, "147": 5 };
const TAG_WORKSHOP = "workshop-npov-2027-02";
const TAG_NEWSLETTER = "newsletter:ativo";
const TAG_BOOKED = "hora-marcada";
const SOURCE = "Stripe · página do workshop";

// Em janeiro e fevereiro a hora de Lisboa é igual à UTC.
const at = (iso) => Date.parse(`${iso}:00Z`);
const T = {
  prepare: at("2027-02-09T10:00"), prepareEnd: at("2027-02-10T10:00"),
  meetAlert: at("2027-02-13T10:00"),
  link: at("2027-02-15T18:00"),
  materialAlert: at("2027-02-16T10:00"),
  soon: at("2027-02-16T17:00"), start: at("2027-02-16T18:00"), end: at("2027-02-16T21:00"),
  after: at("2027-02-17T10:00"), close: at("2027-02-24T10:00"),
};

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const nowIso = () => new Date(Date.now()).toISOString();
const str = (v, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const escapeLike = (v) => v.replace(/[\\%_]/g, (ch) => "\\" + ch);
const escapeHtml = (v) => String(v).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const secretUrl = (name) => {
  const v = (Deno.env.get(name) || "").trim();
  return /^https:\/\/\S+$/.test(v) ? v : "";
};
// Um erro da base de dados tem de parar o pedido: o Stripe volta a tentar.
const must = ({ data, error }, what) => {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
};

function safeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function validStripeSignature(rawBody, header, secret) {
  const parts = header.split(",").map((p) => p.trim().split("="));
  const timestamp = parts.find(([k]) => k === "t")?.[1];
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!secret || !timestamp || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${rawBody}`));
  const expected = Array.from(new Uint8Array(mac)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return signatures.some((s) => safeEqual(s, expected));
}

// ---------------------------------------------------------
// CRM
// ---------------------------------------------------------
async function addTag(admin, contactId, name) {
  const find = () => admin.from("tags").select("id").eq("brand_id", BRAND_ID).ilike("name", escapeLike(name)).maybeSingle();
  let tag = must(await find(), "Tag");
  if (!tag) {
    const created = await admin.from("tags").insert({ brand_id: BRAND_ID, name }).select("id").single();
    tag = created.error?.code === "23505" ? must(await find(), "Tag") : must(created, "Tag");
  }
  must(await admin.from("contact_tags").upsert(
    { brand_id: BRAND_ID, contact_id: contactId, tag_id: tag.id },
    { onConflict: "contact_id,tag_id", ignoreDuplicates: true },
  ), "Tag do contacto");
}

async function saveContact(admin, reg) {
  const byEmail = async () =>
    must(await admin.from("contacts").select("*").eq("brand_id", BRAND_ID).ilike("email", escapeLike(reg.email)).maybeSingle(), "Contacto");
  const byPhone = async () =>
    reg.phone ? must(await admin.from("contacts").select("*").eq("brand_id", BRAND_ID).eq("phone", reg.phone).maybeSingle(), "Contacto") : null;

  let contact = await byEmail();
  const phoneOwner = await byPhone();
  // Mesmo telemóvel mas outro email: é outra ficha (o telemóvel é único por marca).
  if (!contact && phoneOwner && !phoneOwner.email) contact = phoneOwner;
  const phoneFree = !phoneOwner || phoneOwner.id === contact?.id;

  const consent = {
    opted_in_email: true,
    custom_fields: {
      ...(contact?.custom_fields || {}),
      consentimento_email_data: reg.paid_at,
      consentimento_email_origem: "checkout Stripe workshop",
    },
  };

  if (!contact) {
    const created = await admin.from("contacts").insert({
      brand_id: BRAND_ID, name: reg.name, email: reg.email, phone: phoneFree ? reg.phone : null, source: SOURCE,
      ...(reg.newsletter ? consent : {}),
    }).select("*").single();
    return must(created, "Criar contacto");
  }
  // Já existia: completa o que falta, nunca apaga nem retira consentimentos.
  const patch = {};
  if (!contact.name || contact.name === "Sem nome") patch.name = reg.name;
  if (!contact.email) patch.email = reg.email;
  if (!contact.phone && reg.phone && phoneFree) patch.phone = reg.phone;
  if (reg.newsletter && !contact.opted_in_email) Object.assign(patch, consent);
  if (Object.keys(patch).length) must(await admin.from("contacts").update(patch).eq("id", contact.id), "Atualizar contacto");
  return contact;
}

async function createWonDeal(admin, reg, contactId) {
  const pipelines = must(await admin.from("pipelines").select("id, is_default").eq("brand_id", BRAND_ID), "Pipeline");
  const pipeline = pipelines.find((p) => p.is_default) || pipelines[0];
  if (!pipeline) throw new Error("A marca não tem pipeline.");
  const stages = must(await admin.from("pipeline_stages").select("id, is_won").eq("pipeline_id", pipeline.id), "Etapas");
  const won = stages.find((s) => s.is_won);
  if (!won) throw new Error("O pipeline não tem etapa de ganho.");
  const deal = must(await admin.from("deals").insert({
    brand_id: BRAND_ID, pipeline_id: pipeline.id, stage_id: won.id, contact_id: contactId,
    title: `Workshop Ninguém percebe o que vendes · bilhete ${reg.ticket} €`, value: reg.amount_eur, status: "won",
  }).select("id").single(), "Negócio");
  return deal.id;
}

async function bell(admin, message) {
  const brand = must(await admin.from("brands").select("agency_id").eq("id", BRAND_ID).maybeSingle(), "Marca");
  if (!brand?.agency_id) throw new Error("Marca Bia Melo não encontrada.");
  must(await admin.from("notifications").insert({ agency_id: brand.agency_id, brand_id: BRAND_ID, area: "crm", message }), "Aviso");
}

async function signupMessage(admin, reg) {
  const active = must(await admin.from("workshop_registrations").select("ticket").eq("status", "active"), "Contagem");
  const n97 = active.filter((r) => r.ticket === "97").length;
  const n147 = active.length - n97;
  const late = Date.parse(reg.paid_at) >= T.end ? " Atenção: pagou depois de o workshop acabar." : "";
  return `Nova inscrição: ${reg.name}, bilhete ${reg.ticket}, ${reg.email}, ${reg.phone || "sem telemóvel"}. `
    + `Vão ${active.length} de 20 (97: ${n97}/${CAPACITY["97"]} · 147: ${n147}/${CAPACITY["147"]}).${late}`;
}

// Cada passo só corre se ainda não estiver feito, para o Stripe poder repetir.
async function registerPurchase(admin, session, ticket, paidAt) {
  const c = session.customer_details || {};
  const email = str(c.email).toLowerCase();
  if (!email) throw new Error("Sessão sem email.");
  const newsletter = (session.custom_fields || []).find((f) => f.key === "newsletter")?.dropdown?.value === "sim";

  must(await admin.from("workshop_registrations").upsert({
    brand_id: BRAND_ID, stripe_session_id: session.id, stripe_payment_intent: session.payment_intent || null,
    ticket, amount_eur: Number(session.amount_total || 0) / 100,
    name: str(c.name) || "Sem nome", email, phone: str(c.phone, 40).replace(/[^\d+]/g, "") || null, newsletter, paid_at: paidAt,
  }, { onConflict: "stripe_session_id", ignoreDuplicates: true }), "Inscrição");
  const reg = must(await admin.from("workshop_registrations").select("*").eq("stripe_session_id", session.id).single(), "Inscrição");
  const save = async (patch) => {
    must(await admin.from("workshop_registrations").update(patch).eq("id", reg.id), "Inscrição");
    Object.assign(reg, patch);
  };

  if (!reg.contact_id) await save({ contact_id: (await saveContact(admin, reg)).id });
  await addTag(admin, reg.contact_id, TAG_WORKSHOP);
  await addTag(admin, reg.contact_id, `bilhete-${reg.ticket}`);
  if (reg.newsletter) await addTag(admin, reg.contact_id, TAG_NEWSLETTER);
  if (!reg.deal_id) await save({ deal_id: await createWonDeal(admin, reg, reg.contact_id) });
  if (!reg.notified_at) {
    await bell(admin, await signupMessage(admin, reg));
    await save({ notified_at: nowIso() });
  }
  return reg;
}

// ---------------------------------------------------------
// Emails
// ---------------------------------------------------------
const p = (html) => `<p style="margin:0 0 16px">${html}</p>`;
const button = (url, label) =>
  `<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#2C0F4E;color:#F3E9FF;text-decoration:none;font-weight:700;padding:14px 24px;border-radius:12px">${escapeHtml(label)}</a></p>`;
const layout = (inner) =>
  `<div style="background:#F7F1FF;padding:24px 12px"><div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:2px solid #E2D2FB;border-radius:18px;padding:28px 24px;font:16px/1.6 Arial,sans-serif;color:#1C0B33">${inner}${p("Bia Melo")}</div></div>`;
const toText = (html) => html
  .replace(/<a [^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g, "$2: $1").replace(/<br>/g, "\n").replace(/<\/p>/g, "\n\n").replace(/<[^>]+>/g, "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").trim();

function calendarFile(meetUrl) {
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Bia Melo//Workshop//PT", "METHOD:PUBLISH", "BEGIN:VEVENT",
    "UID:workshop-npov-2027-02@biamelo", "DTSTAMP:20261229T000000Z", "DTSTART:20270216T180000Z", "DTEND:20270216T210000Z",
    "SUMMARY:Workshop Ninguém percebe o que vendes", `LOCATION:${meetUrl}`, `DESCRIPTION:Link da sessão: ${meetUrl}`,
    "END:VEVENT", "END:VCALENDAR", "",
  ];
  return btoa(String.fromCharCode(...new TextEncoder().encode(lines.join("\r\n"))));
}

// from/until: só sai nesta janela. Quem compra tarde recebe logo os que ainda fazem sentido.
// needs: segredo que tem de estar preenchido; enquanto não estiver, o email espera.
const EMAILS = [
  {
    key: "aviso-bia", from: 0, until: Infinity, internal: true,
    build: async ({ admin, reg }) => ({ subject: `Nova inscrição no workshop: ${reg.name}`, html: p(escapeHtml(await signupMessage(admin, reg))) }),
  },
  {
    key: "1", from: 0, until: T.end,
    build: ({ hi }) => ({
      subject: "O teu lugar está garantido",
      html: p(hi) + p("Obrigada pela confiança. O teu lugar no workshop <strong>Ninguém percebe o que vendes</strong> está garantido.")
        + p("<strong>Quando:</strong> terça, 16 de fevereiro de 2027<br><strong>Hora:</strong> das 18h00 às 21h00 (hora de Lisboa)<br><strong>Onde:</strong> online, no Google Meet")
        + p(Date.now() < T.link ? "O link da sessão chega por email no dia 15 de fevereiro, às 18h00. Não precisas de preparar nada." : "O link da sessão segue noutro email. Não precisas de preparar nada.")
        + p("O Stripe envia-te a fatura à parte.") + p("Se tiveres dúvidas, responde a este email."),
    }),
  },
  {
    key: "1b", from: 0, until: T.after, ticket: "147", needs: "BOOKING_URL",
    build: ({ hi, url }) => ({
      subject: "A tua hora comigo",
      html: p(hi) + p("O teu bilhete inclui 1 hora só comigo, online. É depois do workshop, para revermos as tuas três decisões e o primeiro passo a seguir.")
        + p("Escolhe já o dia que te dá mais jeito, a partir de 17 de fevereiro.") + button(url, "Escolher o dia"),
    }),
  },
  {
    key: "2", from: T.prepare, until: T.prepareEnd,
    build: ({ hi }) => ({
      subject: "Daqui a uma semana: o que trazer",
      html: p(hi) + p("Falta uma semana para o workshop. É na terça, 16 de fevereiro, às 18h00.") + p("Não é preciso preparar nada. Só te peço duas coisas:")
        + p("1. Pensa numa marca. Pode ser a tua ou a de um cliente.<br>2. Traz papel e caneta, ou um documento aberto.") + p("O link chega no dia 15, às 18h00."),
    }),
  },
  {
    key: "3", from: T.link, until: T.soon, needs: "MEET_URL",
    build: ({ hi, url }) => {
      const day = Date.now() < at("2027-02-16T00:00") ? "Amanhã" : "Hoje";
      return {
        subject: `${day} às 18h00: o teu link`,
        html: p(hi) + p(`${day} é o dia. Começamos às 18h00 e acabamos às 21h00 (hora de Lisboa).`) + button(url, "Entrar na sessão")
          + p("Guarda este email. Em anexo tens o evento para juntares ao teu calendário.") + p("Entra 5 minutos antes, para testares o som e a câmara."),
        attachments: [{ filename: "workshop.ics", content: calendarFile(url) }],
      };
    },
  },
  {
    key: "4", from: T.soon, until: T.end, needs: "MEET_URL",
    build: ({ hi, url }) => {
      const subject = Date.now() < T.soon + 30 * 60000 ? "Começamos daqui a 1 hora" : Date.now() < T.start ? "Começamos às 18h00" : "Já começámos: entra por aqui";
      return { subject, html: p(hi) + p(`${subject}. O link é este:`) + button(url, "Entrar na sessão") + p("Traz a tua marca e alguma coisa onde escrever. Até já.") };
    },
  },
  {
    key: "5", from: T.after, until: T.close, needs: "MATERIAL_URL",
    build: ({ hi, url }) => ({
      subject: "A tua página das três decisões",
      html: p(hi) + p("Obrigada por teres estado no workshop. Aqui tens o material, com a página das três decisões.") + button(url, "Abrir o material")
        + p("Só uma pergunta: o que é que mudou na forma como explicas o que vendes?") + p("Responde a este email. Leio todas as respostas."),
    }),
  },
  {
    key: "5b", from: T.after, until: T.close, ticket: "147", needs: "BOOKING_URL", skipIfBooked: true,
    build: ({ hi, url }) => ({
      subject: "Escolhe a tua hora comigo",
      html: p(hi) + p("Ainda tens 1 hora só comigo para marcar. Vamos rever as tuas três decisões e o primeiro passo a seguir.") + button(url, "Escolher o dia"),
    }),
  },
];

async function loadSender(admin) {
  const domain = must(await admin.from("email_domains").select("from_email, api_key_ref, reply_to").eq("brand_id", EMAIL_BRAND_ID).maybeSingle(), "Email da marca");
  if (!domain?.from_email || !domain.api_key_ref) return null;
  const apiKey = must(await admin.rpc("vault_read_secret", { p_id: domain.api_key_ref }), "Chave de email");
  if (!apiKey) return null;
  return {
    apiKey, replyTo: domain.reply_to || undefined,
    from: `${FROM_NAME} <${domain.from_email}>`,
    notify: (Deno.env.get("WORKSHOP_NOTIFY_EMAIL") || "").trim() || domain.reply_to || domain.from_email,
  };
}

async function sendViaResend(sender, to, { subject, html, attachments }, idempotencyKey) {
  try {
    const body = layout(html);
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${sender.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ from: sender.from, to, subject, html: body, text: toText(body), reply_to: sender.replyTo, attachments }),
    });
    const data = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, ref: data.id || null } : { ok: false, error: data.message || `Resend respondeu ${res.status}` };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

// Reserva o envio antes de o fazer: o webhook e o cron nunca enviam o mesmo email.
async function claim(admin, reg, key, previous) {
  if (!previous) {
    const { error } = await admin.from("workshop_email_sends").insert({ registration_id: reg.id, email_key: key, status: "sending", updated_at: nowIso() });
    if (error?.code === "23505") return 0;
    must({ error }, "Registo do email");
    return 1;
  }
  const stuck = previous.status === "sending" && Date.now() - Date.parse(previous.updated_at) > 10 * 60000;
  if (previous.status !== "failed" && !stuck) return 0;
  const attempts = previous.attempts + 1;
  const rows = must(await admin.from("workshop_email_sends").update({ status: "sending", attempts, updated_at: nowIso() })
    .eq("registration_id", reg.id).eq("email_key", key).eq("status", previous.status).eq("attempts", previous.attempts).select("email_key"), "Registo do email");
  return rows.length ? attempts : 0;
}

async function sendDue(admin, sender, reg) {
  const rows = must(await admin.from("workshop_email_sends").select("*").eq("registration_id", reg.id), "Emails enviados");
  const done = new Map(rows.map((r) => [r.email_key, r]));
  let sent = 0;
  for (const mail of EMAILS) {
    const now = Date.now();
    if (now < mail.from || now >= mail.until) continue;
    if (mail.ticket && mail.ticket !== reg.ticket) continue;
    if (mail.skipIfBooked && reg.booked_at) continue;
    if (!mail.internal && Date.parse(reg.paid_at) >= T.end) continue;
    const url = mail.needs ? secretUrl(mail.needs) : "";
    if (mail.needs && !url) continue;
    const attempts = await claim(admin, reg, mail.key, done.get(mail.key));
    if (!attempts) continue;

    const first = reg.name === "Sem nome" ? "" : reg.name.split(/\s+/)[0];
    const content = await mail.build({ admin, reg, url, hi: first ? `Olá, ${escapeHtml(first)}.` : "Olá." });
    const result = await sendViaResend(sender, mail.internal ? sender.notify : reg.email, content, `npov-${reg.id}-${mail.key}`);
    must(await admin.from("workshop_email_sends").update({
      status: result.ok ? "sent" : "failed", provider_ref: result.ref || null, error: result.error || null, updated_at: nowIso(),
    }).eq("registration_id", reg.id).eq("email_key", mail.key), "Registo do email");
    if (result.ok) sent++;
    else if (attempts >= 3) {
      await alertOnce(admin, sender, `falha-${reg.id}-${mail.key}`, `O email ${mail.key} do workshop não está a chegar a ${reg.name} (${reg.email}): ${result.error}`);
    }
    await new Promise((r) => setTimeout(r, 550)); // limite de pedidos por segundo do Resend
  }
  return sent;
}

// ---------------------------------------------------------
// Avisos e marcações
// ---------------------------------------------------------
async function alertOnce(admin, sender, key, message) {
  const { error } = await admin.from("workshop_alerts").insert({ key, brand_id: BRAND_ID });
  if (error?.code === "23505") return;
  must({ error }, "Aviso");
  await bell(admin, message);
  if (sender) await sendViaResend(sender, sender.notify, { subject: "Workshop: precisa da tua atenção", html: p(escapeHtml(message)) }, `npov-${key}`);
}

async function checkSetup(admin, sender, regs) {
  const now = Date.now();
  if (regs.length && !sender) {
    await alertOnce(admin, null, "sem-email", "Já há inscrições no workshop, mas a marca Empower não tem email ligado. Liga-o no módulo Email: os emails em espera saem sozinhos.");
  }
  if (now >= T.meetAlert && now < T.end && !secretUrl("MEET_URL")) {
    await alertOnce(admin, sender, `sem-meet-${nowIso().slice(0, 10)}`, "Falta o link do Google Meet do workshop (MEET_URL). Sem ele, os emails com o link não saem.");
  }
  if (now < T.close && regs.some((r) => r.ticket === "147" && !r.booked_at) && !secretUrl("BOOKING_URL")) {
    await alertOnce(admin, sender, "sem-agendamento", "Já há um bilhete de 147 €, mas falta o link do agendamento (BOOKING_URL). O email para marcar a hora fica à espera.");
  }
  if (now >= T.materialAlert && now < T.close && regs.length && !secretUrl("MATERIAL_URL")) {
    await alertOnce(admin, sender, "sem-material", "Falta o link do material do workshop (MATERIAL_URL). O email de 3/2 às 10h00 só sai com ele.");
  }
}

// Quem já marcou a hora no agendamento da marca recebe a tag e não leva o 5b.
async function markBooked(admin, regs) {
  for (const reg of regs.filter((r) => r.ticket === "147" && !r.booked_at)) {
    const base = () => admin.from("booking_appointments").select("id").eq("brand_id", BRAND_ID)
      .in("status", ["confirmed", "completed"]).gte("created_at", reg.paid_at).limit(1);
    let found = must(await base().ilike("customer_email", escapeLike(reg.email)), "Marcações");
    if (!found.length && reg.contact_id) found = must(await base().eq("contact_id", reg.contact_id), "Marcações");
    if (!found.length) continue;
    if (reg.contact_id) await addTag(admin, reg.contact_id, TAG_BOOKED);
    reg.booked_at = nowIso();
    must(await admin.from("workshop_registrations").update({ booked_at: reg.booked_at }).eq("id", reg.id), "Inscrição");
  }
}

async function runScheduled(admin) {
  const regs = must(await admin.from("workshop_registrations").select("*").eq("status", "active").order("paid_at"), "Inscrições");
  const sender = await loadSender(admin);
  await markBooked(admin, regs);
  await checkSetup(admin, sender, regs);
  let sent = 0, errors = 0;
  for (const reg of sender ? regs : []) {
    // Um problema com uma pessoa não pode parar os emails das outras.
    try { sent += await sendDue(admin, sender, reg); } catch (err) { errors++; console.error("workshop-npov:", reg.id, err?.message || err); }
  }
  return { ok: errors === 0, registrations: regs.length, sent, errors };
}

async function handleStripeEvent(admin, event) {
  const obj = event.data?.object || {};
  const paid = event.type === "checkout.session.async_payment_succeeded"
    || (event.type === "checkout.session.completed" && obj.payment_status === "paid");
  if (paid) {
    const ticket = TICKETS[obj.payment_link];
    if (!ticket) return { ignored: true };
    const reg = await registerPurchase(admin, obj, ticket, new Date(event.created * 1000).toISOString());
    // A inscrição já está guardada. Se o email falhar, o cron volta a tentar.
    try {
      const sender = await loadSender(admin);
      if (reg.status === "active" && sender) await sendDue(admin, sender, reg);
    } catch (err) {
      console.error("workshop-npov: email", err?.message || err);
    }
    return { registered: true };
  }
  // Reembolso total: deixa de receber emails. O negócio acerta-se à mão no CRM.
  if (event.type === "charge.refunded" && obj.refunded === true && obj.payment_intent) {
    const rows = must(await admin.from("workshop_registrations").update({ status: "cancelled" })
      .eq("stripe_payment_intent", obj.payment_intent).eq("status", "active").select("name, ticket"), "Reembolso");
    for (const r of rows) await bell(admin, `Reembolso no workshop: ${r.name}, bilhete ${r.ticket}. Já não recebe mais emails. Acerta o negócio no pipeline.`);
    return { cancelled: rows.length };
  }
  return { ignored: true };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const signature = req.headers.get("stripe-signature");
  const rawBody = await req.text();
  const isCron = !signature && safeEqual((req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""), serviceRoleKey);
  if (!isCron && !(signature && await validStripeSignature(rawBody, signature, Deno.env.get("WORKSHOP_STRIPE_WEBHOOK_SECRET") || ""))) {
    return json({ error: "Não autorizado." }, 401);
  }
  const admin = createClient(Deno.env.get("SUPABASE_URL"), serviceRoleKey);
  try {
    return json(isCron ? await runScheduled(admin) : await handleStripeEvent(admin, JSON.parse(rawBody)));
  } catch (err) {
    console.error("workshop-npov:", err?.message || err);
    return json({ error: "Erro interno." }, 500); // o Stripe volta a tentar
  }
});
