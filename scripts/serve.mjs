import { startStaticServer } from './static-server.mjs';

const root = process.argv[2] ?? 'dist';
const port = Number(process.argv[3] ?? 4173);
const base = process.argv[4] ?? '/PKPilot0025/';

const server = await startStaticServer({ root, port, base });
console.log(`serving ${root} at ${server.url}`);
const shutdown = async () => {
  await server.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
