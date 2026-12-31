/* ---------------------------------------------------------
   MENU DA MARCA: 8 áreas em vez de 22 módulos.
   Cada área junta módulos que já existem. O URL continua a guardar
   o módulo (?m=<módulo>), por isso os links antigos abrem como antes.
--------------------------------------------------------- */

export const BRAND_AREAS = [
  { key: "inicio", label: "Início", modules: [] },
  { key: "crm", label: "CRM", modules: [{ key: "crm", label: "Contactos e negócios" }, { key: "formularios", label: "Formulários e leads" }] },
  { key: "automacoes", label: "Automações", modules: [{ key: "automacoes", label: "Automações" }] },
  {
    key: "comunicacao", label: "Comunicação",
    modules: [{ key: "inbox", label: "Conversas" }, { key: "campanhas", label: "Campanhas" }, { key: "canais", label: "Canais e saldo" }],
  },
  { key: "agendamento", label: "Agendamento", modules: [{ key: "agendamento", label: "Agendamento" }] },
  {
    key: "conteudo", label: "Conteúdo",
    modules: [{ key: "conteudos", label: "Conteúdo" }],
  },
  {
    key: "marca", label: "Marca e Estratégia",
    modules: [{ key: "plano", label: "Estratégia" }, { key: "brand-book", label: "Identidade" }, { key: "criativos", label: "Criativos" }, { key: "dashboards", label: "Resultados" }],
  },
  { key: "faturacao", label: "Contrato e faturação", modules: [{ key: "contratos", label: "Contrato e faturação" }] },
];

// Módulos que saíram do menu mas cujos links ainda abrem.
// WhatsApp, Email e SMS (com modelos, perguntas e custos) abrem-se a partir de
// Comunicação → Canais e saldo.
// Stories, Roteiros, Aniversários e Social Media juntaram-se em Conteúdo (parte 6).
// Faturação passou a separador de Contrato e faturação (parte 7).
const LEGACY_AREA = { social: "conteudo", "cronograma-conteudos": "conteudo", stories: "conteudo", roteiros: "conteudo", aniversarios: "conteudo", billing: "faturacao", whatsapp: "comunicacao", email: "comunicacao", sms: "comunicacao" };

// Separadores novos que substituem módulos antigos: a escolha já feita em
// "O que a cliente vê" para os antigos continua a valer.
const MODULE_ALIASES = {
  inbox: ["inbox", "whatsapp"],
  campanhas: ["campanhas", "whatsapp", "email", "sms"],
  canais: ["canais", "whatsapp", "email", "sms"],
  conteudos: ["conteudos", "stories", "roteiros", "aniversarios", "social", "cronograma-conteudos"],
  contratos: ["contratos", "billing"],
};

// Sem escolha feita em "O que este cliente vê", a cliente não vê CRM nem Automações.
const CLIENT_DEFAULT_HIDDEN = new Set(["crm", "formularios", "automacoes"]);

export const CLIENT_ROLES = ["aprovador_marca", "agencia_aprovador"];

export function areaOfModule(moduleKey) {
  if (!moduleKey) return "inicio";
  if (LEGACY_AREA[moduleKey]) return LEGACY_AREA[moduleKey];
  return BRAND_AREAS.find((a) => a.modules.some((m) => m.key === moduleKey))?.key || "inicio";
}

// Módulos que esta pessoa vê nesta marca. A equipa vê sempre tudo.
export function moduleVisible(moduleKey, brand, role) {
  if (!CLIENT_ROLES.includes(role)) return true;
  const enabled = brand?.enabledModules || [];
  if (enabled.length) return (MODULE_ALIASES[moduleKey] || [moduleKey]).some((k) => enabled.includes(k));
  return !CLIENT_DEFAULT_HIDDEN.has(moduleKey);
}

export function visibleAreas(brand, role) {
  return BRAND_AREAS.map((a) => ({ ...a, modules: a.modules.filter((m) => moduleVisible(m.key, brand, role)) }))
    .filter((a) => a.key === "inicio" || a.modules.length > 0);
}
