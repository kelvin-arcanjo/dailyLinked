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

> **DailyLinked** agenda publicações no LinkedIn & TikTo: o utilizador autentica-se, cria o post e um worker assíncrono trata do resto.

```mermaid
flowchart LR
    subgraph FE[" Frontend"]
        WEB["Cliente Web<br/>HTML · CSS · JS"]
    end

    subgraph BE[" Backend · Node.js"]
        AUTH[" Auth Controller<br/>Express"]
        API[" POST /posts<br/>JWT + Multer"]
        CRON[" Worker<br/>node-cron · 30s"]
    end

    subgraph DATA[" Persistência"]
        USERS[("PostgreSQL<br/>users")]
        POSTS[("PostgreSQL<br/>posts")]
        FILES[/"uploads/"/]
    end

    subgraph LI[" LinkedIn"]
        OAUTH["OAuth 2.0<br/>Authorization Server"]
        LAPI["API v2<br/>assets · ugcPosts"]
    end

    WEB -->|"① Login"| OAUTH
    OAUTH -->|"Authorization code"| AUTH
    AUTH --> USERS
    AUTH -->|"② JWT próprio"| WEB
    WEB -->|"③ Bearer JWT + FormData"| API
    API -->|"status: pending"| POSTS
    API -->|"média"| FILES
    POSTS -->|"④ posts pendentes"| CRON
    FILES --> CRON
    CRON -->|"⑤ upload + publicação"| LAPI
    CRON -->|"⑥ status: published"| POSTS
    CRON -.->|"remove ficheiro"| FILES

    classDef front fill:#E0F2FE,stroke:#0284C7,stroke-width:2px,color:#0C4A6E
    classDef back fill:#DCFCE7,stroke:#16A34A,stroke-width:2px,color:#14532D
    classDef data fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#78350F
    classDef linkedin fill:#0A66C2,stroke:#004182,stroke-width:2px,color:#FFFFFF

    class WEB front
    class AUTH,API,CRON back
    class USERS,POSTS,FILES data
    class OAUTH,LAPI linkedin

    style FE fill:transparent,stroke:#0284C7,stroke-dasharray:5 5
    style BE fill:transparent,stroke:#16A34A,stroke-dasharray:5 5
    style DATA fill:transparent,stroke:#D97706,stroke-dasharray:5 5
    style LI fill:transparent,stroke:#0A66C2,stroke-dasharray:5 5
```

### 🔄 Ciclo de vida de uma publicação

```mermaid
sequenceDiagram
    autonumber
    actor U as  Utilizador
    participant S as  Servidor Express
    participant DB as  PostgreSQL
    participant W as  Worker
    participant L as  LinkedIn

    rect rgba(2, 132, 199, 0.12)
        Note over U,L: Autenticação
        U->>L: Login OAuth 2.0
        L->>S: Authorization code
        S->>L: Troca o code por access token
        L-->>S: Access token
        S->>DB: Guarda o utilizador
        S-->>U: JWT próprio
    end

    rect rgba(217, 119, 6, 0.12)
        Note over U,DB: Agendamento
        U->>S: POST /posts (Bearer JWT + média)
        S->>S: Multer grava em uploads/
        S->>DB: Cria post (pending)
    end

    rect rgba(22, 163, 74, 0.12)
        Note over DB,L: Publicação assíncrona (a cada 30s)
        W->>DB: Procura posts pendentes
        DB-->>W: Posts a publicar
        W->>L: POST /v2/assets?action=registerUpload
        L-->>W: uploadUrl + asset
        W->>L: PUT uploadUrl (binário)
        W->>L: POST /v2/ugcPosts
        L-->>W: Publicação criada
        W->>DB: Atualiza para published
        W->>W: Remove o ficheiro local
    end
```

###  Stack

| Camada | Tecnologia | Responsabilidade |
|---|---|---|
|  Frontend | HTML, CSS, JavaScript | Login e criação de posts |
|  API | Node.js, Express | Autenticação e endpoints |
|  Segurança | OAuth 2.0, JWT | Identidade e sessão |
|  Média | Multer | Armazenamento temporário |
|  Base de dados | PostgreSQL | Utilizadores e posts |
|  Automação | node-cron | Publicação assíncrona |
|  Integração | LinkedIn API v2 | Upload e publicação |


## Mapa de Produção (v1 — Render)

flowchart LR
    subgraph FE["Frontend · src/public"]
        WEB["Cliente Web<br/>HTML · CSS · JS<br/>dailylinked.onrender.com"]
    end

    subgraph BE["Render · dailyLinked (porta 10000)"]
        AUTH["Auth & Profile<br/>/auth/linkedin · /auth/tiktok<br/>JWT (verifyToken)"]
        API["POST / GET /posts<br/>Multer (50 MB)"]
        HEALTH["GET /health<br/>status · uptime"]
        SCHED["Scheduler<br/>Loop · 30s"]
    end

    subgraph DATA["PostgreSQL · dailylinked_db"]
        USERS[("users<br/>perfil · token LI")]
        SOCIAL[("social_accounts<br/>tokens · UNIQUE")]
        POSTS[("posts<br/>fila · idx_status")]
        FILES[/"uploads/"/]
    end

    subgraph LI["LinkedIn Developers"]
        LIOAUTH["OAuth 2.0<br/>OpenID + w_member_social"]
        LIAPI["API v2<br/>assets · ugcPosts"]
    end

    subgraph TT["TikTok for Developers"]
        TTOAUTH["Login Kit v2<br/>/auth/tiktok/callback"]
        TTAPI["Content Posting API<br/>video.upload · publish"]
    end

    WEB -->|"① Login"| LIOAUTH
    WEB -->|"① Login"| TTOAUTH
    LIOAUTH -->|"code"| AUTH
    TTOAUTH -->|"code"| AUTH
    AUTH --> USERS
    AUTH --> SOCIAL
    AUTH -->|"② JWT (/?token=)"| WEB
    WEB -->|"③ Bearer JWT + FormData"| API
    API -->|"status: pending"| POSTS
    API -->|"média"| FILES
    POSTS -->|"④ pendentes"| SCHED
    FILES --> SCHED
    SCHED -->|"⑤ upload + publish"| LIAPI
    SCHED -->|"⑤ upload + publish"| TTAPI
    SCHED -->|"⑥ published"| POSTS
    SCHED -.->|"remove ficheiro"| FILES
    WEB -.->|"monitor"| HEALTH

    classDef front fill:#E0F2FE,stroke:#0284C7,stroke-width:2px,color:#0C4A6E
    classDef back fill:#DCFCE7,stroke:#16A34A,stroke-width:2px,color:#14532D
    classDef data fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#78350F
    classDef linkedin fill:#0A66C2,stroke:#004182,stroke-width:2px,color:#FFFFFF
    classDef tiktok fill:#111827,stroke:#EC4899,stroke-width:2px,color:#FFFFFF

    class WEB front
    class AUTH,API,HEALTH,SCHED back
    class USERS,SOCIAL,POSTS,FILES data
    class LIOAUTH,LIAPI linkedin
    class TTOAUTH,TTAPI tiktok

    style FE fill:transparent,stroke:#0284C7,stroke-dasharray:5 5
    style BE fill:transparent,stroke:#16A34A,stroke-dasharray:5 5
    style DATA fill:transparent,stroke:#D97706,stroke-dasharray:5 5
    style LI fill:transparent,stroke:#0A66C2,stroke-dasharray:5 5
    style TT fill:transparent,stroke:#EC4899,stroke-dasharray:5 5



## Estrutura dailyLinked

![Estrutura](image.png)


## Como Executar Localmente

### Pré-requisitos

![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-14%2B-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![LinkedIn](https://img.shields.io/badge/LinkedIn-Developers-0A66C2?style=for-the-badge)

| Requisito | Versão / Configuração |
|---|---|
| 🟢 **Node.js** | v18 ou superior |
| 🐘 **PostgreSQL** | v14 ou superior |
| 🔗 **App no [LinkedIn Developers](https://developer.linkedin.com/)** | Com os dois produtos abaixo ativados |

> [!IMPORTANT]
> Na sua aplicação LinkedIn, ative os produtos **Sign In with LinkedIn using OpenID Connect** e **Share on LinkedIn**.


## Instalação & Configuração

# Clonar o repositorio
git clone [https://github.com/kelvin-arcanjo/dailyLinked.git](https://github.com/kelvin-arcanjo/dailyLinked.git)
cd dailyLinked

# Instalar dependencias
npm install

# Configurar variaveis de ambiente
cp .env.example .env


##  Autor

<div align="center">

<img src="src/public/images/ArcanjoLabs.png" alt="Logótipo da Arcanjo Labs" width="220">

### Kelvin Arcanjo

Desenvolvido por **Kelvin Arcanjo** — by **Arcanjo Labs**

![Arcanjo Labs](https://img.shields.io/badge/Arcanjo-Labs-22D3EE?style=for-the-badge&labelColor=0B1326)

</div>