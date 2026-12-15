/**
 * Credential-leak scan for the live QA evidence.
 *
 * The whole point of the loopback proxy is that the API key never enters the
 * browser. This step proves it instead of assuming it: it walks every evidence
 * file (text, JSON, CSV, logs, HTML), every Playwright trace archive (unzipped
 * in memory, including the recorded network payloads) and every screenshot name,
 * searching for the exact secret and for any long bearer token.
 *
 * Exit code 1 on a hit so the workflow fails loudly.
 */
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { unzipSync } from 'fflate';

const KEY = process.env.NVIDIA_API_KEY ?? '';
const OUT = process.env.LIVE_OUT ?? 'docs/qa/nvidia-live';
const ROOTS = [OUT, 'NVIDIA_LIVE_QA_REPORT.md', 'NVIDIA_LIVE_QA_RESULTS.json', 'playwright-report', 'test-results'];
const TEXT_EXT = /\.(json|jsonl|md|csv|txt|log|html|xml|yml|yaml|js|mjs|ts|svg)$/i;
/** Placeholders the harness itself uses — not credentials. */
const ALLOWED_BEARER = /Bearer\s+(qa-loopback-proxy|runa-qa-cors-probe-not-a-credential|\[redacted\])/g;

const hits = [];
let filesScanned = 0;
let bytesScanned = 0;
const archives = [];

function scanText(path, text) {
  filesScanned += 1;
  bytesScanned += text.length;
  if (KEY && KEY.length >= 8 && text.includes(KEY)) {
    const index = text.indexOf(KEY);
    hits.push({ file: path, kind: 'exact-api-key', evidence: `${text.slice(Math.max(0, index - 40), index + 40).replace(KEY, '[KEY]')}` });
  }
  const stripped = text.replace(ALLOWED_BEARER, 'Bearer [placeholder]');
  const bearer = stripped.match(/Bearer\s+[A-Za-z0-9._\-]{16,}/g);
  if (bearer) hits.push({ file: path, kind: 'bearer-token', evidence: bearer.slice(0, 3).join(' | ') });
  const nvapi = text.match(/nvapi-[A-Za-z0-9_\-]{10,}/g);
  if (nvapi) hits.push({ file: path, kind: 'nvidia-key-shape', evidence: nvapi.slice(0, 3).join(' | ') });
}

async function walk(target) {
  let info;
  try {
    info = await stat(target);
  } catch {
    return;
  }
  if (info.isDirectory()) {
    for (const entry of await readdir(target)) await walk(join(target, entry));
    return;
  }
  const relativePath = relative(process.cwd(), target);
  if (/\.zip$/i.test(target)) {
    archives.push(relativePath);
    const buffer = await readFile(target);
    try {
      const entries = unzipSync(new Uint8Array(buffer));
      for (const [name, data] of Object.entries(entries)) {
        const text = Buffer.from(data).toString('utf8');
        scanText(`${relativePath}!${name}`, text);
      }
    } catch (error) {
      hits.push({ file: relativePath, kind: 'archive-unreadable', evidence: String(error?.message ?? error).slice(0, 120) });
    }
    return;
  }
  if (TEXT_EXT.test(target)) {
    scanText(relativePath, (await readFile(target)).toString('utf8'));
    return;
  }
  // Binary (screenshots): record the name, and check the raw bytes for the key.
  filesScanned += 1;
  const buffer = await readFile(target);
  bytesScanned += buffer.length;
  if (KEY && KEY.length >= 8 && buffer.includes(Buffer.from(KEY))) {
    hits.push({ file: relativePath, kind: 'exact-api-key-in-binary', evidence: 'raw bytes' });
  }
}

for (const root of ROOTS) await walk(root);

const report = {
  kind: 'nvidia-live-qa/secret-scan',
  generatedAt: new Date().toISOString(),
  secretConfigured: Boolean(KEY),
  roots: ROOTS,
  filesScanned,
  bytesScanned,
  archivesScanned: archives.length,
  archives,
  placeholdersAllowed: ALLOWED_BEARER.source,
  hits,
  verdict: hits.length === 0 ? 'PASS' : 'FAIL',
  note:
    'The API key exists only in the runner process environment. The browser receives the placeholder "qa-loopback-proxy" and the loopback QA proxy adds the Authorization header upstream.',
};
await writeFile(join(OUT, 'secret-scan.json'), JSON.stringify(report, null, 2));
console.log(`[secret-scan] ${report.verdict}: ${filesScanned} files, ${archives.length} archives, ${hits.length} hit(s)`);
if (hits.length) {
  for (const hit of hits.slice(0, 10)) console.log(`  ! ${hit.kind} in ${hit.file}`);
}
process.exit(hits.length === 0 ? 0 : 1);
