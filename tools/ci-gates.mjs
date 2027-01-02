import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

// These provider cases are intentionally skipped by the default build.
// The Shared Drive cases also have to run on the synthetic configured build.
const drive = 'organization-drive.flow.spec.mjs';
const skips = new Map([
  ['drive-session.flow.spec.mjs', [
    'closing Google sign-in keeps the hosted connection and discloses the write hold (ko)',
    'closing Google sign-in keeps the hosted connection and discloses the write hold (en)',
  ]],
  ['organization.flow.spec.mjs', [
    'owner creates an organization and work scope, makes an invitation and links a worker folder',
    'an invited worker explicitly activates scope and sends only a summary from a real completion',
    'cleans OAuth status on return and exposes only the matching Google sign-in path',
    'expired organization login does not switch an active inspection to personal mode',
  ]],
  [drive, [
    'organization link connects in the same tab, pins profiles, publishes all workflows and loads scoped manager history',
    'organization outbox capacity preserves existing entries and permits the same completion after space returns',
    'provider full keeps the finished record; queue full blocks a different Finish before sign-off',
    'expired organization connection can reload clean references while unfinished Inventory stays in the tab',
    'configured ASN recovery resumes only under the original worker approval',
    'manager can search the next authorized worker sources without growing rendered rows',
    'eligible blind Finish publishes a pseudonymous revision without RAW: Shared Drive',
    'eligible blind Finish publishes a pseudonymous revision without RAW: personal shared folder',
    'configured organization artifact has the controlled host policy',
  ]],
]);
// Three-cue release and owner-private builds run this case in the normal flow.
if (!process.env.BEAM_RELEASE_SCAN_CUES_DIR&&!process.env.BEAM_PRIVATE_SCAN_CUES_DIR) {
  skips.set('audio.flow.spec.mjs', [
    'recorded rapid mixed outcomes render with protected peak and nonoverlapping warning priority',
  ]);
}
const collectionCases = [
  'previous grants and mandatory encrypted assignments stay visibly held without writer access',
  'plain configured archive catches up two workers and publishes verified Inventory corrections after restart',
  'plain-owner configured archive catches up two workers and publishes verified Inventory corrections after restart',
  'configured Outbound exposes a saved carton only under its verified binding and reconnects the exact workbook',
  'connected ASN retains its open predecessor and drains independent summaries on inbox 403',
  'connected ASN retains its open predecessor and drains independent summaries on inbox 404',
  'connected ASN requires exact explicit retry after session replacement and a late ACK',
];
const stages = {
  visual: ['appearance.visual.spec.mjs', 6],
  returns: ['returns-longevity.perf.mjs', 1],
  outbound: ['outbound-evidence.perf.mjs', 1],
  configured: [drive, skips.get(drive).length],
  's4-shift': ['archive-collection.spec.mjs', collectionCases.length],
};

const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export function distribution(root = 'dist') {
  const files = [];
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    assert.ok(entry.isFile(), 'non-file in release');
    const path = join(entry.parentPath, entry.name);
    files.push([relative(root, path), hash(readFileSync(path))]);
  }
  assert.ok(files.length, 'empty release');
  return hash(JSON.stringify(files.sort()));
}

function* specs(suites) {
  for (const suite of suites) {
    yield* suite.specs;
    yield* specs(suite.suites ?? []);
  }
}

// Compare stable Playwright IDs (including suite context), not runner paths,
// durations, or the order tests finish. One result per test: no hidden retries.
export function rows(report, { shard, shardTotal = 2, list = false, stage } = {}) {
  assert.deepEqual(report.errors, []);
  assert.equal(report.config.workers, 1);
  assert.deepEqual(report.config.shard, shard ? { current: shard, total: shardTotal } : null);
  const seen = new Set();
  const cases = [];
  for (const { id, file, title, tests, ok } of specs(report.suites)) {
    assert.ok(ok && id && file && title && !seen.has(id), 'invalid or duplicate case: ' + title);
    seen.add(id);
    assert.equal(tests.length, 1);
    const [test] = tests;
    const skip = !stage && skips.get(file)?.includes(title);
    const status = skip ? 'skipped' : 'passed';
    if (stage) assert.equal(file, stages[stage][0]);
    else assert.ok(file.endsWith('.flow.spec.mjs'));
    if (list) {
      assert.deepEqual(test.results, []);
    } else {
      assert.equal(test.results.length, 1, title);
      assert.equal(test.results[0].retry, 0, title);
      assert.equal(test.results[0].status, status, title);
      assert.equal(test.expectedStatus, status, title);
      assert.equal(test.status, skip ? 'skipped' : 'expected', title);
    }
    cases.push([id, file, title, status]);
  }
  assert.ok(cases.length >= (stage ? stages[stage][1] : 1), 'missing tests');
  const skipped = cases.filter(row => row[3] === 'skipped').length;
  if (!list) {
    const { expected, unexpected, flaky, skipped: reported } = report.stats;
    assert.deepEqual([expected, unexpected, flaky, reported], [cases.length - skipped, 0, 0, skipped]);
  }
  if (stage === 's4-shift') assert.deepEqual(cases.map(row => row[2]).sort(), collectionCases.toSorted());
  if (stage === 'configured') assert.deepEqual(cases.map(row => row[2]).sort(), skips.get(drive).toSorted());
  return cases;
}

const fingerprint = (cases, digest) => hash(JSON.stringify([digest, cases.toSorted()]));

function defaultCases(full) {
  const all = rows(full, { list: true });
  const expected = [...skips].flatMap(([file, titles]) => titles.map(title => [file, title]));
  const skipped = all.filter(row => row[3] === 'skipped').map(([, file, title]) => [file, title]);
  assert.deepEqual(skipped.sort(), expected.sort());
  return all;
}

export function plan(full, first, second, digest) {
  const all = defaultCases(full);
  const a = rows(first, { list: true, shard: 1 });
  const b = rows(second, { list: true, shard: 2 });
  return partition(all, a, b, digest);
}

export function partition(all, a, b, digest) {
  for (const part of [a, b]) assert.ok(part.some(row => row[3] === 'passed'), 'empty default shard');
  assert.equal(fingerprint([...a, ...b], digest), fingerprint(all, digest), 'shards must exactly partition the suite');
  return { shard1: fingerprint(a, digest), shard2: fingerprint(b, digest), distribution: digest };
}

export function verify(env) {
  assert.equal(env.CHECKS, 'success');
  assert.equal(env.FLOWS, 'success');
  for (const n of [1, 2]) {
    const planned = env['PLAN_' + n];
    assert.match(planned, /^[a-f0-9]{64}$/);
    assert.equal(env['ACTUAL_' + n], planned, 'missing or different flow proof: shard ' + n);
  }
  assert.notEqual(env.PLAN_1, env.PLAN_2);
}

function output(proof) {
  for (const [name, value] of Object.entries(proof)) {
    appendFileSync(process.env.GITHUB_OUTPUT, name + '=' + value + '\n');
  }
  console.log(proof);
}

export function flow(report, shard, digest) {
  assert.ok(shard === 1 || shard === 2);
  const cases = rows(report, { shard });
  return { ['shard' + shard]: fingerprint(cases, digest) };
}

function localFlow(root, shardTotal, listOnly, read, digest) {
  assert.ok(Number.isInteger(shardTotal) && shardTotal >= 2 && shardTotal <= 16);
  const expected = defaultCases(read(join(root, 'plan-0.json')));
  const observed = [];
  for (let shard = 1; shard <= shardTotal; shard++) {
    const planned = rows(read(join(root, 'plan-' + shard + '.json')), { shard, shardTotal, list: true });
    assert.ok(planned.some(row => row[3] === 'passed'), 'empty local browser shard ' + shard);
    const cases = listOnly ? planned : rows(read(join(root, 'flow-' + shard + '.json')), { shard, shardTotal });
    assert.equal(fingerprint(cases, digest), fingerprint(planned, digest), 'different local browser shard ' + shard);
    observed.push(...cases);
  }
  assert.equal(fingerprint(observed, digest), fingerprint(expected, digest), 'local shards must exactly partition the suite');
  const proof = fingerprint(observed, digest);
  if (!listOnly) assert.equal(proof, process.env.EXPECTED_PLAN, 'different local case plan or distribution');
  return { distribution: digest, defaultCases: expected.length, proof };
}

function requireRunnerTimeouts(report) {
  assert.deepEqual(report.errors, []);
  const counts = { expected: 0, skipped: 0, unexpected: 0, flaky: 0 };
  for (const { file, title, tests } of specs(report.suites)) {
    assert.equal(tests.length, 1, title);
    const [test] = tests;
    assert.equal(test.results.length, 1, title);
    const [result] = test.results;
    assert.equal(result.retry, 0, title);
    const plannedSkip = report.config.shard && skips.get(file)?.includes(title);
    assert.equal(test.expectedStatus, plannedSkip ? 'skipped' : 'passed', title);
    const disposition = plannedSkip ? 'skipped' : result.status === 'passed' ? 'expected' : 'unexpected';
    assert.equal(test.status, disposition, title);
    assert.equal(result.status, plannedSkip ? 'skipped' : disposition === 'expected' ? 'passed' : 'timedOut', title);
    counts[disposition]++;
  }
  assert.ok(counts.unexpected > 0);
  for (const [status, count] of Object.entries(counts)) assert.equal(report.stats[status], count, status);
}

if (import.meta.main) {
  const [command, arg, file] = process.argv.slice(2);
  const read = path => JSON.parse(readFileSync(path, 'utf8'));
  if (command === 'plan') {
    const [all, a, b] = [0, 1, 2].map(i => read(join(arg, 'plan-' + i + '.json')));
    output(plan(all, a, b, distribution()));
  } else if (command === 'flow') {
    output(flow(read(file), Number(arg), distribution()));
  } else if (command === 'verify') {
    verify(process.env);
  } else if (command === 'local-plan' || command === 'local-flow') {
    output(localFlow(arg, Number(file), command === 'local-plan', read, distribution()));
  } else if (command === 'local-timeouts') {
    requireRunnerTimeouts(read(arg));
  } else if (command === 'rebuild') {
    assert.equal(distribution(), process.env.EXPECTED_DIST, 'different unconfigured release');
  } else {
    assert.ok(Object.hasOwn(stages, command));
    const cases = rows(read(arg), { stage: command });
    if (command === 'configured') {
      const provider = rows(read(file), { list: true }).filter(row => row[1] === drive);
      assert.deepEqual(cases.toSorted(), provider.map(([id, name, title]) => [id, name, title, 'passed']).sort());
    }
    console.log(command, 'verified', cases.length);
  }
}
