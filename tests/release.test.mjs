import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { beamContentPolicy } from '../tools/browser-policy.mjs';
import { checkDependency, localModuleTarget, moduleReferences, versionModule } from '../tools/module-graph.mjs';

const dist = new URL('../dist/',import.meta.url);
const files = ['.nojekyll','LICENSE.txt','app.css','app.js','app/navigation.js','app/command-bar.js','app/command-return-reel.js','app/inspection-context.js','components/inspection-console/ledger-deck.js','components/inspection-console/sequence.js','components/inspection-console/picking-location.js','components/inspection-console/status-summary.js','components/inspection-console/scope-info.js','components/inspection-console/discrepancy-disclosure.js','components/inspection-console/share-menu.js','components/inspection-console/inspection-table.js','components/inspection-console/inspection-table-model.js','domain/source-projection.js','components/inspection-console/exception-shelf.js','components/inspection-console/completion-feedback.js','features/cartons/scope-info.js','features/cartons/discrepancy-preview.js','assets/OFL-Geist.txt','assets/OFL-Pretendard.txt','assets/OFL-SourceCodePro.txt',
  'assets/beam-app-192.png','assets/beam-app-512.png','assets/beam-app.svg','assets/geist-variable.woff2','assets/pretendard-variable.woff2','assets/source-code-pro.woff2','assets/work-folders/folder.svg','assets/work-folders/receipt.svg',
  'components/print/return-work-report.js','components/inspection-console/history-row.js',
  'app/unfinished-work.js','app/archive-delivery.js','platform/work-copy-file.js','features/cartons/recovery.js','features/cartons/recovery-copy.js',
  'features/returns/reinspection-controller.js','features/returns/reinspection-lineage.js','features/returns/reinspection-storage.js','features/returns/connected-completion.js',
  'components/folder-reel/touch.js','components/folder-reel/view.js','components/inspection-progress/view.js','components/print/barcode.js','components/print/inspection-report.js','components/print/print-identity.js','components/product-identity/copy.js','components/product-identity/view.js','components/product-labels/view.js',
  'domain/carton-verification.js','domain/code128.js','domain/expected-inventory-status.js','domain/legacy-return-limits.js','domain/original-order-lookup.js', 'domain/original-order-return-candidates.js','domain/product-identity.js','domain/product-labels.js',
  'domain/reconcile.js','domain/return-report.js','domain/scan-history.js','domain/scanner-input.js','domain/reference-search.js', 'domain/return-order-search.js','domain/return-receipt-status.js', 'domain/outbound-order-search.js', 'domain/search-keys.js','features/cartons/drafts.js','features/cartons/inventory-checkpoints.js', 'features/cartons/inventory-pack-lock.js', 'features/cartons/inventory-reinspection-controller.js', 'features/cartons/model.js','features/cartons/loose-box-recheck.js','features/cartons/managed-loose-ui.js','features/cartons/outbound-cartons.js','features/cartons/outbound-receipts.js','features/cartons/reference.js','features/cartons/workspace.js','features/cartons/inventory-scan-paste.js','features/cartons/inspection-view.js','features/examples/cry-later-assets.js','features/returns/intake-model.js','features/returns/intake-barcode-policy.js','features/returns/intake-stamps.js','features/returns/intake-view.js', 'features/returns/intake-history.js', 'features/returns/intake-calendar.js','features/returns/physical-count.js', 'features/returns/reference-console-view.js','features/returns/physical-store-gate.js','features/returns/physical-store-layout.js','features/returns/physical-store-product.js','features/returns/physical-finish-grade.js','features/returns/physical-count-export.js', 'features/returns/physical-count-model.js', 'features/returns/physical-count-store.js','features/returns/physical-attempts.js', 'features/returns/physical-scan-projection.js', 'features/returns/physical-scan-queue.js', 'features/returns/physical-publication.js', 'features/returns/physical-review-view.js', 'export/physical-returns-xlsx.js', 'export/scan-history-xlsx.js', 'features/returns/intake-store.js','features/returns/intake.js','features/returns/recovery.js','features/returns/scan-commands.js','import/mapping/profiles.js','import/mapping/column-recognition.js','import/workbook.js', 'import/original-order-inference.js','index.html','manifest.webmanifest',
  'platform/indexed-recovery.js','platform/organization-history.js','platform/inspection-completion-record.js','platform/inspection-completions.js', 'platform/carton-completion-lineage.js', 'platform/carton-reinspection.js', 'platform/inventory-checkpoint-record.js','platform/completion-deliveries.js','platform/inspection-input.js', 'platform/inspection-reading-anchor.js','platform/print.js','platform/reference-fingerprint.js','platform/scan-audio.js',
  'platform/inspection-history.js', 'platform/inspection-action-history.js',
  'inspection-archive/age-library.js','inspection-archive/age-suite.js','inspection-archive/audience.js','inspection-archive/canonical-json.js',
  'platform/inventory-observation.js','platform/managed-inventory-record.js','platform/inventory-working-reference.js','platform/outbound-working-reference.js','inspection-archive/inventory.js','inspection-archive/blind-returns.js','inspection-archive/returns.js', 'inspection-archive/outbound.js', 'inspection-archive/local-exchange.js','app/portable-inspections.js','components/inspection-console/portable-view.js', 'inspection-archive/deflate.js','inspection-archive/frame.js','inspection-archive/passkey-vault.js','inspection-archive/protected-file.js',
  'archive-reader/master-catalog.js','archive-reader/master-panel.js',
  'master-archive/container.js','master-archive/admission.js','master-archive/journal.js','master-archive/manager.js',
  'master-archive/master-frame.js','master-archive/reconcile.js','master-archive/zip-stored.js',
  'assets/LICENSE-inspection-archive.txt', 'archive-reader/index.html','archive-reader/start.js','archive-reader/reader.css','archive-reader/offline-worker.js',
  'ui/notice-strip.js','ui/action-confirmation.js','ui/translations.js','vendor/xml-parser.js','platform/camera-scan.js','platform/scan-dock.js','platform/camera-decoder.js','platform/camera-session.js','vendor/camera-zxing.js','vendor/LICENSE-camera-zxing.txt',
  'app/browser-recovery.js','app/chrome.js','app/cloud-sync-status.js','app/drive-completion-log.js','app/completion-delivery.js','app/drive-export.js','app/drive-session-client.js','app/example-workbook.js','app/home.js','app/home-recent.js','app/onedrive-export.js','app/organization-drive.js','app/organization-history-view.js','app/organization.js','app/printing.js','app/reference-import.js','app/reference-panel.js','app/work-list.js', 'app/local-inspection-export.js', 'export/local-inspection-json.js',
  'features/cartons/next-carton.js', 'features/cartons/completed-detail-cache.js', 'features/cartons/completion-controller.js','features/cartons/history-view.js','features/cartons/draft-record.js', 'features/cartons/draft-evidence.js', 'features/cartons/action-ledger.js','features/cartons/reference-import.js',
  'features/returns/box-collection-record.js','features/returns/box-collection.js','features/returns/activity-projection.js','features/returns/activity-view.js','features/returns/activity-panel.js','features/returns/discrepancy-view.js','features/returns/discrepancy-review.js','features/returns/discrepancy-steps.js','features/returns/allocation.js','features/returns/completion.js','features/returns/completion-view.js','features/returns/inspection-view.js','features/returns/intake-record.js', 'features/returns/intake-evidence.js','features/returns/intake-portable.js','features/returns/last-scan.js','features/returns/navigation-controller.js','features/returns/original-order-ui.js',
  'features/returns/peeks.js','features/returns/picking-location.js','features/returns/reference-suggestions.js','features/returns/search.js','features/returns/selection.js','features/returns/tracking.js',
  'features/returns/view-navigation.js','features/returns/work-delta.js','features/returns/work-details.js','features/returns/work-folder-controller.js','features/returns/work-folder-split.js','features/returns/work-folder-live.js','features/returns/work-folder-reference.js','features/returns/work-folder-scan-export.js','features/returns/work-folder-blind-export.js','features/returns/work-folder-move.js','features/returns/work-folder-sources.js','features/returns/work-folder-view.js','features/returns/work-management-source.js','features/returns/scoped-history-directory.js', 'features/returns/work-management.js','features/returns/inner-carton-mix.js','features/returns/work-size.js','features/returns/work-session-codec.js','features/returns/work-session.js','features/returns/work-split.js', 'features/returns/split-completion.js',
  'app/workbook-editor.js','app/workbook-grid.js','import/linked-orders.js','import/workbook-edits.js',
  'import/cell-values.js','import/delimited.js','import/mapping/profile-shelf.js','import/mapping/ui.js','import/mapping/dialog.js','import/mapping/profile-preferences.js','import/return-reference-rows.js',
  'features/returns/physical-legacy-comparison.js','features/returns/physical-legacy-view.js','import/legacy-checked-workbook.js','import/legacy-linked-store-summaries.js','import/legacy-return-stores.js','import/legacy-return-profile.js','import/workbook-archive.js','import/workbook-source.js','import/workbook-xml.js','ui/localization.js',
  'landing/index.html','landing/landing.css','landing/landing.js',
  ...Array.from({ length: 35 }, (_, index) => `landing/media/cast-${String(index + 1).padStart(2, '0')}.webp`)].sort();
const read=(name)=>readFile(new URL(name,dist),'utf8');

test('the packaged favicon and installed app use the Home symbol', async () => {
  const html = await read('index.html');
  const symbol = /<path id="beam-symbol-shape" d="([^"]+)"/.exec(html)?.[1];
  assert.ok(symbol);
  assert.match(html, /rel="icon"[^>]*href="\.\/assets\/beam-app\.svg"/);
  assert.match(html, /rel="manifest" href="\.\/manifest\.webmanifest"/);
  assert.ok((await read('assets/beam-app.svg')).includes(`d="${symbol}"`));
});

test('static distribution allowlist, syntax and all relative module targets', async () => {
  const entries=await readdir(dist,{recursive:true,withFileTypes:true});
  assert.ok(entries.every(entry=>entry.isDirectory()||entry.isFile()));
  const base=dist.pathname;
  assert.deepEqual(entries.filter(entry=>entry.isFile()).map(entry=>relative(fileURLToPath(dist),join(entry.parentPath,entry.name)).split(sep).join('/')).sort(),files);
  assert.equal(await read('LICENSE.txt'), await readFile(new URL('../LICENSE', import.meta.url), 'utf8'));
  const html=await read('index.html');
  const moduleRevision=html.match(/src="\.\/app\.js\?v=([a-f0-9]{12})"/)?.[1];
  assert.ok(moduleRevision);
  const modules = files.filter(name=>name.endsWith('.js'));
  // Parse every shipped ES module without evaluating it. A single fresh Node
  // process keeps startup time from exhausting the unit-test budget.
  execFileSync(process.execPath,['--experimental-vm-modules','--input-type=module','-e',`
    import {readFileSync} from 'node:fs';
    import {SourceTextModule} from 'node:vm';
    for(const file of process.argv.slice(1)){
      new SourceTextModule(readFileSync(file,'utf8'),{identifier:file});
    }
  `, ...modules.map(name=>fileURLToPath(new URL(name,dist)))]);
  for(const name of modules){
    const text=await read(name);
    for(const { n } of moduleReferences(text, name)){
      const [specifier, revision] = n.split('?');
      assert.equal(revision, 'v='+moduleRevision);
      const target=new URL(n,new URL(name,dist));
      assert.ok(files.includes(target.pathname.slice(base.length)));
      assert.equal(target.search,'?v='+moduleRevision);
      checkDependency(name, localModuleTarget(name, specifier));
    }
  }
});

test('build revision covers multiline imports, side effects, re-exports and literal lazy imports', () => {
  const source = `import {
    entry
  } from './dep.js';
  import './init.js';
  export * from './dep.js';
  export { entry as value } from './dep.js';
  const lazy = () => import('./init.js');
  const url = import.meta.url;`;
  const modules = new Set(['dep.js', 'init.js']);
  const result = versionModule('app.js', source, modules, 'probe');
  assert.deepEqual(moduleReferences(result, 'app.js').map(entry => entry.n), [
    './dep.js?v=probe', './init.js?v=probe', './dep.js?v=probe', './dep.js?v=probe', './init.js?v=probe',
  ]);
  assert.match(result, /import\.meta\.url/);
  assert.throws(() => versionModule('app.js', 'import(path)', modules, 'probe'), /literal/);
  assert.throws(() => versionModule('app.js', 'import "./omitted.js"', modules, 'probe'), /missing allowlisted/);
  assert.throws(() => checkDependency('domain/rules.js', 'platform/storage.js'), /only import other domain/);
  assert.throws(() => checkDependency('features/returns/view.js', 'features/cartons/model.js'), /cross-feature/);
});

test('no runtime network submissions, private branding, or external resource links', async () => {
  const html=await read('index.html');
  const css=await read('app.css');
  // The separate reader asset installer resolves only its pinned static URLs.
  // No module loaded by the live workspace gets a network submission path.
  const modules=await Promise.all(files.filter(name=>name.endsWith('.js')&&name!=='archive-reader/offline-worker.js').map(read));
  assert.ok(html.includes('<meta http-equiv="Content-Security-Policy" content="' + beamContentPolicy() + '">'));
  for(const policy of ["default-src 'none'","connect-src 'none'","form-action 'none'","script-src-attr 'none'","base-uri 'none'"])assert.ok(html.includes(policy));
  assert.match(await read('app/organization-drive.js'), /organizationDriveAvailable = false/);
  assert.match(await read('app/drive-session-client.js'), /driveSessionAvailable = false/);
  assert.match(html,/<script type="module" src="\.\/app\.js\?v=[a-f0-9]{12}"><\/script>/);
  assert.doesNotMatch(html,/\s(?:src|href)=["'](?:https?:)?\/\//i);
  assert.doesNotMatch(css,/@import\b|url\s*\(\s*["']?(?:https?:)?\/\//i);
  for(const js of modules)assert.doesNotMatch(js,/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\s*\(/);
  for(const source of [html, css, ...modules]){
    assert.doesNotMatch(source,/googletagmanager|adsbygoogle/i);
  }
  assert.match(html,/id="workSidebarToggle"/);
  assert.match(html,/id="dataProfileDetails"/);
  assert.doesNotMatch(html,/id="(?:beamOrganizationDialog|organizationDrive)"/);
  assert.match(css,/::-webkit-scrollbar-track/);
  for(const notice of files.filter(name=>name.startsWith('assets/OFL-')))assert.match(await read(notice),/SIL OPEN FONT LICENSE/);
});

test('the static entry point exposes the packaged Beam release version', async () => {
  const { version, beamReleaseLabel } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const html = await read('index.html');
  const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
  assert.equal(beamReleaseLabel, '0.164');
  assert.equal(version, '0.16.4');
  assert.equal(lock.version, version);
  assert.equal(lock.packages[''].version, version);
  assert.ok(html.includes('<title>Beam 0.164</title>'));
  assert.ok(html.includes(`<meta name="beam-version" content="${version}">`));
  assert.ok(html.includes(`<title>Beam ${beamReleaseLabel ?? version.split('.').slice(0, 2).join('.')}</title>`));
});

test('style URL changes with the deployed CSS bytes', async () => {
  const css=await read('app.css');
  const revision=createHash('sha256').update(css).digest('hex').slice(0,12);
  assert.ok((await read('index.html')).includes(`href="./app.css?v=${revision}"`));
});

test('satin glass uses filter support rather than requiring a transparency preference signal', async () => {
  const css=await read('app.css');
  const layer=css.slice(css.indexOf('@layer beam-surface-controls{'),css.indexOf('/* Profiles read as documents'));
  assert.match(layer,/@media screen and \(forced-colors:none\)\s*\{/);
  assert.doesNotMatch(layer,/prefers-reduced-transparency\s*:\s*no-preference/);
  assert.match(layer,/@supports \(backdrop-filter:blur\(2px\)\) or \(-webkit-backdrop-filter:blur\(2px\)\)/);
  assert.match(layer,/@media \(prefers-reduced-transparency:reduce\)[\s\S]+background:revert-layer!important;[\s\S]+backdrop-filter:none!important/);
});


test('landing uses packaged media and links to the unchanged app entry', async () => {
  const html = await read('landing/index.html');
  for (const name of ['landing.css', 'landing.js']) {
    const hash = createHash('sha256').update(await read('landing/' + name)).digest('hex').slice(0, 12);
    assert.ok(html.includes(`="./${name}?v=${hash}"`));
  }
  assert.doesNotMatch(html, /media\/(returns|outbound)\.webp/);
  assert.match(html, /default-src 'none'/);
  assert.doesNotMatch(html, /<form\b|\s(?:src|href)=["'](?:https?:)?\/\//i);
  assert.equal([...html.matchAll(/href="\.\.\/"/g)].length, 1);
  const images = [...html.matchAll(/<img[^>]+src="\.\/(media\/[^"]+)"/g)].map(([, path]) => 'landing/' + path).sort();
  assert.deepEqual(images, files.filter(name => name.startsWith('landing/media/')));
  for (const name of images) {
    const bytes = await readFile(new URL(name, dist));
    assert.equal(bytes.subarray(0, 4).toString(), 'RIFF');
    assert.equal(bytes.subarray(8, 12).toString(), 'WEBP');
  }
});

test('the app entry links to the separately packaged About Beam landing', async () => {
 const home=await read('index.html'),landing=await read('landing/index.html');
 assert.match(home,/<footer class="beam-about-footer"><a href="\.\/landing\/"[^>]*>About Beam/);
 assert.doesNotMatch(home,/<meta[^>]+http-equiv="refresh"/i);
 assert.match(landing,/href="\.\.\/"/);
});

test('the inspected age suite is bundled without module imports and retains its dependency notices',async()=>{
  const bundle=await read('inspection-archive/age-library.js');
  assert.deepEqual(moduleReferences(bundle,'inspection-archive/age-library.js'),[]);
  const license=await read('assets/LICENSE-inspection-archive.txt');
  for(const name of ['age-encryption 0.3.1','@noble/ciphers','@noble/hashes','@noble/curves','@noble/post-quantum','@scure/base']){
    assert.ok(license.includes(name));
  }
});

test('separate offline reader caches only hash-verified static files outside the live workspace route',async()=>{
 const html=await read('archive-reader/index.html'),worker=await read('archive-reader/offline-worker.js'),startup=await read('archive-reader/start.js');
 const assets=JSON.parse(/^const assets=(\[.*\]);$/m.exec(worker)?.[1]??'null');
 assert.ok(Array.isArray(assets)&&assets.length>10&&assets.length<=42);
 const names=assets.map(([resource])=>resource.split('?')[0]);
 assert.equal(names.length,new Set(names).size);
 for(const [resource,digest] of assets){
  assert.match(resource,/^[a-zA-Z0-9_/-]+\.[a-z0-9]+(?:\?v=[a-f0-9]{12})?$/u);
  const name=resource.split('?')[0];
  assert.ok(files.includes(name));
  assert.equal(createHash('sha256').update(await readFile(new URL(name,dist))).digest('hex'),digest);
 }
 assert.ok(names.includes('archive-reader/index.html'));
 assert.ok(names.includes('archive-reader/master-panel.js'));
 assert.ok(names.includes('master-archive/manager.js'));
 assert.ok(names.includes('platform/managed-inventory-record.js')); // Explicit managed portable replay dependency
 assert.ok(names.includes('platform/inventory-working-reference.js')); // Scoped reference validation dependency
 assert.ok(names.includes('platform/outbound-working-reference.js')); // Scoped outbound replay validation dependency
 assert.equal(names.some(name=>/^(index\.html|app\.js)$|indexed-recovery|drive-export|config(?:uration)?\.json|cry-later|workbook/i.test(name)),false);
 assert.equal((worker.match(/\bfetch\s*\(/g)||[]).length,1);
 assert.match(worker,/fetch\(url,\{cache:'reload',credentials:'same-origin',redirect:'error'\}\)/);
 assert.match(worker,/await cache\.put\(url,response\)/);
 assert.match(html,/worker-src 'self'; connect-src 'none'/);
 assert.match(startup,/register\(worker\.href,\{scope:'\.\/',updateViaCache:'none'\}\)/);
 assert.doesNotMatch(await read('app.js'),/\bserviceWorker\.register\(/);
});
