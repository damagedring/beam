import { statSync } from 'node:fs';
import { join } from 'node:path';
import { releaseScanManifest } from '../../tools/scan-release-input.mjs';

const releaseDir = process.env.BEAM_RELEASE_SCAN_CUES_DIR;
const privateDir = process.env.BEAM_PRIVATE_SCAN_CUES_DIR;
export const hasRecordedWarnings = Boolean(releaseDir ?? privateDir);

// Derive the expected input shape independently of the running application.
// Main release cues are pinned by the build manifest; contributor builds use
// first-party PCM; owner-private previews use their explicitly supplied files.
export function audioCueShape(outcome) {
  const bytes = releaseDir
    ? releaseScanManifest.find(([cue]) => cue === outcome)?.[1]
    : statSync(privateDir ? join(privateDir, outcome + '.pcm')
      : new URL('../../src/assets/scan/' + outcome + '.pcm', import.meta.url)).size;
  if (!Number.isInteger(bytes) || bytes < 4 || bytes % 4) throw Error('Invalid expected audio cue shape');
  return [48000, bytes / 4, 2];
}
