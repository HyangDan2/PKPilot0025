import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.zip': 'application/zip',
  '.csv': 'text/csv; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

/**
 * Serve a built tree exactly as GitHub Pages does for a project site:
 * everything lives under /<base>/ and unknown routes fall back to 404.html.
 */
export function startStaticServer({ root, port = 0, base = '/PKPilot0025/' } = {}) {
  const rootDir = resolve(root);
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname === '/' || url.pathname === normalizedBase.slice(0, -1)) {
        res.writeHead(302, { Location: normalizedBase });
        res.end();
        return;
      }
      if (!url.pathname.startsWith(normalizedBase)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found — this server hosts the site under ' + normalizedBase);
        return;
      }
      let relative = decodeURIComponent(url.pathname.slice(normalizedBase.length));
      if (relative.endsWith('/') || relative === '') relative += 'index.html';
      const filePath = normalize(join(rootDir, relative));
      if (!filePath.startsWith(rootDir + sep) && filePath !== rootDir) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      let target = filePath;
      try {
        const info = await stat(target);
        if (info.isDirectory()) target = join(target, 'index.html');
      } catch {
        target = join(rootDir, '404.html');
        try {
          const notFound = await readFile(target);
          res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(notFound);
        } catch {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
        }
        return;
      }
      const data = await readFile(target);
      const type = MIME[extname(target).toLowerCase()] ?? 'application/octet-stream';
      const headers = {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'Service-Worker-Allowed': normalizedBase,
      };
      res.writeHead(200, headers);
      res.end(data);
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`Server error: ${error?.message ?? error}`);
    }
  });

  return new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      const actualPort = typeof address === 'object' && address ? address.port : port;
      resolvePromise({
        server,
        port: actualPort,
        origin: `http://127.0.0.1:${actualPort}`,
        base: normalizedBase,
        url: `http://127.0.0.1:${actualPort}${normalizedBase}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}
