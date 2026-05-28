# pipeline-analyzer

Self-hosted dashboard for GitLab CI pipeline durations, stage breakdowns, runner attribution and test counts. Drop in a token + a project id, get a chart and a table per branch. SQLite-cached, no database server, no auth — point it at internal access (Cloudflare Access, VPN, basic-auth proxy, …) if you want it private.

Built because the GitLab "Pipelines" page tells you what failed but not how the test/build/deploy times have been drifting, which runner is doing most of the work, or how the test count is trending. This is the panel I kept opening in another tab.

## Screenshots

> _Add `docs/charts.png` and `docs/table.png` to flesh this out._

- `/deploy/charts?branch=<name>` — stacked bars per pipeline (test + build + deploy wall-clock), rolling-10 median per stage, test counts. If you configure runners, you also get a comparison line chart and a runner pill filter.
- `/deploy/table?branch=<name>` — sortable table, one row per pipeline (created, sha → link to GitLab, status, runner, total / test / build / deploy minutes, test counts, queued).

## Quick start (Docker)

```bash
cp .env.example .env
# Edit .env: at minimum GITLAB_TOKEN and GITLAB_PROJECT_ID.

docker compose up -d
open http://localhost:3005
```

The first request to `/deploy/charts` triggers a cold fetch of the last N pipelines (default 50) — expect ~10-30s. Subsequent loads hit the local SQLite cache (default 60 s TTL).

## Quick start (Node)

```bash
npm install
cp .env.example .env
# Edit .env.

node --env-file=.env server.js
```

Requires Node ≥ 20 (uses the built-in `fetch`, `node:test`, and `--env-file`).

## Configuration

All config is env vars. See `.env.example` for the full list with defaults.

| Variable | Required | Default | Notes |
|---|---|---|---|
| `GITLAB_TOKEN` | yes | — | PAT or project token, scope `read_api` |
| `GITLAB_PROJECT_ID` | yes\* | — | Numeric id, e.g. `12345` |
| `GITLAB_PROJECT_PATH` | yes\* | — | Or full path, e.g. `group/project` (mutually exclusive with `GITLAB_PROJECT_ID`) |
| `GITLAB_API_BASE` | no | `https://gitlab.com/api/v4` | Override for self-hosted GitLab |
| `DEPLOY_BRANCH_ALLOWLIST` | no | `main,develop,production` | Comma-separated. Branches outside this list are rejected as a guard against ref enumeration via `?branch=…` |
| `DEPLOY_DEFAULT_BRANCH` | no | `main` | Shown when `?branch=` is missing |
| `DEPLOY_DEFAULT_LIMIT` | no | `50` | Clamped to 10–200 |
| `DEPLOY_CACHE_TTL_MS` | no | `60000` | HTTP-level cache window |
| `DEPLOY_DB_PATH` | no | `./data/pipeline-analyzer.db` | SQLite location; auto-created |
| `DEPLOY_RUNNERS` | no | _(empty)_ | `id:short-name:#colour` triples, comma-separated. Used to colour-code the comparison chart and runner column |
| `PORT` | no | `3005` | |

\* Either `GITLAB_PROJECT_ID` or `GITLAB_PROJECT_PATH` must be set.

### Configuring runners

If you want the runner-comparison chart and the colour-coded pill filter, list the runners you care about. The id is the numeric id you can grab from the GitLab Runners page or `GET /api/v4/runners/all`:

```env
DEPLOY_RUNNERS=52831238:rc-runner:#7c3aed,51686456:prod-runner:#dc2626
```

With no runners configured the comparison chart is hidden and the table just shows whatever runner name GitLab reports.

## How the cache works

- Each `/api/deploy/data?branch=…` request first checks if the in-memory snapshot is older than `DEPLOY_CACHE_TTL_MS` (default 60 s). If yes, it asks GitLab for the last N pipelines on the branch.
- For each pipeline id, the SQLite cache is consulted. Pipelines already stored as `success` / `failed` / `canceled` / `skipped` (terminal) are skipped — their data is immutable.
- Non-terminal pipelines (`running`, `pending`, …) are re-fetched along with any pipeline that's new since the last sync. That's six parallel fetches; one per pipeline does a `/pipelines/:id/jobs` and one `/pipelines/:id/test_report`.
- `?refresh=1` (or the "force refresh" button) bypasses the TTL and the terminal short-circuit, useful when a pipeline state changed at the source and you don't want to wait.

For a typical 50-pipeline view the warm path is one API call (list pipelines) plus a couple of detail fetches for whatever's still running.

## Endpoints

| Path | Description |
|---|---|
| `GET /` | Redirect to `/deploy/charts` on the default branch |
| `GET /deploy/charts?branch=<branch>` | The charts page |
| `GET /deploy/table?branch=<branch>` | The table page |
| `GET /api/deploy/data?branch=<branch>&limit=<10-200>&refresh=<0\|1>` | JSON snapshot |
| `GET /healthz` | `{ ok: true }` |

## Putting it behind auth

The app deliberately has no built-in auth. The intended deployment is behind something that already authenticates your team — Cloudflare Access in front of a Tunnel, an SSO proxy like oauth2-proxy, a Tailscale-only network, or a basic-auth reverse-proxy if that's all you need. The endpoints have no write side, but they do call out to the GitLab API on every cache miss, so don't leave it on the open internet.

## Local development

```bash
npm install
npm test
node --watch --env-file=.env server.js
```

Tests live under `test/` and use `node:test`. They cover the SQLite store, the GitLab job summariser, and the runner-env parser. No external fixtures needed.

## Why SQLite

The dataset is small (one row per pipeline, ~200 bytes) but the read pattern is "give me the last 50 sorted by date" on demand — perfect for SQLite with a simple compound index. The terminal short-circuit means the cache file grows only as fast as your CI does new things, never re-fetching old history.

Picked `better-sqlite3` for the sync API (the server is single-tenant; transactions stay small). Prebuilt binaries are available for `linux-x64-musl`, so the Alpine-based Docker image just works.

## Roadmap (maybe, no promises)

- GitHub Actions backend
- Export-as-CSV button on the table view
- Optional Prometheus `/metrics` endpoint

If you'd find any of these useful, open an issue and say so — public interest is what moves it up the list.

## License

[MIT](./LICENSE) © jdrabek
