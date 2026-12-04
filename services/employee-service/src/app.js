const http = require('http');

const CACHE_KEY = 'employees:all';
const CACHE_TTL_SECONDS = 30;
const MAX_BODY_BYTES = 10000;

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > MAX_BODY_BYTES) {
        reject(httpError(413, 'Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(httpError(400, 'Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

// repo:  { ping, list, get, create }   (PostgreSQL in production)
// cache: { get, set, del }             (Redis in production, optional at runtime)
function createApp({ repo, cache, env = process.env }) {
  async function handle(req, res) {
    const { pathname } = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && pathname === '/health') {
      try {
        await repo.ping();
      } catch {
        return send(res, 503, { status: 'degraded', service: 'employee-service', db: 'down' });
      }
      return send(res, 200, {
        status: 'ok',
        service: 'employee-service',
        db: 'up',
        env: env.APP_ENV || 'unset',
        message: env.APP_MESSAGE || 'ENV FILE NOT LOADED',
      });
    }

    if (req.method === 'GET' && pathname === '/api/employees') {
      const cached = await cache.get(CACHE_KEY);
      if (cached) return send(res, 200, JSON.parse(cached), { 'X-Cache': 'HIT' });
      const list = await repo.list();
      await cache.set(CACHE_KEY, JSON.stringify(list), CACHE_TTL_SECONDS);
      return send(res, 200, list, { 'X-Cache': 'MISS' });
    }

    const byId = pathname.match(/^\/api\/employees\/(\d+)$/);
    if (req.method === 'GET' && byId) {
      const employee = await repo.get(Number(byId[1]));
      return employee ? send(res, 200, employee) : send(res, 404, { error: 'Employee not found' });
    }

    if (req.method === 'POST' && pathname === '/api/employees') {
      const body = await readJson(req);
      if (!body.name || !body.department) {
        return send(res, 400, { error: 'name and department are required' });
      }
      const created = await repo.create({ name: String(body.name), department: String(body.department) });
      await cache.del(CACHE_KEY);
      return send(res, 201, created);
    }

    return send(res, 404, { error: 'Not found' });
  }

  return http.createServer(async (req, res) => {
    try {
      await handle(req, res);
    } catch (err) {
      const status = err.status || 500;
      if (status === 500) console.error(err);
      send(res, status, { error: status === 500 ? 'Internal error' : err.message });
    }
  });
}

module.exports = { createApp };
