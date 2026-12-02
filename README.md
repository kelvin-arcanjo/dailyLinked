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

> **DailyLinked** agenda publicações no LinkedIn: o utilizador autentica-se, cria o post e um worker assíncrono trata do resto.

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


## Estrutura dailyLinked

dailyLinked/
├── database/
│   └── schema.sql              # Definição das tabelas users e posts
├── src/
│   ├── config/
│   │   └── db.js               # Pool de ligação ao PostgreSQL
│   ├── controllers/
│   │   ├── authController.js   # Fluxo OAuth 2.0 e emissão de JWT
│   │   └── postController.js   # Criação e listagem de agendamentos
│   ├── jobs/
│   │   └── postScheduler.js    # Worker em segundo plano (30s)
│   ├── middlewares/
│   │   ├── authMiddleware.js   # Validação de Bearer Token (JWT)
│   │   └── uploadMiddleware.js # Configuração do Multer e filtros MIME
│   ├── public/
│   │   ├── images/             # Favicon e ativos visuais
│   │   ├── app.js              # Lógica da interface e consumo da API
│   │   ├── index.html          # Painel principal e marca d'água
│   │   └── style.css           # Estilização e identidade visual
│   ├── services/
│   │   └── linkedinService.js  # Comunicação HTTP com a API do LinkedIn
│   └── server.js               # Ponto de entrada da aplicação Express
├── .env.example                # Modelo de variáveis de ambiente
└── package.json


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
