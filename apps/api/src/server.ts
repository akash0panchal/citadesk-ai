import http, { type Server } from 'node:http';
import { createApp } from './app.js';
import { closeDatabases, connectDatabases } from './config/databases.js';
import { env } from './config/env.js';

async function bootstrap(): Promise<void> {
  await connectDatabases();

  const app = createApp();
  const server: Server = http.createServer(app);

  server.on('error', (err) => {
    console.error('[api] HTTP server error:', err);
    process.exit(1);
  });

  server.listen(env.PORT, () => {
    const addr = server.address();
    const bindInfo =
      typeof addr === 'string' ? addr : `${addr?.address ?? 'localhost'}:${addr?.port ?? env.PORT}`;
    console.info(
      `[api] CiteDesk AI API listening on http://localhost:${env.PORT} (${bindInfo}, ${env.NODE_ENV})`,
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.info(`[api] Received ${signal}, shutting down gracefully...`);

    server.close(async () => {
      await closeDatabases();
      process.exit(0);
    });

    setTimeout(() => {
      console.error('[api] Forced shutdown after timeout');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

bootstrap().catch((err) => {
  console.error('[api] Fatal startup error:', err);
  process.exit(1);
});
