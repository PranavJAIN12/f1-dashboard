# APEX — Future Roadmap & Improvement Plan

Last updated: **2026-12-30**  
Baseline: Live on Cloudflare Workers Free (https://apexf1.pranavjain.workers.dev) + Render Free Docker (https://apex-data-engine.onrender.com), \$0/month.

---

## Priority 1 — Quick Wins (1–2 hrs, \$0)

- [ ] **Reduce Render cold starts:** Configure a free uptime monitor (e.g. UptimeRobot or Cron-job.org) to ping `GET https://apex-data-engine.onrender.com/health` every 10–14 minutes. *(Render Free provides 750 instance hours/month—enough to keep one service running continuously; verify provider terms before enabling.)*
- [ ] **Mandatory required CI checks:** Remove `paths:` filters from `.github/workflows/web.yml` and `.github/workflows/data-engine.yml` (or add a lightweight aggregator job) so `Web CI` and `Data Engine CI` can be enforced as required status checks on `main` and `prod` without blocking docs-only PRs.
- [ ] **Playwright E2E smoke suite:** Add automated browser checks in CI covering `/`, `/races`, `/standings`, `/drivers`, `/analytics`, `/live`, and confirming `/chat` stays disabled with zero console errors.
- [ ] **Upgrade GitHub Actions Node runtime:** Bump `actions/checkout@v4` and `actions/setup-node@v4` to Node 24-compatible versions to clear deprecation annotations.
- [ ] **Verify Docker Compose locally:** Run `docker compose build && docker compose up -d` on a machine with Docker installed and confirm both container health checks pass.

---

## Priority 2 — Data, Caching & Product Depth (\$0)

- [ ] **Wire PostgreSQL / Supabase (`database/migrations/001_initial.sql`):**
  - Store finished race metadata, results, standings, and precomputed aggregates in Supabase Free (`?sslmode=require`, transaction pooler).
  - Eliminates cold OpenF1 rate-limit delays and keeps data warm across Render restarts.
  - Keep migrations forward-only and never drop/recreate production tables automatically.
- [ ] **Add a second F1 data provider (Jolpica-F1):**
  - Introduce a thin provider interface in `services/data-engine` so business logic is decoupled from OpenF1.
  - Unlocks historical seasons prior to `2023` (results, qualifying, championship standings) while keeping OpenF1 for 2023+ telemetry/laps/stints.
- [ ] **Persistent cache layer:** Replace ephemeral Render disk caching with Supabase or Cloudflare KV (free tier) so cached OpenF1 responses persist across redeploys.
- [ ] **2026-era telemetry & analytics:**
  - Augment or replace the DRS trace panel for 2026 sessions with active-aero / Overtake Mode / energy metrics where OpenF1 exposes them.
  - Add undercut/overcut detection, stint comparison overlays, and tyre cliff warnings.
- [ ] **Season-wide analytics:**
  - Full-season driver and constructor pace deltas.
  - Qualifying vs. race finishing position gain distributions.
  - Reliability and DNF breakdown by team/circuit.

---

## Priority 3 — Public AI Race Analyst (Reuse Existing MCP + RAG)

Your **19 MCP tools** (`services/data-engine/app/mcp/`) and **RAG knowledge base** (`services/data-engine/knowledge/`) are already cleanly decoupled from the LLM backend.

- [ ] **Add cloud LLM provider adapter:** Implement `AI_PROVIDER` / `AI_API_KEY` (already reserved in `.env.example`) supporting free-tier tool-calling APIs (e.g. **Groq** or **Gemini API**), eliminating the need to host a 20B local Ollama model.
- [ ] **Preserve Ollama option:** Keep local Ollama working seamlessly when `AI_PROVIDER=ollama`.
- [ ] **Protect public chat endpoint:** Add per-IP rate limiting, strict request timeouts, and max token/tool-round caps before flipping `ENABLE_AI_CHAT=true` and `NEXT_PUBLIC_ENABLE_AI_CHAT=true`.
- [ ] **Evaluate answers:** Add automated regression prompts verifying factual grounding against OpenF1 tool output (zero hallucinated race results).

---

## Priority 4 — Production Polish & Future Upgrades (Optional)

- [ ] **Custom domain (paid, ~\$8–\$12/yr):** Register a clean domain on Cloudflare Registrar (e.g. `apexrace.dev` or `apexgrid.app` — avoiding the `F1` trademark) to remove `.workers.dev`.
- [ ] **Alerting & error tracking:** Add free-tier error monitoring or Cloudflare Observability alerts for 5xx spikes and Workers CPU-limit events.
- [ ] **Live timing mode (paid OpenF1 only):** Wire up the existing `/api/v1/live/*` API contracts if a live OpenF1 subscription is ever added.
- [ ] **Automated dependency updates:** Enable Dependabot for `apps/web` (`npm`), `services/data-engine` (`pip`), and GitHub Actions.

---

## Suggested Next Milestone

1. **Wire Supabase Free** for persistent caching and fast cold loads (`<200 ms`), **or**
2. **Add a free cloud LLM adapter** (Groq / Gemini API) with per-IP rate limiting to bring the existing **MCP + RAG Chat** live publicly.
