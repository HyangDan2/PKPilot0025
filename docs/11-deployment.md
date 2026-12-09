# Deployment manual

## Artifact

`npm run build` produces a static `dist/` that must be served from a sub-path:

```
https://<host>/PKPilot0025/
```

`vite.config.ts` sets `base: '/PKPilot0025/'`; every asset URL is absolute under
that base. Serving at the domain root will 404 the assets unless `base` is
changed.

## GitHub Pages

1. Create `HyangDan2/PKPilot0025` (public).
2. Push the `beta` branch.
3. Settings → Pages → **Source: GitHub Actions**.
4. The workflow `.github/workflows/pages.yml` runs on push to `beta`/`main`:
   checkout → Node 22 → `npm ci` → typecheck → unit/integration → build → upload
   `dist/` → deploy.
5. Expected URL: `https://hyangdan2.github.io/PKPilot0025/`.

The workflow does **not** run Playwright; browser E2E belongs to a host with
browsers installed. The build job fails the deployment if typecheck or tests
fail.

## Local production check

```bash
npm run build
node scripts/serve.mjs dist 4173 /PKPilot0025/
node scripts/smoke-local.mjs        # serves its own port, checks every route
```

Expected: 200 for `/`, `/app/`, `/docs/`, `/report/`, `/qa/`, `/benchmark/`;
404 for an unknown path.

## Deployed smoke (S20)

```bash
node scripts/smoke-deployed.mjs https://hyangdan2.github.io/PKPilot0025/
```

Checks every route for 200, no console/page errors, and the branded 404. Output:
`docs/qa/deployed-smoke.json`. Run it after the first deployment and after every
release; a failing result means roll back or withdraw.

## Rollback

- **Bad artifact**: re-run the workflow from the previous good commit
  (`workflow_dispatch` on that SHA) or revert the merge and push.
- **First deployment with a defect**: withdraw the Pages site rather than leave
  it live; the release is not public until it passes S20.
- **Service worker**: bump `VERSION` in `public/sw.js` with each release so old
  caches are removed on activate.

## Headers and caching

Pages serves static files with its defaults. Hashed assets under `/assets/` are
immutable; HTML should not be cached long. If a custom host is used, add:

```
/assets/*  Cache-Control: public, max-age=31536000, immutable
/*.html    Cache-Control: public, max-age=0, must-revalidate
/sw.js     Cache-Control: no-cache
```

## Environment

There are no build-time secrets or environment variables. The provider key is
entered at runtime and never bundled. Do not add a `.env` with a key; the secret
scan fails on published artifacts.

## Custom domain

If a domain is added, keep the `/PKPilot0025/` base or change `base` and rebuild.
Update `RELEASE_MANIFEST.json` URLs and the landing canonical link accordingly.

## Status of this release

The repository does not exist yet, so no deployment has run. The workflow,
build, local smoke and deployed smoke script are ready; the remaining step is an
owner action (create repo, grant write access, enable Pages).
