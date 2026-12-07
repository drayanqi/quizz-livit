import { buildApp } from './app.ts';

const port = Number(process.env.PORT ?? 3000);
const dataDir = process.env.DATA_DIR ?? './data';
const adminPassword = process.env.ADMIN_PASSWORD;

if (!adminPassword) {
  console.error('ADMIN_PASSWORD environment variable is required.');
  process.exit(1);
}

const app = await buildApp({ dataDir, adminPassword });

await app.listen({ port, host: '0.0.0.0' });
