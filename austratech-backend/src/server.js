import { createApp } from './app.js';
import { config } from './config/index.js';
import { logger } from './core/logger.js';
import { connectDB, disconnectDB } from './db/connection.js';
import { contentTypeDefinitions } from './modules/content-types/definitions/index.js';
import { detectDrift } from './modules/content-types/sync.service.js';

async function main() {
  await connectDB();
  try {
    const { drift, missingFromCode } = await detectDrift(contentTypeDefinitions);
    if (drift.length || missingFromCode.length) {
      logger.warn({ drift, missingFromCode }, 'Content types differ from the database registry. Run `npm run types:sync` as part of deployment.');
    }
  } catch (err) {
    logger.error({ err }, 'Content type drift check failed');
  }
  const app = createApp();
  const server = app.listen(config.port, () =>
    logger.info(`API listening on :${config.port} (${config.env}) at ${config.apiPrefix}`),
  );

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref(); // force exit if connections hang
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled rejection');
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  process.exit(1);
});

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});
