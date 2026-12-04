const { createApp } = require('./app');
const { createRepo } = require('./db');
const { createCache } = require('./cache');

const port = Number(process.env.PORT) || 3000;
const repo = createRepo(process.env.DATABASE_URL);
const cache = createCache(process.env.REDIS_URL);

const server = createApp({ repo, cache }).listen(port, () =>
  console.log(`employee-service listening on ${port}`),
);

// Graceful shutdown so redeploys don't drop in-flight requests
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`${signal} received, shutting down`);
    server.close(async () => {
      await Promise.all([repo.close(), cache.close()]);
      process.exit(0);
    });
  });
}
