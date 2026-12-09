/**
 * Browser launch settings for this QA container.
 *
 * The container has no root and no apt, so Playwright's host validation fails
 * even though the browsers can run when the extracted shared libraries in
 * /workspace/.libs are on LD_LIBRARY_PATH. These paths are QA-environment
 * details only; they are recorded in docs/qa/environment.json.
 */
import { existsSync } from 'node:fs';

process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS ??= '1';
const libs = ['/workspace/.libs', '/workspace/.libs/usr/lib/x86_64-linux-gnu'].filter((path) => existsSync(path));
if (libs.length) {
  process.env.LD_LIBRARY_PATH = [...libs, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':');
}

export const CHROMIUM_EXECUTABLE =
  process.env.PKP_CHROMIUM ??
  [
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell',
    '/workspace/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell',
  ].find((path) => existsSync(path));

export const FIREFOX_EXECUTABLE =
  process.env.PKP_FIREFOX ?? ['/workspace/.cache/ms-playwright/firefox-1495/firefox/firefox'].find((path) => existsSync(path));

export const WEBKIT_EXECUTABLE =
  process.env.PKP_WEBKIT ??
  ['/workspace/.cache/ms-playwright/webkit-2388/pw_run.sh', '/workspace/.cache/ms-playwright/webkit-2370/pw_run.sh'].find((path) =>
    existsSync(path),
  );

export const LAUNCH_ARGS = ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'];

export function launchConfig(kind) {
  if (kind === 'chromium') return { executablePath: CHROMIUM_EXECUTABLE, args: LAUNCH_ARGS };
  if (kind === 'firefox') return { executablePath: FIREFOX_EXECUTABLE };
  if (kind === 'webkit') return { executablePath: WEBKIT_EXECUTABLE };
  return {};
}
