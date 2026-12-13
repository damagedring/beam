import { expect } from '@playwright/test';
import { goBeamHome, test } from './beam-fixture.mjs';

test('Work Folder uses glass only for floating surfaces, not the full history page',async({beam:page})=>{
 const launcher=page.locator('#beamWorkFolder'), panel=page.locator('#workFolderDialog');
 await launcher.hover();
 await expect(panel).toHaveAttribute('data-surface','preview');
 await expect(panel).toHaveCSS('backdrop-filter','blur(14px) saturate(0.72)');
 await launcher.click();
 await expect(page.locator('#workFolderScreen')).toBeVisible();
 await expect(panel).toHaveAttribute('data-surface','screen');
 await expect(panel.getByRole('heading')).toBeFocused();
 expect(await panel.evaluate(el=>el.matches(':modal'))).toBe(false);
 await expect(panel).toHaveCSS('backdrop-filter','none');
 await expect(panel).toHaveCSS('background-image','none');
 await expect(panel).toHaveCSS('box-shadow','none');
 await expect(panel.getByRole('button',{name:/출고 · 재고 완료 기록/})).toBeVisible();
 await goBeamHome(page);
 await expect(page.locator('#beamHome')).toBeVisible();
});
