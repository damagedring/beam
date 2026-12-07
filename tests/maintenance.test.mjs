import assert from 'node:assert/strict';
import { test } from 'node:test';
import { measureSource, physicalLineCount, sizeBand } from '../tools/size-review.mjs';
import { validateModuleGraph } from '../tools/module-graph.mjs';

test('line counts inform owner review but never reject a file by size alone', () => {
  assert.equal(physicalLineCount(''), 0);
  assert.equal(physicalLineCount('// comment\r\n\r\nbody'), 3);
  assert.equal(sizeBand(200, 'sample.js'), 'target');
  assert.equal(sizeBand(300, 'sample.js'), 'above-target');
  assert.equal(sizeBand(301, 'sample.js'), 'review-cohesion');
  assert.equal(sizeBand(500, 'sample.js'), 'structural-review');
  assert.equal(sizeBand(800, 'sample.js'), 'document-approved-exception');
  assert.equal(sizeBand(1200, 'tests/sample.test.mjs'), 'type-aware');
});

test('dense implementation code still triggers review when packed onto one physical line', () => {
  const statement = 'x'.repeat(60);
  const formatted = measureSource(Array(800).fill(statement).join('\n'));
  const packed = measureSource(Array(800).fill(statement).join(' '));
  assert.equal(packed.lines, 1);
  assert.equal(packed.nonWhitespaceChars, formatted.nonWhitespaceChars);
  assert.equal(packed.longLines, 1);
  assert.equal(packed.maxLineChars, 48_799);
  for (const metrics of [formatted, packed]) {
    assert.equal(sizeBand(metrics.lines, 'src/app.js', metrics.nonWhitespaceChars), 'document-approved-exception');
    assert.equal(sizeBand(metrics.lines, 'src/styles/foundation.css', metrics.nonWhitespaceChars), 'type-aware');
    assert.equal(sizeBand(metrics.lines, 'tests/app.test.mjs', metrics.nonWhitespaceChars), 'type-aware');
  }
});

test('source measurement keeps CRLF, empty, exactly 200 and longer lines distinct', () => {
  assert.deepEqual(measureSource(''), {lines: 0, nonWhitespaceChars: 0, longLines: 0, maxLineChars: 0});
  assert.deepEqual(measureSource('a'.repeat(200) + '\r\n\r' + 'b'.repeat(201) + '\n'),
    {lines: 3, nonWhitespaceChars: 401, longLines: 1, maxLineChars: 201});
});

test('module validation rejects indirect cycles and shared modules depending on a feature', () => {
  const sources = new Map([
    ['features/sample/a.js', "import { b } from './b.js'; export const a = b"],
    ['features/sample/b.js', "export { a as b } from './a.js'"],
  ]);
  assert.throws(() => validateModuleGraph(sources), /a\.js → .*b\.js → .*a\.js/);
  sources.set('features/sample/a.js', 'export const a = 1');
  assert.doesNotThrow(() => validateModuleGraph(sources));
  sources.set('components/view.js', "export { a } from '../features/sample/a.js'");
  assert.throws(() => validateModuleGraph(sources), /shared modules cannot depend/);
});
