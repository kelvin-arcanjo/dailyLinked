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