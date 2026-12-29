import { createHash } from 'node:crypto';
import { appendFile, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

export const releaseScanManifest = Object.freeze([
  ['accepted', 13312, '62c70123c3d3cc263013a0007a7536f7a97fa6ee49f32edfa9da0d05d435d2bf'],
  ['excess', 75492, '3f2f54ae9ad663f36c75984d37bd86ce2d78563fef1e97f8a2a9f2e4bfee3272'],
  ['unknown', 84860, 'a2c30adbabc0452ca72685d99340e0f6db73eaf6acc44c91205560b6a96e00ae'],
]);
export const releaseScanPartCount = 5;
export function trustedReleaseRun(env) {
  return env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === 'damagedring/beam' &&
    env.GITHUB_REF === 'refs/heads/main' && ['push', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME);
}
export function verifyReleaseCue(cue, bytes, manifest = releaseScanManifest) {
  const row = manifest.find(([name]) => name === cue);
  if (!row || bytes.length !== row[1] || createHash('sha256').update(bytes).digest('hex') !== row[2]) {
    throw Error('Release audio input failed identity check: ' + cue);
  }
}
export function unpackReleaseCueParts(parts, manifest = releaseScanManifest, count = releaseScanPartCount) {
  if (parts.length !== count || parts.some(part => typeof part !== 'string' || !part.length || part.length > 46000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(part))) throw Error('Missing or invalid release audio input');
  const encoded = parts.join('');
  const compressed = Buffer.from(encoded, 'base64');
  if (compressed.toString('base64') !== encoded) throw Error('Invalid release audio encoding');
  const expectedLength = manifest.reduce((n, [, size]) => n + size, 0);
  let raw;
  try { raw = gunzipSync(compressed, { maxOutputLength: expectedLength }); }
  catch { throw Error('Invalid release audio package'); }
  if (raw.length !== expectedLength) throw Error('Invalid release audio package length');
  const cues = new Map();
  let offset = 0;
  for (const [cue, size] of manifest) {
    const bytes = raw.subarray(offset, offset + size);
    verifyReleaseCue(cue, bytes, manifest);
    cues.set(cue, bytes);
    offset += size;
  }
  return cues;
}
async function prepareReleaseInputs(env) {
  if (!trustedReleaseRun(env) || !env.RUNNER_TEMP || !env.GITHUB_ENV) throw Error('Release audio requires a main release runner');
  const cues = unpackReleaseCueParts(Array.from({ length: releaseScanPartCount },
    (_, index) => env['BEAM_RELEASE_AUDIO_PART_' + (index + 1)]));
  const dir = await mkdtemp(join(env.RUNNER_TEMP, 'beam-audio-'));
  for (const [cue, bytes] of cues) await writeFile(join(dir, cue + '.pcm'), bytes, { mode: 0o600, flag: 'wx' });
  await appendFile(env.GITHUB_ENV, 'BEAM_RELEASE_AUDIO=1\nBEAM_RELEASE_SCAN_CUES_DIR=' + dir + '\n');
  console.log('Verified isolated release audio inputs.');
}
if (import.meta.main) await prepareReleaseInputs(process.env);
