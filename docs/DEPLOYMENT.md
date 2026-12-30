# APEX — Production Deployment & Operations Guide

This guide covers free-tier hosting, Docker local production, CI/CD, observability, security configuration, and re-enabling the local Ollama AI assistant.

---

## Architecture

```mermaid
flowchart LR
    U["Browser (HTTPS)"] --> CF["Cloudflare Workers Free<br/>apexf1 (*.workers.dev)<br/>Next.js 16 via @opennextjs/cloudflare"]
    CF -->|DATA_ENGINE_URL<br/>server-only fetch| API["FastAPI Data Engine<br/>services/data-engine (Docker)"]
    API -->|Throttled + Cached<br/>28 req/min| OF1["OpenF1 API<br/>(2023+ historical)"]
    API -.->|Optional future schema| DB[("PostgreSQL / Supabase<br/>database/migrations/001_initial.sql")]
    API -.->|Disabled in public release<br/>ENABLE_AI_CHAT=false| OL["Ollama (local only)<br/>MCP + RAG"]
```

### Why this split? (Cloudflare Free-Plan Reality)

| Component | Target | Reason |
| --- | --- | --- |
| **Frontend (`apps/web`)** | **Cloudflare Workers Free** via `@opennextjs/cloudflare` | Uses dynamic Next.js 16 App Router (`await connection()`, `searchParams`, server-only `DATA_ENGINE_URL`). Static export (`output: "export"`) would break dynamic routes and server-side fetching. Provides HTTPS and a free `*.workers.dev` URL with no payment card. |
| **Backend (`services/data-engine`)** | **Docker container** (free container host or self-hosted) | Uses `pandas`, `numpy`, `mcp`, `truststore`, and `threading.Lock`. Cloudflare Python Workers Free (Pyodide/Wasm) enforces a **10 ms active CPU limit**, **128 MB RAM**, no real `threading`, and an ephemeral filesystem—making it unsuitable for running this FastAPI service unchanged. |
| **AI Chat / Ollama** | **Disabled publicly** (`NEXT_PUBLIC_ENABLE_AI_CHAT=false`, `ENABLE_AI_CHAT=false`) | Preserved intact for local use without hosting a 20B model or exposing Ollama ports. |

> **Free-plan caveat:** Cloudflare Workers Free enforces a **10 ms active CPU time limit** per invocation (network wait time does **not** count toward CPU, only JS execution). Complex SSR pages can occasionally hit this limit under heavy load. Monitor with `npx wrangler tail` and Cloudflare Observability. Verify current free-tier / no-card terms on any external container host before signing up.

---

## Environment Variables

### Frontend (`apps/web`)

| Variable | Scope | Default | Notes |
| --- | --- | --- | --- |
| `DATA_ENGINE_URL` | Server-only (secret/var) | `http://localhost:8000` | Backend base URL used by React Server Components. Never bundled into browser JS. |
| `NEXT_PUBLIC_DATA_ENGINE_URL` | Public (build-time) | `http://localhost:8000` | Used for Swagger/ReDoc links (and chat when enabled). Do not put secrets here. |
| `NEXT_PUBLIC_ENABLE_AI_CHAT` | Public (build-time) | `false` | Keeps the Chat nav hidden, renders a disabled notice on `/chat`, and prevents chat API calls. |
| `DEFAULT_SEASON` | Server-only | `2026` | Season shown by default (`>=2023`). |

### Backend (`services/data-engine`)

| Variable | Default | Notes |
| --- | --- | --- |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated allowed origins (whitespace trimmed). Set to your `https://<worker>.workers.dev` URL in production. |
| `OPENF1_BASE_URL` | `https://api.openf1.org/v1` | Upstream OpenF1 API base URL. |
| `OPENF1_CACHE_DIR` | `.openf1-cache` | Disk cache directory. Automatically falls back to a bounded in-memory LRU cache (`128` entries) if disk is unavailable or read-only. |
| `ENABLE_AI_CHAT` | `true` (set `false` in prod/Docker) | Backend kill switch for `/api/v1/chat`, `/api/v1/chat/status`, and `/api/v1/chat/suggestions` (returns HTTP `503 ai_chat_disabled`). |
| `LOG_LEVEL` | `INFO` | Python log level for structured JSON logs. |
| `DATABASE_URL` | empty | Reserved for future PostgreSQL/Supabase integration (`database/migrations/001_initial.sql`). Not currently queried by the runtime. |
| `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_NUM_CTX`, `RAG_EMBED_MODEL`, `RAG_MIN_SIMILARITY` | local defaults | Only used when `ENABLE_AI_CHAT=true`. |

---

## Local Production with Docker

```bash
# Build images
docker compose build

# Start backend and frontend in detached mode
docker compose up -d

# Inspect health and logs
docker compose ps
docker compose logs -f data-engine
docker compose logs -f web

# Run backend health checks
curl http://localhost:8000/health
curl http://localhost:8000/ready

# Stop containers (preserves OpenF1 cache volume)
docker compose down
```

Both Dockerfiles use multi-stage builds, non-root users (`apex` and `nextjs`), `.dockerignore` exclusions, and container `HEALTHCHECK` probes. No secrets are baked into either image.

---

## Cloudflare Workers Deployment (Free Plan)

### One-time manual deployment

From `apps/web`:

```bash
# 1. Authenticate with Cloudflare (free account, no card required)
npx wrangler login

# 2. Configure production backend URL (server-side var/secret)
npx wrangler secret put DATA_ENGINE_URL

# 3. Build the OpenNext Cloudflare bundle
NEXT_PUBLIC_DATA_ENGINE_URL=https://YOUR-BACKEND-URL \
NEXT_PUBLIC_ENABLE_AI_CHAT=false \
npx @opennextjs/cloudflare build

# 4. Deploy to *.workers.dev
npx wrangler deploy
```

Note: `apps/web/wrangler.jsonc` enables `nodejs_compat`, `global_fetch_strictly_public`, static `ASSETS`, and Cloudflare **Observability** (`head_sampling_rate: 1`). It intentionally configures no custom domain and no paid bindings.

### Automated CI/CD (GitHub Actions)

Workflows:
- `.github/workflows/web.yml` — `npm ci`, `format:check`, `lint`, `typecheck`, `npm test`, `npm run build`
- `.github/workflows/data-engine.yml` — `pip install`, `python -m compileall -q app`, `python -m pytest -q`
- `.github/workflows/deploy-cloudflare.yml` — Runs full verification before deploying `apps/web` to Cloudflare Workers. If secrets are not set, the deploy step is cleanly skipped with a notice instead of breaking CI.

To enable automatic deployment on push to `prod` (promote from `main` via PR):

1. Create a **least-privilege Cloudflare API token** (Cloudflare Dashboard → My Profile → API Tokens → Custom Token with **Account → Workers Scripts → Edit** and **Account → Account Settings → Read**).
2. Add GitHub **Repository Secrets** (`Settings → Secrets and variables → Actions`):
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
3. Add GitHub **Repository Variables** (optional, once backend URL is live):
   - `DATA_ENGINE_URL`
   - `NEXT_PUBLIC_DATA_ENGINE_URL`
   - `DEFAULT_SEASON` (defaults to `2026`)

---

## Database Notes (PostgreSQL / Supabase)

`database/migrations/001_initial.sql` defines `races`, `drivers`, and `race_results` tables with indexes on `race_id` and `driver_code`.

- The current runtime reads live/historical data exclusively through OpenF1 and does **not** require a running database.
- When wiring Supabase/PostgreSQL in a future phase:
  - Always enforce SSL (`?sslmode=require`) and use Supabase's transaction pooler for serverless clients.
  - Keep credentials strictly in server-side secrets (`DATABASE_URL`), never in `NEXT_PUBLIC_*`.
  - Apply migrations forward-only; never drop or recreate production tables automatically.

---

## Observability & Troubleshooting

- **Frontend (Cloudflare Workers):**
  - Stream live logs: `npx wrangler tail apexf1 --format json`
  - Inspect invocations, error rate, and CPU time in **Cloudflare Dashboard → Workers & Pages → apexf1 → Observability**.
- **Backend (FastAPI):**
  - Emits one JSON log line per request (`event`, `request_id`, `method`, `path`, `status`, `duration_ms`).
  - Every response includes `X-Request-ID` for correlating frontend errors with backend logs.
  - Liveness: `GET /health` · Readiness (cache mode & chat flag, no secrets): `GET /ready`.
  - Upstream OpenF1 retries emit structured `upstream_retry` / `upstream_failed` JSON events.
- **Common issues:**
  - *`upstream_rate_limited` (HTTP 503):* OpenF1 free tier allows 30 req/min. Wait for the `Retry-After` interval; cached sessions return immediately.
  - *`session_live` / `session_not_started` (HTTP 409):* Expected for upcoming or currently running sessions (OpenF1 live timing requires a paid key).
  - *`ai_chat_disabled` (HTTP 503):* Expected in public deployments where `ENABLE_AI_CHAT=false`.
  - *`Module not found: react-markdown` after pulling:* Run `npm ci` inside `apps/web`.

---

## Re-enabling the AI Chat Locally

The full Ollama + MCP + RAG chatbot remains intact in `apps/web/app/chat/`, `apps/web/lib/chat.ts`, `services/data-engine/app/api/chat.py`, `services/data-engine/app/mcp/`, and `services/data-engine/knowledge/`.

1. Start Ollama and pull a tool-calling model:
   ```bash
   ollama serve
   ollama pull gpt-oss:20b
   ollama pull nomic-embed-text   # optional, for RAG embeddings
   ```
2. Backend env: `ENABLE_AI_CHAT=true` (and `OLLAMA_BASE_URL` / `OLLAMA_MODEL` if customized).
3. Frontend env (`apps/web/.env.local`): `NEXT_PUBLIC_ENABLE_AI_CHAT=true`.
4. Never expose port `11434` publicly.
