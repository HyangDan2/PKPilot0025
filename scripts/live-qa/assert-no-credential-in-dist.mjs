/**
 * Constraint check for `PKPilot0025-WO-LIVE-01`: "Production Bundle에 API Key 포함 금지".
 *
 * Runs after `npm run build` and fails the workflow if the built bundle contains
 * the secret, an `nvapi-` shaped key, or any reference to the QA proxy module.
 * The QA proxy is a runner-side script: nothing from `scripts/` may end up in
 * `dist/`.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

const KEY = process.env.NVIDIA_API_KEY ?? '';
const DIST = 'dist';
const findings = [];

async function walk(dir) {
  let entries;
  try {
    entries = await readdir(dir);
  } catch {
    findings.push({ kind: 'no-dist', detail: `${dir} is missing: run npm run build first` });
    return;
  }
  for (const entry of entries) {
    const path = join(dir, entry);
    const info = await stat(path);
    if (info.isDirectory()) {
      await walk(path);
      continue;
    }
    if (!/\.(js|mjs|cjs|css|html|json|map|txt|webmanifest|svg)$/i.test(path)) continue;
    const text = await readFile(path, 'utf8');
    if (KEY && KEY.length >= 8 && text.includes(KEY)) findings.push({ kind: 'api-key', detail: path });
    if (/nvapi-[A-Za-z0-9_-]{20,}/.test(text)) findings.push({ kind: 'api-key-shape', detail: path });
    if (/live-qa\/proxy|live-llm-qa/.test(text)) findings.push({ kind: 'qa-proxy-reference', detail: path });
  }
}

await walk(DIST);

if (findings.length) {
  console.error('[assert-no-credential] FAIL');
  for (const finding of findings) console.error(`  - ${finding.kind}: ${finding.detail}`);
  process.exit(1);
}

console.log(`[assert-no-credential] PASS: ${DIST}/ contains no credential and no QA proxy reference.`);
