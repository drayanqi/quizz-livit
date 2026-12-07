import { buildApp } from './app.ts';
import { initLogger, logError, logInfo } from './logger.ts';

const port = Number(process.env.PORT ?? 3000);
const dataDir = process.env.DATA_DIR ?? './data';
const adminPassword = process.env.ADMIN_PASSWORD;

if (!adminPassword) {
  console.error('ADMIN_PASSWORD environment variable is required.');
  process.exit(1);
}

// Availability beats purity on event night: an unhandled rejection is logged
// (and so is an uncaught exception) instead of silently killing the container.
initLogger([adminPassword]);
process.on('unhandledRejection', (reason) => logError('unhandled rejection', reason));
process.on('uncaughtException', (err) => logError('uncaught exception', err));

const app = await buildApp({ dataDir, adminPassword });

await app.listen({ port, host: '0.0.0.0' });
logInfo('server listening', { port });
