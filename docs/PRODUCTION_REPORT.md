# APEX — Complete Production Engineering, Deployment & Operations Report

Date: **2026-12-30**  
Repository: https://github.com/PranavJAIN12/f1-dashboard  
Cost: **\$0 / month** (no credit card, no paid plans, no custom domain purchased)

---

## 1. Live URLs & Endpoints

| Component | URL | Hosting | Status |
| --- | --- | --- | --- |
| **Frontend (Dashboard)** | https://apexf1.pranavjain.workers.dev | Cloudflare Workers Free (`@opennextjs/cloudflare`) | **Live** (`0` console errors) |
| **Backend (API)** | https://apex-data-engine.onrender.com | Render Free Web Service (Docker) | **Live** (CORS locked) |
| **Health (Liveness)** | https://apex-data-engine.onrender.com/health | FastAPI | `200 OK` |
| **Readiness** | https://apex-data-engine.onrender.com/ready | FastAPI | `200 OK` (`cache_mode: disk`, `ai_chat_enabled: false`) |
| **Swagger Docs** | https://apex-data-engine.onrender.com/docs | FastAPI OpenAPI | Live |
| **ReDoc** | https://apex-data-engine.onrender.com/redoc | FastAPI OpenAPI | Live |
| **AI Chat Endpoint** | https://apex-data-engine.onrender.com/api/v1/chat/status | FastAPI (kill switch) | `503 ai_chat_disabled` (expected) |

### Frontend Routes Verified Live
- `/` — Overview (`2026` season: `23` race weekends, `23 of 23` completed, `20` countries)
- `/races` — Calendar (`2026`: 23 cards · `2024`: 24 cards)
- `/races/1?year=2024` — Bahrain GP detail (5 sessions, 20 drivers, 43 pit stops, 1,129 laps, 157 weather samples)
- `/drivers?year=2024` — Race results (Abu Dhabi GP, 20 drivers, 10 teams)
- `/standings?year=2024` — Championship table (24 drivers) + Points progression SVG chart
- `/analytics?year=2024` — Analytics (4 tables, 6 SVGs)
- `/live` — Not enabled state + 5 API contract entries
- `/chat` — Disabled notice (`NEXT_PUBLIC_ENABLE_AI_CHAT=false`); **Chat hidden in sidebar**
- `/guide` — Full 10-section fieldbook
- Desktop (`1280×800`) and Mobile (`375×812`) responsive layouts verified.

---

## 2. Actual Architecture

```mermaid
flowchart LR
    U["Browser (HTTPS)"] --> CF["Cloudflare Workers Free<br/>apexf1.pranavjain.workers.dev<br/>Next.js 16.5.3 via @opennextjs/cloudflare"]
    CF -->|DATA_ENGINE_URL secret<br/>server-only fetch| API["Render Free Web Service (Docker)<br/>apex-data-engine.onrender.com<br/>FastAPI + OpenF1 adapter"]
    API -->|Throttled 28 req/min<br/>Disk + LRU fallback cache| OF1["OpenF1 API<br/>(2023+ historical)"]
    API -.->|Preserved, not wired yet| DB[("PostgreSQL / Supabase<br/>database/migrations/001_initial.sql")]
    API -.->|Disabled publicly<br/>ENABLE_AI_CHAT=false| OL["Ollama (local only)<br/>MCP + RAG"]
```

- **Why Cloudflare Workers Free for Frontend:** Next.js `16.5.3` uses dynamic SSR/RSC (`await connection()`, `searchParams`, server-only `DATA_ENGINE_URL`). Static export (`output: "export"`) would break dynamic routes and server-side fetching. OpenNext bundle measures **`5821.99 KiB` raw / `1241.66 KiB` gzipped** (fits inside Workers Free's 3 MiB compressed limit).
- **Why Render Free Docker for Backend:** `services/data-engine` depends on `pandas`, `numpy`, `mcp`, `truststore`, and `threading.Lock`, which are not reliable inside Cloudflare Python Workers Free (Pyodide/Wasm, 10 ms CPU, 128 MB RAM, no real `threading`, ephemeral FS). Render Free provides Docker + FastAPI with **no credit card**, `750` free hrs/mo, `0.1` CPU, `512 MB` RAM (sleeps after 15 min idle, ~50–60s cold start; suspends rather than charges on overage).

### Free Backend Providers Evaluated (2026 Terms)
| Provider | Docker + FastAPI | Card Required? | Verdict |
| --- | --- | --- | --- |
| **Render** | Yes | **No** | **Selected** (750 hrs/mo free, sleeps when idle) |
| Railway | Yes | No (GitHub) | Trial-limited ($5 / 30 days) |
| Hugging Face Spaces | Paid only | **Yes** (PRO \$9/mo) | Rejected (Docker/Gradio Spaces require PRO) |
| Koyeb | Yes | **Yes** | Rejected (\$29 pre-auth hold) |
| Fly.io | Yes | **Yes** (ongoing) | Rejected (monthly credit requires card) |

---

## 3. Summary of Engineering Changes

### Backend (`services/data-engine`)
- **`app/main.py`:** Structured JSON startup & per-request logging (`event`, `request_id`, `method`, `path`, `status`, `duration_ms`), `X-Request-ID` header propagation, security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`), global 500 JSON error handler, tightened CORS (`allow_credentials=False`, trimmed origins, explicit methods/headers), and `GET /ready`.
- **`app/api/routes.py`:** Fixed `safe()` to log exceptions server-side without leaking raw exception text to clients; wrapped `tyre_strategy`, `position_changes`, and `gaps` in `safe()`; added consistent `YearQuery` (`2023–2100`), `RoundQuery` (`1–40`), `DriverCode`, and body validation bounds; standardized 404 payloads.
- **`app/api/chat.py`:** Added `ENABLE_AI_CHAT` kill switch (`503 ai_chat_disabled` on `/chat`, `/chat/status`, `/chat/suggestions`) and bounded `_tool_cache` (`128` entries + TTL pruning).
- **`app/openf1_service.py`:** Graceful disk cache init, bounded in-memory LRU fallback (`128` entries), atomic disk writes (`mkstemp` + `os.replace`), exponential backoff respecting `Retry-After`, structured `upstream_retry` / `upstream_failed` logs, and `cache_status()`.
- **`tests/test_production.py`:** Added 6 production-readiness tests (total **32 passed**).
- **`Dockerfile` & `.dockerignore`:** Multi-stage `python:3.12-slim` image, non-root `apex` user, writable `/app/cache`, `ENABLE_AI_CHAT=false`, `--proxy-headers`, `/health` `HEALTHCHECK`.

### Frontend (`apps/web`)
- **Security upgrade:** Upgraded `next` and `eslint-config-next` from `16.3.4` → **`16.5.3`** (fixed critical RCE/SSRF/cache-poisoning advisories and satisfied `@opennextjs/cloudflare` peer dep). Ran safe `npm audit fix --omit=dev` → **`0` production vulnerabilities**.
- **AI chat feature flag:** Added `NEXT_PUBLIC_ENABLE_AI_CHAT=false` in `env.ts` and `.env.example`; hid Chat nav in desktop & mobile sidebars (`lib/navigation.ts`, `components/shell/*`); rendered disabled notice on `/chat` without making API calls; updated Overview card. All chat/MCP/RAG code remains intact.
- **Resilience & headers:** Added `app/error.tsx`, `app/global-error.tsx`, `app/not-found.tsx`, `poweredByHeader: false`, and security response headers in `next.config.ts`.
- **Cloudflare config:** Added `open-next.config.ts` and `wrangler.jsonc` (`name: "apexf1"`, `nodejs_compat`, `global_fetch_strictly_public`, `keep_names: false`, `assets`, `observability.enabled: true`).
  - *Fix discovered in live smoke test:* Adding `"keep_names": false` eliminated `Uncaught ReferenceError: __name is not defined` caused by Wrangler/esbuild + `next-themes`.
- **Testing:** Added `tests/format.test.mjs` (`npm test` using Node 24 native test runner — **5 passed**).
- **Docker:** Added multi-stage non-root `apps/web/Dockerfile`, `.dockerignore`, and root `docker-compose.yml` (with healthchecks and `openf1_cache` volume).

### Documentation & Status
- Updated `README.md`, `.env.example`, `.gitignore`
- Added `docs/DEPLOYMENT.md`, `PROJECT_STATUS.md`, and this `docs/PRODUCTION_REPORT.md`

---

## 4. Pull Requests Merged

| PR | Title | Link |
| --- | --- | --- |
| **#12** | `chore: prepare APEX for production & Cloudflare Workers deployment` | https://github.com/PranavJAIN12/f1-dashboard/pull/12 |
| **#13** | `style: fix eslint.config.mjs formatting for CI and update deployment status` | https://github.com/PranavJAIN12/f1-dashboard/pull/13 |
| **#14** | `chore: shorten Cloudflare Worker name to app` | https://github.com/PranavJAIN12/f1-dashboard/pull/14 |
| **#15** | `chore: rename Cloudflare Worker to apexf1` | https://github.com/PranavJAIN12/f1-dashboard/pull/15 |
| **#16** | `fix: disable wrangler keep_names to remove __name console error` | https://github.com/PranavJAIN12/f1-dashboard/pull/16 |
| **#17** | `ci: trigger Cloudflare deploy from prod branch` | https://github.com/PranavJAIN12/f1-dashboard/pull/17 |

---

## 5. Branch Strategy, Protection & CI/CD

```text
feature branch (local)  →  PR  →  main (CI checks only)  →  PR  →  prod (auto-deploys live)
```

### GitHub Branch Protection (`main` & `prod`)
- Require Pull Request before merging (`required_approving_review_count: 0`)
- `enforce_admins: true` (blocks direct `git push` from everyone, including admin)
- `allow_force_pushes: false`
- `allow_deletions: false`

### GitHub Actions Workflows
- `.github/workflows/web.yml` — `npm ci`, `format:check`, `lint`, `typecheck`, `npm test`, `npm run build`
- `.github/workflows/data-engine.yml` — `pip install`, `python -m compileall -q app`, `python -m pytest -q`
- `.github/workflows/deploy-cloudflare.yml` — Runs on push to **`prod`** (and `workflow_dispatch`): full `verify` job → `npx @opennextjs/cloudflare build` → `npx wrangler deploy`.

### Configured GitHub Secrets & Variables
- **Secrets:** `CLOUDFLARE_API_TOKEN` (least privilege: `Account → Workers Scripts → Edit`, `Account → Account Settings → Read`), `CLOUDFLARE_ACCOUNT_ID`
- **Variables:** `DATA_ENGINE_URL`, `NEXT_PUBLIC_DATA_ENGINE_URL` (`https://apex-data-engine.onrender.com`)

### Render Configuration (`apex-data-engine`)
- **Branch:** `prod` (auto-deploy on merge to `prod`)
- **Runtime:** Docker (`services/data-engine/Dockerfile`), **Free** plan
- **Env vars:** `PORT=8000`, `ENABLE_AI_CHAT=false`, `LOG_LEVEL=INFO`, `CORS_ORIGINS=https://apexf1.pranavjain.workers.dev`

---

## 6. Verification Results

| Check | Result |
| --- | --- |
| Backend `python -m compileall -q app` | **PASS** |
| Backend `python -m pytest -q` | **32 passed**, 1 warning (up from 26) |
| Frontend `npm audit --omit=dev` | **0 vulnerabilities** |
| Frontend `npm run lint` | **PASS** (0 errors, 0 warnings) |
| Frontend `npm run typecheck` | **PASS** |
| Frontend `npm test` | **5 passed**, 0 failed |
| Frontend `npm run build` (Next.js 16.5.3) | **PASS** (12 routes) |
| `npx @opennextjs/cloudflare build` | **PASS** (`1241.66 KiB` gzipped) |
| Automated CI/CD deploy (`prod`) | **PASS** — [Run #52740381766](https://github.com/PranavJAIN12/f1-dashboard/actions/runs/52740381766) (`verify` 1m00s, `deploy` 43s) |
| Live CORS check (`https://apexf1.pranavjain.workers.dev`) | **Allowed** (`access-control-allow-origin` returned) |
| Live CORS check (`https://evil.example`) | **Blocked** (no `access-control-allow-origin`) |
| Live console errors (`/` & `/races`) | **`0`** |
| Local Docker build | Not run (`docker` not installed on local machine) |

---

## 7. How to Watch Logs (Instead of AWS CloudWatch)

APEX is **not** hosted on AWS, so it does not use AWS CloudWatch. Use the built-in free logging tools for **Cloudflare** and **Render**:

### Frontend logs (Cloudflare Workers Observability)
1. **Browser Dashboard (history, errors, CPU time, invocations):**
   - Go to https://dash.cloudflare.com → **Workers & Pages** → **`apexf1`** → **Observability** (or **Logs**).
   - Enabled in `apps/web/wrangler.jsonc` (`"observability": { "enabled": true, "head_sampling_rate": 1 }`).
   - Free quota: `200,000` observability events/day.
2. **Live terminal streaming (`wrangler tail`):**
   ```powershell
   cd apps\web
   npx wrangler tail apexf1
   # Or structured JSON:
   npx wrangler tail apexf1 --format json
   ```

### Backend logs (Render)
1. Go to https://dashboard.render.com → **`apex-data-engine`** → **Logs** (left sidebar).
2. Shows real-time container stdout, startup events, and structured JSON request logs (`event`, `request_id`, `method`, `path`, `status`, `duration_ms`, plus `upstream_retry` / `upstream_failed`).
3. Every API response returns `X-Request-ID` so you can search/correlate any request in Render Logs.

### CI/CD logs (GitHub Actions)
- https://github.com/PranavJAIN12/f1-dashboard/actions

---

## 8. Financial Verification

- No credit/debit card entered on Cloudflare, Render, or GitHub.
- No paid plan, subscription, upgrade, or custom domain purchased.
- Cloudflare Workers Free (`100k` req/day, `200k` observability events/day) + Render Free (`750` instance hrs/mo) + GitHub Free (public repo).

## 9. Known Limitations & Future Work

- **Render Free cold starts:** Spins down after 15 minutes idle; first request after idle takes ~50–60s.
- **Cloudflare Workers Free CPU cap:** `10 ms` active CPU time per invocation (network wait excluded). Monitor CPU time in Workers Observability.
- **Database (`001_initial.sql`):** Schema scaffold preserved; not yet wired into FastAPI runtime.
- **AI Chat / Ollama:** Disabled publicly via `ENABLE_AI_CHAT=false` and `NEXT_PUBLIC_ENABLE_AI_CHAT=false`; re-enable locally anytime per `docs/DEPLOYMENT.md`.
- **Optional CI hardening:** `web.yml` and `data-engine.yml` use `paths:` filters; remove those filters if you want mandatory required status checks on every PR.
- **GitHub Actions Node 20 deprecation notice:** `actions/checkout@v4` and `actions/setup-node@v4` emit a non-blocking deprecation annotation; upgrade to newer majors when convenient.
