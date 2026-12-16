import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { distribution, flow, partition, plan, rows, verify } from '../tools/ci-gates.mjs';

function sample(id, status = 'passed') {
  const skip = status === 'skipped';
  return {
    id, file: 'example.flow.spec.mjs', title: 'case ' + id, ok: true,
    tests: [{
      status: skip ? 'skipped' : 'expected', expectedStatus: status,
      results: [{ status, retry: 0 }],
    }],
  };
}

function report(shard, ...cases) {
  const skipped = cases.filter(c => c.tests[0].expectedStatus === 'skipped').length;
  return {
    config: { workers: 1, shard: shard ? { current: shard, total: 4 } : null },
    errors: [],
    suites: [{ specs: [], suites: [{ specs: cases }] }],
    stats: { expected: cases.length - skipped, skipped, unexpected: 0, flaky: 0 },
  };
}

const proof1 = flow(report(1, sample('a'), sample('b')), 1, 'default').shard1;
const proof2 = flow(report(2, sample('c')), 2, 'default').shard2;
const proof3 = flow(report(3, sample('d')), 3, 'default').shard3;
const proof4 = flow(report(4, sample('e')), 4, 'default').shard4;
const passing = {
  CHECKS: 'success', FLOWS: 'success',
  PLAN_1: proof1, PLAN_2: proof2, PLAN_3: proof3, PLAN_4: proof4,
  ACTUAL_1: proof1, ACTUAL_2: proof2, ACTUAL_3: proof3, ACTUAL_4: proof4,
};

test('all four pieces are mandatory even after a skipped, failed or cancelled dependency', () => {
  verify(passing);
  for (const key of Object.keys(passing)) assert.throws(() => verify({ ...passing, [key]: '' }));
  for (const result of ['failure', 'skipped', 'cancelled']) {
    assert.throws(() => verify({ ...passing, CHECKS: result }));
    assert.throws(() => verify({ ...passing, FLOWS: result }));
  }
  assert.throws(() => verify({ ...passing, PLAN_4: proof1, ACTUAL_4: proof1 }), /duplicate shard proof/);
  assert.throws(() => verify({ ...passing, ACTUAL_4: proof3 }), /different flow proof/);
});

test('proof is independent of arrival order but bound to each test and the unconfigured bytes', () => {
  const reordered = report(1, sample('b'), sample('a'));
  assert.equal(flow(reordered, 1, 'default').shard1, proof1);
  for (const { shard1 } of [
    flow(reordered, 1, 'provider'),
    flow(report(1, sample('b')), 1, 'default'),
    flow(report(1, sample('a'), sample('c')), 1, 'default'),
  ]) assert.throws(() => verify({ ...passing, ACTUAL_1: shard1 }));
  assert.throws(() => flow(reordered, 2, 'default'));
  assert.throws(() => flow(report(1, sample('a'), sample('a')), 1, 'default'));
});

test('a fresh plan includes newly discovered tests and rejects count-preserving overlap', () => {
  const a = rows(report(1, sample('a'), sample('b')), { shard: 1 });
  const b = rows(report(2, sample('c')), { shard: 2 });
  const c = rows(report(3, sample('d')), { shard: 3 });
  const d = rows(report(4, sample('e')), { shard: 4 });
  const next = rows(report(4, sample('e'), sample('new')), { shard: 4 });
  const suite = [...a, ...b, ...c, ...d];
  const proof = partition(suite, [a, b, c, d], 'default');
  assert.deepEqual(proof, { shard1: proof1, shard2: proof2, shard3: proof3, shard4: proof4, distribution: 'default' });
  assert.notEqual(partition([...a, ...b, ...c, ...next], [a, b, c, next], 'default').shard4, proof4);
  assert.throws(() => partition([...suite, ...next.slice(-1)], [a, b, c, d], 'default'), /exactly partition/);
  assert.throws(() => partition(suite, [a, b, c, [a[0]]], 'default'), /exactly partition/);
  assert.throws(() => partition(suite, [a, b, c, []], 'default'), /empty default shard/);
  assert.throws(() => partition(suite, [a, b, c], 'default'), /incorrect number/);
});

test('plan and actual results reject any report with the wrong shard count or index', () => {
  const wrong = report(4, sample('e'));
  wrong.config.shard.total = 2;
  assert.throws(() => flow(wrong, 4, 'default'));
  assert.throws(() => flow(report(4, sample('e')), 3, 'default'));
  assert.throws(() => flow(report(5, sample('f')), 5, 'default'), /invalid shard number/);
  const reports = [1, 2, 3, 4].map(n => report(n, sample(String(n))));
  assert.throws(() => plan(null, reports.slice(0, 3), 'default'), /incorrect number/);
  assert.throws(() => plan(report(null, sample('all')), [reports[0], reports[1], reports[2], wrong], 'default'));
});

test('a failed, empty, skipped, retried or interrupted result cannot attest even with a green aggregate', () => {
  for (const bad of [[], [{ status: 'failed', retry: 0 }], [{ status: 'passed', retry: 1 }],
    [{ status: 'passed', retry: 0 }, { status: 'passed', retry: 1 }]]) {
    const row = sample('a');
    row.tests[0].results = bad;
    assert.throws(() => flow(report(1, row), 1, 'default'));
  }
  assert.throws(() => flow(report(1, sample('a', 'skipped')), 1, 'default'));
  assert.throws(() => flow({ ...report(1, sample('a')), errors: ['interruption'] }, 1, 'default'));
  const altered = report(1, sample('a'));
  altered.stats.flaky++;
  assert.throws(() => flow(altered, 1, 'default'));
});

test('only named provider tests may be skipped and not on the configured build', () => {
  const drive = {
    ...sample('a', 'skipped'), file: 'organization-drive.flow.spec.mjs',
    title: 'configured organization artifact has the controlled host policy',
  };
  assert.equal(rows(report(2, drive), { shard: 2 })[0][3], 'skipped');
  assert.throws(() => rows(report(null, drive), { stage: 'configured' }));
  assert.throws(() => rows(report(2, { ...drive, title: 'not in the exception list' }), { shard: 2 }));
  assert.throws(() => rows(report(null, sample('x')), { stage: 'visual' }));
});

test('distribution proof includes paths, hidden files and their content', t => {
  const dir = mkdtempSync(join(tmpdir(), 'beam-ci-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => distribution(dir));
  writeFileSync(join(dir, 'index.html'), 'default');
  const original = distribution(dir);
  writeFileSync(join(dir, '.nojekyll'), '');
  const hidden = distribution(dir);
  assert.notEqual(hidden, original);
  writeFileSync(join(dir, 'index.html'), 'configured');
  assert.notEqual(distribution(dir), hidden);
});
