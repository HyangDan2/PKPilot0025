/**
 * Renders every Mermaid source in docs/diagrams with the real Mermaid library
 * in headless Chromium. SVG output is what the dashboard serves; PNG captures
 * are kept only for review.
 */
import { chromium } from 'playwright';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CHROMIUM_EXECUTABLE, LAUNCH_ARGS } from './browser-env.mjs';

const files = (await readdir('docs/diagrams')).filter((file) => file.endsWith('.mmd')).sort();
const sources = [];
for (const file of files) sources.push({ file: file.replace(/\.mmd$/, ''), source: await readFile(join('docs/diagrams', file), 'utf8') });

const browser = await chromium.launch({ executablePath: CHROMIUM_EXECUTABLE, args: LAUNCH_ARGS });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
await page.setContent('<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#fff"><div id="stage"></div></body></html>');
await page.addScriptTag({ path: 'node_modules/mermaid/dist/mermaid.min.js' });
await page.evaluate(() => {
  window.mermaid.initialize({
    startOnLoad: false,
    theme: 'base',
    htmlLabels: false,
    fontFamily: 'Arial, Noto Sans KR, sans-serif',
    themeVariables: {
      background: '#ffffff',
      primaryColor: '#F4F1FC',
      primaryTextColor: '#1D192B',
      primaryBorderColor: '#8B6CE8',
      secondaryColor: '#EEF2FF',
      tertiaryColor: '#FAFAFD',
      lineColor: '#7655D9',
      textColor: '#1D192B',
      mainBkg: '#F4F1FC',
      nodeBorder: '#8B6CE8',
      clusterBkg: '#FAFAFD',
      clusterBorder: '#D4CCE8',
      edgeLabelBackground: '#FFFFFF',
      actorBkg: '#F4F1FC',
      actorBorder: '#8B6CE8',
      signalColor: '#7655D9',
      signalTextColor: '#1D192B',
      labelBoxBkgColor: '#F4F1FC',
      labelBoxBorderColor: '#8B6CE8',
      noteBkgColor: '#EEF2FF',
      noteBorderColor: '#8B6CE8',
      fontSize: '13px',
    },
  });
});

await mkdir('public/diagrams', { recursive: true });
await mkdir('browser/diagrams', { recursive: true });
const results = [];
for (const { file, source } of sources) {
  const outcome = await page.evaluate(
    async ({ id, text }) => {
      const stage = document.getElementById('stage');
      stage.innerHTML = '';
      try {
        const { svg } = await window.mermaid.render(id, text);
        stage.innerHTML = svg;
        const node = stage.querySelector('svg');
        const errorText = stage.textContent?.includes('Syntax error');
        return { ok: Boolean(node) && !errorText, svg, width: node?.getAttribute('width'), height: node?.getAttribute('height'), text: (stage.textContent ?? '').slice(0, 200), hasForeignObject: Boolean(node?.querySelector('foreignObject')) };
      } catch (error) {
        return { ok: false, error: String(error) };
      }
    },
    { id: `diagram-${file}`, text: source },
  );
  if (outcome.ok) {
    await writeFile(`docs/diagrams/${file}.svg`, outcome.svg);
    await writeFile(`public/diagrams/${file}.svg`, outcome.svg);
    await page.locator('#stage svg').screenshot({ path: `browser/diagrams/${file}.png` }).catch(() => undefined);
  }
  results.push({ file: `${file}.mmd`, output: `docs/diagrams/${file}.svg`, ok: outcome.ok, width: outcome.width, height: outcome.height, hasForeignObject: outcome.hasForeignObject, error: outcome.error });
  console.log(outcome.ok ? 'PASS' : 'FAIL', file, outcome.width, outcome.height, outcome.error ?? '');
}
await writeFile('docs/qa/diagrams.json', JSON.stringify({ generatedAt: new Date().toISOString(), renderer: 'mermaid 11.12.0 in headless Chromium', diagrams: results }, null, 2));
await browser.close();
process.exit(results.every((item) => item.ok) ? 0 : 1);
