import { test, expect } from '@playwright/test';
import { bootstrap } from './helpers';

const VIEWPORTS = [
  { width: 1920, height: 1080, label: '1920x1080' },
  { width: 1440, height: 900, label: '1440x900' },
  { width: 1280, height: 720, label: '1280x720' },
  { width: 768, height: 1024, label: '768x1024' },
  { width: 390, height: 844, label: '390x844' },
  { width: 320, height: 568, label: '320x568' },
];

const THEMES = ['dark', 'light'] as const;
const LOCALES = ['en', 'ko', 'ja'] as const;

test.describe('visual regression', () => {
  for (const viewport of VIEWPORTS) {
    test(`layout ${viewport.label} · 2 themes × 3 locales`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await bootstrap(page);
      for (const theme of THEMES) {
        for (const locale of LOCALES) {
          await page.evaluate(
            ({ nextTheme, nextLocale }) => {
              const raw = localStorage.getItem('runa.settings.v1');
              if (!raw) return;
              const settings = JSON.parse(raw);
              settings.theme = nextTheme;
              settings.locale = nextLocale;
              localStorage.setItem('runa.settings.v1', JSON.stringify(settings));
            },
            { nextTheme: theme, nextLocale: locale },
          );
          await page.reload();
          await expect(page.getByTestId('composer-input')).toBeVisible();
          await page.waitForTimeout(250);
          await expect(page).toHaveScreenshot(`app-${viewport.label}-${theme}-${locale}.png`, {
            animations: 'disabled',
            caret: 'hide',
            maxDiffPixelRatio: 0.002,
          });
        }
      }
    });
  }

  test('landing page · desktop and mobile', async ({ page }) => {
    await page.goto('');
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot('landing-desktop.png', { animations: 'disabled', maxDiffPixelRatio: 0.002 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    await expect(page).toHaveScreenshot('landing-mobile.png', { animations: 'disabled', maxDiffPixelRatio: 0.002 });
  });
});
