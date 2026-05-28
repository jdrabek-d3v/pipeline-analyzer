/**
 * Server-rendered HTML shells for the charts and table views. Both pages
 * fetch their data from /api/deploy/data on load, so the server response is
 * really just a one-shot bundle of inline CSS + JS.
 *
 * Configuration that varies per deployment (branch allowlist, runner colours,
 * default branch) is baked into the page by the server when it renders.
 */

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function navHeader(activeTab, branch) {
  const safeBranch = escapeHtml(branch);
  const cls = (key) => (key === activeTab ? 'nav active' : 'nav');
  return `
    <header class="topbar">
      <div class="brand">pipeline-analyzer</div>
      <nav>
        <a class="${cls('charts')}" href="/deploy/charts?branch=${safeBranch}">Charts</a>
        <a class="${cls('table')}" href="/deploy/table?branch=${safeBranch}">Table</a>
      </nav>
    </header>`;
}

function branchSelector(branch, branches) {
  const options = branches
    .map((b) => `<option value="${escapeHtml(b)}"${b === branch ? ' selected' : ''}>${escapeHtml(b)}</option>`)
    .join('');
  return `
    <form class="filters" method="get">
      <label>branch
        <select name="branch" onchange="this.form.submit()">
          ${options}
        </select>
      </label>
      <label>last
        <input type="number" name="limit" min="10" max="200" step="10" value="50" />
      </label>
      <button type="submit">apply</button>
      <button type="button" id="refresh-btn" title="bypass cache, re-fetch from GitLab">force refresh</button>
      <span id="status" class="status"></span>
    </form>`;
}

const STYLE_BASE = `
  :root {
    color-scheme: light;
    --panel:#ffffff; --panel-2:#f6f7f9; --bg:#fafbfc;
    --line:#e5e7eb; --ink:#222; --ink-2:#555; --ink-3:#888;
    --accent:#3b82f6; --accent-soft:#dbeafe;
    --good:#10b981; --warn:#f59e0b; --bad:#dc2626;
  }
  body { font: 14px -apple-system, system-ui, sans-serif; background: var(--bg); color: var(--ink); margin: 0; }
  .topbar { display: flex; align-items: center; gap: 24px; padding: 12px 24px; background: var(--panel); border-bottom: 1px solid var(--line); }
  .topbar .brand { font-weight: 600; }
  .topbar nav { display: flex; gap: 12px; }
  .topbar a.nav { color: var(--ink-2); text-decoration: none; padding: 4px 10px; border-radius: 6px; }
  .topbar a.nav:hover { background: var(--panel-2); }
  .topbar a.nav.active { background: var(--accent-soft); color: var(--accent); }
  main { max-width: 1500px; margin: 24px auto; padding: 0 24px; }
  .filters { display: flex; gap: 16px; align-items: center; padding: 12px 16px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; margin-bottom: 20px; }
  .filters select, .filters input { font: inherit; padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; }
  .filters button { font: inherit; padding: 4px 12px; border: 1px solid var(--line); background: var(--panel-2); border-radius: 6px; cursor: pointer; }
  .filters button:hover { background: var(--accent-soft); }
  .filters .status { margin-left: auto; color: var(--ink-3); font-size: 12px; }
  .box { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 20px; margin-bottom: 20px; }
  .box h2 { font-size: 13px; font-weight: 600; margin: 0 0 10px; color: var(--ink-2); text-transform: uppercase; letter-spacing: .05em; }
  .runner-pills { display: flex; gap: 8px; align-items: center; padding: 12px 16px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; margin-bottom: 20px; flex-wrap: wrap; }
  .runner-pills .label { color: var(--ink-2); font-size: 12px; margin-right: 4px; }
  .runner-pills button { font: 500 12px -apple-system, system-ui, sans-serif; padding: 5px 12px; border: 1px solid var(--line); background: var(--panel); border-radius: 999px; cursor: pointer; color: var(--ink-2); transition: background .12s, color .12s, border-color .12s; }
  .runner-pills button:hover { border-color: var(--ink-3); }
  .runner-pills button.active { background: var(--ink); color: #fff; border-color: var(--ink); }
  .runner-pills .count { color: var(--ink-3); font-size: 11px; margin-left: 6px; }
  canvas { max-height: 460px; }
`;

function chartsPage({ branch, branches, runners }) {
  const runnersArr = [...runners.entries()].map(([id, cfg]) => ({ id, name: cfg.name, color: cfg.color }));
  const runnerPillsHtml = runnersArr.length
    ? runnersArr.map((r) => `
        <button data-filter="${r.id}" style="--pill-active:${r.color}">${escapeHtml(r.name)} <span class="count" data-count="${r.id}">—</span></button>
      `).join('')
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Deploy charts — ${escapeHtml(branch)}</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>
<style>${STYLE_BASE}
  .runner-pills button.active { background: var(--pill-active, var(--ink)); border-color: var(--pill-active, var(--ink)); }
</style>
</head>
<body>
${navHeader('charts', branch)}
<main>
${branchSelector(branch, branches)}
${runnersArr.length > 0 ? `
<div class="runner-pills" id="runner-filter">
  <span class="label">runner:</span>
  <button data-filter="all" class="active">All <span class="count" data-count="all">—</span></button>
  ${runnerPillsHtml}
</div>
<div class="box"><h2>Rolling-10 median total per runner (comparison, ignores the filter)</h2><canvas id="per-runner"></canvas></div>
` : ''}
<div class="box"><h2>Stacked bars per pipeline (test + build + deploy wall-clock)</h2><canvas id="stacked"></canvas></div>
<div class="box"><h2>Rolling-10 median per stage</h2><canvas id="rolling"></canvas></div>
<div class="box"><h2>Test counts per pipeline (passed / failed / skipped)</h2><canvas id="tests"></canvas></div>
<script>
const RUNNERS = ${JSON.stringify(runnersArr)};
const RUNNER_BY_ID = Object.fromEntries(RUNNERS.map(r => [r.id, r]));
const STAGE = { test:'#3b82f6', build:'#f59e0b', deploy:'#10b981' };
const TEST_COLOR = { pass:'#10b981', fail:'#dc2626', skip:'#9ca3af' };
const FALLBACK_COLOR = '#888';
const runnerColor = (id) => (RUNNER_BY_ID[id] && RUNNER_BY_ID[id].color) || FALLBACK_COLOR;
const runnerName  = (id) => (RUNNER_BY_ID[id] && RUNNER_BY_ID[id].name)  || 'other';

const urlParams = new URLSearchParams(location.search);
const branch = urlParams.get('branch') || ${JSON.stringify(branch)};
const limit = urlParams.get('limit') || 50;
const status = document.getElementById('status');

let allRows = [];
let currentFilter = 'all';
let charts = [];

function rollingMedian(arr, n) {
  return arr.map((_, i) => {
    const slice = arr.slice(Math.max(0, i - n + 1), i + 1).filter(v => v != null && v > 0).sort((a,b)=>a-b);
    return slice.length ? slice[Math.floor(slice.length/2)] : null;
  });
}
function secsToMin(s) { return s == null ? null : Math.round((s/60) * 100) / 100; }
function totalMin(r) {
  const sum = (r.test_dur || 0) + (r.build_dur || 0) + (r.deploy_dur || 0);
  return sum > 0 ? Math.round((sum/60) * 100) / 100 : null;
}
function tickFormat(v) {
  const d = new Date(v);
  return isNaN(d) ? v : d.toLocaleDateString(undefined, { month: 'short', day: '2-digit' });
}

async function load(force) {
  status.textContent = 'loading…';
  try {
    const res = await fetch('/api/deploy/data?branch=' + encodeURIComponent(branch) + '&limit=' + limit + (force ? '&refresh=1' : ''));
    if (!res.ok) {
      const errBody = await res.text().catch(()=>res.statusText);
      throw new Error('HTTP ' + res.status + ': ' + errBody.slice(0, 200));
    }
    const payload = await res.json();
    status.textContent = 'fetched ' + payload.fetched + ', skipped ' + payload.skipped + ', updated ' + new Date(payload.updated_at).toLocaleTimeString();
    allRows = payload.rows || [];
    updateCounts();
    render();
  } catch (err) {
    status.textContent = 'error: ' + err.message;
  }
}

function updateCounts() {
  const succ = allRows.filter(r => r.status === 'success');
  const counts = { all: succ.length };
  for (const r of RUNNERS) counts[r.id] = succ.filter(p => p.dominant_runner_id === r.id).length;
  for (const [key, val] of Object.entries(counts)) {
    const el = document.querySelector('.count[data-count="' + key + '"]');
    if (el) el.textContent = val;
  }
}

function applyFilter(rows) {
  if (currentFilter === 'all') return rows;
  const id = Number(currentFilter);
  return rows.filter(r => r.dominant_runner_id === id);
}

function render() {
  for (const c of charts) c.destroy();
  charts = [];

  if (RUNNERS.length > 0) {
    renderPerRunnerChart(allRows.filter(r => r.status === 'success').reverse());
  }
  const filtered = applyFilter(allRows).filter(r => r.status === 'success').reverse();
  renderStackedChart(filtered);
  renderRollingPerStage(filtered);
  renderTestsChart(filtered);
}

function renderPerRunnerChart(allSucc) {
  const labels = allSucc.map(r => r.created_at);
  const seriesFor = (runnerId) => {
    const subset = allSucc.filter(r => r.dominant_runner_id === runnerId);
    const subsetMedians = rollingMedian(subset.map(totalMin), 10);
    const byId = new Map(subset.map((r, i) => [r.id, subsetMedians[i]]));
    return allSucc.map(r => r.dominant_runner_id === runnerId ? (byId.get(r.id) ?? null) : null);
  };
  const datasets = RUNNERS.map(r => ({
    label: r.name,
    data: seriesFor(r.id),
    borderColor: r.color,
    tension: 0.3, pointRadius: 0, borderWidth: 2.5, spanGaps: true, fill: false,
  }));
  charts.push(new Chart(document.getElementById('per-runner'), {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      scales: { x:{type:'category', ticks:{autoSkip:true, maxTicksLimit:16, callback: function(v){ return tickFormat(this.getLabelForValue(v)); } }}, y:{beginAtZero:true, title:{display:true, text:'total min (test+build+deploy)'}} },
      plugins: { legend: { position:'top' } }
    }
  }));
}

function renderStackedChart(succ) {
  const labels = succ.map(r => r.created_at);
  const meta = succ.map(r => ({ sha:(r.sha||'').slice(0,8), runner: runnerName(r.dominant_runner_id), url:r.web_url||'' }));
  const borderColors = succ.map(r => runnerColor(r.dominant_runner_id));
  charts.push(new Chart(document.getElementById('stacked'), {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label:'test',   data: succ.map(r => secsToMin(r.test_dur)),   backgroundColor: STAGE.test,   stack:'s', borderColor: borderColors, borderWidth:{top:0,right:1,bottom:0,left:1} },
        { label:'build',  data: succ.map(r => secsToMin(r.build_dur)),  backgroundColor: STAGE.build,  stack:'s', borderColor: borderColors, borderWidth:{top:0,right:1,bottom:0,left:1} },
        { label:'deploy', data: succ.map(r => secsToMin(r.deploy_dur)), backgroundColor: STAGE.deploy, stack:'s', borderColor: borderColors, borderWidth:{top:2,right:1,bottom:0,left:1} },
      ]
    },
    options: {
      responsive: true,
      scales: {
        x: { type:'category', stacked:true, ticks: { autoSkip:true, maxTicksLimit:16, callback: function(v){ return tickFormat(this.getLabelForValue(v)); } } },
        y: { stacked:true, beginAtZero:true, title:{display:true, text:'min'} }
      },
      plugins: {
        legend: { position:'top' },
        tooltip: {
          callbacks: {
            title: (items) => {
              const i = items[0].dataIndex;
              const m = meta[i];
              return new Date(labels[i]).toLocaleString() + ' · sha=' + m.sha + ' · runner=' + m.runner;
            }
          }
        }
      }
    }
  }));
}

function renderRollingPerStage(succ) {
  const labels = succ.map(r => r.created_at);
  charts.push(new Chart(document.getElementById('rolling'), {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label:'test',   data: rollingMedian(succ.map(r => secsToMin(r.test_dur)),   10), borderColor: STAGE.test,   tension:0.3, pointRadius:0, fill:false },
        { label:'build',  data: rollingMedian(succ.map(r => secsToMin(r.build_dur)),  10), borderColor: STAGE.build,  tension:0.3, pointRadius:0, fill:false },
        { label:'deploy', data: rollingMedian(succ.map(r => secsToMin(r.deploy_dur)), 10), borderColor: STAGE.deploy, tension:0.3, pointRadius:0, fill:false },
      ]
    },
    options: {
      responsive: true,
      scales: { x:{type:'category', ticks:{autoSkip:true, maxTicksLimit:16, callback: function(v){ return tickFormat(this.getLabelForValue(v)); } }}, y:{beginAtZero:true, title:{display:true,text:'min'}} },
      plugins: { legend: { position:'top' } }
    }
  }));
}

function renderTestsChart(succ) {
  const labels = succ.map(r => r.created_at);
  charts.push(new Chart(document.getElementById('tests'), {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label:'passed',  data: succ.map(r => r.test_success ?? 0), backgroundColor: TEST_COLOR.pass, stack:'t' },
        { label:'failed',  data: succ.map(r => r.test_failed  ?? 0), backgroundColor: TEST_COLOR.fail, stack:'t' },
        { label:'skipped', data: succ.map(r => r.test_skipped ?? 0), backgroundColor: TEST_COLOR.skip, stack:'t' },
      ]
    },
    options: {
      responsive: true,
      scales: { x:{type:'category', stacked:true, ticks:{autoSkip:true, maxTicksLimit:16, callback: function(v){ return tickFormat(this.getLabelForValue(v)); } }}, y:{stacked:true, beginAtZero:true, title:{display:true,text:'tests'}} },
      plugins: { legend: { position:'top' } }
    }
  }));
}

const pillsRoot = document.getElementById('runner-filter');
if (pillsRoot) {
  pillsRoot.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-filter]');
    if (!btn) return;
    currentFilter = btn.dataset.filter;
    for (const b of pillsRoot.querySelectorAll('button')) b.classList.toggle('active', b === btn);
    render();
  });
}

document.getElementById('refresh-btn').addEventListener('click', () => load(true));
load(false);
</script>
</main>
</body>
</html>`;
}

function tablePage({ branch, branches, runners }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Deploy table — ${escapeHtml(branch)}</title>
<style>${STYLE_BASE}
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; background: var(--panel); }
  th, td { padding: 6px 10px; border-bottom: 1px solid var(--line); text-align: left; }
  th { background: var(--panel-2); position: sticky; top: 0; cursor: pointer; user-select: none; }
  th.sorted-asc::after { content: ' ▲'; color: var(--ink-3); font-size: 10px; }
  th.sorted-desc::after { content: ' ▼'; color: var(--ink-3); font-size: 10px; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; }
  td.status-success { color: var(--good); }
  td.status-failed, td.status-canceled { color: var(--bad); }
  td.status-running, td.status-pending { color: var(--warn); }
  tr:hover { background: var(--accent-soft); }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
</style>
</head>
<body>
${navHeader('table', branch)}
<main>
${branchSelector(branch, branches)}
<div class="box" style="padding:0; overflow:auto;">
  <table id="grid">
    <thead><tr id="head"></tr></thead>
    <tbody id="body"></tbody>
  </table>
</div>
<script>
const RUNNERS = ${JSON.stringify([...runners.entries()].map(([id, cfg]) => ({ id, name: cfg.name, color: cfg.color })))};
const RUNNER_BY_ID = Object.fromEntries(RUNNERS.map(r => [r.id, r]));

const urlParams = new URLSearchParams(location.search);
const branch = urlParams.get('branch') || ${JSON.stringify(branch)};
const limit = urlParams.get('limit') || 50;
const status = document.getElementById('status');

const COLS = [
  { key:'created_at',          label:'created',  fmt: (v) => v ? new Date(v).toLocaleString() : '' },
  { key:'sha',                 label:'sha',      fmt: (v, r) => r.web_url ? '<a href="'+r.web_url+'" target="_blank">'+(v||'').slice(0,8)+'</a>' : (v||'').slice(0,8) },
  { key:'status',              label:'status',   fmt: (v) => v || '', cls: (v) => 'status-' + (v||'') },
  { key:'dominant_runner_name',label:'runner',   fmt: (v, r) => v || '', style: (v, r) => RUNNER_BY_ID[r.dominant_runner_id] ? 'color:' + RUNNER_BY_ID[r.dominant_runner_id].color + '; font-weight:500' : '' },
  { key:'pipeline_duration',   label:'total',    fmt: secsToMin, num:true },
  { key:'test_dur',            label:'test',     fmt: secsToMin, num:true },
  { key:'build_dur',           label:'build',    fmt: secsToMin, num:true },
  { key:'deploy_dur',          label:'deploy',   fmt: secsToMin, num:true },
  { key:'test_count',          label:'tests',    fmt: (v) => v == null ? '' : v, num:true },
  { key:'test_success',        label:'passed',   fmt: (v) => v == null ? '' : v, num:true },
  { key:'test_failed',         label:'failed',   fmt: (v) => v == null ? '' : v, num:true },
  { key:'test_skipped',        label:'skipped',  fmt: (v) => v == null ? '' : v, num:true },
  { key:'pipeline_queued',     label:'queued',   fmt: secsToMin, num:true },
];

function secsToMin(v) { return v == null ? '' : (Math.round((v/60) * 10) / 10).toFixed(1); }

let rows = [];
let sortKey = 'created_at';
let sortDir = 'desc';

async function load(force) {
  status.textContent = 'loading…';
  try {
    const res = await fetch('/api/deploy/data?branch=' + encodeURIComponent(branch) + '&limit=' + limit + (force ? '&refresh=1' : ''));
    if (!res.ok) {
      const errBody = await res.text().catch(()=>res.statusText);
      throw new Error('HTTP ' + res.status + ': ' + errBody.slice(0, 200));
    }
    const payload = await res.json();
    rows = payload.rows || [];
    status.textContent = 'fetched ' + payload.fetched + ', skipped ' + payload.skipped + ', ' + rows.length + ' rows · updated ' + new Date(payload.updated_at).toLocaleTimeString();
    renderHead();
    renderBody();
  } catch (err) {
    status.textContent = 'error: ' + err.message;
  }
}

function renderHead() {
  const head = document.getElementById('head');
  head.innerHTML = '';
  for (const col of COLS) {
    const th = document.createElement('th');
    th.textContent = col.label;
    if (col.key === sortKey) th.className = sortDir === 'asc' ? 'sorted-asc' : 'sorted-desc';
    th.addEventListener('click', () => {
      if (sortKey === col.key) sortDir = sortDir === 'asc' ? 'desc' : 'asc';
      else { sortKey = col.key; sortDir = col.num ? 'desc' : 'asc'; }
      renderHead();
      renderBody();
    });
    head.appendChild(th);
  }
}

function renderBody() {
  const body = document.getElementById('body');
  body.innerHTML = '';
  const sorted = rows.slice().sort((a, b) => {
    const av = a[sortKey], bv = b[sortKey];
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    if (av < bv) return sortDir === 'asc' ? -1 : 1;
    if (av > bv) return sortDir === 'asc' ? 1 : -1;
    return 0;
  });
  for (const r of sorted) {
    const tr = document.createElement('tr');
    for (const col of COLS) {
      const td = document.createElement('td');
      const value = r[col.key];
      const html = col.fmt(value, r);
      td.innerHTML = html == null ? '' : String(html);
      if (col.num) td.className = 'num';
      else if (col.cls) td.className = col.cls(value, r);
      if (col.style) td.style.cssText = col.style(value, r);
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }
}

document.getElementById('refresh-btn').addEventListener('click', () => load(true));
load(false);
</script>
</main>
</body>
</html>`;
}

module.exports = { chartsPage, tablePage };
