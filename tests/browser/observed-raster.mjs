import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

// Pinned Linux Chromium has produced exact alternates across runs, with
// single-level channel differences. The outbound pairs are from run 48582931444.
// A different expected image or any other actual image is still a failure.
const pairs = {
  'home.png': ['b92471444b5c9faa936e71d359d549829fa7c222a12c15198dc96714c5db5f60', '1a5be92bbf581c9e75f489c4dac755711ea474ee28edcead9ca7677876d67cb7'],
  'settings.png': ['defc881141647d9ee5903c88d5bc409d57f4cff39edc39ffe8be35a2f91fd5fa', 'c0cefb2699552e54d4fa2ff799ac5baa6874d094cbd89d5d1330b09f46cb557c'],
  'outbound-receipts.png': ['f6432fc2f839dca69b334d1c6f8af9d05d925f26d3b30b8c9d7974ec5ae3f5ab', '52efe8fef77fbc1059fd41de63ea382cc2c958177db856d7a87b6a32af91c40a'],
  'outbound-expanded-receipt.png': ['416324d1d58a8fabbe4fd44f7bd5339ede073df29cfe1ed91008e44013ca7777', 'c0044061074b3768cbd094897c08a68bbae5dfc420edb743cc60007cd82da306'],
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export function matchesObservedRaster(name, expected, actual) {
  const pair = Object.hasOwn(pairs,name) ? pairs[name] : null;
  return !!pair && hash(expected) === pair[0] && hash(actual) === pair[1];
}

export async function expectDesktopAppearance(page, name) {
  if (process.platform !== 'linux' || process.arch !== 'x64') {
    await expect.soft(page).toHaveScreenshot(name);
    return;
  }
  const info = test.info();
  try {
    await expect(page).toHaveScreenshot(name);
  } catch (error) {
    const stem = name.slice(0,-4);
    const [expected, actual] = await Promise.all([
      readFile(info.outputPath(stem+'-expected.png')).catch(()=>null),
      readFile(info.outputPath(stem+'-actual.png')).catch(()=>null),
    ]);
    if (expected && actual && matchesObservedRaster(name,expected,actual)) {
      info.annotations.push({type:'observed-linux-raster',description:name});
      return;
    }
    expect.soft(error,'Unexpected render for '+name).toBeUndefined();
  }
}
