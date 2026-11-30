import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPhysicalSize, physicalLineCount } from '../tools/maintained-files.mjs';
import { validateModuleGraph } from '../tools/module-graph.mjs';

test('check counts blank and final unterminated lines and rejects the 800-line boundary', () => {
  assert.equal(physicalLineCount(''), 0);
  assert.equal(physicalLineCount('// comment\r\n\r\nbody'), 3);
  const file = '// line\n'.repeat(798) + '// final line';
  assert.equal(checkPhysicalSize('sample.js', file), 799);
  assert.throws(() => checkPhysicalSize('sample.js', file + '\n\n'), /800 physical lines/);
  assert.throws(() => checkPhysicalSize('sample.js', file + '\nlast'), /800 physical lines/);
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
