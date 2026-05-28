/**
 * Fetches pipeline + jobs + test_report data from GitLab and reduces it to the
 * shape we cache in SQLite. Only works on pipelines that are new or still in
 * a non-terminal state — terminal rows are never re-fetched.
 */
function parseTs(value) {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

function bucketForStage(stage) {
  if (!stage) return null;
  const key = String(stage).toLowerCase();
  if (key === 'test' || key === 'build' || key === 'deploy') return key;
  // Other stage names are ignored on purpose — the charts only display the
  // canonical test/build/deploy breakdown. Custom stages aren't summed in.
  return null;
}

async function gitlabFetch(url, token) {
  const res = await fetch(url, {
    headers: token ? { 'PRIVATE-TOKEN': token } : {},
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`GitLab API ${res.status} ${res.statusText} for ${url}: ${body.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

/**
 * Per-stage wall-clock (min start → max end across all jobs in the stage)
 * and the runner that ran the most work, by accumulated duration.
 */
function summariseJobs(jobs) {
  const stageBounds = { test: null, build: null, deploy: null };
  const runnerSeconds = new Map();

  for (const job of jobs) {
    const bucket = bucketForStage(job.stage);
    if (!bucket) continue;

    const dur = Number(job.duration || 0);
    if (dur > 0 && job.runner && job.runner.id != null) {
      runnerSeconds.set(job.runner.id, (runnerSeconds.get(job.runner.id) || 0) + dur);
    }

    const startTs = parseTs(job.started_at);
    const endTs = parseTs(job.finished_at);
    if (startTs == null || endTs == null) continue;

    const bounds = stageBounds[bucket] || { start: startTs, end: endTs };
    if (startTs < bounds.start) bounds.start = startTs;
    if (endTs > bounds.end) bounds.end = endTs;
    stageBounds[bucket] = bounds;
  }

  const stages = {};
  for (const bucket of Object.keys(stageBounds)) {
    stages[bucket] = stageBounds[bucket]
      ? Math.max(0, Math.round((stageBounds[bucket].end - stageBounds[bucket].start) / 1000))
      : null;
  }

  let dominantRunner = null;
  let topSecs = 0;
  for (const [id, secs] of runnerSeconds.entries()) {
    if (secs > topSecs) {
      topSecs = secs;
      dominantRunner = id;
    }
  }
  let dominantRunnerName = null;
  if (dominantRunner != null) {
    const sample = jobs.find((j) => j.runner && j.runner.id === dominantRunner);
    if (sample && sample.runner) {
      dominantRunnerName = sample.runner.name || sample.runner.description || String(dominantRunner);
    }
  }

  return { stages, dominantRunner, dominantRunnerName };
}

async function fetchPipelineDetail({ api, token, projectId, pipelineMeta }) {
  const base = `${api}/projects/${encodeURIComponent(projectId)}/pipelines/${pipelineMeta.id}`;

  const jobs = (await gitlabFetch(`${base}/jobs?per_page=100`, token)) || [];

  let testReport = null;
  try {
    testReport = await gitlabFetch(`${base}/test_report`, token);
  } catch (error) {
    // Test report is optional — some pipelines never produced one.
    if (!error.status || (error.status !== 404 && error.status !== 400)) {
      throw error;
    }
  }

  const summary = summariseJobs(jobs);

  return {
    id: pipelineMeta.id,
    branch: pipelineMeta.ref,
    sha: pipelineMeta.sha,
    status: pipelineMeta.status,
    source: pipelineMeta.source || null,
    created_at: pipelineMeta.created_at,
    pipeline_duration: pipelineMeta.duration ?? null,
    pipeline_queued: pipelineMeta.queued_duration ?? null,
    test_dur: summary.stages.test,
    build_dur: summary.stages.build,
    deploy_dur: summary.stages.deploy,
    dominant_runner_id: summary.dominantRunner,
    dominant_runner_name: summary.dominantRunnerName,
    test_count: testReport ? testReport.total_count ?? null : null,
    test_success: testReport ? testReport.success_count ?? null : null,
    test_failed: testReport ? testReport.failed_count ?? null : null,
    test_skipped: testReport ? testReport.skipped_count ?? null : null,
    test_error: testReport ? testReport.error_count ?? null : null,
    web_url: pipelineMeta.web_url || null,
    fetched_at: new Date().toISOString(),
  };
}

/**
 * Orchestrator. Lists the latest `limit` pipelines for a branch, decides which
 * to refresh, fetches them with a small concurrency pool, writes the rows back.
 */
async function refreshDeployTimings({ api, token, projectId, branch, limit, store, force = false }) {
  const listUrl = `${api}/projects/${encodeURIComponent(projectId)}/pipelines?ref=${encodeURIComponent(branch)}&per_page=${limit}&order_by=id&sort=desc`;
  const recent = await gitlabFetch(listUrl, token);
  if (!Array.isArray(recent)) return { fetched: 0, skipped: 0, errors: [] };

  const toRefetch = [];
  let skipped = 0;
  for (const meta of recent) {
    const cached = store.getKnown(meta.id);
    if (!force && cached && cached.is_terminal === 1) {
      skipped += 1;
      continue;
    }
    toRefetch.push(meta);
  }

  const errors = [];
  let fetched = 0;
  const concurrency = 6;
  for (let i = 0; i < toRefetch.length; i += concurrency) {
    const chunk = toRefetch.slice(i, i + concurrency);
    const results = await Promise.allSettled(
      chunk.map((meta) => fetchPipelineDetail({ api, token, projectId, pipelineMeta: meta }))
    );
    for (let j = 0; j < results.length; j += 1) {
      const result = results[j];
      const meta = chunk[j];
      if (result.status === 'fulfilled') {
        store.upsert(result.value);
        fetched += 1;
      } else {
        errors.push({ id: meta.id, message: result.reason && result.reason.message });
      }
    }
  }

  return { fetched, skipped, errors };
}

module.exports = { refreshDeployTimings, summariseJobs };
