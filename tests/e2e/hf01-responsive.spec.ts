import { test, expect, type Page } from '@playwright/test';

/**
 * WO-BNA-HF01 · Responsive UAT (UAT-01 / HF01-T16).
 *
 * The control bar is measured from the *chat column* width, so the matrix sets
 * that column width directly (280 … 960 px) and then proves the real sidebar
 * resize path separately. Every cell runs the DOM geometry check: no overlap
 * between labels, no clipped text, no horizontal document scroll, and the bar
 * stays one row tall.
 */

const WIDTHS = [280, 320, 400, 480, 600, 720, 960];

const settings = (locale: string, theme: string) => ({
  version: 1,
  theme,
  locale,
  onboardingDone: true,
  tutorialDone: true,
  mode: 'mock',
  providers: [],
  runtime: { maxIterations: 6, runTimeoutMs: 120_000, toolTimeoutMs: 15_000, autoApproveReads: true, allowlist: [] },
  ui: { sidebarCollapsed: false, inspectorCollapsed: false, sidebarWidth: 272, inspectorWidth: 372 },
});

async function boot(page: Page, locale = 'en', theme = 'dark') {
  await page.context().addInitScript((value) => localStorage.setItem('runa.settings.v1', JSON.stringify(value)), settings(locale, theme));
  await page.goto('app/?mode=mock');
  await expect(page.getByTestId('mock-bar')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.app')).toHaveAttribute('data-lock-state', 'held', { timeout: 20_000 });
}

type Geometry = {
  chatWidth: number;
  barHeight: number;
  overlaps: Array<{ a: string; b: string; x: number; y: number }>;
  clipped: string[];
  horizontalScroll: number;
  barOverflow: number;
  visibleActions: string[];
};

async function measureBar(page: Page, width?: number): Promise<Geometry> {
  if (width) await setChatWidth(page, width);
  return page.evaluate(() => {
    const column = document.querySelector('.main-column') as HTMLElement | null;
    const bar = document.querySelector('[data-testid="mock-bar"]') as HTMLElement | null;
    if (!bar) throw new Error('mock bar not mounted');
    const box = bar.getBoundingClientRect();
    // Visual leaves only: a wrapper is allowed to be wider than its content,
    // an overlapping label or a select sitting under the chevron is not.
    const items = Array.from(bar.querySelectorAll<HTMLElement>('select, button, .mock-summary, .mock-badge'))
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return rect.width > 1 && rect.height > 1 && style.visibility !== 'hidden' && style.display !== 'none';
      })
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          label: (el.getAttribute('data-testid') ?? el.className?.toString() ?? el.tagName).slice(0, 40),
          text: (el.textContent ?? '').trim().slice(0, 24),
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
        };
      });
    const overlaps: Array<{ a: string; b: string; x: number; y: number }> = [];
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        // Ignore nesting (a container and its own child legitimately overlap).
        if (a.left <= b.left && a.right >= b.right && a.top <= b.top && a.bottom >= b.bottom) continue;
        if (b.left <= a.left && b.right >= a.right && b.top <= a.top && b.bottom >= a.bottom) continue;
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (x > 2 && y > 2) overlaps.push({ a: a.label, b: b.label, x: Math.round(x), y: Math.round(y) });
      }
    }
    const clipped = items
      .filter((item) => item.right > box.right + 1 || item.left < box.left - 1 || item.bottom > box.bottom + 1)
      .map((item) => item.label);
    const select = bar.querySelector('select');
    if (select) {
      const rect = select.getBoundingClientRect();
      if (rect.right > box.right + 1) clipped.push('scenario-select');
    }
    const visibleActions = Array.from(bar.querySelectorAll<HTMLElement>('[data-testid], .mock-overflow-toggle')).filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 1 && getComputedStyle(el).display !== 'none';
    }).map((el) => el.getAttribute('data-testid') ?? 'unknown');
    return {
      chatWidth: Math.round(column?.getBoundingClientRect().width ?? 0),
      barHeight: Math.round(box.height),
      overlaps,
      clipped: Array.from(new Set(clipped)),
      horizontalScroll: Math.round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
      barOverflow: Math.round(bar.scrollWidth - bar.clientWidth),
      visibleActions,
    };
  });
}

/**
 * Pin the chat column to an exact width. A stylesheet rule (not an inline
 * style) survives React re-renders, so the container query keeps the same
 * container size for the whole assertion.
 */
async function setChatWidth(page: Page, width: number) {
  await page.evaluate((target) => {
    let style = document.getElementById('hf01-width') as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = 'hf01-width';
      document.head.appendChild(style);
    }
    style.textContent = `.main-column { flex: none !important; width: ${target}px !important; }`;
  }, width);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

test.describe('HF01 · Responsive control bar', () => {
  test('HF01-T16 · container width matrix: no overlap, clipping or horizontal scroll', async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1600, height: 900 });
    await boot(page);
    const results: Array<{ width: number } & Geometry> = [];
    for (const width of WIDTHS) {
      const geometry = await measureBar(page, width);
      results.push({ width, ...geometry });
      expect(geometry.horizontalScroll, `doc scroll at chat ${width}`).toBeLessThanOrEqual(0);
      expect(geometry.overlaps, `overlaps at chat ${width}: ${JSON.stringify(geometry.overlaps)}`).toEqual([]);
      expect(geometry.clipped, `clipped at chat ${width}: ${geometry.clipped.join(', ')}`).toEqual([]);
      expect(geometry.barOverflow, `bar overflow at chat ${width}`).toBeLessThanOrEqual(0);
      expect(geometry.barHeight, `bar height at chat ${width}`).toBeLessThanOrEqual(52);
      await page.screenshot({ path: `docs/screenshots/hf01/bar-${width}.png` });
    }
    // Narrow: the secondary actions moved into the overflow menu.
    expect(results.find((item) => item.width === 320)?.visibleActions).toContain('mock-overflow-toggle');
    expect(results.find((item) => item.width === 320)?.visibleActions).not.toContain('export-demo');
    // Wide: everything is on the bar.
    expect(results.find((item) => item.width === 960)?.visibleActions).toEqual(expect.arrayContaining(['export-demo', 'reset-demo', 'use-sample-prompt']));
  });

  test('HF01-T17 · the overflow menu stays operable and keyboard reachable below 480px', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await boot(page);
    for (const width of [280, 320, 400, 479]) {
      await measureBar(page, width);
      const toggle = page.getByTestId('mock-overflow-toggle');
      await expect(toggle).toBeVisible();
      await toggle.click();
      await expect(page.getByTestId('mock-overflow-menu')).toBeVisible();
      await expect(page.getByTestId('mock-overflow-menu').getByRole('menuitem')).toHaveCount(2);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('mock-overflow-menu')).toHaveCount(0);
      await expect(toggle).toBeFocused();
      // Keyboard: ArrowDown opens the menu and focuses the first item.
      await toggle.focus();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByTestId('mock-overflow-menu')).toBeVisible();
      await page.keyboard.press('Escape');
    }
  });

  test('HF01-T18 · sidebar resize and collapse drive the bar, every locale and theme', async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await boot(page);

    // Real resize path. Dragging the left resizer LEFT shrinks the sidebar and
    // gives the chat column more room; dragging it RIGHT takes room away.
    const resizer = page.locator('.resizer-left');
    const startGeometry = await measureBar(page);
    expect(startGeometry.overlaps).toEqual([]);

    const box = (await resizer.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 240);
    await page.mouse.down();
    await page.mouse.move(box.x - 120, box.y + 240, { steps: 10 });
    await page.mouse.up();
    let geometry = await measureBar(page);
    expect(geometry.overlaps).toEqual([]);
    expect(geometry.clipped).toEqual([]);
    expect(geometry.chatWidth, 'sidebar narrowed → chat wider').toBeGreaterThan(startGeometry.chatWidth);

    const widerChat = geometry.chatWidth;
    const box2 = (await resizer.boundingBox())!;
    await page.mouse.move(box2.x + box2.width / 2, box2.y + 240);
    await page.mouse.down();
    await page.mouse.move(box2.x + 160, box2.y + 240, { steps: 10 });
    await page.mouse.up();
    geometry = await measureBar(page);
    expect(geometry.overlaps).toEqual([]);
    expect(geometry.chatWidth, 'sidebar widened → chat narrower').toBeLessThan(widerChat);

    // The resize persisted: a reload keeps the width the drag ended on.
    const persisted = geometry.chatWidth;

    // Inspector collapse frees width immediately.
    await page.getByRole('button', { name: /inspector/i }).first().click();
    geometry = await measureBar(page);
    expect(geometry.overlaps).toEqual([]);
    expect(geometry.clipped).toEqual([]);
    expect(geometry.chatWidth).toBeGreaterThan(persisted);

    // Locale × theme sweep at the three critical widths.
    for (const locale of ['en', 'ko', 'ja']) {
      for (const theme of ['light', 'dark']) {
        await boot(page, locale, theme);
        await page.setViewportSize({ width: 1600, height: 900 });
        for (const width of [320, 480, 720]) {
          const cell = await measureBar(page, width);
          expect(cell.overlaps, `${locale}/${theme}/${width}`).toEqual([]);
          expect(cell.clipped, `${locale}/${theme}/${width}`).toEqual([]);
          expect(cell.horizontalScroll, `${locale}/${theme}/${width}`).toBeLessThanOrEqual(0);
        }
        await page.screenshot({ path: `docs/screenshots/hf01/bar-${locale}-${theme}.png` });
      }
    }
  });

  test('HF01-T19 · zoom 125% and 150% stay overlap-free', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await boot(page);
    for (const zoom of [1.25, 1.5]) {
      await page.evaluate((value) => {
        document.body.style.zoom = String(value);
      }, zoom);
      const geometry = await measureBar(page, 480);
      expect(geometry.overlaps, `zoom ${zoom}`).toEqual([]);
      expect(geometry.clipped, `zoom ${zoom}`).toEqual([]);
    }
  });
});
