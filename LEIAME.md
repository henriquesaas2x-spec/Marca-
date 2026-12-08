# Marcaí — guia de instalação (para o dono do sistema)

Sistema de agendamento por assinatura para salões, barbearias, pet shops, clínicas e estúdios.
Este guia coloca tudo no ar em mais ou menos 1 hora. Faça na ordem.

## O que tem nesta pasta

| Pasta / arquivo | Para que serve |
|---|---|
| `supabase/schema.sql` | Banco de dados completo (tabelas, segurança, regras de bloqueio e exclusão) |
| `public/` | O app (o que o cliente usa), a página pública de agendamento, o painel admin, termos e tutorial do WhatsApp |
| `src/worker.js` | O "servidor": gera o pagamento no Mercado Pago, recebe a confirmação de pagamento, envia os lembretes do WhatsApp e roda a rotina diária de bloqueio/exclusão |
| `wrangler.jsonc` | Configuração do Cloudflare |

Custos para começar: **zero** (Supabase grátis, Cloudflare grátis, Mercado Pago só cobra taxa quando você recebe).

---

## Passo 1 — Banco de dados (Supabase)

1. Entre em [supabase.com](https://supabase.com), clique em **New project**. Nome: `marcai`. Região: **South America (São Paulo)**. Anote a senha do banco.
2. Quando o projeto terminar de criar, abra **SQL Editor → New query**, cole TODO o conteúdo de `supabase/schema.sql` e clique em **Run**. Deve aparecer "Success".
3. Em **Project Settings → API** (ou **API Keys**), anote:
   - **Project URL** (ex.: `https://abcd1234.supabase.co`)
   - **anon / publishable key** → vai no app (é pública, pode ficar no site)
   - **service_role / secret key** → vai SÓ no Cloudflare. **Nunca coloque essa chave no `config.js` nem em lugar nenhum do site.**
4. Em **Authentication → Sign In / Providers → Email**:
   - Para o cliente entrar na hora após criar a conta, **desligue "Confirm email"** (recomendado para vender).
   - Se preferir manter a confirmação por e-mail, tudo bem: o cliente só precisa clicar no link do e-mail antes do primeiro login.

> O plano grátis do Supabase **pausa o projeto depois de 7 dias sem uso** e não faz backup. Com clientes usando todo dia ele não pausa, mas quando chegar a uns 10–15 assinantes, passe para o **Pro (US$ 25/mês)**: tem backup diário e nunca pausa.

## Passo 2 — Configurar o app

Abra `public/js/config.js` e preencha:

```js
SUPABASE_URL: 'https://abcd1234.supabase.co',
SUPABASE_ANON_KEY: 'sua-chave-anon-ou-publishable',
WHATSAPP_SUPORTE: '5547996302864',          // seu WhatsApp de suporte
SITE_VENDAS: 'https://marcai.segrededodivino.com',
```

## Passo 3 — Publicar no Cloudflare

**Opção A (sem programar, recomendada):**
1. Crie um repositório no GitHub (pode ser privado) e envie esta pasta inteira (`public`, `src`, `supabase`, `wrangler.jsonc`, este arquivo).
2. No [painel do Cloudflare](https://dash.cloudflare.com) → **Workers & Pages → Create → Import a repository**, escolha o repositório e clique em **Deploy**. O Cloudflare lê o `wrangler.jsonc` sozinho.
3. Pronto: o app fica em `https://marcai.SEU-USUARIO.workers.dev`. Toda vez que você mudar algo no GitHub, ele publica de novo.

**Opção B (pelo terminal):** `npx wrangler login` e depois `npx wrangler deploy` dentro desta pasta.

### Variáveis secretas
No Worker, vá em **Settings → Variables and Secrets → Add** e crie (tipo **Secret**):

| Nome | Valor |
|---|---|
| `SUPABASE_URL` | a Project URL do passo 1 |
| `SUPABASE_SERVICE_KEY` | a service_role / secret key do passo 1 |
| `MP_ACCESS_TOKEN` | o **Access Token** do Mercado Pago (passo 4). Para testar use o de teste (começa com `TEST-`); depois troque pelo de produção (`APP_USR-...`) |
| `MP_WEBHOOK_SECRET` | a **assinatura secreta** dos Webhooks do Mercado Pago (passo 4) |

Teste: abra `https://SEU-WORKER/api/status`. Deve aparecer `{"ok":true,...,"supabase":true}`.

### Voltar ao Supabase
Em **Authentication → URL Configuration**:
- **Site URL**: `https://marcai.SEU-USUARIO.workers.dev`
- **Redirect URLs**: adicione `https://marcai.SEU-USUARIO.workers.dev/**`

(Isso faz o link de "esqueci minha senha" voltar para o app.)

## Passo 4 — Pagamentos (Mercado Pago)

O assinante escolhe entre duas formas na tela **Assinatura**:
- **Pix, boleto ou cartão**: paga um período por vez. No anual, o cartão pode ser parcelado em até 12x. O app mostra um aviso 5 dias antes de vencer.
- **Cartão com renovação automática**: o Mercado Pago cobra sozinho todo mês (ou todo ano). O assinante pode cancelar a renovação pelo próprio app.

1. Entre em [mercadopago.com.br/developers](https://www.mercadopago.com.br/developers) com a sua conta Mercado Pago → **Suas integrações → Criar aplicação**. Nome: `Marcaí`. Tipo: pagamentos online / assinaturas.
2. Na aplicação, abra **Credenciais de teste** e copie o **Access Token** (começa com `TEST-`). Coloque em `MP_ACCESS_TOKEN` no Cloudflare.
3. Na aplicação, abra **Webhooks → Configurar notificações**:
   - URL (modo de teste e modo produção): `https://marcai.SEU-USUARIO.workers.dev/api/mp/webhook`
   - Eventos: marque **Pagamentos** e **Planos e assinaturas** (assinaturas e pagamentos recorrentes)
   - Salve, clique para revelar a **assinatura secreta** e coloque em `MP_WEBHOOK_SECRET` no Cloudflare.
4. Faça o teste completo (Passo 6).
5. Funcionou? Em **Credenciais de produção**, ative as credenciais (o Mercado Pago pede alguns dados do negócio), copie o Access Token de produção (`APP_USR-...`) e troque o `MP_ACCESS_TOKEN`. Confira se a URL do webhook está salva também no **modo produção**.

Taxas: veja as taxas atuais no seu painel do Mercado Pago (variam conforme o prazo de recebimento que você escolher).

## Passo 5 — Virar administrador

1. Abra o app, clique em **Criar conta grátis** e crie a SUA conta (pode ser um negócio de teste).
2. No Supabase → **SQL Editor**, rode (com o seu e-mail):

```sql
insert into public.admins (user_id)
select id from auth.users where email = 'seu@email.com'
on conflict do nothing;
```

3. Acesse `https://SEU-WORKER/admin.html`. Lá você vê todos os assinantes, a receita recorrente, quem está em teste, atrasado ou bloqueado, e pode dar dias extras (+7, +30, +1 ano), trocar plano, mudar situação, anotar e excluir contas.

## Passo 6 — Teste completo (no sandbox)

1. Crie uma conta nova (aba anônima) → já entra no app com 7 dias de teste.
2. Cadastre um serviço, um profissional, faça um agendamento, marque como pago → aparece no Financeiro.
3. Abra o link de agendamento (`/a/nome-do-negocio`) no celular e marque um horário como se fosse cliente.
4. Vá em **Assinatura**, escolha **Pix, boleto ou cartão** e clique em pagar. Abre o checkout do Mercado Pago.
5. Pague com um **cartão de teste** (a lista fica em Suas integrações → Contas e cartões de teste) usando o nome do titular **APRO**, que simula pagamento aprovado. O ideal é pagar logado com uma **conta de comprador de teste** (crie em Contas de teste), não com a sua conta real. Em segundos a conta no Marcaí muda para **Ativo** e a validade avança 1 mês (ou 1 ano no plano anual).
6. Repita com **Cartão com renovação automática**, informando o e-mail da conta de comprador de teste.

## Como funciona o ciclo automático

| Situação | O que acontece |
|---|---|
| Conta nova | 7 dias de teste com tudo liberado |
| Pagou | Fica **Ativo**; validade avança 1 mês (mensal) ou 12 meses (anual). Se pagar durante o teste, os dias de teste que sobram não se perdem |
| Venceu | Vira **Atrasado**, mas continua funcionando por **3 dias de tolerância** |
| 3 dias sem pagar | **Bloqueado**: vê os dados mas não cria nem altera nada; a página de agendamento para de aceitar horários |
| 30 dias bloqueado | A conta e todos os dados são **apagados** automaticamente |
| Pagou em qualquer momento antes disso | Volta na hora |

A rotina roda sozinha todo dia às 3h (Brasília). Os lembretes de WhatsApp são verificados a cada hora.

## Recursos para o dono do negócio (todos os planos)

- **Horários inteligentes**: além da grade (ex.: a cada 30 min), o sistema oferece sozinho os encaixes que sobram: o minuto em que o atendimento anterior termina (10:45), o horário que cabe certinho antes do próximo atendimento e o primeiro horário depois do almoço, sempre respeitando a duração de cada serviço.
- **Bloquear cliente**: na ficha do cliente → **Bloquear** (com motivo). Cliente bloqueado não consegue marcar pelo link; o dono ainda pode agendar manualmente e vê um aviso 🚫.
- **Cartão fidelidade**: em **Configurações → Cartão fidelidade**, o dono escolhe quantos atendimentos completam o cartão (3 a 20) e o prêmio. Cada atendimento **concluído** vale 1 selo. O cartão aparece na ficha, no agendamento, na página pública e depois que o cliente agenda online. Quando completa, o botão **Entregar prêmio** zera o cartão.

## WhatsApp automático

Cada cliente seu (plano Profissional) liga o envio automático com o número e a conta Meta dele, seguindo o tutorial que já está no app (`/tutorial-whatsapp.html`). As mensagens são pagas pelo próprio negócio direto à Meta, então **não geram custo para você**. Usa só a API oficial: sem risco de banimento.

Os planos Essencial e Profissional também têm os lembretes "com 1 toque" (abre o WhatsApp com a mensagem pronta), que não custam nada.

## Site de vendas e Pixel do Meta

- O site de vendas é o arquivo `index.html` do pacote **Marcai-site-vendas.zip** (entregue à parte). Antes de subir, abra o arquivo e troque a linha `var APP = 'https://marcai.SEU-USUARIO.workers.dev';` pelo endereço real do seu app.
- Os botões "Testar grátis" levam direto para a tela de cadastro do app, já com o plano e o ciclo (mensal/anual) escolhidos, e repassam os parâmetros do anúncio (utm, fbclid).
- Pixel `1451966573237613`, eventos:
  - **Site**: `PageView`, `ViewContent` (chegou nos preços), `Lead` (clicou em testar grátis)
  - **App**: `CompleteRegistration` e `StartTrial` (criou a conta), `InitiateCheckout` (abriu a fatura para assinar)
- Para campanhas, otimize para **CompleteRegistration** (quem realmente começou o teste). No começo, se tiver poucos cadastros, use **Lead**.
- O Pixel do app fica em `public/js/config.js` (`META_PIXEL`). Deixe vazio para desligar.

## Domínio

- O **app** fica no endereço do Cloudflare (`marcai.SEU-USUARIO.workers.dev`).
- O **site de vendas** fica em `marcai.segrededodivino.com` (subdomínio na sua hospedagem), com os botões apontando para o app.
- Se no futuro quiser o app em `app.segrededodivino.com`, é preciso mover o DNS do domínio para o Cloudflare (grátis) e adicionar um **Custom Domain** no Worker. Depois disso, atualize a Site URL no Supabase e a URL do webhook no Mercado Pago.

## Planos e preços

Para mudar valores, altere nos dois lugares:
- `src/worker.js` → constante `PRECOS` (o que é cobrado)
- `supabase/schema.sql` → função `preco_plano` (rode só essa função de novo no SQL Editor) e os textos em `public/js/conta.js`

Hoje: Essencial R$ 39,90/mês ou R$ 397/ano (até 3 profissionais) · Profissional R$ 59,90/mês ou R$ 597/ano (ilimitado + WhatsApp automático, comissões, contas a pagar e relatórios).

## Atualizações do sistema

O `schema.sql` pode ser rodado de novo a qualquer momento sem apagar dados: ele só cria o que falta. Sempre que receber uma versão nova, rode o `schema.sql` de novo no SQL Editor e publique os arquivos novos.

## Problemas comuns

- **"App não configurado"** → falta preencher `public/js/config.js`.
- **Pagar dá erro "Pagamento ainda não configurado"** → falta o `MP_ACCESS_TOKEN` no Cloudflare.
- **Renovação automática dá erro de e-mail** → o assinante precisa usar o e-mail da conta Mercado Pago com que vai pagar. Se não tiver conta, use "Pix, boleto ou cartão".
- **Pagou e não liberou** → no painel do Mercado Pago, abra **Webhooks** e veja o histórico de notificações. Erro 401 = `MP_WEBHOOK_SECRET` diferente da assinatura secreta do painel. Enquanto isso, libere manualmente no painel admin (+30 dias).
- **Ver erros do servidor** → Cloudflare → seu Worker → **Logs / Observability**.
- **Atualizei e o celular mostra a versão antiga** → mude `VERSAO` em `public/sw.js` (ex.: `marcai-v2`) a cada atualização.
