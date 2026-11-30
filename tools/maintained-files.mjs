import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const maxPhysicalLines = 799;

const licensedInputs = new Set([
  'src/assets/OFL-Geist.txt',
  'src/assets/OFL-Pretendard.txt',
  'src/assets/OFL-SourceCodePro.txt',
]);
const binaryInputs = [
  [/^src\/assets\/(?:geist-variable|pretendard-variable|source-code-pro)\.woff2$/, 'wOF2'],
  [/^src\/features\/examples\/cry-later-demo\.xlsx$/, 'PK\x03\x04'],
  [/^tests\/fixtures\/(?:cartons|reference-(?:append|new-schema|original|reordered))\.xlsx$/, 'PK\x03\x04'],
  [/^landing\/media\/cast-(?:0[1-9]|[12][0-9]|3[0-5])\.webp$/, 'RIFF'],
  [/^tests\/browser\/snapshots\/(?:darwin-arm64|linux-x64)\/appearance\.visual\.spec\.mjs\/[\w-]+\.png$/, '\x89PNG\r\n\x1a\n'],
];

export function physicalLineCount(text) {
  if (text.length === 0) return 0;
  const newlineCount = (text.match(/\r\n|\n|\r/g) ?? []).length;
  return newlineCount + Number(!/[\r\n]$/.test(text));
}

export function checkPhysicalSize(path, text) {
  const lines = physicalLineCount(text);
  if (lines > maxPhysicalLines) {
    throw Error(`${path}: ${lines} physical lines exceed the maximum of ${maxPhysicalLines}`);
  }
  return lines;
}

export async function maintainedFiles(root, { enforce = false } = {}) {
  const names = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: root, encoding: 'utf8',
  }).split('\0').filter(Boolean);
  const inventory = [];
  for (const name of [...new Set(names)].sort()) {
    if (licensedInputs.has(name)) continue;
    const file = join(root, name);
    const stat = await lstat(file).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!stat) continue;
    if (!stat.isFile()) throw Error(`${name}: expected a maintained regular file`);
    const bytes = await readFile(file);
    if (name === 'src/vendor/xml-parser.js') {
      const digest = createHash('sha256').update(bytes).digest('hex');
      if (digest !== '0324885fc4c0428e5d941332c9b5e1d2f5f89e0cc25430b182f1a17fc9452803') {
        throw Error('src/vendor/xml-parser.js: upstream bundle differs from the maintenance inventory');
      }
      continue;
    }
    const binary = binaryInputs.find(([pattern]) => pattern.test(name));
    if (binary) {
      if (!bytes.subarray(0, binary[1].length).equals(Buffer.from(binary[1], 'latin1'))) {
        throw Error(`${name}: binary signature differs from the inventory`);
      }
      continue;
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (text.includes('\0')) throw Error(`${name}: add the binary input to the inventory`);
    inventory.push({ name, lines: enforce ? checkPhysicalSize(name, text) : physicalLineCount(text) });
  }
  return inventory;
}
