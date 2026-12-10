/**
 * Builds the release manifest, integration manifest and ZIP package from the
 * files that actually exist. Every hash is computed, not copied.
 */
import { readFile, writeFile, readdir, stat, mkdir, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { zipSync, strToU8 } from 'fflate';

const root = process.cwd();
const release = JSON.parse(await readFile('src/data/release.json', 'utf8'));
const qa = JSON.parse(await readFile('src/data/qa.json', 'utf8'));
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
let liveSmoke = null;
try {
  liveSmoke = JSON.parse(await readFile('docs/qa/live-smoke.json', 'utf8'));
} catch {
  liveSmoke = null;
}

const git = (args, fallback = '') => {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
  } catch {
    return fallback;
  }
};
const commit = process.env.GIT_COMMIT ?? git(['rev-parse', '--short', 'HEAD'], 'working-tree');
const dirty = git(['status', '--porcelain'], '').length > 0;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function walk(dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path, out);
    else out.push(path);
  }
  return out;
}

const rootDocs = ['README.md', 'ARCHITECTURE.md', 'USER_GUIDE.md', 'DEVELOPER_GUIDE.md', 'SECURITY.md', 'QA_REPORT.md', 'ENGINEERING_REPORT.md', 'KNOWN_LIMITATIONS.md', 'CLOSURE_REPORT.md', 'CHANGELOG.md', 'LICENSE', 'package.json', 'CODE_AUDIT_REPORT.md', 'CODE_AUDIT_FINDINGS.json', 'EXECUTION_PARITY_REPORT.md', 'MOCK_MODE_SPEC.md', 'MOCK_QA_REPORT.md'];
const artifacts = [];
for (const file of [...rootDocs, ...(await walk('docs')), ...(await walk('dist'))]) {
  const bytes = await readFile(file);
  artifacts.push({ path: file, bytes: bytes.length, sha256: sha(bytes) });
}
artifacts.sort((a, b) => a.path.localeCompare(b.path));

const publicArtifacts = artifacts.filter((item) => !item.path.startsWith('dist/'));
const manifest = {
  product: 'Rúna',
  code: 'PKPilot0025',
  version: release.version,
  date: release.date,
  generatedAt: new Date().toISOString(),
  commit,
  builtFrom: commit,
  workingTreeDirty: dirty,
  license: 'MIT',
  repository: release.repository,
  repositoryStatus: liveSmoke?.status === 'PASS' ? `published — ${liveSmoke.url} (live smoke ${liveSmoke.generatedAt})` : 'repository exists; Pages deployment not verified',
  routes: {
    landing: '/PKPilot0025/',
    app: '/PKPilot0025/app/',
    docs: '/PKPilot0025/docs/',
    engineering: '/PKPilot0025/report/',
    qa: '/PKPilot0025/qa/',
    benchmark: '/PKPilot0025/benchmark/',
  },
  checks: {
    qa: qa.totals,
    realLlm: JSON.parse(await readFile('docs/qa/real-llm.json', 'utf8')).status,
    blocked: qa.checks.filter((check) => check.status === 'BLOCKED').map((check) => check.id),
  },
  artifacts: publicArtifacts,
  dist: artifacts.filter((item) => item.path.startsWith('dist/')),
  artifactCount: artifacts.length,
};

// Release ZIP: dist, docs, root documents, manifests.
const entries = {};
for (const file of [...(await walk('dist')), ...(await walk('docs')), ...rootDocs]) {
  entries[file] = new Uint8Array(await readFile(file));
}
entries['README.md'] = new Uint8Array(await readFile('README.md'));
const integration = {
  product: 'Rúna',
  code: 'PKPilot0025',
  version: release.version,
  basePath: '/PKPilot0025/',
  stack: {
    runtime: pkg.dependencies['@langchain/langgraph'],
    core: pkg.dependencies['@langchain/core'],
    checkpointer: pkg.dependencies['@langchain/langgraph-checkpoint'],
    react: pkg.dependencies.react,
    vite: pkg.devDependencies.vite,
    zod: pkg.dependencies.zod,
    storage: 'IndexedDB (database "runa", version 1)',
    provider: 'OpenAI-compatible /chat/completions, SSE',
  },
  routes: Object.values(manifest.routes),
  branding: {
    hd2labMark: 'public/brand/hd2lab-favicon-official.svg (official, unmodified)',
    hd2labSource: 'HyangDan2/HyangDan2.github.io @9ae4fd942b54000d1a978d208b5abe973d32fbbe',
    tokensSource: 'HyangDan2/ApplicationHub css/style.css @e19d0a2a65605cb8b2f111a8816b65b68ec70044',
    runaMark: 'public/brand/runa-mark.svg (original)',
    contact: 'hyperdimensionaldesignlab@gmail.com',
  },
  limits: { maxUploadBytes: 5 * 1024 * 1024, maxImportFiles: 500, maxImportBytes: 50 * 1024 * 1024, traceEvents: 400 },
  evidence: {
    qa: 'docs/qa/',
    benchmarks: 'docs/benchmarks/',
    diagrams: 'docs/diagrams/',
    screenshots: 'docs/screenshots/',
    charts: 'docs/charts/',
  },
  releaseManifest: 'RELEASE_MANIFEST.json',
  generatedAt: manifest.generatedAt,
};
entries['integration_manifest.json'] = new Uint8Array(strToU8(JSON.stringify(integration, null, 2)));
const zip = zipSync(entries, { level: 6 });
await mkdir('release', { recursive: true });
const zipPath = `release/runa-pkpilot0025-v${release.version}.zip`;
await writeFile(zipPath, zip);
const zipSha = sha(zip);

manifest.package = { path: zipPath, bytes: zip.length, sha256: zipSha };
await writeFile('RELEASE_MANIFEST.json', JSON.stringify(manifest, null, 2));
await writeFile('integration_manifest.json', JSON.stringify(integration, null, 2));

const downloads = '/workspace/downloads/pkpilot0025-bna-01';
await mkdir(downloads, { recursive: true });
await copyFile(zipPath, `${downloads}/runa-pkpilot0025-v${release.version}.zip`);
console.log(`artifacts ${publicArtifacts.length}, dist ${manifest.dist.length}`);
console.log(`package ${zipPath} ${(zip.length / 1024 / 1024).toFixed(2)} MB sha256 ${zipSha.slice(0, 16)}…`);
console.log(`commit ${commit} dirty=${dirty}`);
