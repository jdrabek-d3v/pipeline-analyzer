/**
 * pipeline-analyzer — self-hosted GitLab pipeline timings dashboard.
 *
 * Three HTTP routes plus a JSON API:
 *   GET /healthz
 *   GET /api/deploy/data?branch=<branch>&limit=<10-200>&refresh=<0|1>
 *   GET /deploy/charts?branch=<branch>
 *   GET /deploy/table?branch=<branch>
 *   GET /                     (alias to /deploy/charts on the default branch)
 *
 * Data is pulled from GitLab on demand, reduced to one row per pipeline, and
 * cached in SQLite. Terminal pipelines are never re-fetched.
 *
 * Config is purely env-driven; see .env.example.
 */
const express = require('express');
const path = require('node:path');

const { DeployStore } = require('./lib/store');
const { refreshDeployTimings } = require('./lib/fetcher');
const { chartsPage, tablePage } = require('./views/pages');
const { parseRunnersConfig } = require('./lib/runners');

const PORT = Number(process.env.PORT || 3005);
const GITLAB_API_BASE = (process.env.GITLAB_API_BASE || 'https://gitlab.com/api/v4').replace(/\/$/, '');
const GITLAB_TOKEN = (process.env.GITLAB_TOKEN || '').trim();
const GITLAB_PROJECT_ID = (process.env.GITLAB_PROJECT_ID || '').trim();
const GITLAB_PROJECT_PATH = (process.env.GITLAB_PROJECT_PATH || '').trim();
const GITLAB_PROJECT = GITLAB_PROJECT_ID || GITLAB_PROJECT_PATH;

const DEPLOY_DB_PATH = process.env.DEPLOY_DB_PATH || path.join(__dirname, 'data', 'pipeline-analyzer.db');
const DEPLOY_DEFAULT_BRANCH = (process.env.DEPLOY_DEFAULT_BRANCH || 'main').trim();
const DEPLOY_DEFAULT_LIMIT = Math.min(200, Math.max(10, Number(process.env.DEPLOY_DEFAULT_LIMIT || 50)));
const DEPLOY_CACHE_TTL_MS = Number(process.env.DEPLOY_CACHE_TTL_MS || 60000);
const BRANCH_ALLOWLIST = new Set(
  (process.env.DEPLOY_BRANCH_ALLOWLIST || 'main,develop,production')
    .split(',').map((s) => s.trim()).filter(Boolean)
);
const RUNNERS = parseRunnersConfig(process.env.DEPLOY_RUNNERS);

if (!BRANCH_ALLOWLIST.has(DEPLOY_DEFAULT_BRANCH)) {
  // Always include the default branch — otherwise the home redirect 404s on
  // first boot, which makes the deployment look broken.
  BRANCH_ALLOWLIST.add(DEPLOY_DEFAULT_BRANCH);
}

function normaliseBranch(raw) {
  const value = String(raw || '').trim() || DEPLOY_DEFAULT_BRANCH;
  return BRANCH_ALLOWLIST.has(value) ? value : DEPLOY_DEFAULT_BRANCH;
}

function normaliseLimit(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return DEPLOY_DEFAULT_LIMIT;
  return Math.min(200, Math.max(10, Math.floor(num)));
}

let deployStore = null;
let deployStoreError = null;
function getStore() {
  if (deployStore || deployStoreError) return deployStore;
  try { deployStore = new DeployStore(DEPLOY_DB_PATH); }
  catch (error) {
    deployStoreError = error;
    console.error('[deploy] failed to open SQLite store:', error.message);
  }
  return deployStore;
}

let lastRefresh = { at: 0, branch: null, limit: 0 };

async function getSnapshot({ branch, limit, force }) {
  const store = getStore();
  if (!store) throw new Error(deployStoreError ? deployStoreError.message : 'deploy store unavailable');

  const cacheStale = force
    || Date.now() - lastRefresh.at > DEPLOY_CACHE_TTL_MS
    || lastRefresh.branch !== branch
    || lastRefresh.limit < limit;

  let stats = { fetched: 0, skipped: 0, errors: [] };
  if (cacheStale) {
    if (!GITLAB_TOKEN) throw new Error('GITLAB_TOKEN missing — set it to a token with read_api scope');
    if (!GITLAB_PROJECT) throw new Error('GITLAB_PROJECT_ID or GITLAB_PROJECT_PATH must be set');
    stats = await refreshDeployTimings({
      api: GITLAB_API_BASE,
      token: GITLAB_TOKEN,
      projectId: GITLAB_PROJECT,
      branch,
      limit,
      store,
      force,
    });
    lastRefresh = { at: Date.now(), branch, limit };
  }

  return {
    branch,
    limit,
    rows: store.list(branch, limit),
    fetched: stats.fetched,
    skipped: stats.skipped,
    errors: stats.errors,
    updated_at: new Date().toISOString(),
    cache_age_ms: Date.now() - lastRefresh.at,
  };
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');

  app.get('/healthz', (req, res) => res.json({ ok: true }));
  app.get('/favicon.ico', (req, res) => res.status(204).end());

  app.get('/api/deploy/data', async (req, res) => {
    const branch = normaliseBranch(req.query.branch);
    const limit = normaliseLimit(req.query.limit);
    const force = String(req.query.refresh || '').toLowerCase() === '1';
    try {
      const snapshot = await getSnapshot({ branch, limit, force });
      res.json(snapshot);
    } catch (error) {
      res.status(503).json({ error: error.message, branch, limit });
    }
  });

  const branchList = [...BRANCH_ALLOWLIST];

  app.get('/deploy/charts', (req, res) => {
    const branch = normaliseBranch(req.query.branch);
    res.type('html').send(chartsPage({ branch, branches: branchList, runners: RUNNERS }));
  });

  app.get('/deploy/table', (req, res) => {
    const branch = normaliseBranch(req.query.branch);
    res.type('html').send(tablePage({ branch, branches: branchList, runners: RUNNERS }));
  });

  app.get('/deploy', (req, res) => res.redirect('/deploy/charts'));
  app.get('/', (req, res) => res.redirect('/deploy/charts'));

  return app;
}

if (require.main === module) {
  const app = createApp();
  app.listen(PORT, () => {
    const summary = [
      `port=${PORT}`,
      `project=${GITLAB_PROJECT || '(unset)'}`,
      `default_branch=${DEPLOY_DEFAULT_BRANCH}`,
      `runners=${RUNNERS.size}`,
      `db=${DEPLOY_DB_PATH}`,
    ].join(' ');
    console.log(`[pipeline-analyzer] listening · ${summary}`);
  });
}

module.exports = { createApp, getSnapshot, normaliseBranch, normaliseLimit };
