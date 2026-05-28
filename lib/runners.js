/**
 * Parse the DEPLOY_RUNNERS env var into a map runners can be coloured by.
 *
 * Format: comma-separated triples `id:short-name:#hex`. Whitespace around
 * fields is trimmed. Anything malformed is silently dropped so a typo in
 * config never crashes startup — runs without a mapping just fall back to
 * the runner name GitLab reports.
 */

const DEFAULT_COLOR = '#7c3aed';
const DEFAULT_PEER_COLOR = '#dc2626';

function parseRunnersConfig(raw) {
  if (!raw) return new Map();
  const map = new Map();
  for (const entry of String(raw).split(',')) {
    const parts = entry.split(':').map((s) => s.trim());
    if (parts.length === 0 || parts[0] === '') continue;
    const id = Number(parts[0]);
    if (!Number.isFinite(id)) continue;
    const name = (parts[1] && parts[1].length) ? parts[1] : `runner-${id}`;
    const color = (parts[2] && parts[2].length) ? parts[2] : (map.size === 0 ? DEFAULT_COLOR : DEFAULT_PEER_COLOR);
    map.set(id, { name, color });
  }
  return map;
}

module.exports = { parseRunnersConfig, DEFAULT_COLOR, DEFAULT_PEER_COLOR };
