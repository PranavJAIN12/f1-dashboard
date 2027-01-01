# Production Release and Rollback Playbook

This playbook describes promotion and recovery for APEX's Next.js frontend on Cloudflare Workers and FastAPI data engine on Render. It is an operational procedure, not a deployment automation: follow the repository's configured workflows and verify each provider's actual deployment state.

## Production layout and deployment boundaries

- **Frontend:** `apps/web`, deployed as the `apexf1` Cloudflare Worker using OpenNext and `apps/web/wrangler.jsonc`.
- **Data engine:** `services/data-engine`, a Dockerized FastAPI service. `docs/DEPLOYMENT.md` describes a manually configured Render Web Service; there is no Render deployment workflow or Render configuration file in this repository.
- **Branches:** changes are reviewed into `main`, then promoted from `main` to `prod`. `.github/workflows/deploy-cloudflare.yml` deploys the Worker on pushes to `prod` when `apps/web/**` or that workflow file changes, and also supports manual dispatch. A push that does not match those path filters does not deploy the Worker.
- **Render branch selection:** the current deployment instructions propose connecting the Render service to `main`. That is not equivalent to promotion to `prod`. Before a release, check the service's configured branch and deployed commit in Render. If production is to follow the `main` → `prod` promotion boundary, configure/operate the production service so its deployment matches the approved `prod` commit; do not assume a `prod` push deploys Render.
- **Database:** `database/migrations/001_initial.sql` is a PostgreSQL/Supabase schema scaffold. The runtime does not currently query a database, so there is no database migration step for the current release.

## 1. Promote and verify a release

1. **Prepare a feature branch.** Keep the change scoped, update directly related tests/docs, and open a PR into `main`. Do not deploy from a feature branch.
2. **Verify before merging to `main`.** Review the diff and require the applicable CI checks. The current Web CI runs format check, lint, typecheck, tests, and build for relevant `apps/web` changes. Data Engine CI runs Python compile checks and pytest for relevant `services/data-engine` changes. These workflows run on PRs and pushes to `main` when their path filters match.
3. **Promote `main` to `prod` with a reviewed PR.** Confirm the `prod` candidate is the intended `main` commit and review any intervening changes. Merge the promotion PR only after checks and release approval. Avoid direct edits or force-pushes to shared release branches.
4. **Verify each service independently.** For Cloudflare, inspect the `Deploy Web to Cloudflare` Actions run for the `prod` commit. Its verification job runs the web checks and build before deploy. If `CLOUDFLARE_API_TOKEN` or `CLOUDFLARE_ACCOUNT_ID` is absent, the workflow reports a notice and skips deployment; a green workflow alone is not proof that a Worker was published. Confirm the deploy step completed and the new version is visible in Cloudflare's deployment history. Check that the Actions variables `DATA_ENGINE_URL` and `NEXT_PUBLIC_DATA_ENGINE_URL` resolve to the intended backend URL; the workflow otherwise falls back to localhost during the OpenNext build.
5. **Verify Render separately.** In Render, confirm the production service deployed the exact intended commit/image, the deployment completed successfully, and its environment is correct. The documented setup uses Docker, `PORT=8000`, `ENABLE_AI_CHAT=false`, and a `CORS_ORIGINS` value that includes the production `https://<worker>.workers.dev` origin. Do not treat the Cloudflare workflow as a Render health check or deployment signal.
6. **Run the smoke tests and close out.** Use the checklist below, record the deployed commit/version and provider deployment IDs/links, and watch logs and error rates after release.

### Cloudflare-specific verification

The deployment workflow requires its verification job to pass before deploy. It deploys only when credentials are configured; ensure the production GitHub Environment and the `production` Worker contain the intended settings. The Worker config sets `DEFAULT_SEASON=2026` and `NEXT_PUBLIC_ENABLE_AI_CHAT=false`; `DATA_ENGINE_URL` is a server-side secret, not a public `NEXT_PUBLIC_` value. Confirm the Worker version is active in Cloudflare and check **Workers & Pages → apexf1 → Observability** or `npx wrangler tail apexf1 --format json` for errors and CPU-limit issues. A manual `workflow_dispatch` is available, but dispatch it only when intentionally deploying the checked-out branch/ref.

### Render-specific verification

The repository does not define Render auto-deploy policy, service name, URL, or rollback automation. Verify those in the Render dashboard rather than assuming them from a branch push. Check the service's latest deployment and logs, then verify `GET /health` (liveness) and `GET /ready` (readiness) on its actual HTTPS service URL. Render Free instances can spin down when idle, so allow for a cold start before deciding a health check failed.

## 2. Versioning and GitHub Releases

Use Semantic Versioning for public production releases: `MAJOR.MINOR.PATCH` (`vMAJOR.MINOR.PATCH` tag spelling). Increment PATCH for backward-compatible fixes, MINOR for backward-compatible functionality, and MAJOR for incompatible changes. The version is a release label; do not infer that the repository currently enforces a version or tag convention automatically.

After the approved candidate is on `prod`, create an **annotated Git tag** on the exact production commit. For example:

```sh
git fetch origin
git switch prod
git pull --ff-only origin prod
git tag -a v1.2.3 -m "Release v1.2.3"
git show --no-patch --decorate v1.2.3
git push origin v1.2.3
```

Replace the example version with the next appropriate version and confirm the tag resolves to the intended `prod` commit before pushing. Do not move or reuse a published release tag; correct a mistake with a new version and an auditable release note.

Create a GitHub Release for that tag using the repository's Releases page (**Draft a new release**, choose the existing tag, add a concise summary and notable fixes/features, then publish). Include the tag, full commit SHA, deployment verification, and any known caveats. The repository's current Cloudflare workflow is triggered by a `prod` push or manual dispatch, not by a tag or GitHub Release; publishing a Release does not itself deploy either service.

## 3. Production smoke-test checklist

Run checks against the actual production URLs after both services are verified. Do not use a local URL or a preview deployment as production evidence.

- [ ] Cloudflare Workers deployment history shows the intended Worker version active; the `prod` Actions run deployed rather than skipped.
- [ ] Open the production Worker homepage and confirm it returns successfully and renders normally.
- [ ] Check the Overview, Races, Standings, Telemetry, and Analytics pages. Confirm browser console/network requests show no persistent errors and backend-backed content loads.
- [ ] From a trusted terminal, request `GET <Render-service-URL>/health` and `GET <Render-service-URL>/ready`; expect successful responses. Confirm readiness output contains no unexpected cache mode or AI-chat setting (it does not expose secrets).
- [ ] Check a known data request, for example `GET <Render-service-URL>/api/v1/races/2024/8/results`, and verify a valid response. OpenF1 upstream throttling or unavailable data can affect this check; investigate the response and logs rather than treating an upstream failure as a frontend deployment failure.
- [ ] Confirm the Worker can reach the backend and the backend allows the exact Worker origin through `CORS_ORIGINS`.
- [ ] Confirm public chat remains disabled as intended (`NEXT_PUBLIC_ENABLE_AI_CHAT=false` and `ENABLE_AI_CHAT=false`); do not test or expose local Ollama services in production.
- [ ] Review Cloudflare Observability and Render logs for new errors, repeated 5xx responses, unhealthy instances, or unexpected CPU usage. Keep the prior deployment available until the observation period is satisfactory.

## 4. Rollback procedures

### Preferred recovery: Git revert PR

Use a revert PR for a durable, reviewable rollback. Do not reset or force-push `main` or `prod`.

1. Identify the bad production commit from the `prod` history and confirm the exact change to undo. Consider whether later commits depend on it.
2. Create a rollback branch from the appropriate promotion source and revert the offending commit. For a normal single-parent commit:
   ```sh
   git revert <bad-commit-sha>
   ```
   For a merge commit, inspect its parents and use the correct mainline parent, for example `git revert -m 1 <merge-commit-sha>`; do not guess the parent.
3. Open a PR into `main` describing the incident, affected commit/release, and recovery. Run the relevant CI, review it, and merge when approved.
4. Promote the revert from `main` to `prod` with the normal reviewed promotion PR. Verify both providers against the resulting commit and run the smoke tests. If the bad change exists only on `prod`, first coordinate a revert that restores `main`/`prod` history to a consistent state rather than silently diverging the branches.
5. If the rollback is a released version, do not move the old tag. Publish a new patch release/tag for the revert when appropriate and reference the incident and original release in its notes.

A revert restores source changes, not external state. It may not be safe if the release changed persisted data, secrets, or an external dependency; use the recovery considerations below.

### Emergency recovery: hosting deployment history

When user impact is ongoing and waiting for the revert PR would prolong it, use the provider's deployment history as a temporary mitigation, then complete the Git revert PR so the source of truth matches production.

- **Cloudflare Workers:** in the Cloudflare dashboard, identify the last known-good `apexf1` version in deployment history and roll back/reactivate that version using the provider's version controls. Confirm the active version and run the Worker-to-backend smoke tests. If using Wrangler, first check the installed CLI's supported rollback command and target version; do not guess a command or redeploy an unverified artifact.
- **Render:** in the Render dashboard, identify the last successful deployment for the actual production service and use its available rollback/redeploy action. Confirm the commit/image and service health afterward. Render configuration is external to this repository; if the prior image is unavailable, redeploy a known-good commit through the documented service instead.
- Record who initiated recovery, time, affected versions, reason, and observed result. A provider rollback is not a Git revert and can be superseded by a later automatic deployment; coordinate auto-deploy settings and finish the source-control revert promptly.

## 5. Data and secrets recovery

### Database and migrations

`DATABASE_URL` is reserved for a future PostgreSQL/Supabase integration and is not currently queried by the data-engine runtime. `database/migrations/001_initial.sql` creates the initial `races`, `drivers`, and `race_results` schema; it is not an indication that production currently has a database. Do not run it as part of routine releases unless a production database has actually been provisioned and the application change explicitly requires it.

If database use is introduced later, before any production migration: verify the target database, take and validate a restorable backup/snapshot, review locking and compatibility, and coordinate application and schema rollout. Prefer forward-compatible expand/contract migrations and a reviewed forward fix over restoring an old database snapshot after new writes. Never assume a code revert reverses schema/data changes; document recovery steps and obtain explicit approval before destructive restoration.

### Secrets and configuration

Secrets are not recoverable from Git history or deployment logs. Keep a controlled, access-limited record of required secret names and approved owners, never secret values in release notes. Current documented settings include Cloudflare `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` GitHub secrets, the Worker server-side `DATA_ENGINE_URL` secret, GitHub deployment variables for backend/build settings, and Render environment variables. Restore missing or suspected-compromised credentials by rotating/reissuing them through the provider, updating the relevant GitHub Environment/Repository secret or provider setting, and verifying the service. Never paste secret values into a PR, issue, command history, or this document. Confirm CORS and URL settings after recovery; a code rollback will not restore changed provider-side settings.

## 6. Incident checklist

- [ ] Declare the incident and assign an incident lead; note start time, customer impact, and affected services.
- [ ] Freeze unrelated releases and capture the deployed commit/tag, Cloudflare version, Render deployment, and relevant request IDs/logs.
- [ ] Determine whether the issue is in the Worker, data engine, OpenF1/upstream availability, configuration/secrets, or persistent data. Check Cloudflare Observability and Render logs; backend responses include `X-Request-ID` for correlation.
- [ ] Choose the least risky recovery: revert PR for a durable source fix, or provider-history rollback for immediate mitigation. Consider migration and configuration compatibility before reverting.
- [ ] Verify both service health/readiness and the production smoke-test list. Monitor logs and errors after recovery.
- [ ] Keep `main` and `prod` aligned through reviewed revert/promotion PRs; create a new release tag rather than rewriting a published tag.
- [ ] Record the timeline, cause, recovery commit and provider versions, customer impact, and follow-up actions in the incident record. Review whether deployment checks or this playbook need a scoped update.
