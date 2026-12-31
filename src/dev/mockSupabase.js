/* ---------------------------------------------------------
   SUPABASE DE DEMONSTRAÇÃO — só para rever o visual sem iniciar sessão.
   Ativa-se com VITE_MOCK=1 (ver vite.config.js e a configuração
   "big-boss-mock" do launch.json). Nunca entra num build normal.
   Devolve uma sessão de administrador e alguns dados de exemplo; tudo o
   que não tem dados aparece como estado vazio. Não grava nada.
--------------------------------------------------------- */

const USER_ID = "00000000-0000-4000-8000-000000000001";
const AGENCY_ID = "00000000-0000-4000-8000-0000000000a1";
const B1 = "00000000-0000-4000-8000-0000000000b1";
const B2 = "00000000-0000-4000-8000-0000000000b2";
const B3 = "00000000-0000-4000-8000-0000000000b3";
const now = new Date();
const iso = (days = 0) => new Date(now.getTime() + days * 86400000).toISOString();
// Dia relativo a hoje, a uma hora certa (hora do aparelho).
const at = (days, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d.toISOString(); };
const day = (days = 0) => iso(days).slice(0, 10);
// Imagem de exemplo (SVG) para os conteúdos da demonstração.
const MOCK_IMG = (text, color) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="${color}"/><text x="400" y="500" font-family="serif" font-size="54" text-anchor="middle" fill="black">${text}</text></svg>`)}`;
// Segunda-feira da semana de hoje (+n semanas), AAAA-MM-DD.
const MONDAY = (n = 0) => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + n * 7); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

const REFERRAL_CONTENT = {"kicker": "Dreams Studio", "title": "Amigas Dreams", "titleHighlight": "Dreams", "lead": "A beleza começa por ouvir. E passa de amiga para amiga.", "intro": "Cada amiga que vier pela primeira vez por indicação tua dá-te um mimo. E ela também recebe o dela.", "goal": 3, "progressLabel": "As tuas amigas", "progressMessages": ["Falta 1 amiga para o teu spa de mãos com parafina.", "Já tens o teu spa de mãos guardado. Mais 1 amiga e ganhas a consulta de visagismo + hidratação.", "Mais 1 amiga e passas a Cliente VIP Dreams.", "És Cliente VIP Dreams. Obrigada por partilhares o Studio."], "pendingMessage": "{{n}} amiga(s) já marcou. Conta quando fizer o primeiro serviço de cabelo.", "ladderTitle": "A escada", "ladderLead": "Quanto mais partilhas, mais te mimamos.", "ladder": [{"label": "1.ª amiga", "title": "Spa de mãos com hidratação de parafina", "text": "Mãos macias, unhas cuidadas e um momento só teu."}, {"label": "2.ª amiga", "title": "Consulta de visagismo + hidratação ao cabelo", "text": "Olhamos para o teu rosto e os teus traços para perceber o que te valoriza."}, {"label": "3.ª amiga e seguintes", "title": "Passas a Cliente VIP Dreams", "permanent": true, "bullets": ["Tratamento de reconstrução oferecido em cada cor, madeixas ou balayage", "Finalização premium oferecida quando subires de serviço", "Consulta de visagismo sempre que quiseres mudar", "Vagas reservadas às sextas, sábados e em dezembro", "Mimo de aniversário: hidratação + spa de mãos"]}], "friendRewardTitle": "A tua amiga recebe", "friendReward": {"title": "Mini consulta de visagismo + hidratação", "text": "Na primeira visita de cabelo, por nossa conta. Só tem de dizer o teu nome ao marcar."}, "stepsTitle": "Como funciona", "steps": ["Envia à tua amiga a mensagem pronta, aqui em baixo.", "Ela marca a primeira visita de cabelo e diz que vem da tua parte.", "Quando ela fizer o primeiro serviço, o teu mimo fica guardado aqui na app."], "messageTitle": "Mensagem pronta", "message": "Olá! A {{nome}} recomendou-te o Dreams Studio (Rua de Cervantes 587, Porto). Na tua primeira visita de cabelo, a mini consulta de visagismo e a hidratação são por nossa conta. Marca aqui e diz que vens da parte da {{nome}}: {{link}}", "rulesTitle": "As regras, em poucas palavras", "rules": ["A amiga conta quando faz o primeiro serviço de cabelo — marcar ainda não chega.", "Válido só para amigas que nunca vieram ao Dreams Studio.", "Cada mimo é usado numa visita com serviço de cabelo, até 90 dias depois.", "Os mimos são serviços oferecidos: não se trocam por dinheiro nem descontos."], "footer": ["Patrícia Melo · cabeleireira — @dreams.studio", "Rua de Cervantes 587, 4050-188 Porto"], "instagramUrl": "https://www.instagram.com/dreams.studio/", "bookingBanner": "Vens da parte da {{nome}}. Na tua primeira visita de cabelo, a mini consulta de visagismo e a hidratação são por nossa conta.", "homeCardText": "Partilha o Studio com as tuas amigas e ganha mimos.", "qualifyingCategory": "Cabelo", "rewardValidityDays": 90};
const REFERRAL = {
  enabled: true, content: REFERRAL_CONTENT, code: "ab12cd34", name: "Ana Silva",
  qualified: [new Date(now.getTime() - 20 * 86400000).toISOString()], pending: 1, used: [],
};

const FIXTURES = {
  profiles: [{ id: USER_ID, name: "Ana Silva", email: "ana@empower.pt", role: "admin_geral", agency_id: AGENCY_ID, brand_ids: [], avatar_url: null }],
  agencies: [{ id: AGENCY_ID, name: "Empower Marketing", is_root: true }],
  brands: [
    { id: B1, agency_id: AGENCY_ID, name: "Clínica Aurora", logo_url: null, goal: "Encher a agenda de segunda a sexta com clientes novas.", category: "estetica", status: "green", contract_scope: "Gestão de redes e CRM", brand_book: { colors: [{ hex: "#8F5A66", name: "Rosa Aurora", role: "accent" }, { hex: "#FBF7F4", name: "Creme", role: "background" }, { hex: "#3A2E32", name: "Tinta", role: "ink" }, "#C9A46A"], typography: { heading: "Playfair Display", body: "Jost" }, textures: ["Papel de algodão", "Linhas finas douradas"], guidelines: "", voice: { tone: "Próxima e calma. Trata por tu nas redes e por você nas páginas de marcação e na app.", use: "momento, cuidar, tempo, à tua medida", avoid: "barato, promoção relâmpago, perfeição" } }, booking_style: { accentColor: "#8F5A66", font: "Inter" }, enabled_modules: [], booking_slug: "aurora" },
    { id: B2, agency_id: AGENCY_ID, name: "WingCare", logo_url: null, goal: "Captar alunas para as formações e vender dermocosmética.", category: "estetica", status: "yellow", contract_scope: "CRM e automações", brand_book: {}, enabled_modules: [], booking_slug: null },
    { id: B3, agency_id: AGENCY_ID, name: "Barbearia Nobre", logo_url: null, goal: "Mais marcações online e menos faltas.", category: "barbearia", status: "red", contract_scope: "Agendamento e SMS", brand_book: {}, enabled_modules: [], booking_slug: null },
  ],
  referral_programs: [{ brand_id: B1, enabled: true, content: REFERRAL_CONTENT }],
  sms_accounts: [{ id: "sa1", brand_id: B1, account_sid: "AC000", from_number: "+351900000000", status: "connected" }],
  sms_campaigns: [
    { id: "sc1", brand_id: B1, name: "Promoção de novembro", body: "Olá {{primeiro_nome|}}, temos novidades.", status: "draft", created_at: iso(-1) },
    { id: "sc2", brand_id: B1, name: "Lembrete de Natal", body: "Feliz Natal!", status: "scheduled", scheduled_at: iso(3), scheduled_payload: { contactIds: ["x1", "x2"] }, created_at: iso(-2) },
  ],
  tags: [
    { id: "t1", brand_id: B1, name: "Lead_LandingPage", color: "#7C52A8", category: "origem", description: "Veio da landing page das limpezas de pele.", created_at: iso(-30), contact_tags: [{ count: 12 }] },
    { id: "t2", brand_id: B1, name: "Cliente", color: "#1F7A4D", category: "estado", description: "Já fez pelo menos um serviço.", created_at: iso(-20), contact_tags: [{ count: 34 }] },
    { id: "t3", brand_id: B1, name: "Indicada", color: "#B0820D", category: "origem", description: "", created_at: iso(-10), contact_tags: [{ count: 3 }] },
    { id: "t4", brand_id: B1, name: "comprou:limpeza-pack", color: "#3B82F6", category: null, description: "", created_at: iso(-10), contact_tags: [{ count: 5 }] },
    { id: "t5", brand_id: B1, name: "rgpd:opt-out", color: "#6B7280", category: null, description: "Pediu para não receber mais emails.", created_at: iso(-10), contact_tags: [{ count: 2 }] },
    { id: "t6", brand_id: B1, name: "Interesse depilação", color: "#EC4899", category: "interesse", description: "", created_at: iso(-10), contact_tags: [{ count: 9 }] },
    { id: "t7", brand_id: B1, name: "Teste antigo", color: "#6B7280", category: null, description: "", created_at: iso(-100), contact_tags: [{ count: 0 }] },
  ],
  contacts: [
    { id: "c1", brand_id: B1, name: "Marta Ferreira", email: "marta@clinica.pt", phone: "+351912345678", source: "landing_page", opted_in_whatsapp: true, opted_in_email: true, opted_in_sms: false, birth_date: null, referred_by: null, created_at: iso(-3), contact_tags: [{ tag_id: "t1", tags: { id: "t1", name: "Lead_LandingPage", color: "#7C52A8" } }] },
    { id: "c3", brand_id: B1, name: "Joana Pires", email: "joana@exemplo.pt", phone: "+351961112233", source: "formulario", opted_in_whatsapp: true, opted_in_email: false, opted_in_sms: true, lead_score: 78, custom_fields: { interesse: "Limpeza de pele", ciclo_vida: "lead" }, created_at: iso(-40), contact_tags: [{ tag_id: "t6", tags: { id: "t6", name: "Interesse depilação" } }, { tag_id: "t1", tags: { id: "t1", name: "Lead_LandingPage" } }, { tag_id: "t3", tags: { id: "t3", name: "Indicada" } }, { tag_id: "t2", tags: { id: "t2", name: "Cliente" } }] },
    { id: "c4", brand_id: B1, name: "Sofia Mendes Carvalho", email: "", phone: "+351922000444", source: "importacao", opted_in_whatsapp: false, opted_in_email: false, opted_in_sms: false, created_at: iso(-200), contact_tags: [] },
    { id: "c2", brand_id: B1, name: "Rita Almeida", email: "rita@exemplo.pt", phone: "+351933000111", source: "manual", opted_in_whatsapp: false, opted_in_email: true, opted_in_sms: false, birth_date: day(-9000), referred_by: "c1", created_at: iso(-9), contact_tags: [{ tag_id: "t2", tags: { id: "t2", name: "Cliente", color: "#1F7A4D" } }] },
  ],
  contracts: [
    { id: "k1", agency_id: AGENCY_ID, brand_id: B1, title: "Contrato de prestação de serviços", body_html: "<h1>Contrato</h1><p>Texto de exemplo do contrato.</p>", status: "signed", counterparty_name: "Marta Ferreira", counterparty_email: "marta@clinica.pt", body_hash: "abc123", sent_at: iso(-12), agency_signed_at: iso(-12), counterparty_signed_at: iso(-11), completed_at: iso(-11), created_at: iso(-14), updated_at: iso(-11), brands: { name: "Clínica Aurora" } },
    { id: "k2", agency_id: AGENCY_ID, brand_id: B2, title: "Proposta de CRM e automações", body_html: "<p>Rascunho.</p>", status: "draft", counterparty_name: "Ana WingCare", counterparty_email: "ana@wingcare.pt", body_hash: null, sent_at: null, agency_signed_at: null, counterparty_signed_at: null, completed_at: null, created_at: iso(-2), updated_at: iso(-1), brands: { name: "WingCare" } },
    { id: "k3", agency_id: AGENCY_ID, brand_id: B3, title: "Contrato de agendamento", body_html: "<p>Enviado.</p>", status: "sent", counterparty_name: "João Nobre", counterparty_email: "joao@nobre.pt", body_hash: "def456", sent_at: iso(-3), agency_signed_at: iso(-3), counterparty_signed_at: null, completed_at: null, created_at: iso(-4), updated_at: iso(-3), brands: { name: "Barbearia Nobre" } },
  ],
  contract_signers: [],
  brand_contract_files: [{ id: "f1", brand_id: B1, name: "Contrato assinado 2025.pdf", storage_path: `${B1}/x.pdf`, size_bytes: 482113, created_at: iso(-40) }],
  invoice_links: [
    { id: "i1", brand_id: B1, name: "Fatura de abril", url: "https://exemplo.pt/fatura-abril", document_date: day(-20), created_at: iso(-20) },
    { id: "i2", brand_id: B1, name: "Fatura de março", url: "https://exemplo.pt/fatura-marco", document_date: day(-50), created_at: iso(-50) },
  ],
  service_invoices: [
    { id: "v1", brand_id: B1, title: "Gestão de redes, abril", status: "sent", currency: "EUR", issue_date: day(-20), due_date: day(10), paid_at: null, notes: "", created_at: iso(-20), service_invoice_items: [{ id: "vi1", description: "Gestão mensal", quantity: 1, unit_price_cents: 49000 }] },
  ],
  automations: [
    { id: "a1", brand_id: B1, name: "Boas-vindas, novo lead", trigger_type: "contact_tagged", trigger_config: { tagId: "t1", stopTagIds: ["t2"], sendWindow: { days: [1, 2, 3, 4, 5], start: "09:00", end: "19:00", tz: "Europe/Lisbon" }, maxEmailsPerWeek: 3 }, status: "active", created_at: iso(-30) },
    { id: "a2", brand_id: B1, name: "Aniversário", trigger_type: "contact_birthday", trigger_config: { hourLocal: 10, daysBefore: 0, requireConsent: true }, status: "draft", created_at: iso(-5) },
  ],
  // Fluxo de exemplo do quadro (o mock ignora filtros: aparece em todas as automações).
  automation_steps: [
    { id: "as1", brand_id: B1, automation_id: "a1", position: 1, type: "action", action_type: "send_whatsapp", config: { body: "Olá {{nome}}! Obrigada pelo interesse. Quer que lhe envie os horários desta semana?" } },
    { id: "as2", brand_id: B1, automation_id: "a1", position: 2, type: "wait", wait_minutes: 1440, config: {} },
    { id: "as3", brand_id: B1, automation_id: "a1", position: 3, type: "condition", config: { check: { kind: "replied_whatsapp" } } },
    { id: "as3a", brand_id: B1, automation_id: "a1", parent_step_id: "as3", position: 1, type: "action", action_type: "create_deal", config: { path: "yes", pipelineId: "pl1", stageId: "ps2", title: "{{nome}}" } },
    { id: "as3b", brand_id: B1, automation_id: "a1", parent_step_id: "as3", position: 2, type: "action", action_type: "notify_team", config: { path: "yes", message: "{{nome}} respondeu às boas-vindas. Ligar hoje." } },
    { id: "as4", brand_id: B1, automation_id: "a1", position: 4, type: "action", action_type: "send_email", config: { subject: "Antes da primeira visita", preheader: "Três coisas que convém saber", body: "Olá {{nome}},\n\nAntes da primeira limpeza de pele...", requireConsent: true } },
    { id: "as5", brand_id: B1, automation_id: "a1", position: 5, type: "wait", wait_minutes: 4320, config: {} },
    { id: "as6", brand_id: B1, automation_id: "a1", position: 6, type: "condition", config: { check: { kind: "opened_email", stepId: "as4" } } },
    { id: "as6a", brand_id: B1, automation_id: "a1", parent_step_id: "as6", position: 1, type: "action", action_type: "add_tag", config: { path: "yes", tagId: "t3" } },
    { id: "as7", brand_id: B1, automation_id: "a1", position: 7, type: "action", action_type: "ask_question", config: { questionId: "wq1", templateName: "promo_dezembro", timeoutMinutes: 2880 } },
    { id: "as7a", brand_id: B1, automation_id: "a1", parent_step_id: "as7", position: 1, type: "action", action_type: "notify_team", config: { path: "marcar", message: "{{nome}} quer marcar." } },
    { id: "as7b", brand_id: B1, automation_id: "a1", parent_step_id: "as7", position: 1, type: "action", action_type: "send_whatsapp", config: { path: "precos", body: "Aqui tem a tabela de preços: {{link_tabela|}}" } },
    { id: "as8", brand_id: B1, automation_id: "a1", position: 8, type: "action", action_type: "create_task", config: { title: "Ligar a {{nome}}", dueInMinutes: 1440, onlyIf: { field: "interesse" } } },
  ],
  whatsapp_questions: [
    { id: "wq1", brand_id: B1, key: "interesse_inicial", name: "Interesse inicial", body: "O que gostava de fazer primeiro?", final_message: "Obrigada! Já lhe digo qualquer coisa.", options: [
      { id: "marcar", title: "Quero marcar", tags: ["Quer marcar"], next: [] },
      { id: "precos", title: "Ver preços", tags: ["Só a ver"], next: [] },
      { id: "duvida", title: "Tenho uma dúvida", tags: [], next: [] },
    ] },
  ],
  brand_lead_webhooks: [{ brand_id: B1, token: "0".repeat(64), enabled: true, default_tag_ids: ["t1"], default_source: "landing_page", default_country_code: "351" }],
  notifications: [
    {
      id: "n1", agency_id: AGENCY_ID, brand_id: B1, area: "automacoes", read_by: [],
      message: '2 execução(ões) da automação "Boas-vindas, novo lead" falharam:\n— +351912000001: Falha ao enviar WhatsApp para +351912000001: número inválido\n— +351913000002: Contacto "Rita Almeida" sem telefone.',
      created_at: iso(-0.02), brands: { name: "Clínica Aurora" },
    },
  ],
  pipelines: [{ id: "pl1", brand_id: B1, name: "Vendas", is_default: true, created_at: iso(-50) }],
  pipeline_stages: [
    { id: "ps1", pipeline_id: "pl1", name: "Novo Lead", position: 0 },
    { id: "ps2", pipeline_id: "pl1", name: "Contactado", position: 1 },
    { id: "ps3", pipeline_id: "pl1", name: "Proposta", position: 2 },
    { id: "ps4", pipeline_id: "pl1", name: "Ganho", position: 3, is_won: true },
  ],
  deals: [
    { id: "d1", brand_id: B1, pipeline_id: "pl1", stage_id: "ps1", contact_id: "c1", title: "Pack limpezas", value: 240, status: "open", created_at: iso(-3), stage_changed_at: iso(-3), contacts: { id: "c1", name: "Marta Ferreira" }, pipelines: { name: "Vendas" }, pipeline_stages: { name: "Novo Lead" } },
    { id: "d2", brand_id: B1, pipeline_id: "pl1", stage_id: "ps2", contact_id: "c3", title: "Depilação laser 6 sessões", value: 480, status: "open", created_at: iso(-20), stage_changed_at: iso(-12), contacts: { id: "c3", name: "Joana Pires" }, pipelines: { name: "Vendas" }, pipeline_stages: { name: "Contactado" } },
    { id: "d3", brand_id: B1, pipeline_id: "pl1", stage_id: "ps4", contact_id: "c2", title: "Pack brushing", value: 150, status: "won", created_at: iso(-15), stage_changed_at: iso(-2), contacts: { id: "c2", name: "Rita Almeida" }, pipelines: { name: "Vendas" }, pipeline_stages: { name: "Ganho" } },
  ],
  activities: [
    { id: "a1", brand_id: B1, contact_id: "c3", type: "note", body: "Prefere marcações ao fim da tarde. Pele sensível.", created_at: iso(-1) },
    { id: "a2", brand_id: B1, contact_id: "c3", deal_id: "d2", type: "stage_change", body: "Novo Lead para Contactado", created_at: iso(-12) },
  ],
  whatsapp_messages: [
    { id: "wm1", conversation_id: "wc1", direction: "inbound", type: "text", body: "Olá! Ainda há vaga para sábado de manhã?", created_at: iso(-0.1) },
    { id: "wm2", conversation_id: "wc1", direction: "outbound", type: "text", body: "Olá Joana, temos às 10h. Quer que reserve?", created_at: iso(-0.09) },
  ],
  email_sends: [
    { id: "es1", contact_id: "c2", status: "opened", sent_at: iso(-4), created_at: iso(-4), email_campaigns: { name: "Novembro", subject: "As novidades de novembro" }, contacts: { id: "c2", name: "Rita Almeida", email: "rita@exemplo.pt", phone: "+351933000111" } },
  ],
  form_submissions: [{ id: "fs1", submitted_at: iso(-40), answers: { a: 1, b: 2, c: 3 }, forms: { name: "Que profissional de estética és?" } }],
  automation_runs: [
    { id: "ar1", status: "waiting", next_run_at: iso(2), created_at: iso(-5), contact_id: "c1", current_step_id: "as2", contacts: { name: "Marta Ferreira" }, automations: { name: "Boas-vindas" }, automation_steps: { type: "action", action_type: "send_email" } },
    { id: "ar2", status: "failed", created_at: iso(-3), contact_id: "c2", current_step_id: "as1", error: "Falha ao enviar WhatsApp para +351913000002: número inválido", contacts: { name: "Rita Almeida" } },
  ],
  client_packs: [{ id: "cpk1", name: "Pack Brushing, 10 sessões", sessions_total: 10, sessions_used: 6, expires_at: iso(200), status: "active" }],
  contact_tags: [{ created_at: iso(-40), tags: { name: "Lead_LandingPage" } }, { created_at: iso(-30), tags: { name: "Cliente" } }],
  whatsapp_conversations: [
    { id: "wc1", brand_id: B1, contact_id: "c3", contacts: { id: "c3", name: "Joana Pires" }, wa_contact_phone: "+351961112233", last_message_at: iso(-0.09), last_inbound_at: iso(-0.1), read_at: null, window_expires_at: iso(0.8), status: "open" },
    { id: "wc2", brand_id: B1, contact_id: "c1", contacts: { id: "c1", name: "Marta Ferreira" }, wa_contact_phone: "+351912345678", last_message_at: iso(-2), last_inbound_at: iso(-2), read_at: iso(-1.9), window_expires_at: iso(-1), status: "open" },
    { id: "wc3", brand_id: B1, contact_id: null, contacts: null, wa_contact_phone: "+351935556677", last_message_at: iso(-3), last_inbound_at: iso(-3), read_at: iso(-2.9), window_expires_at: iso(-2), status: "closed" },
  ],
  whatsapp_accounts: [{ id: "wa1", brand_id: B1, provider: "twilio", display_phone: "+351 912 000 111", phone_number_id: "+351912000111", status: "connected" }],
  email_domains: [{ id: "ed1", brand_id: B1, domain: "clinicaaurora.pt", from_name: "Clínica Aurora", from_email: "ola@clinicaaurora.pt", verified: true, reply_to: null }],
  whatsapp_templates: [
    { id: "tp1", brand_id: B1, name: "promo_dezembro", status: "approved", body: "Olá {{1}}! Em dezembro a limpeza de pele tem 20% de desconto. Quer marcar?", variables: ["Primeiro nome"], layout: { quickReplies: [{ id: "q1", title: "Quero marcar" }, { id: "q2", title: "Agora não" }] }, created_at: iso(-30) },
    { id: "tp2", brand_id: B1, name: "lembrete_vaga", status: "pending", body: "Olá {{1}}, abriu uma vaga amanhã.", variables: ["Primeiro nome"], created_at: iso(-2) },
  ],
  whatsapp_campaigns: [
    { id: "wcp1", brand_id: B1, name: "Promo de dezembro", template_id: "tp1", status: "sent", created_at: iso(-6), whatsapp_templates: { name: "promo_dezembro", status: "approved", variables: ["Primeiro nome"] } },
  ],
  email_campaigns: [
    { id: "ec1", brand_id: B1, name: "Newsletter de novembro", subject: "As novidades de novembro", body_html: "Olá {{primeiro_nome|}},", status: "sent", created_at: iso(-4) },
    { id: "ec2", brand_id: B1, name: "Convite open day", subject: "", body_html: "", status: "draft", created_at: iso(-0.5) },
  ],
  sms_messages: [{ id: "sm1", brand_id: B1, contact_id: "c3", body: "Lembrete: amanhã às 10h, limpeza de pele.", status: "delivered", created_at: iso(-1.5), contacts: { id: "c3", name: "Joana Pires", phone: "+351961112233", email: "joana@exemplo.pt" } }],
  creative_options: [{ id: "co1", brand_id: B2, status: "sent" }],
  twilio_account_health: [{ brand_id: B3, status: "suspended" }],
  // Agenda (parte 5): hoje, ontem e amanhã; a visita v1 tem 3 partes.
  booking_appointments: [
    { id: "ba1", brand_id: B1, contact_id: "c3", visit_lead: true, starts_at: at(0, 10, 0), ends_at: at(0, 11, 0), customer_name: "Joana Pires", customer_phone: "+351961112233", status: "confirmed", source: "online", service_id: "sv1", staff_id: "st1", total_price: 55, deposit_status: "not_required", extra_services: [], booking_services: { name: "Limpeza de pele", category: "Rosto" }, booking_staff: { name: "Ana" } },
    { id: "bv1", brand_id: B1, contact_id: "c1", visit_id: "v1", visit_lead: true, team_notes: "Prefere verniz claro.", starts_at: at(0, 10, 0), ends_at: at(0, 10, 45), customer_name: "Marta Ferreira", customer_phone: "+351912345678", status: "confirmed", source: "manual", service_id: "sv2", staff_id: "st2", total_price: 20, deposit_status: "not_required", extra_services: [], booking_services: { name: "Manicure", category: "Unhas" }, booking_staff: { name: "Sofia" } },
    { id: "bv2", brand_id: B1, contact_id: "c1", visit_id: "v1", visit_lead: false, starts_at: at(0, 10, 45), ends_at: at(0, 11, 30), customer_name: "Marta Ferreira", customer_phone: "+351912345678", status: "confirmed", source: "manual", service_id: "sv3", staff_id: "st2", total_price: 25, deposit_status: "not_required", extra_services: [], booking_services: { name: "Pedicure", category: "Unhas" }, booking_staff: { name: "Sofia" } },
    { id: "bv3", brand_id: B1, contact_id: "c1", visit_id: "v1", visit_lead: false, starts_at: at(0, 11, 30), ends_at: at(0, 12, 30), customer_name: "Marta Ferreira", customer_phone: "+351912345678", status: "confirmed", source: "manual", service_id: "sv4", staff_id: "st3", total_price: 45, deposit_status: "not_required", extra_services: [], booking_services: { name: "Corte e brushing", category: "Cabelo" }, booking_staff: { name: "Sara" } },
    { id: "ba3", brand_id: B1, contact_id: "c2", visit_lead: true, starts_at: at(0, 15, 0), ends_at: at(0, 16, 0), customer_name: "Rita Almeida", customer_email: "rita@exemplo.pt", status: "pending_payment", source: "online", service_id: "sv1", staff_id: "st1", total_price: 55, deposit_required: true, deposit_status: "pending", deposit_amount: 27.5, extra_services: [{ id: "sv2", name: "Manicure", duration_minutes: 45, price: 20 }], created_at: iso(-0.01), booking_services: { name: "Limpeza de pele", category: "Rosto" }, booking_staff: { name: "Ana" } },
    { id: "ba4", brand_id: B1, contact_id: "c4", visit_lead: true, starts_at: at(-1, 16, 0), ends_at: at(-1, 17, 0), customer_name: "Inês Carvalho", status: "no_show", source: "online", service_id: "sv1", staff_id: "st1", total_price: 55, deposit_status: "not_required", extra_services: [], booking_services: { name: "Limpeza de pele", category: "Rosto" }, booking_staff: { name: "Ana" } },
    { id: "ba5", brand_id: B1, contact_id: "c5", visit_lead: true, starts_at: at(1, 11, 0), ends_at: at(1, 12, 0), customer_name: "Carla Sousa", customer_phone: "+351937778899", status: "confirmed", source: "app", service_id: "sv4", staff_id: "st3", total_price: 45, deposit_required: true, deposit_status: "paid", deposit_amount: 22.5, extra_services: [], created_at: iso(-2), booking_services: { name: "Corte e brushing", category: "Cabelo" }, booking_staff: { name: "Sara" } },
  ],
  booking_staff: [
    { id: "st1", brand_id: B1, name: "Ana", email: null, status: "active", created_at: iso(-200) },
    { id: "st2", brand_id: B1, name: "Sofia", email: null, status: "active", created_at: iso(-150) },
    { id: "st3", brand_id: B1, name: "Sara", email: null, status: "active", created_at: iso(-20) },
  ],
  booking_services: [
    { id: "sv1", brand_id: B1, name: "Limpeza de pele", category: "Rosto", duration_minutes: 60, price: 55, status: "active", sort_order: 1 },
    { id: "sv2", brand_id: B1, name: "Manicure", category: "Unhas", duration_minutes: 45, price: 20, status: "active", sort_order: 2 },
    { id: "sv3", brand_id: B1, name: "Pedicure", category: "Unhas", duration_minutes: 45, price: 25, status: "active", sort_order: 3 },
    { id: "sv4", brand_id: B1, name: "Corte e brushing", category: "Cabelo", duration_minutes: 60, price: 45, status: "active", sort_order: 4 },
  ],
  booking_service_staff: [],
  booking_availability: [1, 2, 3, 4, 5, 6].flatMap((wd) => [
    { staff_id: "st1", weekday: wd, start_time: "09:00", end_time: "18:00" },
    { staff_id: "st2", weekday: wd, start_time: "10:00", end_time: "19:00" },
    { staff_id: "st3", weekday: wd, start_time: "11:00", end_time: "19:00" },
  ]).concat([0].map((wd) => ({ staff_id: "st1", weekday: wd, start_time: "10:00", end_time: "14:00" }))),
  booking_reminder_settings: [
    { brand_id: B1, type: "confirmation", channel: "whatsapp", enabled: true },
    { brand_id: B1, type: "reminder_24h", channel: "whatsapp", enabled: true },
  ],
  booking_payment_settings: [{ brand_id: B1, enabled: true, percentage: 50, scope: "new_customers", exempt_tag_id: null }],
  action_plans: [{ id: "ap1", brand_id: B1, title: "Encher as manhãs de semana", status: "active", sort_order: 1, goals: [{ description: "a", completed: true }, { description: "b", completed: true }, { description: "c", completed: false }, { description: "d", completed: false }], created_at: iso(-10) }],
  contents: [
    { id: "ct1", brand_id: B1, type: "reel", platform: ["instagram"], title: "Antes e depois: limpeza de pele", approval_status: "pending", scheduled_date: day(3), scheduled_time: "18:00:00", client_note: null, media_urls: [], caption: "Resultado real, sem filtros.", script: "Abre com a cara da cliente antes, sem dizer nada.\nCorte para o depois, à luz da janela.\nTexto no ecrã: 45 minutos.\nFecha com: marca a tua no link da bio.", script_status: null, plan_month: day(0).slice(0, 8) + "01", plan_week: null, sent_for_approval_at: iso(-1), created_at: iso(-2) },
    { id: "ct2", brand_id: B1, type: "carrossel", platform: ["instagram", "facebook"], title: "5 erros de pedicure", approval_status: "pending", scheduled_date: day(5), client_note: null, media_urls: [MOCK_IMG("1. Cortar curto", "lavender"), MOCK_IMG("2. Lixar a seco", "mistyrose"), MOCK_IMG("3. Esquecer o calcanhar", "honeydew")], caption: "Guarda para a próxima marcação.", sent_for_approval_at: iso(-3), created_at: iso(-3) },
    { id: "ct3", brand_id: B1, type: "post", platform: ["facebook"], title: "Nova linha Podocare", approval_status: "approved", scheduled_date: day(0), client_note: null, media_urls: [MOCK_IMG("Podocare", "lightcyan")], caption: "Já disponível.", created_at: iso(-5) },
    { id: "ct4", brand_id: B1, type: "post", platform: ["instagram"], title: "Manhãs com 15% até às 12h", approval_status: "rejected", scheduled_date: day(2), client_note: "O preço está errado: é 15%, não 20%.", decided_by_name: "Ana Ferreira", media_urls: [MOCK_IMG("Manhãs -20%", "papayawhip")], caption: "Marque de manhã e poupe.", created_at: iso(-4) },
    { id: "ct5", brand_id: B1, type: "reel", platform: ["instagram", "tiktok"], title: "Um dia na clínica", approval_status: "idea", scheduled_date: null, plan_month: day(0).slice(0, 8) + "01", plan_week: 3, script: "", media_urls: [], caption: "", created_at: iso(-1) },
    { id: "ct6", brand_id: B1, type: "carrossel", platform: ["instagram"], title: "Como preparar a pele para o verão", approval_status: "producing", scheduled_date: day(8), plan_month: day(8).slice(0, 8) + "01", plan_week: null, script: "Slide 1: pergunta. Slide 2 a 5: um passo por slide.", script_status: "pending", sent_for_approval_at: iso(-2), media_urls: [], caption: "", created_at: iso(-1) },
    { id: "ct7", brand_id: B1, type: "post", platform: ["instagram", "facebook"], title: "Testemunho da Rita", approval_status: "scheduled", scheduled_date: day(1), scheduled_time: "12:30:00", metricool_status: "scheduled", media_urls: [MOCK_IMG("«Voltei a gostar da minha pele»", "lavenderblush")], caption: "Obrigada, Rita.", created_at: iso(-6) },
    { id: "ct8", brand_id: B1, type: "post", platform: ["instagram"], title: "Dia da mãe: vale oferta", approval_status: "published", scheduled_date: day(-4), media_urls: [MOCK_IMG("Vale oferta", "beige")], caption: "Ofereça tempo.", created_at: iso(-12) },
  ],
  pricing_calculations: [
    { id: "pc1", agency_id: AGENCY_ID, pricing_type: "recorrente", name: "Gestão de redes", inputs: {}, cost_lines: [], deliverables: [], margin_pct: 38, exclusivity: 1, current_price_practiced: 300, created_at: iso(-90) },
    { id: "pc2", agency_id: AGENCY_ID, pricing_type: "recorrente", name: "Stories", inputs: {}, cost_lines: [], deliverables: [], margin_pct: 41, exclusivity: 1, current_price_practiced: 120, created_at: iso(-89) },
    { id: "pc3", agency_id: AGENCY_ID, pricing_type: "recorrente", name: "Agendamento e app das clientes", inputs: {}, cost_lines: [], deliverables: [], margin_pct: 62, exclusivity: 1, current_price_practiced: 100, created_at: iso(-88) },
    { id: "pc4", agency_id: AGENCY_ID, pricing_type: "recorrente", name: "Reunião mensal e relatório", inputs: {}, cost_lines: [], deliverables: [], margin_pct: 35, exclusivity: 1, current_price_practiced: 50, created_at: iso(-87) },
  ],
  proposals: [
    { id: "pr1", agency_id: AGENCY_ID, client_name: "Café Brisa", slug: "cafe-brisa-1", status: "sent", approval_status: "pending", phases: [{ title: "Diagnóstico", description: "Perceber onde o café está hoje." }, { title: "Estratégia", description: "Posição e plano." }, { title: "Execução", description: "Pôr o plano em prática." }], services: [{ source_id: "pc1", name: "Gestão de redes", price_cents: 30000 }, { source_id: "pc2", name: "Stories", price_cents: 12000 }, { source_id: "pc4", name: "Reunião mensal e relatório", price_cents: 5000 }], total_cents: 47000, period: "mes", view_count: 3, last_viewed_at: iso(-1), created_at: iso(-6) },
    { id: "pr2", agency_id: AGENCY_ID, client_name: "Ótica Sol", slug: "otica-sol-1", status: "draft", approval_status: "pending", phases: [{ title: "Diagnóstico", description: "" }], services: [], total_cents: null, period: "mes", view_count: 0, created_at: iso(-2) },
  ],
  new_clients: [
    { id: "n1", agency_id: AGENCY_ID, business_name: "Florista Jasmim", person_name: "Joana Reis", email: "joana@jasmim.pt", stage: "reuniao", meeting_at: new Date(Date.now() + 3 * 3600000).toISOString(), created_at: iso(-1), updated_at: iso(0), meetings: { id: "m1", sector: "Florista", how_arrived: "Indicação da Clínica Aurora", relevant_data: "Vende sobretudo para casamentos. Quer encomendas pelo WhatsApp." }, meeting_id: "m1" },
    { id: "n2", agency_id: AGENCY_ID, business_name: "Café Brisa", person_name: "Pedro Alves", email: "pedro@brisa.pt", stage: "proposta", proposal_id: "pr1", created_at: iso(-7), updated_at: iso(-1), proposals: null },
    { id: "n3", agency_id: AGENCY_ID, business_name: "Ótica Sol", person_name: "Marta Lima", stage: "proposta", proposal_id: "pr2", created_at: iso(-3), updated_at: iso(-2), proposals: null },
    { id: "n4", agency_id: AGENCY_ID, business_name: "Padaria Norte", person_name: "Rui Costa", email: "rui@norte.pt", stage: "contrato", contract_id: "k4", created_at: iso(-12), updated_at: iso(-2), proposals: { id: "pr3", slug: "padaria", status: "accepted", services: [{ name: "Gestão de redes", price_cents: 30000 }], total_cents: 30000, period: "mes", accepted_at: iso(-4), accepted_by_name: "Rui Costa" }, contracts: { id: "k4", title: "Contrato de prestação de serviços, Padaria Norte", status: "sent", sent_at: iso(-2), agency_signed_at: iso(-2), counterparty_signed_at: null, counterparty_name: "Rui Costa" } },
    { id: "n5", agency_id: AGENCY_ID, business_name: "Estúdio Lua", person_name: "Sara Pinto", email: "sara@estudiolua.pt", stage: "marca", contract_id: "k5", created_at: iso(-20), updated_at: iso(-1), proposals: { id: "pr4", slug: "lua", status: "accepted", services: [{ name: "Gestão de redes", price_cents: 30000 }, { name: "Stories", price_cents: 12000 }, { name: "Reunião mensal e relatório", price_cents: 5000 }], total_cents: 47000, period: "mes", accepted_at: iso(-6) }, contracts: { id: "k5", title: "Contrato, Estúdio Lua", status: "signed", sent_at: iso(-3), agency_signed_at: iso(-3), counterparty_signed_at: iso(-1), counterparty_name: "Sara Pinto" } },
    { id: "n6", agency_id: AGENCY_ID, business_name: "Livraria Cais", person_name: "Tiago", stage: "perdido", lost_reason: "Adiou para o próximo ano", created_at: iso(-40), updated_at: iso(-30) },
  ],
  brand_agreements: [{ brand_id: B1, service: "Gestão de redes e Agendamento", includes: ["12 publicações por mês (posts, carrosséis e reels)", "Stories 5 dias por semana", "Plano do mês e relatório de resultados", "Uma reunião por mês"], excludes: "Anúncios pagos (orçamento à parte), sessões fotográficas.", price_cents: 45000, period: "mes", start_date: "2026-01-01", renew_date: "2026-12-31", notes: null }],
  brand_monthly_reports: [
    { id: "rep1", brand_id: B1, month: day(0).slice(0, 8) + "01", goal_value: 23, social: { reach: 18400, views: 42100, followers: 312, interactions: 2870, bestPosts: [{ type: "Reel", title: "Antes e depois: coloração", stat: "8 400 visualizações, 52 guardaram" }, { type: "Carrossel", title: "5 erros na manicure em casa", stat: "3 100 pessoas, 210 guardaram" }], bestTimes: "Terças e quintas, das 18:00 às 20:00.", audience: "88% mulheres, sobretudo dos 25 aos 44 anos, de Lisboa." }, business: null, reading: "As manhãs começaram a encher: mais 9 marcações do que no mês anterior, quase todas vindas da campanha por WhatsApp.", next_steps: [{ text: "Lançar o pack das manhãs na app", done: true }, { text: "Pedir 5 testemunhos por WhatsApp", done: false }], sent_at: null, updated_at: iso(-1) },
  ],
  content_comments: [
    { id: "cc1", brand_id: B1, content_id: "ct4", author_kind: "client", author_name: "Ana Ferreira", body: "Aqui deve dizer 15%.", pin: { media: 0, x: 0.5, y: 0.45, n: 1 }, created_at: iso(-1) },
    { id: "cc2", brand_id: B1, content_id: "ct4", author_kind: "team", author_name: "Ana Silva", body: "Corrijo hoje.", pin: null, created_at: iso(0) },
  ],
  content_settings: [{ brand_id: B1, approver_name: "Ana Ferreira", approver_phone: "912345678", link_approval: true, scripts_need_approval: true, remind_after_days: 2, auto_schedule: true, default_time: "18:00:00", content_types: ["post", "carrossel", "reel", "stories"], networks: ["instagram", "facebook", "tiktok", "linkedin"], metricool_user_id: "123456", metricool_blog_id: "98765", metricool_blog_name: "Clínica Aurora", metricool_networks: ["instagram", "facebook", "tiktok"], metricool_connected_at: iso(-20) }],
  content_share_links: [{ brand_id: B1, token: "demo-aprovar-token-aurora-0123456789abcdef", created_at: iso(-20) }],
  content_month_plans: [{ id: "mp1", brand_id: B1, month: day(0).slice(0, 8) + "01", objective: "Encher as manhãs de semana", goal: "20 marcações de manhã", weeks: [{ n: 1, theme: "Porquê de manhã" }, { n: 2, theme: "Resultados reais" }, { n: 3, theme: "Bastidores" }, { n: 4, theme: "Oferta das manhãs" }] }],
  content_schedules: [{ id: "cs1", brand_id: B1, title: "Planeamento de março", focus: "Lançamento Podocare", specific_actions: [], weeks: [], created_at: iso(-60) }],
  story_week_plans: [{ id: "sw1", brand_id: B1, week_start_date: MONDAY(0), objective: "", days: { segunda: [{ title: "Caixa de perguntas", steps: ["Abrir a caixa", "Responder às 3 melhores"] }], quarta: [{ title: "Bastidores da manhã", steps: ["Vídeo da preparação da sala"] }], sexta: [{ title: "Sondagem: manhã ou tarde?", steps: [] }] }, created_at: iso(-3) }],
  brand_birthdays: [{ id: "bd1", brand_id: B1, name: "Marta Lopes", birth_day: Number(day(6).slice(8, 10)), birth_month: Number(day(6).slice(5, 7)), created_at: iso(-30) }],
  scripts: [
    { id: "sc1", brand_id: B1, title: "Roteiro: bastidores da formação", content: "Cena 1: chegada das alunas.", status: "pending", client_note: null, created_at: iso(-1) },
  ],
  forms: [
    {
      id: "fm1", brand_id: B1, name: "Que profissional de estética és?", slug: "quiz-demo", type: "quiz", status: "published",
      thank_you_message: "Obrigada por responderes!", file_delivery_url: null, on_submit_tags: [], style: { introTitle: "Descobre o teu nível", introSubtitle: "Duas perguntas rápidas e mostramos-te a formação certa." },
      fields: [
        { id: "s1", type: "section", label: "Sobre ti", description: "Para sabermos a quem enviar o resultado." },
        { id: "q1", label: "O teu nome", type: "text", required: true, mapsTo: "name" },
        { id: "q3", label: "Que áreas te interessam?", type: "choice", multiple: true, required: true, options: [
          { id: "o4", label: "Estética facial", points: 1 },
          { id: "o5", label: "Unhas", points: 1 },
          { id: "o6", label: "Massagem", points: 1 },
        ] },
        { id: "s2", type: "section", label: "A tua experiência", description: "" },
        { id: "q2", label: "Quantas formações já tiraste?", type: "choice", required: true, options: [
          { id: "o1", label: "Nenhuma ainda", points: 0 },
          { id: "o2", label: "1 a 2", points: 5 },
          { id: "o3", label: "3 ou mais", points: 10 },
        ] },
      ],
      result_bands: [
        { id: "b1", min: 0, max: 4, title: "Estás a começar", description: "Ainda tens tudo por explorar — perfeito para a formação inicial." },
        { id: "b2", min: 5, max: 10, title: "Já tens experiência", description: "Podes avançar direto para as formações avançadas." },
      ],
      created_at: iso(-6),
    },
  ],
  plans: [],
};
FIXTURES.new_clients[1].proposals = FIXTURES.proposals[0];
FIXTURES.new_clients[2].proposals = FIXTURES.proposals[1];

// App das clientes (/app/aurora) e página pública (/agendar/aurora)
const PUBLIC_PAGE = {
  brand: { id: B1, name: "Dreams Studio", slug: "aurora", logo_url: null, client_app_enabled: true,
    style: { accentColor: "#C2A431", accentInk: "#1A0D0E", background: "#F6F1EA", surface: "#FFFDFA", ink: "#1A0D0E", titleFont: "Bodoni Moda", font: "Jost", tagline: "Cuidado com continuidade", contactPhone: "+351912345678" } },
  services: [
    { id: "s1", category: "Cabelo", name: "Brushing", description: "Secagem e modelação simples.", price: 10, duration_minutes: 30 },
    { id: "s2", category: "Massagem", name: "Massagem Relaxante de Aromas", description: "Massagem com óleos essenciais selecionados.", price: 37.5, duration_minutes: 30,
      option_groups: [{ id: "g1", name: "Duração", choices: [
        { id: "c1", name: "30 minutos", price: 0, extra_minutes: 0 },
        { id: "c2", name: "60 minutos", price: 27.5, extra_minutes: 30 },
      ] }] },
    { id: "s3", category: "Cabelo", name: "Coloração", description: "Coloração total ou do crescimento do cabelo.", price: 25, duration_minutes: 90,
      option_groups: [{ id: "g2", name: "Brushing", choices: [
        { id: "c3", name: "Sem brushing", price: 0, extra_minutes: 0 },
        { id: "c4", name: "Brushing curto", price: 0, extra_minutes: 20 },
        { id: "c5", name: "Brushing longo", price: 8.5, extra_minutes: 30, description: "Para cabelo abaixo dos ombros." },
      ] }, { id: "g3", name: "Comprimento", choices: [
        { id: "c6", name: "Raiz", price: 0, extra_minutes: 0 },
        { id: "c7", name: "Total", price: 19, extra_minutes: 15 },
      ] }] },
    { id: "s4", category: "Mãos", name: "Verniz Gel", description: "Manicure com aplicação de verniz gel.", price: 19, duration_minutes: 60 },
    { id: "s5", category: "Rosto", name: "Lifting de Pestanas", description: "Curvatura e definição natural das pestanas.", price: 25, duration_minutes: 60 },
    { id: "s6", category: "Cabelo", name: "Avaliação Capilar Gratuita", description: null, price: 0, duration_minutes: 30 },
  ],
  staff: [{ id: "st1", name: "Joana", photo_url: null }, { id: "st2", name: "Sofia", photo_url: null }],
  upsells: [
    { id: "u1", service_id: "s1", name: "Máscara de ouro", description: "Hidratação profunda com efeito luminoso.", price: 15, extra_duration_minutes: 15 },
    { id: "u2", service_id: "s3", name: "Tratamento de queratina", description: null, price: 12.5, extra_duration_minutes: 10 },
  ],
  packs: [
    { id: "p1", name: "Pack 5 limpezas", description: "Ideal para um tratamento contínuo.", price: 225, sessions_count: 5, service_ids: ["s1"], validity_days: 180 },
    { id: "p2", name: "Pack 10 massagens", description: null, price: 400, sessions_count: 9, service_ids: ["s2"], validity_days: null, bonus_sessions: 1, bonus_service_ids: ["s1"] },
  ],
  deposit: { enabled: true, percentage: 50, scope: "new_customers" },
  online_payments: true,
};
const PORTAL = {
  contact: { id: "c1", name: "Marta Ferreira", email: "marta@clinica.pt", phone: "+351912345678", opted_in_whatsapp: true, opted_in_sms: false, opted_in_email: true },
  appointments: [
    { id: "a1", starts_at: iso(9), ends_at: iso(9.04), status: "confirmed", service: "Massagem relaxante", staff: "Sofia", total_price: 45, deposit_status: "not_required", upsells: [], paid_with_pack: true },
    { id: "a2", starts_at: iso(3), ends_at: iso(3.04), status: "confirmed", service: "Limpeza de pele", staff: "Joana", total_price: 70, deposit_status: "paid", deposit_amount: 35, upsells: [{ name: "Máscara de ouro" }], paid_with_pack: false },
    { id: "a3", starts_at: iso(-12), ends_at: iso(-11.96), status: "completed", service: "Limpeza de pele", staff: "Joana", total_price: 55, deposit_status: "not_required", upsells: [], paid_with_pack: false },
    { id: "a4", starts_at: iso(-40), ends_at: iso(-39.96), status: "no_show", service: "Massagem relaxante", staff: "Sofia", total_price: 45, deposit_status: "not_required", upsells: [], paid_with_pack: false },
    { id: "a5", starts_at: iso(-70), ends_at: iso(-69.96), status: "completed", service: "Massagem relaxante", staff: "Sofia", total_price: 45, deposit_status: "not_required", upsells: [], paid_with_pack: true },
  ],
  packs: [{ id: "cp1", name: "Pack Brushing, 10 sessões", description: "Paga 9, a 10.ª é oferta", service_ids: [], sessions_total: 10, sessions_used: 6, expires_at: iso(200), purchased_at: iso(-80) }],
  careNotes: [{ category: "allergies", team_text: "Alergia a níquel.", client_text: null }],
  recommendations: [{ service: "Limpeza de pele", text: "Evite exposição solar nas 48 horas seguintes. Use protetor solar FPS 50." }],
  isNewCustomer: false,
};

function resolveData(state) {
  const rows = FIXTURES[state.table] || [];
  if (state.single || state.maybe) {
    const row = rows[0] || null;
    if (!row && state.single) return { data: null, error: { message: "Sem resultados (demonstração)" }, count: 0 };
    return { data: row, error: null, count: rows.length };
  }
  return { data: rows, error: null, count: rows.length };
}

function makeBuilder(table) {
  const state = { table, single: false, maybe: false };
  const proxy = new Proxy(function () {}, {
    get(_target, prop) {
      if (prop === "then") {
        const result = resolveData(state);
        return (resolve, reject) => Promise.resolve(result).then(resolve, reject);
      }
      if (prop === "single") return () => { state.single = true; return proxy; };
      if (prop === "maybeSingle") return () => { state.maybe = true; return proxy; };
      return () => proxy;
    },
  });
  return proxy;
}

const channelStub = { on() { return channelStub; }, subscribe() { return channelStub; }, unsubscribe() {} };
const session = { user: { id: USER_ID, email: "ana@empower.pt" } };
// ?login=1 mostra o ecrã de entrada (sem sessão)
const showLogin = typeof location !== "undefined" && new URLSearchParams(location.search).has("login");
const mfaParam = typeof location !== "undefined" ? new URLSearchParams(location.search).get("mfa") : null;
const mockMfa = { enrolled: mfaParam === "code" || mfaParam === "on", level: mfaParam === "on" ? "aal2" : "aal1", requires: mfaParam === "enroll" };

export const supabase = {
  from: (table) => makeBuilder(table),
  rpc: (name, args = {}) => {
    // aprovar de facto, para ver a animação do selo
    if (name === "approve_content") { const r = FIXTURES.contents.find((x) => x.id === args.p_id); if (r) r.approval_status = args.p_status; }
    if (name === "approve_script") { const r = FIXTURES.scripts.find((x) => x.id === args.p_id); if (r) r.status = args.p_status; }
    if (name === "submit_quiz_response") {
      const form = FIXTURES.forms.find((f) => f.id === args.p_form_id);
      let score = 0;
      for (const field of form?.fields || []) {
        if (field.type !== "choice") continue;
        const answer = args.p_answers?.[field.id];
        const ids = field.multiple && Array.isArray(answer) ? [...new Set(answer)] : typeof answer === "string" ? [answer] : [];
        for (const opt of field.options || []) if (ids.includes(opt.id)) score += opt.points || 0;
      }
      const band = (form?.result_bands || []).find((b) => score >= b.min && score <= b.max) || null;
      return Promise.resolve({ data: { submissionId: "sub-demo", score, band }, error: null });
    }
    if (name === "automation_stats") {
      const z = { done: 0, skipped: 0, failed: 0, yes: 0, no: 0, here: 0, sent: 0, opened: 0, clicked: 0, mailFailed: 0, paths: {} };
      return Promise.resolve({ data: {
        runs: { entered: 412, thisMonth: 126, thisWeek: 31, active: 37, finished: 362, failed: 13 },
        steps: {
          as1: { ...z, done: 124, failed: 2 }, as2: { ...z, done: 117, here: 9 }, as3: { ...z, yes: 41, no: 76 },
          as3a: { ...z, done: 41 }, as3b: { ...z, done: 41 }, as4: { ...z, done: 70, sent: 70, opened: 38, clicked: 12, skipped: 6 },
          as5: { ...z, done: 56, here: 14 }, as6: { ...z, yes: 21, no: 35 }, as6a: { ...z, done: 21 },
          as7: { ...z, done: 40, here: 15, paths: { marcar: 18, precos: 11, duvida: 4, timeout: 7 } }, as7a: { ...z, done: 18 }, as7b: { ...z, done: 11 },
          as8: { ...z, done: 30, skipped: 4 },
        },
      }, error: null });
    }
    if (name === "brand_month_stats") return Promise.resolve({ data: { visits: 214, visitsPrev: 196, noShows: 11, noShowsPrev: 14, revenue: 9840, revenuePrev: 9190, leads: 63, leadsPrev: 53 }, error: null });
    if (name === "proposal_public") { const pr = FIXTURES.proposals.find((x) => x.slug === args.p_slug && x.status !== "draft"); return Promise.resolve({ data: pr ? { ...pr, accepted_at: pr.accepted_at || null, agency_name: "Empower Marketing" } : null, error: null }); }
    if (name === "proposal_accept") return Promise.resolve({ data: { accepted_at: new Date().toISOString() }, error: null });
    if (name === "new_client_link_contract") return Promise.resolve({ data: null, error: null });
    if (name === "brand_report_send") { const r = FIXTURES.brand_monthly_reports[0]; r.sent_at = new Date().toISOString(); return Promise.resolve({ data: r, error: null }); }
    if (name === "booking_public_page") return Promise.resolve({ data: args.p_slug === "aurora" ? PUBLIC_PAGE : null, error: null });
    if (name === "client_portal_data") return Promise.resolve({ data: PORTAL, error: null });
    if (name === "client_referral_data") return Promise.resolve({ data: REFERRAL, error: null });
    if (name === "referral_public_info") return Promise.resolve({ data: args.p_code === "ab12cd34" ? { referrerFirstName: "Ana", bookingBanner: REFERRAL_CONTENT.bookingBanner } : null, error: null });
    if (name === "referral_team_overview") return Promise.resolve({ data: [{ id: "c1", name: "Marta Ferreira", phone: null, qualified: 2, pending: 1, friends: [{ name: "Rita Almeida", qualified_at: iso(-20) }, { name: "Joana", qualified_at: iso(-3) }, { name: "Sofia", qualified_at: null }], used: [{ level: 1, used_at: iso(-5) }] }], error: null });
    if (name === "team_list") return Promise.resolve({ data: [
      { id: USER_ID, name: "Ana Silva", email: "ana@empower.pt", role: "admin_geral", agency_id: AGENCY_ID, agency_name: "Empower Marketing", brand_ids: [], team_brand_ids: null, last_sign_in_at: iso(-1), invited_at: null, created_at: iso(-200) },
      { id: "u2", name: "Inês Rocha", email: "ines@empower.pt", role: "membro", agency_id: AGENCY_ID, agency_name: "Empower Marketing", brand_ids: [], team_brand_ids: null, last_sign_in_at: iso(-2), invited_at: null, created_at: iso(-90) },
      { id: "u3", name: "Tiago Lopes", email: "tiago@empower.pt", role: "membro", agency_id: AGENCY_ID, agency_name: "Empower Marketing", brand_ids: [], team_brand_ids: [B1, B3], last_sign_in_at: iso(-5), invited_at: null, created_at: iso(-60) },
      { id: "u4", name: "Marta Ferreira", email: "marta@clinicaaurora.pt", role: "aprovador_marca", agency_id: AGENCY_ID, agency_name: "Empower Marketing", brand_ids: [B1], team_brand_ids: null, last_sign_in_at: iso(-3), invited_at: null, created_at: iso(-30) },
      { id: "u5", name: "Rui Matos", email: "rui@barbearianobre.pt", role: "aprovador_marca", agency_id: AGENCY_ID, agency_name: "Empower Marketing", brand_ids: [B3], team_brand_ids: null, last_sign_in_at: null, invited_at: iso(-1), created_at: iso(-1) },
    ], error: null });
    if (name === "crm_contact_overview") return Promise.resolve({ data: [
      { contact_id: "c1", last_at: iso(-1), last_kind: "whatsapp", next_booking_at: iso(2) },
      { contact_id: "c3", last_at: iso(-0.1), last_kind: "whatsapp", next_booking_at: iso(4) },
      { contact_id: "c4", last_at: iso(-120), last_kind: "marcacao", next_booking_at: null },
    ], error: null });
    if (name === "my_mfa_status") return Promise.resolve({ data: { enrolled: mockMfa.enrolled, agencyRequires: mockMfa.requires, aal: mockMfa.level, satisfied: true }, error: null });
    if (name === "agency_set_require_mfa") { mockMfa.requires = !!args.p_on; return Promise.resolve({ data: null, error: null }); }
    if (name === "team_usage") return Promise.resolve({ data: { used: 3, limit: null, plan: null, clients: 2 }, error: null });
    return Promise.resolve({ data: /^(can_|is_)/.test(name) ? true : null, error: null });
  },
  channel: () => channelStub,
  removeChannel: () => {},
  auth: {
    getSession: async () => ({ data: { session: showLogin ? null : session } }),
    getUser: async () => ({ data: { user: session.user } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => ({ error: null }),
    signInWithPassword: async () => ({ error: null }),
    updateUser: async () => ({ error: null }),
    resetPasswordForEmail: async () => ({ error: null }),
    refreshSession: async () => ({ data: { session }, error: null }),
    // ?mfa=code pede o código ao entrar; ?mfa=enroll obriga a ativar; ?mfa=on já ativo.
    mfa: {
      listFactors: async () => ({ data: { totp: mockMfa.enrolled ? [{ id: "f1", status: "verified", factor_type: "totp" }] : [], all: [] }, error: null }),
      getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: mockMfa.level, nextLevel: mockMfa.enrolled ? "aal2" : "aal1" }, error: null }),
      enroll: async () => ({ data: { id: "f1", type: "totp", totp: { secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://totp/BigBoss", qr_code: "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><rect width="21" height="21" fill="white"/><path d="M1 1h7v7H1zM13 1h7v7h-7zM1 13h7v7H1zM10 10h2v2h-2zM14 14h3v3h-3z" fill="black"/></svg>') } }, error: null }),
      challengeAndVerify: async ({ code }) => {
        if (code !== "123456") return { error: { message: "Invalid TOTP code entered" } };
        mockMfa.enrolled = true; mockMfa.level = "aal2"; return { data: {}, error: null };
      },
      unenroll: async () => { mockMfa.enrolled = false; mockMfa.level = "aal1"; return { data: {}, error: null }; },
    },
  },
  storage: {
    from: () => ({
      upload: async () => ({ error: null }),
      remove: async () => ({ error: null }),
      list: async () => ({ data: [], error: null }),
      getPublicUrl: () => ({ data: { publicUrl: "" } }),
      createSignedUrl: async () => ({ data: { signedUrl: "#" }, error: null }),
    }),
  },
  functions: { invoke: async () => ({ data: {}, error: null }) },
};

// Página de assinatura de demonstração (/assinar/<64 hex>): ler, assinar e voltar a ler.
let mockSigned = false;
export async function invokeFunction(name, body = {}) {
  if (name === "contract-sign") {
    if (body.action === "sign") { mockSigned = true; return { ok: true }; }
    const sig = (role, name2, email, signed) => ({ role, name: name2, email, signature_image: null, signed_at: signed ? iso(-1) : null, signed_ip: signed ? "203.0.113.7" : null, signed_body_hash: null });
    return {
      contract: {
        id: "k9", title: "Contrato de prestação de serviços", status: mockSigned ? "signed" : "sent", body_hash: "abc123",
        body_html: "<h1>Contrato de prestação de serviços</h1><p>Entre a agência Empower Boss e a Clínica Aurora, acordam-se a gestão das redes sociais e o acompanhamento mensal dos resultados.</p><h2>Cláusula 1.ª</h2><p>O prestador publica doze peças por mês.</p><p>{{assinatura_agencia}}</p><p>{{assinatura_cliente}}</p>",
        sent_at: iso(-2), completed_at: mockSigned ? iso(0) : null, counterparty_name: "Marta Ferreira", counterparty_email: "marta@clinica.pt", agency_name: "Empower Marketing",
      },
      signers: [sig("agency", "Ana Silva", "ana@empower.pt", true), sig("counterparty", mockSigned ? "Marta Ferreira" : "Marta Ferreira", "marta@clinica.pt", mockSigned)],
      canSign: !mockSigned,
    };
  }
  if (name === "content-share") {
    if (body.action === "decide") return { ok: true };
    const pend = FIXTURES.contents.filter((x) => x.approval_status === "pending");
    return {
      brand: { name: "Clínica Aurora", logoUrl: null },
      pending: [
        ...pend.map((r) => ({ kind: "content", id: r.id, type: { post: "Publicação", carrossel: "Carrossel", reel: "Reel" }[r.type], isVideo: r.type === "reel", title: r.title, platforms: r.platform, date: r.scheduled_date, time: r.scheduled_time ? r.scheduled_time.slice(0, 5) : null, caption: r.caption, media: r.media_urls, script: r.script || "", comments: [] })),
        { kind: "script", id: "ct6", type: "Carrossel", isVideo: false, title: "Como preparar a pele para o verão", platforms: ["instagram"], date: day(8), time: null, caption: "", media: [], script: "Slide 1: pergunta. Slide 2 a 5: um passo por slide.", comments: [] },
      ],
      approved: [{ id: "ct7", title: "Testemunho da Rita", type: "Publicação", date: day(1), time: "12:30", status: "scheduled" }],
    };
  }
  if (name === "metricool") return { ok: true, profiles: [{ id: "98765", name: "Clínica Aurora", networks: ["instagram", "facebook", "tiktok"] }] };
  if (name === "messaging-costs") return { summary: { balance: 42.3, monthSpent: 12.4, monthMessages: 310, low: false } };
  if (name === "booking-availability") {
    const base = new Date(`${body.date}T09:00:00`);
    return { slots: [0, 1, 2, 4, 5, 6, 7].map((h) => new Date(base.getTime() + h * 3600000).toISOString()) };
  }
  return {};
}

// Igual ao de lib/supabaseClient.js: na demonstração cada pedido devolve tudo de uma vez.
export async function fetchAll(build) {
  const { data, error } = await build();
  if (error) throw error;
  return data || [];
}
