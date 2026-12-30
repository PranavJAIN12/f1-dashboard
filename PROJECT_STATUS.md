# APEX — Production Readiness & Deployment Status

Last updated: 2026-12-30  
Branch: `feat/production-readiness-cloudflare` (branched from `origin/main` @ `e33b165`)  
Target deadline: 2026-12-31

## Actual Architecture (Verified from Source)

- **Frontend (`apps/web`)**: Next.js `16.5.3` (upgraded from `16.3.4` to fix critical CVEs and match OpenNext peer dep), React `19.1.0`, TypeScript (strict), Tailwind CSS `3.4.17`, Recharts `3.10.1`, Zod `4.6.7`, `@t3-oss/env-nextjs`, Radix Dialog/Slot, Geist fonts.
- **Backend (`services/data-engine`)**: FastAPI (`>=0.115`), Uvicorn, `httpx`, `pydantic` v2, `pandas>=2.2`, `numpy>=2`, `truststore`, `mcp>=2.0` (19 MCP tools + Ollama SSE chat + RAG over `knowledge/*.md`).
- **External Data Provider**: **OpenF1 API** (`https://api.openf1.org/v1`) only (2023+ historical sessions, 30 req/min free tier). Jolpica-F1 is not used in code.
- **Database**: `database/migrations/001_initial.sql` PostgreSQL/Supabase schema scaffold exists; **not queried by the FastAPI runtime** (preserved untouched).
- **Caching**: Disk JSON cache (`OPENF1_CACHE_DIR`, atomic writes) + bounded in-memory LRU fallback (`128` entries) + single-flight lock + token-bucket throttling (28 req/min, 0.4s gap) + bounded MCP tool cache (`128` entries, 10 min TTL).
- **Cloudflare Packaging**: `@opennextjs/cloudflare@1.21.2` + `wrangler@4.177.0` (`apps/web/wrangler.jsonc`, `apps/web/open-next.config.ts`). Verified via OpenNext build + `wrangler deploy --dry-run`.

## Cloudflare Free-Tier Verification

- **Frontend bundle**: `5821.91 KiB` raw / **`1241.62 KiB` gzipped** + 38 static assets — fits within Cloudflare Workers Free's 3 MiB compressed limit.
- **Free-plan caveats**: Workers Free enforces a **10 ms active CPU limit** per invocation (network wait excluded). Live deployment requires authenticating Wrangler (`npx wrangler login`) or setting GitHub secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`).
- **Backend (`services/data-engine`)**: Kept as non-root Dockerized FastAPI because `pandas`, `numpy`, `mcp`, `truststore`, and `threading.Lock` are not reliable on Cloudflare Python Workers Free (Pyodide/Wasm, 10 ms CPU, 128 MB RAM, no real `threading`, ephemeral FS).

## Phase Tracker

- [x] **Phase 1: Repository audit & implementation plan**
- [x] **Phase 2: Prioritized code improvements**
  - Backend: structured JSON logging, `X-Request-ID`, security headers, `/ready`, safe CORS, generic 500 error handling, query/body validation bounds, exponential retry backoff, atomic disk cache + bounded in-memory LRU fallback, `ENABLE_AI_CHAT` kill switch, bounded MCP `_tool_cache`.
  - Frontend: `NEXT_PUBLIC_ENABLE_AI_CHAT=false` feature flag (hides Chat nav, disables `/chat` API calls, updates Overview card, preserves all chat/MCP/RAG code), `error.tsx`, `global-error.tsx`, `not-found.tsx`, security headers + `poweredByHeader: false`, upgraded Next.js `16.3.4 -> 16.5.3` + `npm audit fix --omit=dev` (0 prod vulnerabilities).
  - Docker: multi-stage non-root Dockerfiles (`apps/web/Dockerfile`, `services/data-engine/Dockerfile`), `.dockerignore` files, `docker-compose.yml` with healthchecks and cache volume.
- [x] **Phase 3: Testing, debugging & verification**
  - Backend `python -m compileall -q app`: EXIT 0
  - Backend `python -m pytest -q`: **32 passed, 1 warning** (up from 26 baseline)
  - Frontend `npm audit --omit=dev`: **0 vulnerabilities** (down from critical Next.js CVEs)
  - Frontend `npm run lint`: **0 errors, 0 warnings**
  - Frontend `npm run typecheck`: **PASS**
  - Frontend `npm test`: **5/5 passed** (`tests/format.test.mjs`)
  - Frontend `npm run build` (Next.js 16.5.3 Turbopack): **PASS**
  - Prettier on touched files (`--end-of-line auto`): **PASS** (full-repo `format:check` flags CRLF checkout on Windows)
- [x] **Phase 4: Cloudflare preparation, CI/CD & documentation**
  - `npx @opennextjs/cloudflare build`: **PASS** (`Worker saved in .open-next/worker.js`)
  - `npx wrangler deploy --dry-run`: **PASS** (`1241.62 KiB` gzipped, 38 assets)
  - GitHub Actions updated: `.github/workflows/web.yml`, `.github/workflows/data-engine.yml`, added `.github/workflows/deploy-cloudflare.yml`
  - Documentation updated: `README.md`, `docs/DEPLOYMENT.md`
  - Live Cloudflare deploy: **Blocked pending Cloudflare authentication** (no account logged in, no secrets set)

## Remaining Manual Steps to Go Live

1. Authenticate with Cloudflare free account (no card): `cd apps/web && npx wrangler login`
2. Host `services/data-engine` Docker image on a free container host (verify current no-card terms) and note its HTTPS URL. Set backend `CORS_ORIGINS` to your `*.workers.dev` URL and `ENABLE_AI_CHAT=false`.
3. Set `DATA_ENGINE_URL` secret via `npx wrangler secret put DATA_ENGINE_URL` and deploy:
   `NEXT_PUBLIC_DATA_ENGINE_URL=<backend-url> NEXT_PUBLIC_ENABLE_AI_CHAT=false npx @opennextjs/cloudflare build && npx wrangler deploy`
4. Add GitHub secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) and vars (`DATA_ENGINE_URL`, `NEXT_PUBLIC_DATA_ENGINE_URL`) to enable automatic CI/CD deploys.
5. (Optional) Run `docker compose build && docker compose up -d` on a machine with Docker installed to verify container startup locally.

## Classification

**Deployment-ready but awaiting credentials** (frontend OpenNext Cloudflare bundle built and dry-run verified at 1.21 MiB gzipped; backend hardened, tested, and Dockerized; no Cloudflare login or backend host URL available in this environment).
