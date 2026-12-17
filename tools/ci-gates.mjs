import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

// Only these provider cases are intentionally skipped by the default build.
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
    'manager can search the next authorized worker sources without growing rendered rows',
    'eligible blind Finish publishes a pseudonymous revision without RAW: Shared Drive',
    'eligible blind Finish publishes a pseudonymous revision without RAW: personal shared folder',
    'configured organization artifact has the controlled host policy',
  ]],
]);
const stages = {
  visual: ['appearance.visual.spec.mjs', 6],
  returns: ['returns-longevity.perf.mjs', 1],
  outbound: ['outbound-evidence.perf.mjs', 1],
  configured: [drive, skips.get(drive).length],
};

const shardNumbers = [1, 2, 3, 4];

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
export function rows(report, { shard, list = false, stage } = {}) {
  assert.deepEqual(report.errors, []);
  assert.equal(report.config.workers, 1);
  assert.deepEqual(report.config.shard, shard ? { current: shard, total: shardNumbers.length } : null);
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
  if (stage === 'configured') assert.deepEqual(cases.map(row => row[2]).sort(), skips.get(drive).toSorted());
  return cases;
}

const fingerprint = (cases, digest) => hash(JSON.stringify([digest, cases.toSorted()]));

export function plan(full, reports, digest) {
  assert.equal(reports.length, shardNumbers.length, 'incorrect number of planned shards');
  const all = rows(full, { list: true });
  const parts = shardNumbers.map(n => rows(reports[n - 1], { list: true, shard: n }));
  const expected = [...skips].flatMap(([file, titles]) => titles.map(title => [file, title]));
  const skipped = all.filter(row => row[3] === 'skipped').map(([, file, title]) => [file, title]);
  assert.deepEqual(skipped.sort(), expected.sort());
  return partition(all, parts, digest);
}

export function partition(all, parts, digest) {
  assert.equal(parts.length, shardNumbers.length, 'incorrect number of planned shards');
  for (const part of parts) assert.ok(part.some(row => row[3] === 'passed'), 'empty default shard');
  assert.equal(fingerprint(parts.flat(), digest), fingerprint(all, digest), 'shards must exactly partition the suite');
  return {
    ...Object.fromEntries(shardNumbers.map(n => ['shard' + n, fingerprint(parts[n - 1], digest)])),
    distribution: digest,
  };
}

export function verify(env) {
  assert.equal(env.CHECKS, 'success');
  assert.equal(env.FLOWS, 'success');
  const distinct = new Set();
  for (const n of shardNumbers) {
    const planned = env['PLAN_' + n];
    assert.match(planned, /^[a-f0-9]{64}$/);
    assert.equal(env['ACTUAL_' + n], planned, 'missing or different flow proof: shard ' + n);
    assert.ok(!distinct.has(planned), 'duplicate shard proof: ' + n);
    distinct.add(planned);
  }
}

function output(proof) {
  for (const [name, value] of Object.entries(proof)) {
    appendFileSync(process.env.GITHUB_OUTPUT, name + '=' + value + '\n');
  }
  console.log(proof);
}

export function flow(report, shard, digest) {
  assert.ok(shardNumbers.includes(shard), 'invalid shard number');
  const cases = rows(report, { shard });
  return { ['shard' + shard]: fingerprint(cases, digest) };
}

if (import.meta.main) {
  const [command, arg, file] = process.argv.slice(2);
  const read = path => JSON.parse(readFileSync(path, 'utf8'));
  if (command === 'plan') {
    const [all, ...parts] = [0, ...shardNumbers].map(i => read(join(arg, 'plan-' + i + '.json')));
    output(plan(all, parts, distribution()));
  } else if (command === 'flow') {
    output(flow(read(file), Number(arg), distribution()));
  } else if (command === 'verify') {
    verify(process.env);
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
