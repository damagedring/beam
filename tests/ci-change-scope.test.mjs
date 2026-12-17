import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const classifier = fileURLToPath(new URL('../tools/ci-change-scope.sh', import.meta.url));

test('only unshipped documentation can skip application checks', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'beam-ci-scope-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (program, ...args) => execFileSync(program, args, { cwd, encoding: 'utf8' }).trim();
  const git = (...args) => run('git', ...args);
  const write = (path, content) => writeFileSync(join(cwd, path), content);
  const commit = message => {
    git('add', '--all');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  const classify = (base, head, event = 'push') => run('bash', classifier, base, head, event);
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Beam test');
  mkdirSync(join(cwd, 'docs'));
  mkdirSync(join(cwd, 'src'));
  write('README.md', 'Beam');
  write('LICENSE', 'example');
  write('src/app.js', 'export const one = 1;\n');
  const base = commit('base');

  write('README.md', 'Beam documentation');
  write('docs/manual.md', 'Guide');
  const docs = commit('docs only');
  assert.equal(classify(base, docs), 'docs');
  assert.equal(classify(base, docs, 'pull_request'), 'docs');
  assert.equal(classify(base, docs, 'workflow_dispatch'), 'full');
  assert.equal(classify(docs, docs), 'full');
  assert.equal(classify('0'.repeat(40), docs), 'full');
  assert.equal(classify(base, base), 'full');

  write('LICENSE', 'new example');
  const license = commit('license ships with the app');
  assert.equal(classify(docs, license), 'full');
  git('mv', 'src/app.js', 'docs/renamed.md');
  const renamed = commit('app file moved to docs');
  assert.equal(classify(license, renamed), 'full');
  write('docs/not-markdown.js', 'code');
  const other = commit('non-documentation in docs');
  assert.equal(classify(renamed, other), 'full');
});
