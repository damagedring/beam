import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';
import { trustedReleaseRun, verifyReleaseCue } from './scan-release-input.mjs';
import { validateModuleGraph, versionModule } from './module-graph.mjs';
import { checkStyleReferences } from './style-metrics.mjs';
import { copyBeamLicense } from './copy-license.mjs';
import { applyBeamContentPolicy } from './browser-policy.mjs';
import { compactStartup,startupCompilerVersion } from './compact-startup.mjs';
import { installIconAssets } from './install-assets.mjs';
import { archiveReaderModules,buildArchiveReader } from './archive-reader-assets.mjs';
import { archiveBuildAssets,archiveLibrary,archiveLicense } from './archive-assets.mjs';
import { assembleMarkup, consoleStyles, readStyleGroup, workspaceStyles } from './source-assets.mjs';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const { version, beamReleaseLabel } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid Beam release version');
if (beamReleaseLabel !== undefined && (typeof beamReleaseLabel !== 'string' ||
    (!/^\d+\.\d+[a-z]$/.test(beamReleaseLabel) &&
     !(/^\d+\.\d{2,}[1-9]$/.test(beamReleaseLabel) &&
       beamReleaseLabel.slice(0,-1) === version.split('.').slice(0,2).join('.'))))) {
  throw Error('Invalid Beam release label');
}
const releaseLabel = beamReleaseLabel ?? version.split('.').slice(0, 2).join('.');
const source = join(root, 'src');
const destination = join(root, 'dist');
const exampleModule = 'features/examples/cry-later-assets.js';
const scanAudioModule = 'platform/scan-audio.js';
const organizationModule = 'app/organization.js';
const organizationDriveModule = 'app/organization-drive.js';
const organizationDriveEnabled = process.env.BEAM_ORGANIZATION_DRIVE === '1';
if (organizationDriveEnabled && (process.env.BEAM_ORGANIZATION_MODE === '1' || process.env.BEAM_DRIVE_SESSION === '1' ||
    process.env.BEAM_DRIVE_EXPORTER_ORIGIN || process.env.BEAM_ONEDRIVE_EXPORTER_ORIGIN)) {
  throw Error('Organization Shared Drive requires its own hosted Beam build');
}
const driveSessionModule = 'app/drive-session-client.js';
const driveSessionEnabled = process.env.BEAM_DRIVE_SESSION === '1';
const organizationEnabled = process.env.BEAM_ORGANIZATION_MODE === '1';
const files = Object.freeze([
  'app/unfinished-work.js', 'app/archive-delivery.js', 'platform/work-copy-file.js',
  'features/cartons/recovery.js', 'features/cartons/recovery-copy.js',
  ...(organizationDriveEnabled?['app/archive-collection-manager.js', 'master-archive/collection-client.js',
    'master-archive/collection-journal.js', 'master-archive/collection.js', 'master-archive/publication.js']:[]),
  'components/inspection-console/picking-location.js',
  'components/inspection-console/status-summary.js',
  'components/inspection-console/history-row.js',
  'index.html', 'manifest.webmanifest', 'app.js', exampleModule, 'app/navigation.js','app/command-bar.js','app/command-return-reel.js', 'app/inspection-context.js', 'components/inspection-console/ledger-deck.js',  'components/inspection-console/sequence.js', 'components/inspection-console/scope-info.js','components/inspection-console/discrepancy-disclosure.js','components/inspection-console/share-menu.js','components/inspection-console/inspection-table.js','components/inspection-console/inspection-table-model.js','domain/source-projection.js','components/inspection-console/exception-shelf.js','components/inspection-console/completion-feedback.js', 'features/cartons/scope-info.js', 'features/cartons/discrepancy-preview.js', 'app/chrome.js', 'app/work-list.js', 'app/printing.js', 'app/browser-recovery.js', 'app/reference-import.js', 'app/reference-panel.js', 'app/drive-export.js', driveSessionModule, 'app/drive-completion-log.js', 'app/completion-delivery.js', 'app/cloud-sync-status.js', 'app/onedrive-export.js', organizationModule, organizationDriveModule, 'app/organization-history-view.js', 'platform/organization-history.js', 'features/returns/original-order-ui.js', 'import/workbook.js', 'import/original-order-inference.js', 'import/cell-values.js', 'import/delimited.js', 'import/return-reference-rows.js', 'import/mapping/profiles.js', 'domain/code128.js', 'domain/product-identity.js', 'domain/product-labels.js', 'components/product-labels/view.js', 'features/cartons/workspace.js', 'features/cartons/next-carton.js', 'features/cartons/inventory-scan-paste.js','features/cartons/inventory-pack-lock.js','features/cartons/inspection-view.js', 'features/cartons/inventory-checkpoints.js', 'features/cartons/inventory-reinspection-controller.js', 'features/cartons/model.js', 'features/cartons/loose-box-recheck.js', 'features/cartons/managed-loose-ui.js', 'features/cartons/drafts.js', 'features/cartons/draft-record.js', 'features/cartons/draft-evidence.js', 'features/cartons/action-ledger.js', 'features/cartons/completion-controller.js','features/cartons/completed-detail-cache.js', 'features/cartons/outbound-receipts.js', 'domain/carton-verification.js', 'domain/expected-inventory-status.js', 'domain/original-order-lookup.js', 'domain/original-order-return-candidates.js', 'features/cartons/outbound-cartons.js', 'features/cartons/reference.js', 'features/cartons/reference-import.js', 'ui/notice-strip.js','components/folder-reel/view.js','components/folder-reel/touch.js',
  'features/returns/picking-location.js', 'features/returns/last-scan.js', 'features/returns/tracking.js', 'features/returns/activity-view.js', 'features/returns/activity-panel.js', 'features/returns/discrepancy-view.js', 'features/returns/activity-projection.js', 'features/returns/allocation.js', 'features/returns/box-collection.js', 'features/returns/box-collection-record.js', 'features/returns/inspection-view.js', 'features/returns/selection.js', 'features/returns/navigation-controller.js',
  'components/print/return-work-report.js',
  'components/product-identity/view.js', 'components/product-identity/copy.js', 'components/print/barcode.js', 'components/print/inspection-report.js','components/print/print-identity.js', 'features/returns/work-delta.js', 'features/returns/work-size.js', 'features/returns/work-session-codec.js', 'features/returns/reference-suggestions.js', 'features/returns/work-session.js', 'features/returns/work-split.js', 'features/returns/split-completion.js', 'features/returns/reinspection-lineage.js', 'features/returns/reinspection-storage.js', 'features/returns/connected-completion.js', 'features/returns/reinspection-controller.js', 'features/returns/work-folder-split.js', 'features/returns/work-details.js', 'features/returns/completion.js', 'features/returns/intake-record.js', 'features/returns/intake-evidence.js', 'features/returns/intake-portable.js',
  'import/workbook-archive.js', 'import/workbook-source.js', 'import/workbook-xml.js', 'import/mapping/ui.js', 'import/mapping/dialog.js', 'import/mapping/profile-preferences.js', 'import/mapping/profile-shelf.js', 'app/home.js', 'app/home-recent.js', 'app/example-workbook.js', 'features/returns/view-navigation.js', 'features/returns/search.js', 'features/returns/intake-barcode-policy.js',
  'features/returns/peeks.js', 'features/returns/intake.js', 'features/returns/intake-model.js', 'features/returns/intake-view.js', 'features/returns/intake-history.js', 'features/returns/intake-calendar.js', 'features/returns/intake-stamps.js', 'features/returns/physical-count.js', 'features/returns/reference-console-view.js','features/returns/physical-store-gate.js','features/returns/physical-store-layout.js','features/returns/physical-store-product.js','features/returns/physical-finish-grade.js','features/returns/physical-count-export.js', 'features/returns/physical-count-model.js', 'features/returns/physical-count-store.js','features/returns/physical-attempts.js', 'features/returns/physical-scan-queue.js', 'features/returns/physical-scan-projection.js', 'features/returns/physical-publication.js', 'features/returns/physical-review-view.js','features/returns/physical-legacy-comparison.js','features/returns/physical-legacy-view.js','import/legacy-checked-workbook.js','import/legacy-return-stores.js','import/legacy-linked-store-summaries.js','import/legacy-return-profile.js','domain/legacy-return-limits.js', 'assets/work-folders/folder.svg', 'assets/work-folders/receipt.svg', 'features/returns/work-folder-controller.js', 'features/returns/work-folder-live.js', 'features/returns/work-folder-reference.js', 'features/returns/work-folder-scan-export.js', 'features/returns/work-folder-blind-export.js', 'features/returns/work-folder-move.js', 'features/returns/work-folder-view.js', 'features/returns/work-folder-sources.js', 'features/returns/work-management-source.js', 'features/returns/work-management.js', 'features/returns/scoped-history-directory.js','features/returns/inner-carton-mix.js', 'export/physical-returns-xlsx.js', 'export/scan-history-xlsx.js', 'features/returns/intake-store.js', 'components/inspection-progress/view.js', 'features/returns/recovery.js', 'features/returns/scan-commands.js', 'platform/indexed-recovery.js', 'platform/inspection-completion-record.js', 'platform/inspection-completions.js', 'platform/carton-completion-lineage.js', 'platform/carton-reinspection.js', 'platform/inventory-checkpoint-record.js', 'platform/completion-deliveries.js', 'platform/inspection-input.js', 'platform/print.js', 'platform/scan-audio.js', 'platform/reference-fingerprint.js', 'domain/search-keys.js', 'domain/reconcile.js', 'domain/return-report.js', 'domain/scan-history.js', 'domain/scanner-input.js', 'ui/translations.js', 'ui/localization.js', 'vendor/xml-parser.js', 'platform/camera-scan.js','platform/scan-dock.js', 'platform/inspection-reading-anchor.js', 'platform/camera-decoder.js', 'platform/camera-session.js',
  'app/workbook-editor.js', 'app/workbook-grid.js',
  'import/workbook-edits.js', 'import/linked-orders.js',
  'domain/reference-search.js', 'domain/return-order-search.js', 'domain/return-receipt-status.js', 'domain/outbound-order-search.js',
  'import/mapping/column-recognition.js', 'ui/action-confirmation.js', 'app/local-inspection-export.js', 'export/local-inspection-json.js', 'features/cartons/history-view.js', 'features/returns/discrepancy-review.js','features/returns/discrepancy-steps.js', 'features/returns/completion-view.js', 'platform/inspection-history.js', 'platform/inspection-action-history.js',
  archiveLibrary, archiveLicense, ...archiveReaderModules,
  'archive-reader/master-panel.js','archive-reader/master-catalog.js',
  'master-archive/admission.js','master-archive/reconcile.js','master-archive/zip-stored.js',
  'master-archive/master-frame.js','master-archive/journal.js','master-archive/container.js','master-archive/manager.js',
  'inspection-archive/age-suite.js', 'inspection-archive/audience.js', 'inspection-archive/canonical-json.js',
  'platform/inventory-observation.js','platform/managed-inventory-record.js','platform/inventory-working-reference.js','platform/outbound-working-reference.js', 'inspection-archive/inventory.js','inspection-archive/blind-returns.js','inspection-archive/returns.js','inspection-archive/outbound.js', 'inspection-archive/local-exchange.js','app/portable-inspections.js','components/inspection-console/portable-view.js', 'inspection-archive/deflate.js', 'inspection-archive/frame.js', 'inspection-archive/passkey-vault.js', 'inspection-archive/protected-file.js',
  'assets/pretendard-variable.woff2', 'assets/OFL-Pretendard.txt',
  'assets/geist-variable.woff2', 'assets/OFL-Geist.txt',
  'assets/source-code-pro.woff2', 'assets/OFL-SourceCodePro.txt',
]);
const landingFiles = Object.freeze([
  'index.html', 'landing.css', 'landing.js',
  ...Array.from({ length: 35 }, (_, index) => `media/cast-${String(index + 1).padStart(2, '0')}.webp`),
]);
const styles = ['styles/layers.css', 'styles/tokens/status.css', 'styles/tokens/typography.css', 'styles/tokens/controls.css', 'styles/glass.css', 'styles/workbook-editor.css', 'styles/workspace.css', 'features/returns/console.css', 'styles/receipt-paper.css', 'features/returns/original-order.css', 'features/returns/intake.css', 'features/returns/physical-count.css', 'features/returns/work-folders.css', 'components/print/inspection-report.css', 'components/product-labels/view.css', 'features/cartons/workspace.css', 'styles/touch-reels.css', 'styles/inspection-rail.css', 'features/returns/receipts.css', 'components/product-identity/view.css', 'features/cartons/outbound-receipts.css', 'features/camera/scan-window.css', 'styles/inspection-layout.css', 'components/inspection-console/layout.css', 'components/inspection-console/scan-dock.css', 'components/inspection-console/scope.css', 'components/inspection-console/last-scan.css', 'components/inspection-console/mobile-density.css'];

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
// Contributor builds use first-party offline samples. Owner-private inputs
// cannot enter CI; the official release path pins three processed cue files.
const privateCueDir=process.env.BEAM_PRIVATE_SCAN_CUES_DIR;
const releaseCueDir=process.env.BEAM_RELEASE_SCAN_CUES_DIR;
if(process.env.BEAM_RELEASE_AUDIO==='1'&&!releaseCueDir)throw Error('Missing release audio input');
if(privateCueDir!==undefined&&releaseCueDir!==undefined)throw Error('Conflicting scan audio input modes');
if(releaseCueDir!==undefined&&(!releaseCueDir||process.env.BEAM_RELEASE_AUDIO!=='1'||
   ((process.env.CI||process.env.GITHUB_ACTIONS)&&!trustedReleaseRun(process.env))))throw Error('Invalid release audio context');
const cueDir=releaseCueDir??privateCueDir;
let scanCues;
if(cueDir!==undefined){
 if(privateCueDir!==undefined&&(!privateCueDir||process.env.BEAM_PRIVATE_STAGE!=='1'||process.env.CI||process.env.GITHUB_ACTIONS))
  throw Error('Private cue assets are not allowed in release/CI builds');
 const dir=await realpath(cueDir),rootReal=await realpath(root),info=await lstat(cueDir);
 if(!info.isDirectory()||info.isSymbolicLink()||(info.mode&0o077)||dir===rootReal||dir.startsWith(rootReal+'/'))
  throw Error('Private cue assets must use a separate owner-only directory');
 scanCues=Object.fromEntries(await Promise.all(['accepted','excess','unknown'].map(async cue=>{
  const path=join(dir,cue+'.pcm'),stat=await lstat(path);
  if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)||stat.size<1920||stat.size>192000||stat.size%4)
   throw Error('Invalid private cue input');
  const pcm=await readFile(path);
  if(releaseCueDir!==undefined)verifyReleaseCue(cue,pcm);
  let peak=0;for(let i=0;i<pcm.length;i+=2)peak=Math.max(peak,Math.abs(pcm.readInt16LE(i)));
  if(!peak||peak>26029||pcm.readInt32LE(0)||pcm.readInt32LE(pcm.length-4))throw Error('Private cue headroom/fade validation failed');
  return [cue,pcm.toString('base64')];
 })));
}else{
 scanCues=Object.fromEntries(await Promise.all(['accepted','excess'].map(async cue=>[
  cue,(await readSource(`assets/scan/${cue}.pcm`)).toString('base64'),
 ])));
}
// The cue data is a private implementation detail of the playback module, not a standalone exported sample file.
const scanAudioSource=(await readSource(scanAudioModule)).toString('utf8');
const scanImport="import cues from './scan-cues.js';";
if(!scanAudioSource.startsWith(scanImport))throw Error('Missing scan audio build marker');
const scanAudioBytes=Buffer.from((await transform(scanAudioSource.replace(scanImport, 'const cues='+JSON.stringify(scanCues)+';'),{minify:true,format:'esm',target:'es2022',sourcemap:false})).code);
const archiveAssets=await archiveBuildAssets(root);
const jsSources=new Map(await Promise.all(files.filter(name=>name.endsWith('.js')).map(async name=>[
  name, name==='inspection-archive/passkey-vault.js'&&archiveAssets.vault ? archiveAssets.vault :
    name===archiveLibrary ? archiveAssets.module : name===scanAudioModule ? scanAudioBytes : name===exampleModule ? exampleBytes : name===organizationModule&&!organizationEnabled ?
    Buffer.from('export const attachOrganization = () => ({ inOrganization: () => false, authority: () => null, flush() {}, pausedNotice: () => () => {} });\n') : name===organizationDriveModule&&!organizationDriveEnabled ?
    Buffer.from('export const organizationDriveAvailable = false; export const attachOrganizationDrive = () => null;\n') : name===driveSessionModule&&!driveSessionEnabled ?
    Buffer.from('export const driveSessionAvailable = false; export const beginServerSync = () => {};\n') : await readSource(name),
])));
validateModuleGraph(jsSources);
const decoderRoot=join(root,'node_modules/@zxing/library');
const cameraDecoder=await readFile(join(decoderRoot,'umd/index.min.js'),'utf8');
const moduleDigest=createHash('sha256');
moduleDigest.update(cameraDecoder);
const compact = process.env.BEAM_COMPACT_STARTUP === '1';
if(compact)moduleDigest.update(startupCompilerVersion).update(await readSource('tools/compact-startup.mjs',root));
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
    if(compact&&relative==='app.js'){await writeFile(file,await compactStartup(jsSources,moduleRevision));continue;}
    await writeFile(file, modules ? versionModule(relative, modules.toString('utf8'), jsSources, moduleRevision) : relative===archiveLicense ? archiveAssets.license : await readSource(relative));
  }
  await writeFile(join(stage,'vendor/camera-zxing.js'),cameraDecoder.replace(/\n?\/\/#[^\n]*sourceMappingURL[^\n]*$/,''));
  await writeFile(join(stage,'vendor/LICENSE-camera-zxing.txt'),await readFile(join(decoderRoot,'LICENSE')));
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
  let markup = applyBeamContentPolicy(await assembleMarkup(readSource),
    organizationDriveEnabled || organizationEnabled || driveSessionEnabled);
  const versionMarker = '<meta name="beam-version" content="">';
  if (!markup.includes(versionMarker) || !markup.includes('<title>Beam</title>')) throw Error('Missing Beam release markup');
  markup = markup.replace(versionMarker, `<meta name="beam-version" content="${version}">`)
    .replace('<title>Beam</title>', `<title>Beam ${releaseLabel}</title>`)
    .replace('<p class="small" id="beamHelpVersion"></p>', `<p class="small" id="beamHelpVersion">Beam ${releaseLabel}</p>`);
  const entryScript='src="./app.js"';
  if(!markup.includes(entryScript))throw Error('Missing Beam entry script');
  markup=markup.replace(entryScript,`src="./app.js?v=${moduleRevision}"`);
  if (organizationDriveEnabled) {
    const reference = '<div class="panel" id="dataPanel">';
    const launcher = 'id="beamOrganizationLauncher"';
    if (!markup.includes(reference) || !markup.includes(launcher)) {
      throw Error('Missing Beam organization Drive build markers');
    }
    const organizationDriveMarkup = await readSource('fragments/organization-drive.html');
    markup = markup.replace(reference, () => organizationDriveMarkup.toString('utf8') + reference);
  }
  if (organizationEnabled) {
    const launcher = 'id="beamOrganizationLauncher"';
    if (!markup.includes(launcher)) throw Error('Missing Beam organization build markers');
    const organizationMarkup = await readSource('fragments/organization.html');
    markup = markup.replace(launcher, launcher + ' data-enabled="1" aria-haspopup="dialog" aria-controls="beamOrganizationDialog"')
      .replace('</body>', () => organizationMarkup.toString('utf8') + '</body>');
  }
  const driveExporter = process.env.BEAM_DRIVE_EXPORTER_ORIGIN ?? '';
  if(driveSessionEnabled){
    if(driveExporter||process.env.BEAM_DRIVE_AUTOSAVE==='1'||process.env.BEAM_ORGANIZATION_MODE==='1')throw Error('The Drive session preview is a separate hosted build');
    const marker='data-export-origin=""';
    if(!markup.includes(marker))throw Error('Missing Drive session markers');
    markup=markup.replace(marker,marker+' data-drive-session="1" data-autosave="1"');
  }
  if(process.env.BEAM_DRIVE_AUTOSAVE==='1'&&!driveExporter)throw Error('Auto-save requires the dedicated Google Drive exporter');
  if (driveExporter) {
    const origin = new URL(driveExporter);
    const appOrigin = new URL(process.env.BEAM_APP_ORIGIN ?? '');
    if (origin.protocol !== 'https:' || origin.origin !== driveExporter || !/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?$/.test(driveExporter) || appOrigin.protocol !== 'https:' || appOrigin.origin !== process.env.BEAM_APP_ORIGIN || appOrigin.origin === origin.origin) throw Error('Beam Drive export requires distinct canonical HTTPS origins');
    const marker = 'data-export-origin=""';
    if (!markup.includes(marker)) throw Error('Missing Beam Drive exporter field');
    markup = markup.replace(marker, `data-export-origin="${origin.origin}"${process.env.BEAM_DRIVE_AUTOSAVE==='1'?' data-autosave="1"':''}`);
  }
  const oneDriveExporter = process.env.BEAM_ONEDRIVE_EXPORTER_ORIGIN ?? '';
  if(process.env.BEAM_ONEDRIVE_AUTOSAVE==='1'&&!oneDriveExporter)throw Error('Auto-sync requires the dedicated OneDrive exporter');
  if(oneDriveExporter){
    const origin=new URL(oneDriveExporter),appValue=process.env.BEAM_APP_ORIGIN??'',appOrigin=new URL(appValue);
    if(origin.protocol!=='https:'||origin.origin!==oneDriveExporter||!/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?$/.test(oneDriveExporter)||appOrigin.protocol!=='https:'||appOrigin.origin!==appValue||origin.origin===appOrigin.origin||origin.origin===driveExporter)throw Error('Beam OneDrive export requires a distinct canonical HTTPS origin');
    const marker='data-one-drive-origin=""';
    if(!markup.includes(marker))throw Error('Missing Beam OneDrive exporter field');
    markup=markup.replace(marker,`data-one-drive-origin="${origin.origin}"${process.env.BEAM_ONEDRIVE_AUTOSAVE==='1'?' data-autosave="1"':''}`);
  }
  const stylesheetHref = 'href="./app.css"';
  if (!markup.includes(stylesheetHref)) throw Error('Missing Beam stylesheet reference');
  await writeFile(join(stage, 'index.html'), markup.replace(stylesheetHref, `href="./app.css?v=${revision}"`));
  await writeFile(join(stage, 'app.css'), stylesheet);
  await writeFile(join(stage, '.nojekyll'), '');
  const installAssets=installIconAssets(markup);
  for(const [path,bytes] of installAssets)await writeFile(join(stage,path),bytes);
  await copyBeamLicense(stage);
  const readers=await buildArchiveReader({stage,readSource,jsSources,moduleRevision,styleRevision:revision,releaseLabel});
  await rm(destination, { recursive: true, force: true });
  await rename(stage, destination);
  console.log(`Built ${files.length + landingFiles.length + installAssets.length + readers + 5} allowlisted files in dist/.`);
} finally {
  await rm(stage, { recursive: true, force: true });
}
