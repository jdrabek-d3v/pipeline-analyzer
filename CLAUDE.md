# pipeline-analyzer — CLAUDE.md

## What this is

Standalone OSS GitLab CI dashboard. Public on GitHub:
[`jdrabek-d3v/pipeline-analyzer`](https://github.com/jdrabek-d3v/pipeline-analyzer).
MIT-licensed, single-author (jdrabek).

Lets a self-hosted GitLab user see pipeline durations, per-stage breakdowns,
runner attribution and test counts across recent pipelines, without paying
for an external dashboard. Reads GitLab REST, caches in SQLite.

Extracted from the asapbase devtools panel; generalised so configuration
is fully env-driven.

## Stack

- **Runtime**: Node ≥ 20 (built-in `fetch`, `node:test`, `--env-file`)
- **HTTP**: Express 4
- **Storage**: `better-sqlite3` (sync API, prebuilt for `linux-x64-musl`)
- **Frontend**: Chart.js 4 (CDN), vanilla JS, server-rendered HTML shells
- **Container**: Multi-stage `node:20-alpine`, non-root, `tini` PID-1

## Architecture

```
server.js                 Express routes + env-driven config
lib/store.js              SQLite cache (one row per pipeline id)
lib/fetcher.js            GitLab API → reduced row; terminal-state short-circuit
lib/runners.js            DEPLOY_RUNNERS env parser
views/pages.js            Charts + table HTML shells
test/                     node:test suite — covers lib/
```

Routes:

| Path | Purpose |
|---|---|
| `GET /healthz` | Liveness |
| `GET /api/deploy/data?branch=&limit=&refresh=` | JSON snapshot |
| `GET /deploy/charts?branch=` | Charts HTML |
| `GET /deploy/table?branch=` | Sortable table HTML |
| `GET /` | Redirect to `/deploy/charts` on default branch |

## Conventions

- **All config via env**. Never hardcode a project ID, runner ID, or
  branch. `.env.example` is canonical; document new vars there first.
- **Branch allowlist is intentionally restrictive** — guard against
  `?branch=` enumerating arbitrary refs in the GitLab API.
- **No built-in auth.** Deployments live behind a reverse proxy
  (Cloudflare Access, oauth2-proxy, Tailscale, basic-auth, …). Don't
  add `passport`, `jose`, etc. — that's intentional non-feature.
- **`better-sqlite3` is the only native dep.** Don't add more native
  modules without a strong reason; they break Alpine prebuilt-binary
  expectations.
- **HTML is server-rendered + Chart.js + a `fetch()` on load.** Don't
  add a framework (React, Vue, Svelte). Keep it dependency-light.

## Code style

- 2-space indent, single quotes, semicolons, `const`/`let`.
- Comments explain *why*, not *what*. Don't restate the code.
- Tests live in `test/`, use `node:test`. `npm test` must pass before
  any commit. Don't chase coverage — cover the `lib/` units, smoke-test
  the HTTP layer.
- Conventional Commits in messages (`feat:`, `fix:`, `docs:`, `chore:`).
- SemVer for tags. Update `CHANGELOG.md` in the same commit as the
  user-visible change.

## Workflow

- Single long-lived branch: `main`.
- No `testing` / `rc` / `production` environments — users run their own
  `docker compose up`.
- PRs: title in Conventional Commits form, body explains the *why*
  plus screenshots for UI changes.
- Releases via tag (`v0.x.y`) — keep the changelog in sync.

## What lives where (workflow gotchas)

- **Lockfiles**: `package-lock.json` IS tracked. `npm install` updates
  it; commit it. `npm ci` enforces it in CI.
- **DB file**: `./data/pipeline-analyzer.db` by default, in `.gitignore`.
  In Docker it's a named volume mounted at `/data`.
- **Local dev**: `node --env-file=.env --watch server.js`. The
  `--env-file` flag means no `dotenv` dep.

## Roadmap (informal — only add if asked)

- GitHub Actions backend (parallel to GitLab)
- Prometheus `/metrics` endpoint
- CSV export from the table view
- `bin/pipeline-analyzer.js` CLI wrapper (already declared in
  `package.json` but not implemented)

@.remember/core-memories.md
