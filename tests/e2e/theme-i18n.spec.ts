import { test, expect, type Page } from '@playwright/test';

/**
 * Theme unification + Korean (KO/EN/JA) QA.
 *
 * Covers every public route: the shared HD2Lab v3 theme (one `hd2-theme` key,
 * data-theme before paint, official slide switch) and the language switch
 * (shared `hd2-locale` key, `?lang=` parameter, persistence across reloads).
 */

const ROUTES = [
  { name: 'landing', path: '', ko: '브라우저 네이티브' },
  { name: 'app', path: 'app/', ko: '워크스페이스' },
  { name: 'report', path: 'report/', ko: '엔지니어링' },
  { name: 'qa', path: 'qa/', ko: '스코어카드' },
  { name: 'docs', path: 'docs/', ko: '제품 개요' },
] as const;

const VIEWPORTS = [
  { label: '1440x900', width: 1440, height: 900 },
  { label: '390x844', width: 390, height: 844 },
];

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  return errors;
}

async function seed(page: Page, theme: 'light' | 'dark', locale: 'en' | 'ko' | 'ja') {
  await page.context().addInitScript(
    ({ theme: t, locale: l }) => {
      try {
        if (!localStorage.getItem('hd2-theme')) localStorage.setItem('hd2-theme', t);
        if (!localStorage.getItem('hd2-locale')) localStorage.setItem('hd2-locale', l);
        localStorage.setItem(
          'runa.settings.v1',
          JSON.stringify({
            version: 1,
            theme: t,
            locale: l,
            onboardingDone: true,
            tutorialDone: true,
            providers: [],
            runtime: { maxIterations: 6, runTimeoutMs: 180_000, toolTimeoutMs: 20_000, autoApproveReads: true, allowlist: [] },
            ui: { sidebarCollapsed: false, inspectorCollapsed: false, sidebarWidth: 272, inspectorWidth: 372 },
          }),
        );
      } catch {
        /* storage blocked: the inline script still resolves a theme */
      }
    },
    { theme, locale },
  );
}

test.describe('HD2Lab theme unification', () => {
  test('every route applies the stored theme before React and keeps it', async ({ page }) => {
    await seed(page, 'dark', 'en');
    for (const route of ROUTES) {
      await page.goto(route.path);
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    }
    await page.goto('app/');
    await page.getByRole('switch', { name: /dark mode/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await page.evaluate(() => localStorage.getItem('hd2-theme'))).toBe('light');

    // The same key drives another route.
    await page.goto('report/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('theme switch is the official HD2Lab slide switch', async ({ page }) => {
    await page.goto('');
    const toggle = page.locator('.hd2-theme-toggle--slide').first();
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('role', 'switch');
    await expect(toggle.locator('.hd2-theme-thumb')).toHaveCount(1);
    await expect(toggle.locator('.hd2-theme-ic')).toHaveCount(2);
  });
});

test.describe('Korean version — KO/EN × light/dark × desktop/mobile', () => {
  for (const route of ROUTES) {
    for (const theme of ['light', 'dark'] as const) {
      for (const viewport of VIEWPORTS) {
        test(`${route.name} · ${theme} · ${viewport.label}`, async ({ page }) => {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await seed(page, theme, 'ko');
          const errors = collectErrors(page);
          await page.goto(route.path);
          await page.waitForTimeout(400);

          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
          await expect(page.locator('body')).toContainText(route.ko);

          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect(overflow, `${route.name}/${theme}/${viewport.label} horizontal overflow`).toBeLessThanOrEqual(1);

          // Brand spelling: HD2 / HD2Lab only, never the superscript square.
          const squared = await page.evaluate(() => (document.body.innerText.match(/²/g) ?? []).length);
          expect(squared, 'no superscript square in brand text').toBe(0);

          expect(errors, `console errors on ${route.name}`).toEqual([]);
        });
      }
    }
  }
});

test.describe('language switch', () => {
  test('switches on the landing page, writes ?lang= and survives a reload', async ({ page }) => {
    await page.goto('');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.getByTestId('locale-switch').getByRole('button', { name: '한국어' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
    await expect(page).toHaveURL(/[?&]lang=ko/);
    await expect(page.locator('body')).toContainText('브라우저 네이티브');
    expect(await page.evaluate(() => localStorage.getItem('hd2-locale'))).toBe('ko');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
    await expect(page.locator('body')).toContainText('브라우저 네이티브');
  });

  test('?lang=ja renders Japanese on the app and the dashboard', async ({ page }) => {
    await seed(page, 'light', 'en');
    await page.goto('app/?lang=ja');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    await expect(page.locator('body')).toContainText('ワークスペース');

    await page.goto('report/?lang=ja');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    await expect(page.locator('body')).toContainText('概要');
  });

  test('language chosen on the app carries to the docs route', async ({ page }) => {
    await seed(page, 'light', 'en');
    await page.goto('app/');
    await page.getByTestId('locale-switch').getByRole('button', { name: '한국어' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
    await page.goto('docs/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
    await expect(page.locator('body')).toContainText('제품 개요');
  });
});

test.describe('Korean copy quality', () => {
  test('the Korean app has no untranslated English chrome', async ({ page }) => {
    await seed(page, 'light', 'ko');
    await page.goto('app/');
    const text = await page.locator('header.app-header').innerText();
    expect(text).toContain('워크스페이스');
    expect(text).not.toMatch(/Settings|Workspace|New session/);
  });
});
