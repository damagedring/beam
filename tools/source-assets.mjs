export const markupFragments = Object.freeze([
  'icons',
  'chrome',
  'home',
  'command-bar',
  'carton-workspace',
  'returns-search',
  'returns-inspection',
  'returns-dialogs',
  'reference-dialog',
  'work-dialogs',
  'help-dialog',
  'print-dialogs',
]);

// The group order is the cascade order of the original stylesheets.
export const workspaceStyles = Object.freeze([
  'styles/workspace-foundation.css',
  'styles/inspection-overview.css',
  'styles/order-settings.css',
  'styles/terminal-theme.css',
  'styles/control-geometry.css',
  'styles/theme-foundations.css',
  'features/returns/search-paper.css',
  'styles/frosted-surfaces.css',
  'features/returns/inspection-controls.css',
  'features/returns/receipt-navigation.css',
  'styles/surface-palette.css',
  'components/folder-reel/material.css',
  'styles/role-icons.css',
  'components/folder-reel/expanded-paper.css',
  'features/returns/folder-preview.css',
  'styles/workspace-notices.css',
  'styles/home.css',
  'styles/header-navigation.css',
  'styles/command-bar.css',
  'components/folder-reel/peek.css',
  'features/returns/order-surface.css',
  'styles/mobile-controls.css',
  'ui/notice-motion.css',
  'styles/home-wordmark.css',
  'components/folder-reel/preview-actions.css',
  'ui/recovery-notices.css',
]);

export const consoleStyles = Object.freeze([
  'components/inspection-console/ledger.css',
  'features/returns/scan-workbench.css',
  'features/returns/box-collection.css',
  'features/returns/ledger-grid.css',
  'features/returns/terminal-surface.css',
  'components/inspection-console/terminal-bar.css',
  'features/returns/terminal-workbench.css',
  'components/inspection-console/material.css',
  'features/returns/scan-material.css',
  'features/returns/ledger-status.css',
  'components/inspection-console/picking-location.css',
  'components/inspection-console/status-summary.css',
  'components/inspection-console/results.css',
  'components/inspection-console/inspection-table.css',
]);

export async function assembleMarkup(readSource) {
  let markup = (await readSource('index.html')).toString('utf8');
  for (const name of markupFragments) {
    const marker = `<!-- beam-fragment:${name} -->\n`;
    if (markup.indexOf(marker) < 0 || markup.indexOf(marker) !== markup.lastIndexOf(marker)) {
      throw Error(`Missing or duplicate Beam fragment: ${name}`);
    }
    markup = markup.replace(marker, (await readSource(`fragments/${name}.html`)).toString('utf8'));
  }
  if (markup.includes('<!-- beam-fragment:')) throw Error('Unknown Beam fragment marker');
  return markup;
}

export async function readStyleGroup(readSource, paths) {
  return Buffer.concat(await Promise.all(paths.map(path => readSource(path))));
}
