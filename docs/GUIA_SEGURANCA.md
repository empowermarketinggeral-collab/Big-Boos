# Guia de segurança: definições do Supabase e da Vercel

Fase 3 da revisão de segurança. Estas definições são feitas nos painéis e não precisam de código. Faz-as por esta ordem. Cada uma diz onde fica e porquê.

Os nomes dos menus mudam de vez em quando. Se não encontrares um, procura pela palavra em destaque.

## 1. Supabase: palavras-passe

**Authentication → Sign In / Providers → Email** (em alguns projetos, **Authentication → Policies** ou **Settings**)

- **Minimum password length**: 10.
- **Password requirements**: letras e números, no mínimo. Só se aplica às palavras-passe novas; as atuais continuam a entrar.
- **Prevent use of leaked passwords**: ligar. Recusa palavras-passe que já apareceram em fugas de dados (HaveIBeenPwned). Só existe no plano Pro.
- **Secure email change**: ligado. Mudar o email pede confirmação nos dois endereços.
- **Secure password change**: ligado, se existir. Mudar a palavra-passe pede uma sessão recente.

## 2. Supabase: código em 2 passos (equipa)

**Authentication → Multi-Factor**

- **TOTP (App Authenticator)**: tem de estar **Enabled** (já vem assim por omissão).
- Corre a migração `129_codigo_2_passos.sql`.

Depois disto, no Big Boss:

1. Cada pessoa da equipa ativa o código em **Equipa e acessos → Código em 2 passos**. Começa por ti.
2. Com o teu código ativo, liga **Obrigar a equipa da agência**. Quem ainda não o tiver tem de o ativar ao entrar.
3. As clientes (aprovadoras e app das clientes) não são afetadas.

A base de dados faz cumprir o código: quem o tem ativado não vê nem muda dados só com a palavra-passe.

Se alguém perder o telemóvel, no Supabase vai a **Authentication → Users**, abre a pessoa e apaga o fator em **MFA factors**. Na entrada seguinte ativa um novo. Se a agência obrigar ao código, o Big Boss pede-lhe para o ativar logo.

## 3. Supabase: proteção contra robôs (Turnstile)

Opcional. O código já está pronto. Faz pela ordem abaixo, senão o login falha.

1. **Cloudflare → Turnstile → Add widget**. Nos domínios, põe o do Big Boss e o da app das clientes (Dreams). Modo **Managed**.
2. **Vercel**, nos dois projetos (Big Boss e Dreams): **Settings → Environment Variables** → `VITE_TURNSTILE_SITE_KEY` = a Site Key. Faz um novo deploy.
3. **Supabase → Authentication → Attack Protection → Enable Captcha protection** → Turnstile, com a Secret Key.
4. **Supabase → Edge Functions → Secrets** → `TURNSTILE_SECRET_KEY` = a mesma Secret Key. Este segredo serve a marcação sem sessão.

## 4. Supabase: limites e sessões

**Authentication → Rate Limits**

Deixa os valores de omissão. Confirma que **Sign ups and sign ins** e **Token verifications** não estão no máximo.

**Authentication → Sessions** (plano Pro)

- **Inactivity timeout**: 7 dias. Quem não abrir o Big Boss durante 7 dias volta a fazer login.

## 5. Supabase: Security Advisor

**Advisors → Security Advisor**

Carrega em **Rerun linter**. Manda-me uma captura do que aparecer a vermelho (ERROR) e a amarelo (WARN). São esperados alguns avisos que não são problema:

- **Function search_path mutable** em funções antigas sem `security definer`;
- **Extension in public**.

Não mudes nada por lá sem me mostrares primeiro.

## 6. Supabase: cópias de segurança

**Database → Backups**

- No plano Pro há uma cópia diária, guardada 7 dias. Confirma que a lista mostra cópias recentes.
- **Point in Time Recovery** (extra pago) deixa voltar a qualquer minuto. Vale a pena quando a app tiver muitas clientes a pagar.
- Uma vez por mês, guarda uma cópia fora do Supabase: **Database → Backups → Download** na cópia mais recente. Guarda-a no Google Drive, numa pasta só tua.

## 7. Supabase: quem entra no painel

**Organization → Team**

- Só pessoas de confiança, e cada uma com o papel mais baixo que precise (**Developer** em vez de **Owner**).
- Na tua conta do Supabase (canto inferior esquerdo → **Account preferences** → **Multi-factor authentication**), ativa o código em 2 passos. Quem entra no painel do Supabase vê tudo.
- Faz o mesmo na **Vercel**, na **Cloudflare**, na **Twilio**, na **Stripe** e no **GitHub**.

## 8. Vercel: Firewall

No projeto do Big Boss: **Firewall**

- **Bot Protection** (ou **Bot Management**): ligar em modo **Log** durante uma semana. Se não aparecer nada estranho, passa para **Challenge**.
- **Attack Challenge Mode**: deixa desligado. Liga só se a app estiver a ser atacada (muitos pedidos de repente). Desliga depois.

No mesmo projeto: **Settings → Deployment Protection**

- **Vercel Authentication** nos deploys de **Preview**: ligado. As versões de teste não ficam abertas ao público.

## 9. Depois de tudo

- Abre o Big Boss num separador anónimo e entra: deve pedir o código.
- Abre uma página de marcação e um formulário público: devem funcionar sem login.
- Diz-me se algum aviso do Security Advisor ficou por resolver.
