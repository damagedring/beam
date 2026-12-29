import { readFileSync } from 'node:fs';

const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'));
for (const [path, entry] of Object.entries(packages)) {
  if (!entry.hasInstallScript) continue;
  if (path === 'node_modules/esbuild' && (entry.name ?? 'esbuild') === 'esbuild') continue;
  throw new Error(`Unapproved install script in ${path || 'root package'}. Review the lockfile before installation.`);
}
