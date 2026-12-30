# APEX — Production Readiness & Deployment Status

Last updated: 2026-12-30  
Branch: `feat/production-readiness-cloudflare` (PR #12 merged to `main`; local fix pending for `eslint.config.mjs` formatting)  
Target deadline: 2026-12-31

## Actual Architecture (Verified from Source)

- **Frontend (`apps/web`)**: Next.js `16.5.3`, React `19.1.0`, TypeScript (strict), Tailwind CSS `3.4.17`, Recharts `3.10.1`, Zod `4.6.7`, `@t3-oss/env-nextjs`, Radix Dialog/Slot, Geist fonts.
- **Backend (`services/data-engine`)**: FastAPI (`>=0.115`), Uvicorn, `httpx`, `pydantic` v2, `pandas>=2.2`, `numpy>=2`, `truststore`, `mcp>=2.0` (19 MCP tools + Ollama SSE chat + RAG over `knowledge/*.md`).
- **External Data Provider**: **OpenF1 API** (`https://api.openf1.org/v1`) only (2023+ historical sessions, 30 req/min free tier).
- **Database**: `database/migrations/001_initial.sql` PostgreSQL/Supabase schema scaffold exists; **not queried by the FastAPI runtime** (preserved untouched).
- **Caching**: Disk JSON cache (`OPENF1_CACHE_DIR`, atomic writes) + bounded in-memory LRU fallback (`128` entries) + single-flight lock + token-bucket throttling (28 req/min, 0.4s gap) + bounded MCP tool cache (`128` entries, 10 min TTL).
- **Cloudflare Packaging**: `@opennextjs/cloudflare@1.21.2` + `wrangler@4.177.0` (`apps/web/wrangler.jsonc`, `apps/web/open-next.config.ts`). Verified via OpenNext build + `wrangler deploy --dry-run` (`5821.91 KiB` raw / **`1241.62 KiB` gzipped**, 38 assets).

## Verified Free-Tier Backend Hosting Options (2026 Terms — No Card Required)

| Provider | Docker + FastAPI | Credit Card Required? | Current Free Limits & Caveats | Recommendation |
| --- | --- | --- | --- | --- |
| **Render** | Yes (native `Dockerfile`) | **No** | 750 free instance hrs/mo, `0.1 CPU`, `512 MB RAM`. Spins down after 15 min idle (~50–60s cold start). Ephemeral disk (covered by in-memory LRU cache fallback). Overages suspend service rather than charging. Note: set `PORT=8000` env var on Render since `Dockerfile` listens on `8000`. | **Recommended** |
| **Railway** | Yes | No (GitHub signup) | Limited initial trial ($5 / 30 days) / small free allocation; less reliable as a standing 24/7 host than Render's 750 hrs/mo. | Fallback only |
| **Hugging Face Spaces** | Paid only | **Yes** (PRO $9/mo) | New Docker/Gradio Spaces require PRO plan; only Static HTML Spaces are free. | Do not use |
| **Koyeb** | Yes | **Yes** | Card required + temporary $29 pre-auth hold. | Do not use |
| **Fly.io** | Yes | **Yes** (for ongoing) | $1 short trial without card; monthly $5 credit requires a card. | Do not use |

## CI Status (After PR #12 Merge)

- `Data Engine CI` (PR #12 & `main`): **PASS** (`21s`).
- `Web CI` (PR #12 & `main`) & `Deploy Web to Cloudflare` (`main`): **FAIL** on one step only — `npm run format:check` flagged `apps/web/eslint.config.mjs` (line exceeded `printWidth: 100` by 3 chars). Fixed locally; awaiting user authorization to push & merge.
- All other web checks (`lint`, `typecheck`, `test`, `build`, OpenNext build, `wrangler deploy --dry-run`) passed previously.

## Exact Remaining Deployment Checklist

1. **Fix CI on `main` (needs your approval to push):** Push the 1-line Prettier fix in `apps/web/eslint.config.mjs` (plus this updated `PROJECT_STATUS.md`) via PR or direct push so `Web CI` and `Deploy Web to Cloudflare` go green.
2. **Deploy Backend on Render Free (no card):**
   - Sign up at https://render.com with GitHub (skip adding any payment card).
   - **New → Web Service** → connect `PranavJAIN12/f1-dashboard`, branch `main`.
   - Runtime: **Docker** · Root Directory: `services/data-engine` · Dockerfile Path: `Dockerfile`.
   - Instance Type: **Free** (`$0/month`).
   - Environment Variables:
     - `PORT` = `8000`
     - `ENABLE_AI_CHAT` = `false`
     - `LOG_LEVEL` = `INFO`
     - `CORS_ORIGINS` = `http://localhost:3000` (update to `https://<your-worker>.workers.dev` after step 4).
   - Verify: `https://<your-service>.onrender.com/health` and `/ready`.
3. **Authenticate Cloudflare Free (no card):**
   - Create/verify free account at https://dash.cloudflare.com (no card required).
   - Run locally: `cd apps/web && npx wrangler login`
4. **Deploy Frontend to Cloudflare Workers Free (`*.workers.dev`):**
   - `cd apps/web`
   - `npx wrangler secret put DATA_ENGINE_URL` → paste `https://<your-service>.onrender.com`
   - PowerShell:
     ```powershell
     $env:NEXT_PUBLIC_DATA_ENGINE_URL="https://<your-service>.onrender.com"
     $env:NEXT_PUBLIC_ENABLE_AI_CHAT="false"
     npx @opennextjs/cloudflare build
     npx wrangler deploy
     ```
   - Note the returned `https://apex-f1-web.<subdomain>.workers.dev` URL.
5. **Finalize CORS & Automated CI/CD:**
   - Update Render `CORS_ORIGINS` to `https://apex-f1-web.<subdomain>.workers.dev`.
   - In GitHub (`Settings → Secrets and variables → Actions`):
     - Secrets: `CLOUDFLARE_API_TOKEN` (least-privilege: Account → Workers Scripts → Edit, Account Settings → Read), `CLOUDFLARE_ACCOUNT_ID`.
     - Variables: `DATA_ENGINE_URL`, `NEXT_PUBLIC_DATA_ENGINE_URL` (both set to the Render HTTPS URL).
6. **Live Verification:**
   - Open `https://apex-f1-web.<subdomain>.workers.dev`, check Overview, Races, Standings, Telemetry, Analytics, and confirm Chat is hidden / `/chat` shows disabled notice.

## Known Caveats

- Cloudflare Workers Free enforces a **10 ms active CPU limit** per invocation (network wait excluded); watch `npx wrangler tail apex-f1-web` after launch.
- Render Free spins down after 15 minutes idle; first request after idle takes ~50–60s.
- `apps/web/AGENTS.md` was auto-generated/updated locally by Next.js 16.5.3 `next dev` (uncommitted).
