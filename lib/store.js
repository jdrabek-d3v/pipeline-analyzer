/**
 * SQLite-backed cache for GitLab pipeline timings.
 *
 * One row per pipeline id. Terminal pipelines (success/failed/canceled/skipped)
 * are never re-fetched once written — that's how the API budget stays low even
 * when the chart is refreshed often. Non-terminal pipelines are upserted on
 * every refresh until they settle.
 */
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const TERMINAL_STATUSES = new Set(['success', 'failed', 'canceled', 'skipped']);

function openDatabase(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS pipeline_timings (
      id INTEGER PRIMARY KEY,
      branch TEXT NOT NULL,
      sha TEXT,
      status TEXT,
      source TEXT,
      created_at TEXT,
      pipeline_duration INTEGER,
      pipeline_queued INTEGER,
      test_dur INTEGER,
      build_dur INTEGER,
      deploy_dur INTEGER,
      dominant_runner_id INTEGER,
      dominant_runner_name TEXT,
      test_count INTEGER,
      test_success INTEGER,
      test_failed INTEGER,
      test_skipped INTEGER,
      test_error INTEGER,
      web_url TEXT,
      fetched_at TEXT,
      is_terminal INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_branch_created
      ON pipeline_timings(branch, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_terminal
      ON pipeline_timings(branch, is_terminal);
  `);
  return db;
}

function isTerminal(status) {
  return TERMINAL_STATUSES.has(String(status || '').toLowerCase());
}

class DeployStore {
  constructor(dbPath) {
    this.db = openDatabase(dbPath);
    this.upsertStmt = this.db.prepare(`
      INSERT INTO pipeline_timings (
        id, branch, sha, status, source, created_at,
        pipeline_duration, pipeline_queued,
        test_dur, build_dur, deploy_dur,
        dominant_runner_id, dominant_runner_name,
        test_count, test_success, test_failed, test_skipped, test_error,
        web_url, fetched_at, is_terminal
      ) VALUES (
        @id, @branch, @sha, @status, @source, @created_at,
        @pipeline_duration, @pipeline_queued,
        @test_dur, @build_dur, @deploy_dur,
        @dominant_runner_id, @dominant_runner_name,
        @test_count, @test_success, @test_failed, @test_skipped, @test_error,
        @web_url, @fetched_at, @is_terminal
      )
      ON CONFLICT(id) DO UPDATE SET
        branch = excluded.branch,
        sha = excluded.sha,
        status = excluded.status,
        source = excluded.source,
        created_at = excluded.created_at,
        pipeline_duration = excluded.pipeline_duration,
        pipeline_queued = excluded.pipeline_queued,
        test_dur = excluded.test_dur,
        build_dur = excluded.build_dur,
        deploy_dur = excluded.deploy_dur,
        dominant_runner_id = excluded.dominant_runner_id,
        dominant_runner_name = excluded.dominant_runner_name,
        test_count = excluded.test_count,
        test_success = excluded.test_success,
        test_failed = excluded.test_failed,
        test_skipped = excluded.test_skipped,
        test_error = excluded.test_error,
        web_url = excluded.web_url,
        fetched_at = excluded.fetched_at,
        is_terminal = excluded.is_terminal
    `);
    this.knownStmt = this.db.prepare(
      'SELECT id, status, is_terminal FROM pipeline_timings WHERE id = ?'
    );
    this.listStmt = this.db.prepare(`
      SELECT * FROM pipeline_timings
      WHERE branch = ?
      ORDER BY created_at DESC
      LIMIT ?
    `);
  }

  getKnown(id) {
    return this.knownStmt.get(id) || null;
  }

  upsert(row) {
    this.upsertStmt.run({
      id: row.id,
      branch: row.branch,
      sha: row.sha || null,
      status: row.status || null,
      source: row.source || null,
      created_at: row.created_at || null,
      pipeline_duration: row.pipeline_duration ?? null,
      pipeline_queued: row.pipeline_queued ?? null,
      test_dur: row.test_dur ?? null,
      build_dur: row.build_dur ?? null,
      deploy_dur: row.deploy_dur ?? null,
      dominant_runner_id: row.dominant_runner_id ?? null,
      dominant_runner_name: row.dominant_runner_name ?? null,
      test_count: row.test_count ?? null,
      test_success: row.test_success ?? null,
      test_failed: row.test_failed ?? null,
      test_skipped: row.test_skipped ?? null,
      test_error: row.test_error ?? null,
      web_url: row.web_url || null,
      fetched_at: row.fetched_at || new Date().toISOString(),
      is_terminal: isTerminal(row.status) ? 1 : 0,
    });
  }

  list(branch, limit) {
    return this.listStmt.all(branch, limit);
  }
}

module.exports = { DeployStore, isTerminal };
