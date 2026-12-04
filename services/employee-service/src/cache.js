const { createClient } = require('redis');

// The cache is an optimisation: if Redis is down, requests still succeed using the database.
function createCache(url) {
  const client = createClient({ url });
  client.on('error', (err) => console.error('redis error:', err.message));
  client.connect().catch(() => {
    /* reconnect is automatic; errors are logged by the 'error' handler */
  });

  return {
    async get(key) {
      try {
        return client.isReady ? await client.get(key) : null;
      } catch {
        return null; // treat cache errors as a miss
      }
    },
    async set(key, value, ttlSeconds) {
      try {
        if (client.isReady) await client.set(key, value, { EX: ttlSeconds });
      } catch {
        /* ignore: cache is best-effort */
      }
    },
    async del(key) {
      try {
        if (client.isReady) await client.del(key);
      } catch {
        /* ignore: cache is best-effort */
      }
    },
    close: () => client.quit().catch(() => undefined),
  };
}

module.exports = { createCache };
