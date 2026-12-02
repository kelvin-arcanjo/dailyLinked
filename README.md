# dailyLinked

> Plataforma full-stack para agendamento automatizado de publicações técnicas (texto, imagem e vídeo) no LinkedIn, desenvolvida sob a assinatura **Arcanjo Labs**.

---

## Visão Geral

O **dailyLinked** foi arquitetado para oferecer controlo total sobre a fila editorial de publicações no LinkedIn, combinando autenticação delegada (**OAuth 2.0**), autorização *stateless* (**JWT**), persistência relacional (**PostgreSQL**) e um motor de processamento assíncrono em segundo plano (**Node.js + node-cron**).

### Diferenciais da Arquitetura
* **Autenticação OAuth 2.0 + Sessão JWT:** Fluxo seguro de autorização com o LinkedIn, armazenamento persistente do `access_token` e emissão de JWT próprio para proteger os endpoints da API.
* **Fila Editorial Persistente:** Controlo completo de estado (`pending`, `published`, `failed`) com registo de IDs retornados pelo LinkedIn (`x-restli-id`) e rastreamento detalhado de erros.
* **Pipeline de Mídia em 3 Etapas (Assets API):** Suporte nativo para upload de imagens e vídeos (até 50 MB) com registo de *asset*, transferência binária via `PUT` e publicação associada em `/v2/ugcPosts`.
* **Gestão Automática de Disco:** Ficheiros enviados temporariamente via `multer` são automaticamente removidos do armazenamento local após confirmação de publicação pelo worker.

---

## Arquitetura e Fluxo de Dados

```text
[Cliente Web (HTML/CSS/JS)]
       │
       ├── 1. Login OAuth 2.0 ──► [LinkedIn Authorization Server]
       │                                    │
       │◄── 2. JWT Próprio ◄── [Express Auth Controller] ──► [PostgreSQL (users)]
       │
       ├── 3. POST /posts (Bearer JWT + FormData/Mídia)
       │         │
       │         ▼
       │   [Multer Storage (uploads/)] + [PostgreSQL (posts: status='pending')]
       │
       └── 4. Worker Assíncrono (a cada 30s via node-cron)
                 │
                 ├── Regista Asset (/v2/assets?action=registerUpload)
                 ├── Upload Binário (PUT uploadUrl)
                 ├── Publica Conteúdo (/v2/ugcPosts)
                 └── Atualiza DB ('published') + Remove ficheiro local