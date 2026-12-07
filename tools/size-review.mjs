import { execFileSync } from 'node:child_process';

const codeExtensions = /\.(?:js|mjs|cjs|ts)$/;
const reportExtensions = /\.(?:css|html|js|mjs|cjs|ts|json)$/;
const typeAwareSource = /^(?:tests\/|src\/ui\/translations\.)/;
const charsPerReviewLine = 60;
const longLineWidth = 200;

export function sizeBand(lines, path, nonWhitespaceChars = 0) {
  if (!codeExtensions.test(path) || typeAwareSource.test(path)) return 'type-aware';
  const reviewSize = Math.max(lines, nonWhitespaceChars / charsPerReviewLine);
  if (reviewSize >= 800) return 'document-approved-exception';
  if (reviewSize >= 500) return 'structural-review';
  if (reviewSize > 300) return 'review-cohesion';
  return reviewSize > 200 ? 'above-target' : 'target';
}

export function measureSource(text) {
  const lines = text.split(/\r\n|\n|\r/g);
  if (lines.at(-1) === '') lines.pop();
  let longLines = 0;
  let maxLineChars = 0;
  for (const line of lines) {
    if (line.length > longLineWidth) longLines++;
    maxLineChars = Math.max(maxLineChars, line.length);
  }
  return {
    lines: lines.length,
    nonWhitespaceChars: text.replace(/\s/gu, '').length,
    longLines,
    maxLineChars,
  };
}

function changedPaths(git, basis, warnMissingBase) {
  const paths = new Map();
  let status;
  try { status = git('diff', '--name-status', '-M', '-z', basis, '--'); }
  catch { if (warnMissingBase) console.warn('Size comparison base unavailable; reporting working-copy changes against HEAD.'); }
  for (const fields = (status ?? git('diff', '--name-status', '-M', '-z', 'HEAD', '--')).split('\0'); fields.length > 1;) {
    const action = fields.shift();
    const from = fields.shift();
    if (action.startsWith('R') || action.startsWith('C')) paths.set(fields.shift(), from);
    else paths.set(from, from);
  }
  for (const name of git('ls-files', '--others', '--exclude-standard', '-z').split('\0')) {
    if (name && !paths.has(name)) paths.set(name, name);
  }
  return {paths, basis: status === undefined ? 'HEAD' : basis};
}

export function reviewSizes(inventory, repository, base) {
  const git = (...args) => execFileSync('git', args, {cwd:repository, encoding:'utf8', stdio:['ignore','pipe','ignore']});
  const measured = inventory.filter(file => reportExtensions.test(file.name));
  const bands = {};
  const {paths, basis} = changedPaths(git, base || 'HEAD', Boolean(base));
  const changed = [];
  const dense = [];
  for (const file of measured) {
    const {name, lines, nonWhitespaceChars, longLines, maxLineChars} = file;
    const band = sizeBand(lines, name, nonWhitespaceChars);
    bands[band] = (bands[band] ?? 0) + 1;
    if (band !== 'type-aware' && (longLines > 0 || band === 'document-approved-exception' || band === 'structural-review')) {
      dense.push({name, lines, nonWhitespaceChars, longLines, maxLineChars, band});
    }
    if (!paths.has(name)) continue;
    const before = paths.get(name);
    let previous = measureSource('');
    try { previous = measureSource(git('show', basis + ':' + before)); } catch { /* Added file. */ }
    changed.push({
      name, ...(before === name ? {} : {previousName: before}), lines, delta: lines - previous.lines,
      nonWhitespaceChars, charDelta: nonWhitespaceChars - previous.nonWhitespaceChars,
      longLines, longLineDelta: longLines - previous.longLines, maxLineChars, band,
    });
  }
  dense.sort((a, b) => b.nonWhitespaceChars - a.nonWhitespaceChars || a.name.localeCompare(b.name));
  return {bands, longLineWidth, charsPerReviewLine, dense: dense.slice(0, 12), changed};
}

export function physicalLineCount(text) {
  return text ? (text.match(/\r\n|\n|\r/g) ?? []).length + Number(!/[\r\n]$/.test(text)) : 0;
}
