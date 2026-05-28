const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const { DeployStore, isTerminal } = require('../lib/store');

function tmpDb() {
  return path.join(os.tmpdir(), `pa-test-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
}

test('isTerminal recognises the canonical terminal statuses', () => {
  for (const s of ['success', 'failed', 'canceled', 'skipped', 'SUCCESS']) {
    assert.equal(isTerminal(s), true, `${s} should be terminal`);
  }
  for (const s of ['running', 'pending', 'created', '', null, undefined]) {
    assert.equal(isTerminal(s), false, `${s} should not be terminal`);
  }
});

test('DeployStore upserts and returns by branch', () => {
  const dbPath = tmpDb();
  try {
    const store = new DeployStore(dbPath);
    store.upsert({
      id: 1, branch: 'main', sha: 'abc', status: 'success',
      created_at: '2026-01-01T00:00:00Z', pipeline_duration: 60,
      test_dur: 10, build_dur: 20, deploy_dur: 5,
      dominant_runner_id: 42, dominant_runner_name: 'runner-42',
      test_count: 100, test_success: 99, test_failed: 0, test_skipped: 1,
    });
    store.upsert({
      id: 2, branch: 'main', sha: 'def', status: 'running',
      created_at: '2026-01-02T00:00:00Z',
    });
    store.upsert({
      id: 3, branch: 'develop', sha: 'ghi', status: 'success',
      created_at: '2026-01-01T00:00:00Z',
    });

    const mainRows = store.list('main', 10);
    assert.equal(mainRows.length, 2);
    // Most recent first by created_at.
    assert.equal(mainRows[0].id, 2);
    assert.equal(mainRows[0].is_terminal, 0);
    assert.equal(mainRows[1].id, 1);
    assert.equal(mainRows[1].is_terminal, 1);
    assert.equal(mainRows[1].test_count, 100);

    assert.equal(store.list('develop', 10).length, 1);
    assert.equal(store.list('nope', 10).length, 0);
  } finally {
    fs.rmSync(dbPath, { force: true });
    fs.rmSync(dbPath + '-wal', { force: true });
    fs.rmSync(dbPath + '-shm', { force: true });
  }
});

test('DeployStore.upsert overwrites a previous row by id and flips terminal flag', () => {
  const dbPath = tmpDb();
  try {
    const store = new DeployStore(dbPath);
    store.upsert({ id: 7, branch: 'main', status: 'running', created_at: '2026-01-01T00:00:00Z' });
    let known = store.getKnown(7);
    assert.equal(known.is_terminal, 0);

    store.upsert({ id: 7, branch: 'main', status: 'success', created_at: '2026-01-01T00:00:00Z' });
    known = store.getKnown(7);
    assert.equal(known.is_terminal, 1);
    assert.equal(known.status, 'success');
  } finally {
    fs.rmSync(dbPath, { force: true });
    fs.rmSync(dbPath + '-wal', { force: true });
    fs.rmSync(dbPath + '-shm', { force: true });
  }
});
