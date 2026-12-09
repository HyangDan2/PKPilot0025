/**
 * Generates the Rúna brand asset set from the vector sources in this file.
 *
 * The HD2Lab mark is the official geometry from HyangDan2.github.io
 * (assets/favicon.svg, commit 9ae4fd94). Rúna's mark is new work that keeps the
 * same hard-edged parallelogram language. PNGs are real renders of these SVGs
 * in headless Chromium, not generated artwork.
 */
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { CHROMIUM_EXECUTABLE, LAUNCH_ARGS } from './browser-env.mjs';

const DARK = { bg: '#0B1020', panel: '#12192E', ink: '#EEF2FF', body: '#C3CCE4', muted: '#94A3C4', accent: '#A78BFA', accentText: '#C4B5FD', line: '#253154' };
const LIGHT = { bg: '#FAFAFD', panel: '#FFFFFF', ink: '#1D192B', body: '#3F3A52', muted: '#68627A', accent: '#8B6CE8', accentText: '#6B4CD6', line: '#E8E4F2' };

const RUNE_PATH = 'M24.5 45.5V18.5h11.2l6.3 6.3v6.4l-6.3 6.3H24.5M36.4 37.5l7.6 8';
const FRAME_PATH = 'M32 4.5 54 17.25v29.5L32 59.5 10 46.75v-29.5Z';

function markSvg(color, background = 'none', rounded = false) {
  const bg = background === 'none' ? '' : rounded
    ? `<rect width="64" height="64" rx="14" fill="${background}"/>`
    : `<rect width="64" height="64" fill="${background}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">${bg}<path d="${FRAME_PATH}" fill="none" stroke="${color}" stroke-opacity="0.42" stroke-width="2.4"/><path d="${RUNE_PATH}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="square" stroke-linejoin="miter"/></svg>`;
}

function lockupSvg({ ink, accent, muted, product = 'Rúna' }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 80" width="300" height="80">
  <g transform="translate(6,8)"><path d="${FRAME_PATH}" fill="none" stroke="${accent}" stroke-opacity="0.42" stroke-width="2.4"/><path d="${RUNE_PATH}" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="square" stroke-linejoin="miter"/></g>
  <text x="82" y="42" font-family="Arial, Liberation Sans, sans-serif" font-size="30" font-weight="700" letter-spacing="-1" fill="${ink}">${product}</text>
  <text x="83" y="60" font-family="monospace" font-size="9" letter-spacing="3.2" fill="${muted}">HD2LAB</text>
</svg>`;
}

const hd2labMark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><path d="M15 20L35 10V43L15 53ZM29 24L49 14V47L29 57Z" fill="none" stroke="#8B6CE8" stroke-width="4"/></svg>`;

function ogHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;width:1200px;height:630px;overflow:hidden;background:${DARK.bg};color:${DARK.ink};font-family:Arial,'Noto Sans KR',sans-serif}
    .wrap{position:relative;width:100%;height:100%;padding:64px 72px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;
      background:radial-gradient(circle at 78% 6%, rgba(167,139,250,.22), transparent 46%), ${DARK.bg}}
    .grid{position:absolute;inset:0;background-image:linear-gradient(rgba(167,139,250,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(167,139,250,.07) 1px,transparent 1px);background-size:40px 40px;mask-image:radial-gradient(circle at 60% 40%,#000,transparent 78%)}
    .brand{display:flex;align-items:center;gap:14px;position:relative;font-weight:800;font-size:20px;letter-spacing:-.5px}
    .brand small{font-family:monospace;font-size:10px;letter-spacing:2px;color:${DARK.muted};border-left:1px solid ${DARK.line};padding-left:14px}
    .main{position:relative;display:flex;align-items:center;gap:40px}
    h1{font-size:92px;line-height:.95;letter-spacing:-5px;margin:0}
    h1 span{color:${DARK.accentText}}
    .sub{margin-top:14px;font-size:22px;color:${DARK.body};letter-spacing:-.2px}
    .meta{margin-top:26px;display:flex;gap:10px;flex-wrap:wrap}
    .chip{font-family:monospace;font-size:12px;letter-spacing:.6px;color:${DARK.accentText};border:1px solid ${DARK.line};background:rgba(167,139,250,.08);padding:6px 10px;border-radius:3px}
    .foot{position:relative;display:flex;justify-content:space-between;align-items:flex-end;font-family:monospace;font-size:12px;color:${DARK.muted};letter-spacing:1px}
  </style></head><body><div class="wrap"><div class="grid"></div>
    <div class="brand">${markSvg(DARK.accent)}${'HD²LAB'}<small>PKPILOT0025</small></div>
    <div class="main">
      ${markSvg(DARK.accent).replace('width="64" height="64"', 'width="176" height="176"')}
      <div><h1>Rúna<span>.</span></h1><div class="sub">Browser-Native AI Agent · Official LangGraph.js</div>
      <div class="meta"><span class="chip">No agent server</span><span class="chip">Bring your own key</span><span class="chip">IndexedDB checkpoints</span><span class="chip">Live runtime graph</span></div></div>
    </div>
    <div class="foot"><span>HELLO, WORLD! · BEYOND DIMENSIONS!</span><span>v0.1.0 · MIT · HYANGDAN2.GITHUB.IO/PKPILOT0025</span></div>
  </div></body></html>`;
}

function bannerHtml(width, height, cover = false) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;background:${DARK.bg};font-family:Arial,'Noto Sans KR',sans-serif;color:${DARK.ink}}
    .wrap{position:relative;width:100%;height:100%;box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;padding:${cover ? 72 : 48}px ${cover ? 88 : 64}px;
      background:radial-gradient(circle at 84% 20%, rgba(167,139,250,.2), transparent 42%), linear-gradient(120deg, ${DARK.bg}, #0E1528)}
    .grid{position:absolute;inset:0;background-image:linear-gradient(rgba(167,139,250,.06) 1px,transparent 1px),linear-gradient(90deg,rgba(167,139,250,.06) 1px,transparent 1px);background-size:${cover ? 48 : 32}px ${cover ? 48 : 32}px}
    .left{position:relative;display:flex;flex-direction:column;gap:${cover ? 22 : 12}px}
    .brand{font-family:monospace;font-size:${cover ? 14 : 11}px;letter-spacing:3px;color:${DARK.muted}}
    h2{font-size:${cover ? 76 : 44}px;letter-spacing:${cover ? -4 : -2}px;margin:0;line-height:1}
    p{margin:0;color:${DARK.body};font-size:${cover ? 22 : 14}px}
    .right{position:relative;display:flex;align-items:center;gap:${cover ? 22 : 14}px}
    .mono{font-family:monospace;font-size:${cover ? 12 : 10}px;color:${DARK.muted};letter-spacing:1px}
  </style></head><body><div class="wrap"><div class="grid"></div>
    <div class="left"><span class="brand">HD²LAB · PKPILOT0025</span><h2>Rúna</h2><p>Browser-Native AI Agent · Official LangGraph.js</p><span class="mono">NO AGENT SERVER · BRING YOUR OWN KEY</span></div>
    <div class="right">${markSvg(DARK.accent).replace('width="64" height="64"', `width="${cover ? 220 : 120}" height="${cover ? 220 : 120}"`)}</div>
  </div></body></html>`;
}

await mkdir('public/brand', { recursive: true });
await mkdir('public/icons', { recursive: true });

const files = {
  'public/brand/runa-mark.svg': markSvg(DARK.accent),
  'public/brand/runa-mark-light.svg': markSvg(LIGHT.accent),
  'public/brand/runa-logo-dark.svg': lockupSvg({ ink: DARK.ink, accent: DARK.accent, muted: DARK.muted }),
  'public/brand/runa-logo-light.svg': lockupSvg({ ink: LIGHT.ink, accent: LIGHT.accent, muted: LIGHT.muted }),
  'public/brand/hd2lab-mark.svg': hd2labMark,
  'public/icons/favicon.svg': markSvg(DARK.accent, DARK.bg, true),
};
for (const [path, content] of Object.entries(files)) await writeFile(path, content);

const browser = await chromium.launch({ executablePath: CHROMIUM_EXECUTABLE, args: LAUNCH_ARGS });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });

async function renderSvg(svg, size, output, background = null) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<!doctype html><html><body style="margin:0;background:${background ?? 'transparent'};display:grid;place-items:center;width:${size}px;height:${size}px">${svg.replace('width="64" height="64"', `width="${size}" height="${size}"`)}</body></html>`,
    { waitUntil: 'load' },
  );
  await page.screenshot({ path: output, omitBackground: background === null });
}

await renderSvg(markSvg(DARK.accent, DARK.bg, true), 192, 'public/icons/icon-192.png');
await renderSvg(markSvg(DARK.accent, DARK.bg, true), 512, 'public/icons/icon-512.png');
await renderSvg(markSvg(DARK.accent, DARK.bg, false), 512, 'public/icons/icon-maskable-512.png');
await renderSvg(markSvg(DARK.accent, DARK.bg, true), 180, 'public/icons/apple-touch-icon.png');
await renderSvg(markSvg(DARK.accent, null), 1024, 'public/brand/runa-mark-1024.png');

await page.setViewportSize({ width: 1200, height: 630 });
await page.setContent(ogHtml(), { waitUntil: 'load' });
await page.screenshot({ path: 'public/brand/og-image.png' });

await page.setViewportSize({ width: 1280, height: 320 });
await page.setContent(bannerHtml(1280, 320), { waitUntil: 'load' });
await page.screenshot({ path: 'public/brand/readme-banner.png' });

await page.setViewportSize({ width: 1600, height: 900 });
await page.setContent(bannerHtml(1600, 900, true), { waitUntil: 'load' });
await page.screenshot({ path: 'public/brand/product-cover.png' });

await browser.close();
console.log('Brand assets written to public/brand and public/icons');
