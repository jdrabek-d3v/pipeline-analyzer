const test = require('node:test');
const assert = require('node:assert/strict');

const { parseRunnersConfig } = require('../lib/runners');

test('parseRunnersConfig handles the empty/undefined case', () => {
  assert.equal(parseRunnersConfig('').size, 0);
  assert.equal(parseRunnersConfig(undefined).size, 0);
});

test('parseRunnersConfig pulls id/name/color triples out of the env string', () => {
  const map = parseRunnersConfig('52831238:rc-runner:#7c3aed, 51686456:prod-runner:#dc2626');
  assert.equal(map.size, 2);
  assert.deepEqual(map.get(52831238), { name: 'rc-runner', color: '#7c3aed' });
  assert.deepEqual(map.get(51686456), { name: 'prod-runner', color: '#dc2626' });
});

test('parseRunnersConfig silently drops malformed entries', () => {
  const map = parseRunnersConfig('not-a-number:foo:#000,99:ok:#111,55');
  assert.equal(map.size, 2);
  assert.ok(map.has(99));
  assert.ok(map.has(55));
  assert.equal(map.get(55).name, 'runner-55');
});
