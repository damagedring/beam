import { execFileSync } from 'node:child_process';

export function sizeBand(lines, path) {
  if (!/\.(?:js|mjs|cjs|ts)$/.test(path) || /^(?:tests\/|src\/ui\/translations\.)/.test(path)) return 'type-aware';
  if (lines >= 800) return 'document-approved-exception';
  if (lines >= 500) return 'structural-review';
  if (lines > 300) return 'review-cohesion';
  return lines > 200 ? 'above-target' : 'target';
}

export function reviewSizes(inventory, repository, base) {
  const git = (...args) => execFileSync('git', args, {cwd:repository, encoding:'utf8', stdio:['ignore','pipe','ignore']});
  const measured = inventory.filter(file => /\.(?:css|html|js|mjs|cjs|ts|json)$/.test(file.name));
  const bands = {};
  const changed = new Set();
  const basis = base || 'HEAD';
  try { for (const name of git('diff','--name-only','-z',basis,'--').split('\0')) if (name) changed.add(name); }
  catch { if (base) console.warn('Size comparison base unavailable; reporting working-copy changes only.'); }
  for (const name of git('ls-files','--others','--exclude-standard','-z').split('\0')) if (name) changed.add(name);
  const delta = [];
  for (const {name, lines} of measured) {
    const band = sizeBand(lines, name);
    bands[band] = (bands[band] ?? 0) + 1;
    if (!changed.has(name)) continue;
    let previous = 0;
    try { previous = physicalLineCount(git('show', basis + ':' + name)); } catch { /* Added file. */ }
    delta.push({name, lines, delta: lines - previous, band});
  }
  return {bands, changed:delta};
}

export function physicalLineCount(text) {
  return text ? (text.match(/\r\n|\n|\r/g) ?? []).length + Number(!/[\r\n]$/.test(text)) : 0;
}
