import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../lib/supabaseClient.js";

/* ---------------------------------------------------------
   O QUE PRECISA DE ATENÇÃO, POR MARCA
   Só leitura, com a RLS de cada pessoa: a cliente vê o que é dela.
   Cada pedido falha em silêncio (fica vazio): um aviso a menos
   nunca pode partir o Início.
--------------------------------------------------------- */

const TZ = "Europe/Lisbon";
export const lisbonYmd = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
export const lisbonTime = (iso) => new Date(iso).toLocaleTimeString("pt-PT", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

function addDays(ymd, n) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Segunda a domingo da semana de hoje (datas de Lisboa).
function weekRange(today) {
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDays(today, -dow);
  return [start, addDays(start, 6)];
}

async function safe(promise) {
  try {
    const { data, error } = await promise;
    return error ? [] : data || [];
  } catch {
    return [];
  }
}

const empty = () => ({
  unread: 0, pendingApproval: 0, changesRequested: 0, creativesWaiting: 0, overdueInvoices: 0,
  twilio: null, today: [], todayContents: [], weekBookings: 0, weekContents: 0,
});

export function useBrandSignals(enabled = true) {
  return useQuery({
    queryKey: ["brand_signals"],
    enabled,
    staleTime: 60_000,
    refetchInterval: 120_000,
    queryFn: async () => {
      const today = lisbonYmd();
      const [weekStart, weekEnd] = weekRange(today);
      const since30 = new Date(Date.now() - 30 * 86400000).toISOString();
      // margem de um dia para cada lado; o dia certo filtra-se em hora de Lisboa
      const fromIso = `${addDays(weekStart, -1)}T00:00:00Z`;
      const toIso = `${addDays(weekEnd, 1)}T23:59:59Z`;

      const [convs, contents, creatives, invoices, health, bookings] = await Promise.all([
        safe(supabase.from("whatsapp_conversations").select("brand_id, last_inbound_at, read_at").gte("last_inbound_at", since30).limit(3000)),
        safe(supabase.from("contents").select("id, brand_id, type, title, caption, approval_status, scheduled_date")
          .or(`scheduled_date.is.null,scheduled_date.gte.${addDays(today, -14)}`).limit(3000)),
        safe(supabase.from("creative_options").select("brand_id").eq("status", "sent").limit(1000)),
        safe(supabase.from("service_invoices").select("brand_id, status, due_date").in("status", ["sent", "overdue"]).limit(1000)),
        safe(supabase.from("twilio_account_health").select("brand_id, status").in("status", ["low", "suspended", "auth_failed"])),
        safe(supabase.from("booking_appointments").select("id, brand_id, starts_at, customer_name, status, booking_services(name), booking_staff(name)")
          .gte("starts_at", fromIso).lte("starts_at", toIso).in("status", ["confirmed", "pending_payment", "completed"]).order("starts_at").limit(5000)),
      ]);

      const by = {};
      const get = (id) => (by[id] ||= empty());
      for (const r of convs) if (r.last_inbound_at && (!r.read_at || r.read_at < r.last_inbound_at)) get(r.brand_id).unread += 1;
      for (const r of contents) {
        const s = get(r.brand_id);
        if (r.approval_status === "pending" && (!r.scheduled_date || r.scheduled_date >= today)) s.pendingApproval += 1;
        if (r.approval_status === "rejected" && (!r.scheduled_date || r.scheduled_date >= today)) s.changesRequested += 1;
        if (r.scheduled_date === today) s.todayContents.push(r);
        if (r.scheduled_date && r.scheduled_date >= weekStart && r.scheduled_date <= weekEnd) s.weekContents += 1;
      }
      for (const r of creatives) get(r.brand_id).creativesWaiting += 1;
      for (const r of invoices) if (r.status === "overdue" || (r.due_date && r.due_date < today)) get(r.brand_id).overdueInvoices += 1;
      const worse = { low: 1, auth_failed: 2, suspended: 3 };
      for (const r of health) {
        const s = get(r.brand_id);
        if (!s.twilio || worse[r.status] > worse[s.twilio]) s.twilio = r.status;
      }
      for (const r of bookings) {
        const day = lisbonYmd(new Date(r.starts_at));
        const s = get(r.brand_id);
        if (day >= weekStart && day <= weekEnd) s.weekBookings += 1;
        if (day === today) s.today.push(r);
      }
      return by;
    },
  });
}

export const signalsFor = (data, brandId) => (data && data[brandId]) || empty();

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Lista "Precisa de ti" de uma marca. tone: "erro" (fazer já) ou "aviso".
export function brandTodo(s, isClient) {
  const out = [];
  if (isClient) {
    if (s.pendingApproval) out.push({ key: "aprovar", tone: "aviso", short: plural(s.pendingApproval, "para aprovar", "para aprovar"),
      title: plural(s.pendingApproval, "publicação para aprovar", "publicações para aprovar"), sub: "A equipa está à espera da sua resposta.", module: "conteudos", action: "Ver e aprovar" });
    if (s.creativesWaiting) out.push({ key: "criativos", tone: "aviso", short: "Criativos para escolher",
      title: plural(s.creativesWaiting, "opção de design espera a sua escolha", "opções de design esperam a sua escolha"), sub: "Em Marca e Estratégia, Criativos.", module: "criativos", action: "Ver opções" });
    if (s.overdueInvoices) out.push({ key: "fatura", tone: "erro", short: "Fatura por pagar",
      title: plural(s.overdueInvoices, "fatura por pagar", "faturas por pagar"), sub: "Já passou a data de pagamento.", module: "billing", action: "Ver faturas" });
    return out;
  }
  if (s.unread) out.push({ key: "conversas", tone: "erro", short: plural(s.unread, "por responder", "por responder"),
    title: plural(s.unread, "conversa por responder", "conversas por responder"), sub: "Mensagens de WhatsApp que ainda ninguém abriu.", module: "inbox", action: "Responder" });
  if (s.changesRequested) out.push({ key: "alteracoes", tone: "erro", short: plural(s.changesRequested, "pedido de alteração", "pedidos de alteração"),
    title: plural(s.changesRequested, "publicação com pedido de alteração", "publicações com pedido de alteração"), sub: "A cliente pediu mudanças.", module: "conteudos", action: "Ver pedidos" });
  if (s.overdueInvoices) out.push({ key: "fatura", tone: "erro", short: "Fatura atrasada",
    title: plural(s.overdueInvoices, "fatura atrasada", "faturas atrasadas"), sub: "Já passou a data de pagamento.", module: "billing", action: "Ver faturas" });
  if (s.twilio === "suspended" || s.twilio === "auth_failed") out.push({ key: "twilio", tone: "erro", short: s.twilio === "suspended" ? "Twilio suspensa" : "Twilio sem acesso",
    title: s.twilio === "suspended" ? "A conta da Twilio está suspensa" : "A Twilio recusa a ligação", sub: "As mensagens de WhatsApp e SMS não estão a sair.", module: "whatsapp", action: "Ver o estado" });
  if (s.twilio === "low") out.push({ key: "twilio", tone: "aviso", short: "Saldo da Twilio baixo",
    title: "Saldo da Twilio baixo", sub: "Carrega antes que as mensagens parem.", module: "whatsapp", action: "Ver o saldo" });
  if (s.pendingApproval) out.push({ key: "aprovar", tone: "aviso", short: plural(s.pendingApproval, "à espera da cliente", "à espera da cliente"),
    title: plural(s.pendingApproval, "publicação à espera da cliente", "publicações à espera da cliente"), sub: "Ainda sem aprovação.", module: "conteudos", action: "Ver" });
  if (s.creativesWaiting) out.push({ key: "criativos", tone: "aviso", short: "Criativo à espera da cliente",
    title: plural(s.creativesWaiting, "opção de design à espera da cliente", "opções de design à espera da cliente"), sub: "Enviadas, ainda sem decisão.", module: "criativos", action: "Ver" });
  return out;
}
