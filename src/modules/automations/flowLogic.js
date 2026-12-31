/* ---------------------------------------------------------
   Lógica do quadro das automações (sem React).
   Uma automação é a linha principal (passos sem parent_step_id) e os
   caminhos de cada bloco (passos com parent_step_id = bloco e
   config.path): "yes" numa decisão (o "não" segue pela linha), o id do
   botão ou "timeout" numa pergunta com botões. Migração 126.
--------------------------------------------------------- */

export const pathOf = (step) => step?.config?.path || "yes";

export function buildTree(steps) {
  const list = [...(steps || [])].sort((a, b) => (a.position || 0) - (b.position || 0));
  const main = list.filter((s) => !s.parent_step_id);
  const childrenOf = (parentId, path) => list.filter((s) => s.parent_step_id === parentId && pathOf(s) === path);
  const byId = new Map(list.map((s) => [s.id, s]));
  return { main, childrenOf, byId, all: list };
}

// Todos os passos dentro dos caminhos de um bloco (para avisar ao apagar e
// para não largar um bloco dentro de si mesmo).
export function descendantsOf(steps, blockId) {
  const out = [];
  const walk = (id) => {
    for (const s of steps) {
      if (s.parent_step_id === id) { out.push(s); walk(s.id); }
    }
  };
  walk(blockId);
  return out;
}

export const hasPaths = (step) => step?.type === "condition" || step?.action_type === "ask_question";
export const rejoins = (step) => step?.config?.rejoin ?? (step?.action_type === "ask_question");

// Caminhos de um bloco, pela ordem em que aparecem.
export function pathsOf(step, questionsById) {
  if (step.type === "condition") {
    const split = step.config?.check?.kind === "split";
    return [{ path: "yes", label: split ? "Caminho A" : "Se sim" }];
  }
  if (step.action_type === "ask_question") {
    const q = questionsById?.get(step.config?.questionId);
    const days = Math.round((Number(step.config?.timeoutMinutes || 2880) / 1440) * 10) / 10;
    return [
      ...((q?.options || []).map((o) => ({ path: String(o.id), label: o.title }))),
      { path: "timeout", label: `Sem resposta em ${days} ${days === 1 ? "dia" : "dias"}` },
    ];
  }
  return [];
}

/* Paleta (grupos do quadro aprovado). */
export const PALETTE = [
  { group: "Enviar", items: [
    { key: "send_whatsapp", label: "WhatsApp" },
    { key: "send_email", label: "Email" },
    { key: "send_sms", label: "SMS" },
    { key: "ask_question", label: "Pergunta com botões" },
  ] },
  { group: "Esperar", items: [
    { key: "wait", label: "Tempo" },
    { key: "wait_until", label: "Até uma data" },
  ] },
  { group: "Decidir", items: [
    { key: "condition", label: "Sim ou não" },
    { key: "split", label: "Teste A/B" },
  ] },
  { group: "Organizar", items: [
    { key: "add_tag", label: "Pôr tag" },
    { key: "remove_tag", label: "Tirar tag" },
    { key: "update_contact", label: "Atualizar ficha" },
  ] },
  { group: "Vendas e equipa", items: [
    { key: "create_deal", label: "Criar negócio" },
    { key: "move_pipeline_stage", label: "Mudar negócio de fase" },
    { key: "create_task", label: "Criar tarefa" },
    { key: "notify_team", label: "Avisar a equipa" },
  ] },
  { group: "Outros", items: [
    { key: "http_request", label: "Pedido HTTP (webhook)" },
  ] },
];

// Passo novo (ainda por guardar) a partir de uma peça da paleta.
export function draftFromPalette(key) {
  if (key === "wait") return { type: "wait", action_type: null, wait_minutes: 1440, config: {} };
  if (key === "wait_until") return { type: "wait", action_type: null, wait_minutes: 1, config: { untilField: "", offsetDays: 0, hourUTC: 9 } };
  if (key === "condition") return { type: "condition", action_type: null, config: { check: { kind: "tag" } } };
  if (key === "split") return { type: "condition", action_type: null, config: { check: { kind: "split", percent: 50 } } };
  if (key === "ask_question") return { type: "action", action_type: "ask_question", config: { timeoutMinutes: 2880 } };
  return { type: "action", action_type: key, config: {} };
}

export const ACTION_LABELS = {
  send_whatsapp: "Enviar WhatsApp",
  send_email: "Enviar email",
  send_sms: "Enviar SMS",
  ask_question: "Pergunta com botões",
  add_tag: "Pôr tag",
  remove_tag: "Tirar tag",
  update_contact: "Atualizar ficha",
  create_deal: "Criar negócio",
  move_pipeline_stage: "Mudar negócio de fase",
  create_task: "Criar tarefa",
  notify_team: "Avisar a equipa",
  http_request: "Pedido HTTP (webhook)",
  assign_user: "Atribuir a alguém",
  start_automation: "Arrancar outra automação",
};

export function kindOf(step) {
  if (step.type === "wait") return { group: "Esperar", label: step.config?.untilField ? "Esperar até uma data" : "Esperar" };
  if (step.type === "condition") return { group: "Decidir", label: step.config?.check?.kind === "split" ? "Teste A/B" : "Sim ou não" };
  const a = step.action_type;
  if (a === "send_whatsapp" || a === "send_email" || a === "send_sms" || a === "ask_question") return { group: "Enviar", label: ACTION_LABELS[a] };
  if (a === "add_tag" || a === "remove_tag" || a === "update_contact") return { group: "Organizar", label: ACTION_LABELS[a] };
  if (a === "create_deal" || a === "move_pipeline_stage" || a === "create_task" || a === "notify_team" || a === "assign_user") return { group: "Vendas e equipa", label: ACTION_LABELS[a] };
  return { group: "Outros", label: ACTION_LABELS[a] || a || "Passo" };
}

export function formatWait(minutes) {
  const m = Number(minutes) || 0;
  if (m >= 1440 && m % 1440 === 0) return `${m / 1440} ${m === 1440 ? "dia" : "dias"}`;
  if (m >= 60 && m % 60 === 0) return `${m / 60} ${m === 60 ? "hora" : "horas"}`;
  return `${m} min`;
}

export function untilOffsetLabel(config) {
  const d = Number(config?.offsetDays || 0);
  const when = d === 0 ? "no próprio dia" : d < 0 ? `${-d} ${d === -1 ? "dia" : "dias"} antes` : `${d} ${d === 1 ? "dia" : "dias"} depois`;
  return `${when}, às ${config?.hourUTC ?? 9}h UTC`;
}

const short = (text, n = 90) => {
  const t = String(text || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

export function checkLabel(check, ctx) {
  const tagName = (id) => ctx?.tagsById?.get(id)?.name || "tag apagada";
  switch (check?.kind) {
    case "tag": return check.tagId ? `Tem a tag ${tagName(check.tagId)}?` : "Escolhe a tag";
    case "field":
      if (!check.field) return "Escolhe o campo";
      if (check.empty) return `O campo ${check.field} está vazio?`;
      if (check.equals !== undefined && check.equals !== "") return `${check.field} é "${check.equals}"?`;
      return `O campo ${check.field} está preenchido?`;
    case "replied_whatsapp": return "Respondeu no WhatsApp desde que entrou?";
    case "opened_email": return check.stepId ? `Abriu o email "${short(ctx?.byId?.get(check.stepId)?.config?.subject || "apagado", 50)}"?` : "Abriu algum email deste fluxo?";
    case "clicked_email": return check.stepId ? `Clicou no email "${short(ctx?.byId?.get(check.stepId)?.config?.subject || "apagado", 50)}"?` : "Clicou em algum email deste fluxo?";
    case "consent_email": return "Deu consentimento de email?";
    case "split": {
      const p = Math.min(100, Math.max(0, Number(check.percent ?? 50)));
      return `${p}% vão pelo caminho A e ${100 - p}% continuam (B)`;
    }
    default: return "Escolhe a pergunta";
  }
}

export function stepTitle(step, ctx) {
  const cfg = step.config || {};
  if (step.type === "wait") {
    if (cfg.untilField !== undefined) return cfg.untilField ? `Até ${cfg.untilField}` : "Escolhe a data";
    return formatWait(step.wait_minutes);
  }
  if (step.type === "condition") return checkLabel(cfg.check, ctx);
  switch (step.action_type) {
    case "send_email": return cfg.subject || "Email sem assunto";
    case "send_whatsapp": return cfg.templateName ? `Modelo ${cfg.templateName}` : short(cfg.body, 60) || "Mensagem por escrever";
    case "send_sms": return short(cfg.body, 60) || "Mensagem por escrever";
    case "ask_question": return ctx?.questionsById?.get(cfg.questionId)?.name || "Escolhe a pergunta";
    case "add_tag":
    case "remove_tag": return cfg.tagId ? (ctx?.tagsById?.get(cfg.tagId)?.name || "tag apagada") : "Escolhe a tag";
    case "update_contact": return Object.keys(cfg.fields || {}).join(", ") || (cfg.consentEmail ? "Consentimento de email" : "Escolhe os campos");
    case "create_deal": return cfg.title || "{{nome}}";
    case "move_pipeline_stage": return ctx?.stagesById?.get(cfg.stageId)?.name || "Escolhe a fase";
    case "create_task": return cfg.title || "Tarefa da automação";
    case "notify_team": return short(cfg.message || "{{nome}} precisa de atenção.", 60);
    case "http_request": {
      try { return new URL(cfg.url).host; } catch { return cfg.url || "Escolhe o endereço"; }
    }
    default: return ACTION_LABELS[step.action_type] || step.action_type || "Passo";
  }
}

export function stepDetail(step, ctx) {
  const cfg = step.config || {};
  if (step.type === "wait" && cfg.untilField !== undefined) return untilOffsetLabel(cfg);
  switch (step.action_type) {
    case "send_email": return short(cfg.preheader || cfg.body, 110);
    case "send_whatsapp": return cfg.templateName ? "Modelo aprovado (serve fora das 24 horas)" : "Texto livre (só dentro das 24 horas)";
    case "ask_question": {
      const q = ctx?.questionsById?.get(cfg.questionId);
      return q ? short(q.body, 110) : "";
    }
    case "create_deal": {
      const p = ctx?.pipelinesById?.get(cfg.pipelineId)?.name;
      const st = ctx?.stagesById?.get(cfg.stageId)?.name;
      return p ? `${p}${st ? `, fase ${st}` : ""}` : "Escolhe o pipeline";
    }
    case "move_pipeline_stage": return ctx?.pipelinesById?.get(cfg.pipelineId)?.name || "";
    default: return "";
  }
}

// Regras deste passo (as opções escondidas do motor, em palavras).
export function stepRules(step) {
  const cfg = step.config || {};
  const out = [];
  const only = Array.isArray(cfg.onlyIf) ? cfg.onlyIf : cfg.onlyIf ? [cfg.onlyIf] : [];
  for (const o of only) {
    if (!o?.field) continue;
    if (o.empty) out.push(`Só se ${o.field} estiver vazio`);
    else if (o.equals !== undefined) out.push(`Só se ${o.field} for "${o.equals}"`);
    else if (o.notEquals !== undefined) out.push(`Só se ${o.field} não for "${o.notEquals}"`);
    else out.push(`Só se ${o.field} estiver preenchido`);
  }
  if (cfg.requireConsent) out.push("Só a quem deu consentimento de email");
  if (cfg.optional) out.push("Se falhar, segue em frente");
  if (cfg.sendNow) out.push("Sai logo, sem esperar pelo horário de envio");
  if (step.action_type === "update_contact" && cfg.consentEmail) out.push("Marca o consentimento de email");
  if (hasPaths(step)) out.push(rejoins(step) ? "No fim de cada caminho volta ao fluxo principal" : "No fim do caminho o fluxo termina");
  return out;
}

const WEEKDAYS = ["", "segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
export function daysLabel(days) {
  const list = (Array.isArray(days) && days.length ? days : [1, 2, 3, 4, 5]).map(Number).sort();
  if (list.join(",") === "1,2,3,4,5") return "de segunda a sexta";
  if (list.length === 7) return "todos os dias";
  return list.map((d) => WEEKDAYS[d]).join(", ");
}

// Regras do fluxo (trigger_config), em palavras.
export function flowRules(automation, ctx) {
  const cfg = automation?.trigger_config || {};
  const tagNames = (ids) => (ids || []).map((id) => ctx?.tagsById?.get(id)?.name || "tag apagada").join(", ");
  const out = [];
  const dateTrigger = automation?.trigger_type === "contact_birthday" || automation?.trigger_type === "annual_date";
  if (dateTrigger) out.push(cfg.requireConsent === false ? "Entram também contactos sem consentimento" : "Só entram contactos com consentimento");
  if (cfg.sendWindow) {
    const w = cfg.sendWindow;
    out.push(`Emails só ${daysLabel(w.days)}, das ${w.start || "08:30"} às ${w.end || "10:00"}`);
  }
  if (Number(cfg.maxEmailsPerWeek) > 0) out.push(`No máximo ${cfg.maxEmailsPerWeek} ${Number(cfg.maxEmailsPerWeek) === 1 ? "email" : "emails"} por semana a cada pessoa`);
  if (cfg.stopTagIds?.length) out.push(`Sai do fluxo se tiver a tag ${tagNames(cfg.stopTagIds)}`);
  if (cfg.stopIfTaggedAfterStartIds?.length) out.push(`Sai do fluxo se receber a tag ${tagNames(cfg.stopIfTaggedAfterStartIds)} depois de entrar`);
  if (cfg.stopOnReply) out.push("Sai do fluxo se responder no WhatsApp");
  out.push(cfg.singleRun ? "Se voltar a entrar, recomeça do início" : "Pode estar no fluxo mais do que uma vez ao mesmo tempo");
  return out;
}

// Números de cada bloco (automation_stats), em palavras curtas.
export function stepStats(step, s) {
  if (!s) return [];
  const out = [];
  const n = (v) => Number(v || 0);
  if (step.type === "condition") {
    const split = step.config?.check?.kind === "split";
    out.push({ n: n(s.yes), label: split ? "caminho A" : "sim" });
    out.push({ n: n(s.no), label: split ? "caminho B" : "não" });
  } else if (step.type === "wait") {
    out.push({ n: n(s.done), label: "já passaram" });
  } else if (step.action_type === "send_email") {
    out.push({ n: Math.max(n(s.sent), n(s.done)), label: "enviados" });
    if (n(s.opened)) out.push({ n: n(s.opened), label: "abriram" });
    if (n(s.clicked)) out.push({ n: n(s.clicked), label: "clicaram" });
  } else if (step.action_type === "ask_question") {
    const answered = Object.entries(s.paths || {}).filter(([k]) => k !== "timeout").reduce((a, [, v]) => a + n(v), 0);
    out.push({ n: answered, label: "responderam" });
    if (n(s.paths?.timeout)) out.push({ n: n(s.paths.timeout), label: "sem resposta" });
  } else if (step.action_type === "send_whatsapp" || step.action_type === "send_sms") {
    out.push({ n: n(s.done), label: "enviadas" });
  } else {
    out.push({ n: n(s.done), label: "feitos" });
  }
  if (n(s.skipped)) out.push({ n: n(s.skipped), label: "saltaram" });
  if (n(s.failed)) out.push({ n: n(s.failed), label: "falharam", bad: true });
  if (n(s.here)) out.push({ n: n(s.here), label: step.action_type === "ask_question" ? "à espera de resposta" : "aqui agora", here: true });
  return out;
}

export function pathCount(step, stats, path) {
  const s = stats?.[step.id];
  if (!s) return null;
  if (step.type === "condition") return Number(path === "yes" ? s.yes : s.no) || 0;
  return Number(s.paths?.[path] || 0);
}

// Ordem nova de uma lista depois de inserir/mover: devolve as atualizações
// de posição necessárias (só as que mudam).
export function renumber(list) {
  return list.map((s, i) => ({ id: s.id, position: i + 1, changed: s.position !== i + 1 }));
}

export function slugify(text, taken = []) {
  const base = String(text || "opcao").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30) || "opcao";
  let slug = base;
  let i = 2;
  while (taken.includes(slug)) slug = `${base}_${i++}`;
  return slug;
}

/* Gatilhos (o bloco "Começar"). */
export const TRIGGER_TYPES = [
  { value: "contact_created", label: "Novo contacto" },
  { value: "contact_tagged", label: "Tag adicionada a um contacto" },
  { value: "whatsapp_message_received", label: "Mensagem de WhatsApp recebida" },
  { value: "form_submitted", label: "Formulário submetido" },
  { value: "contact_birthday", label: "Aniversário do contacto" },
  { value: "annual_date", label: "Data especial (Natal, Ano Novo…)" },
  { value: "contact_referred", label: "Contacto indicado por outro (indicação)" },
];
const OTHER_TRIGGER_LABELS = { deal_stage_changed: "Negócio mudou de fase no pipeline" };
export const triggerLabel = (value) => TRIGGER_TYPES.find((t) => t.value === value)?.label || OTHER_TRIGGER_LABELS[value] || value;

// Hora (Lisboa) a que os gatilhos por data arrancam — trigger_config.hourLocal.
export const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => h);
export const hourLabel = (h) => `${String(h).padStart(2, "0")}:00`;
export const DEFAULT_SEND_HOUR = 9;
export const MAX_DAY_BY_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// Datas que se repetem todos os anos — atalhos para o gatilho "annual_date".
export const SPECIAL_DATES = [
  { key: "natal", label: "Natal (25 dez)", month: 12, day: 25 },
  { key: "ano_novo", label: "Ano Novo (1 jan)", month: 1, day: 1 },
  { key: "dia_mulher", label: "Dia da Mulher (8 mar)", month: 3, day: 8 },
  { key: "custom", label: "Outra data…" },
];

export function triggerDetail(automation, ctx) {
  const cfg = automation?.trigger_config || {};
  switch (automation?.trigger_type) {
    case "contact_tagged": return cfg.tagId ? `Tag ${ctx?.tagsById?.get(cfg.tagId)?.name || "apagada"}` : "Qualquer tag";
    case "form_submitted": return cfg.formId ? `Formulário ${ctx?.formsById?.get(cfg.formId)?.name || "apagado"}` : "Qualquer formulário";
    case "contact_birthday": return `${Number(cfg.daysBefore || 0) ? `${cfg.daysBefore} dias antes, ` : "No dia, "}às ${hourLabel(cfg.hourLocal ?? DEFAULT_SEND_HOUR)}`;
    case "annual_date": return `${cfg.day}/${cfg.month}${Number(cfg.daysBefore || 0) ? `, ${cfg.daysBefore} dias antes` : ""}, às ${hourLabel(cfg.hourLocal ?? DEFAULT_SEND_HOUR)}`;
    case "contact_referred": return cfg.target === "referred" ? "Corre para quem foi indicado" : "Corre para quem indicou";
    case "deal_stage_changed": return cfg.stageId ? `Fase ${ctx?.stagesById?.get(cfg.stageId)?.name || "apagada"}` : "Qualquer fase";
    default: return "";
  }
}
