# Engineering Journal — dailyLinked

Registo técnico de arquitetura, integrações de APIs, resolução de problemas (*debugging*) e decisões de engenharia do projeto **dailyLinked**.

---

## 1. Integração OAuth 2.0 com TikTok (Concluída)

### Objetivo
Implementar o fluxo completo de autenticação e autorização OAuth 2.0 com a API do TikTok (`v2`), garantindo a obtenção, renovação e persistência segura dos tokens na base de dados PostgreSQL (`dailylinked_db`) para suportar o futuro agendamento multi-plataforma (LinkedIn + TikTok).

### Arquitetura Implementada
* **Rotas de Autenticação (`src/server.js` e `src/controllers/authController.js`):**
  * `GET /auth/tiktok`: Gera um `state` assinado com JWT (`expiresIn: '10m'`) contendo o `userId` do utilizador autenticado e redireciona para o endpoint oficial de autorização do TikTok (`https://www.tiktok.com/v2/auth/authorize/`).
  * `GET /auth/tiktok/callback`: Valida o `state` JWT contra ataques CSRF, troca o `code` temporário por `access_token` e `refresh_token` via `POST https://open.tiktokapis.com/v2/oauth/token/` (`application/x-www-form-urlencoded`), obtém os dados básicos do perfil (`open_id`, `display_name`, `avatar_url`) e executa um `UPSERT` na tabela `social_accounts`.
* **Escopos Autorizados:** `user.info.basic`, `video.upload`, `video.publish`.
* **Conta Validada (Sandbox):** `@arcanjo_labs` (`Arcanjo_Labs`), gravada com sucesso em `social_accounts` (`id = 1`, `user_id = 1`).

---

## 2. Por que o `ngrok` exige atenção em fluxos OAuth 2.0?

Durante o desenvolvimento local, o servidor Node.js corre em `http://localhost:3000`, que é inacessível a partir da internet pública. Os provedores OAuth (como o TikTok) exigem um **Redirect URI público com HTTPS** e bloqueiam qualquer redirecionamento que não coincida exata e literalmente com o URL registado no portal de programadores.

* **Problema dos túneis temporários:** Sem um domínio fixo, cada reinício do `ngrok` gera um subdomínio aleatório, invalidando o `TIKTOK_REDIRECT_URI` no `.env` e na configuração da app no TikTok Developer Portal.
* **Solução aplicada:** Utilização de domínio estático gratuito do `ngrok` (`https://exponent-agreed-swear.ngrok-free.dev`) vinculado à porta local `3000`:
  ```bash
  ngrok http --url=exponent-agreed-swear.ngrok-free.dev 3000


## 3. Segurança CSRF no OAuth do TikTok, diagnóstico do `POST /posts` e roteamento no `postScheduler.js`

* **Contexto:** Finalização da autenticação dupla (LinkedIn e TikTok), investigação do alerta `"Falha de comunicação com o servidor."` no frontend e preparação do motor de agendamento (`src/jobs/postScheduler.js`) para respeitar a coluna `platform` em vez de enviar tudo para o LinkedIn.
* **CSRF e validação de `state` no OAuth (`src/controllers/authController.js`):**
  * CSRF não se limita a formulários HTML: abrange qualquer pedido autenticado/redirecionado iniciado por terceiros sem intenção do utilizador (incluindo callbacks OAuth).
  * Adicionou-se `nonce` criptográfico (`crypto.randomBytes(16).toString('hex')`) declarado antes do `jwt.sign(...)`, corrigiu-se a estrutura do payload/opções com TTL curto (`10m`) e adicionou-se `const crypto = require('crypto')` no topo do ficheiro.
  * Em `handleTikTokCallback`, reforçou-se a verificação para exigir `decodedState.provider === 'tiktok'` e `decodedState.nonce` presente (devolvendo `400` caso contrário).
* **Diagnóstico do `POST /posts` e UX (`src/public/app.js` / `src/server.js`):**
  * O registo chegou a ser persistido/processado em alguns testes, mas a UI exibiu `"Falha de comunicação com o servidor."` (apontando para falhas pós-submit, parsing de respostas não-JSON/túnel `ngrok` ou erro no recarregamento da fila `loadPosts()`).
  * Mesmo com o túnel estático `https://exponent-agreed-swear.ngrok-free.dev` ativo na porta `3000`, é necessário confirmar pelo DevTools (`Network` + `Console`) o status/body exato do `POST /posts` e isolar o `catch` do agendamento do `catch` de atualização da lista.
* **Roteamento multiplataforma no `src/jobs/postScheduler.js`:**
  * A query anterior omitia `p.platform` e `p.user_id` e ia buscar credenciais apenas à tabela `users` (LinkedIn), fazendo com que os posts saíssem sempre como `LINKEDIN`.
  * Atualizou-se o `SELECT` para incluir `p.user_id` e `p.platform`, ramificou-se por `platform === 'tiktok'` com `continue` para não cair no bloco do LinkedIn, corrigiu-se o typo `account.access_token`, passou-se `post.content` no payload e adicionou-se `cleanUpMedia`.
* **Próximos passos (pendentes):**
  * Criar e importar `src/services/socialAccountService.js` (`getSocialAccount`) e `src/services/tiktokService.js` (`publishPostToTikTok`), e confirmar na BD a coluna `external_post_id` em `posts`.
  * Endurecer o `state` do TikTok com armazenamento/consumo em cookie `HttpOnly` de curta duração (ou cache/DB) para mitigação de *replay* em produção.

  ### 2026-12-27 — TikTok publish status polling & scheduler guard
- **Scheduler (`src/services/postScheduler.js`):**
  - Added `pollTikTokProcessingPosts` using `fetchTikTokPublishStatus` (`/v2/post/publish/status/fetch/`) to track asynchronous processing (`PUBLISH_COMPLETE`, `FAILED` with `fail_reason`, and intermediate states up to `MAX_POLL_ATTEMPTS`).
  - Fixed `ReferenceError` caused by passing an undefined `pool` reference in `startScheduler()`, switching the scheduler tick to `db`.
  - Added an `isSchedulerRunning` lock in `runSchedulerTick()` to prevent overlapping `node-cron` executions.
- **Service (`src/services/tiktokService.js`):**
  - Exported and wired `fetchTikTokPublishStatus` for post-upload status verification.
- **Next:** Automatic TikTok `refresh_token` handling, LinkedIn OAuth `state` standardization, and optional DB persistence for poll attempts before final history cleanup.

### 2027-01-01 — Fase 3 encerrada (E2E 360 validado)
- **Scheduler & OAuth:** renovação automática de token do TikTok antes da janela de expiração, guarda `isSchedulerRunning` em `try/finally` e validação de `state` assinado no callback do LinkedIn.
- **Teste E2E 360:** agendamento, execução e publicação confirmados tanto no TikTok quanto no LinkedIn via túnel `ngrok` local.
- **Decisão:** `pollingAttempts` mantido em `Map` em memória nesta fase; persistência em SQL fica adiada para avaliação futura.