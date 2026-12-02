import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateModuleGraph, versionModule } from './module-graph.mjs';
import { checkStyleReferences } from './style-metrics.mjs';
import { copyBeamLicense } from './copy-license.mjs';
import { assembleMarkup, consoleStyles, readStyleGroup, workspaceStyles } from './source-assets.mjs';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const { version, beamReleaseLabel } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid Beam release version');
if (beamReleaseLabel !== undefined && (typeof beamReleaseLabel !== 'string' || !/^\d+\.\d+[a-z]$/.test(beamReleaseLabel))) {
  throw Error('Invalid Beam release label');
}
const releaseLabel = beamReleaseLabel ?? version.split('.').slice(0, 2).join('.');
const source = join(root, 'src');
const destination = join(root, 'dist');
const exampleModule = 'features/examples/cry-later-assets.js';
const files = Object.freeze([
  'index.html', 'app.js', exampleModule, 'app/navigation.js', 'app/chrome.js', 'app/work-sidebar.js', 'app/printing.js', 'app/browser-recovery.js', 'app/reference-import.js', 'app/reference-panel.js', 'app/drive-export.js', 'app/onedrive-export.js', 'features/returns/original-order-ui.js', 'import/workbook.js', 'import/cell-values.js', 'import/return-reference-rows.js', 'import/mapping/profiles.js', 'domain/code128.js', 'domain/product-identity.js', 'domain/product-labels.js', 'components/product-labels/view.js', 'features/cartons/workspace.js', 'features/cartons/model.js', 'features/cartons/drafts.js', 'features/cartons/draft-record.js', 'features/cartons/completion-controller.js', 'features/cartons/outbound-receipts.js', 'domain/carton-verification.js', 'domain/expected-inventory-status.js', 'domain/original-order-lookup.js', 'features/cartons/outbound-cartons.js', 'features/cartons/reference.js', 'features/cartons/reference-import.js', 'ui/notice-strip.js','components/folder-reel/view.js',
  'features/returns/picking-location.js', 'features/returns/last-scan.js', 'features/returns/tracking.js', 'features/returns/activity-view.js', 'features/returns/activity-projection.js', 'features/returns/allocation.js', 'features/returns/inspection-view.js', 'features/returns/selection.js', 'features/returns/navigation-controller.js',
  'components/product-identity/view.js', 'components/print/barcode.js', 'components/print/inspection-report.js','components/print/print-identity.js', 'features/returns/work-delta.js', 'features/returns/work-size.js', 'features/returns/work-session-codec.js', 'features/returns/reference-suggestions.js', 'features/returns/work-session.js', 'features/returns/completion.js', 'features/returns/intake-record.js',
  'import/workbook-archive.js', 'import/workbook-source.js', 'import/workbook-xml.js', 'import/mapping/ui.js', 'import/mapping/profile-shelf.js', 'app/home.js', 'app/example-workbook.js', 'features/returns/view-navigation.js', 'features/returns/search.js',
  'features/returns/quantities.js', 'features/returns/peeks.js', 'features/returns/intake.js', 'features/returns/intake-model.js', 'features/returns/intake-store.js', 'components/inspection-progress/view.js', 'features/returns/recovery.js', 'features/returns/scan-commands.js', 'platform/indexed-recovery.js', 'platform/inspection-completion-record.js', 'platform/inspection-completions.js', 'platform/inspection-input.js', 'platform/print.js', 'platform/scan-audio.js', 'platform/reference-fingerprint.js', 'domain/search-keys.js', 'domain/reconcile.js', 'domain/return-report.js', 'domain/scan-history.js', 'domain/scanner-input.js', 'ui/translations.js', 'ui/localization.js', 'vendor/xml-parser.js',
  'assets/pretendard-variable.woff2', 'assets/OFL-Pretendard.txt',
  'assets/geist-variable.woff2', 'assets/OFL-Geist.txt',
  'assets/source-code-pro.woff2', 'assets/OFL-SourceCodePro.txt',
]);
const landingFiles = Object.freeze([
  'index.html', 'landing.css', 'landing.js',
  ...Array.from({ length: 35 }, (_, index) => `media/cast-${String(index + 1).padStart(2, '0')}.webp`),
]);
const styles = ['styles/layers.css', 'styles/tokens/status.css', 'styles/tokens/typography.css', 'styles/tokens/controls.css', 'styles/glass.css', 'styles/workspace.css', 'features/returns/console.css', 'styles/receipt-paper.css', 'features/returns/quantities.css', 'features/returns/original-order.css', 'features/returns/intake.css', 'components/print/inspection-report.css', 'components/product-labels/view.css', 'features/cartons/workspace.css', 'styles/touch-reels.css', 'styles/inspection-rail.css', 'features/returns/receipts.css', 'components/product-identity/view.css', 'features/cartons/outbound-receipts.css'];

async function readSource(relative, base = source) {
  const file = join(base, relative);
  for (let path = file; path !== root; path = dirname(path)) {
    if ((await lstat(path)).isSymbolicLink()) throw Error(`Symbolic links are not build inputs: ${relative}`);
  }
  if (!(await lstat(file)).isFile()) throw Error(`Not a build input: ${relative}`);
  return readFile(file);
}

// Bundle the exact example files as a lazy script so the default CSP can keep connections disabled.
const [exampleWorkbook, exampleProfile] = await Promise.all([
  readSource('features/examples/cry-later-demo.xlsx'),
  readSource('features/examples/cry-later-profile.json'),
]);
const exampleBytes = Buffer.from(
  'export const workbookBase64 = ' + JSON.stringify(exampleWorkbook.toString('base64')) + ';\n' +
  'export const profileText = ' + JSON.stringify(exampleProfile.toString('utf8')) + ';\n',
);
const jsSources=new Map(await Promise.all(files.filter(name=>name.endsWith('.js')).map(async name=>[
  name, name===exampleModule ? exampleBytes : await readSource(name),
])));
validateModuleGraph(jsSources);
const moduleDigest=createHash('sha256');
for(const [name,bytes] of jsSources){
  moduleDigest.update(JSON.stringify([name,bytes.length])).update(bytes);
}
const moduleRevision=moduleDigest.digest('hex').slice(0,12);

const stage = await mkdtemp(join(root, '.beam-dist-'));
try {
  for (const relative of files) {
    if (relative === 'index.html') continue;
    const file = join(stage, relative);
    await mkdir(dirname(file), { recursive: true });
    const modules = jsSources.get(relative);
    await writeFile(file, modules ? versionModule(relative, modules.toString('utf8'), jsSources, moduleRevision) : await readSource(relative));
  }
  const landing = join(root, 'landing');
  const landingAssets = new Map(await Promise.all(['landing.css', 'landing.js'].map(async name => [name, await readSource(name, landing)])));
  for (const relative of landingFiles) {
    const file = join(stage, 'landing', relative);
    await mkdir(dirname(file), { recursive: true });
    const bytes = landingAssets.get(relative) ?? await readSource(relative, landing);
    if (relative !== 'index.html') {
      await writeFile(file, bytes);
    } else {
      let page = bytes.toString('utf8');
      for (const [name, asset] of landingAssets) {
        const revision = createHash('sha256').update(asset).digest('hex').slice(0, 12);
        page = page.replace(`="./${name}"`, `="./${name}?v=${revision}"`);
      }
      await writeFile(file, page);
    }
  }
  const css = await Promise.all(styles.map(name => {
    if (name === 'styles/workspace.css') return readStyleGroup(readSource, workspaceStyles);
    if (name === 'features/returns/console.css') return readStyleGroup(readSource, consoleStyles);
    return readSource(name);
  }));
  checkStyleReferences(new Map(styles.map((name, i) => [name, css[i].toString('utf8')])));
  const stylesheet = Buffer.concat(css.flatMap((data) => [data, Buffer.from('\n')]));
  const revision = createHash('sha256').update(stylesheet).digest('hex').slice(0, 12);
  let markup = await assembleMarkup(readSource);
  const homeSymbol = /<svg class="beam-masthead-mark"[^>]*viewBox="15 30 130 100"[^>]*>\s*<path d="([^"]+)"\s*\/>\s*<\/svg>/.exec(markup)?.[1];
  if (!homeSymbol) throw Error('Missing Beam home symbol for favicon');
  const favicon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect x="16" y="16" width="480" height="480" rx="100" fill="#181918"/><path d="' + homeSymbol + '" transform="translate(32 32) scale(2.8)" fill="white"/></svg>';
  markup = markup.replace('href="data:,"', 'type="image/svg+xml" href="data:image/svg+xml;base64,' + Buffer.from(favicon).toString('base64') + '"');
  const versionMarker = '<meta name="beam-version" content="">';
  if (!markup.includes(versionMarker) || !markup.includes('<title>Beam</title>')) throw Error('Missing Beam release markup');
  markup = markup.replace(versionMarker, `<meta name="beam-version" content="${version}">`)
    .replace('<title>Beam</title>', `<title>Beam ${releaseLabel}</title>`);
  const entryScript='src="./app.js"';
  if(!markup.includes(entryScript))throw Error('Missing Beam entry script');
  markup=markup.replace(entryScript,`src="./app.js?v=${moduleRevision}"`);
  const driveExporter = process.env.BEAM_DRIVE_EXPORTER_ORIGIN ?? '';
  if (driveExporter) {
    const origin = new URL(driveExporter);
    const appOrigin = new URL(process.env.BEAM_APP_ORIGIN ?? '');
    if (origin.protocol !== 'https:' || origin.origin !== driveExporter || !/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?$/.test(driveExporter) || appOrigin.protocol !== 'https:' || appOrigin.origin !== process.env.BEAM_APP_ORIGIN || appOrigin.origin === origin.origin) throw Error('Beam Drive export requires distinct canonical HTTPS origins');
    const marker = 'data-export-origin=""';
    if (!markup.includes(marker)) throw Error('Missing Beam Drive exporter field');
    markup = markup.replace(marker, `data-export-origin="${origin.origin}"`);
  }
  const oneDriveExporter = process.env.BEAM_ONEDRIVE_EXPORTER_ORIGIN ?? '';
  if(oneDriveExporter){
    const origin=new URL(oneDriveExporter),appValue=process.env.BEAM_APP_ORIGIN??'',appOrigin=new URL(appValue);
    if(origin.protocol!=='https:'||origin.origin!==oneDriveExporter||!/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?$/.test(oneDriveExporter)||appOrigin.protocol!=='https:'||appOrigin.origin!==appValue||origin.origin===appOrigin.origin||origin.origin===driveExporter)throw Error('Beam OneDrive export requires a distinct canonical HTTPS origin');
    const marker='data-one-drive-origin=""';
    if(!markup.includes(marker))throw Error('Missing Beam OneDrive exporter field');
    markup=markup.replace(marker,`data-one-drive-origin="${origin.origin}"`);
  }
  const stylesheetHref = 'href="./app.css"';
  if (!markup.includes(stylesheetHref)) throw Error('Missing Beam stylesheet reference');
  await writeFile(join(stage, 'index.html'), markup.replace(stylesheetHref, `href="./app.css?v=${revision}"`));
  await writeFile(join(stage, 'app.css'), stylesheet);
  await writeFile(join(stage, '.nojekyll'), '');
  await copyBeamLicense(stage);
  await rm(destination, { recursive: true, force: true });
  await rename(stage, destination);
  console.log(`Built ${files.length + landingFiles.length + 3} allowlisted files in dist/.`);
} finally {
  await rm(stage, { recursive: true, force: true });
}
