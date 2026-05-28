const test = require('node:test');
const assert = require('node:assert/strict');

const { summariseJobs } = require('../lib/fetcher');

test('summariseJobs picks per-stage wall-clock and dominant runner', () => {
  const jobs = [
    {
      stage: 'test', name: 'unit', duration: 60,
      started_at: '2026-01-01T10:00:00Z', finished_at: '2026-01-01T10:01:00Z',
      runner: { id: 1, name: 'rc-runner' },
    },
    {
      stage: 'test', name: 'integration', duration: 30,
      started_at: '2026-01-01T10:00:30Z', finished_at: '2026-01-01T10:01:30Z',
      runner: { id: 1, name: 'rc-runner' },
    },
    {
      stage: 'build', name: 'build', duration: 120,
      started_at: '2026-01-01T10:02:00Z', finished_at: '2026-01-01T10:04:00Z',
      runner: { id: 2, name: 'prod-runner' },
    },
    {
      stage: 'deploy', name: 'deploy', duration: 45,
      started_at: '2026-01-01T10:04:30Z', finished_at: '2026-01-01T10:05:15Z',
      runner: { id: 1, name: 'rc-runner' },
    },
  ];

  const out = summariseJobs(jobs);

  // test stage: min start 10:00:00, max end 10:01:30 → 90s.
  assert.equal(out.stages.test, 90);
  // build stage: 120s straight.
  assert.equal(out.stages.build, 120);
  // deploy stage: 45s.
  assert.equal(out.stages.deploy, 45);

  // Runner 1: 60 + 30 + 45 = 135s, runner 2: 120s → dominant is 1.
  assert.equal(out.dominantRunner, 1);
  assert.equal(out.dominantRunnerName, 'rc-runner');
});

test('summariseJobs returns nulls for stages with no jobs', () => {
  const out = summariseJobs([
    {
      stage: 'test', name: 't', duration: 10,
      started_at: '2026-01-01T10:00:00Z', finished_at: '2026-01-01T10:00:10Z',
      runner: { id: 9, name: 'only' },
    },
  ]);
  assert.equal(out.stages.test, 10);
  assert.equal(out.stages.build, null);
  assert.equal(out.stages.deploy, null);
  assert.equal(out.dominantRunner, 9);
});

test('summariseJobs ignores unknown stages entirely', () => {
  const out = summariseJobs([
    {
      stage: 'lint', name: 'l', duration: 5,
      started_at: '2026-01-01T10:00:00Z', finished_at: '2026-01-01T10:00:05Z',
      runner: { id: 5, name: 'x' },
    },
  ]);
  assert.equal(out.stages.test, null);
  assert.equal(out.stages.build, null);
  assert.equal(out.stages.deploy, null);
  // Runner attribution is computed only over jobs that fell into a recognised
  // bucket. A pipeline with nothing but `lint` jobs has no dominant runner.
  assert.equal(out.dominantRunner, null);
  assert.equal(out.dominantRunnerName, null);
});
