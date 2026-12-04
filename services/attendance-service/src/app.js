const http = require('http');

const MAX_BODY_BYTES = 10000;

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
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

// repo:      { ping, checkIn(employeeId), listByEmployee(employeeId) }   (PostgreSQL)
// employees: { get(id) } -> employee or null; throws when employee-service is unreachable
function createApp({ repo, employees, env = process.env }) {
  async function handle(req, res) {
    const { pathname } = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && pathname === '/health') {
      try {
        await repo.ping();
      } catch {
        return send(res, 503, { status: 'degraded', service: 'attendance-service', db: 'down' });
      }
      return send(res, 200, { status: 'ok', service: 'attendance-service', db: 'up', env: env.APP_ENV || 'unset' });
    }

    if (req.method === 'POST' && pathname === '/api/attendance/check-in') {
      const body = await readJson(req);
      const employeeId = Number(body.employeeId);
      if (!Number.isInteger(employeeId) || employeeId <= 0) {
        return send(res, 400, { error: 'employeeId must be a positive integer' });
      }
      let employee;
      try {
        employee = await employees.get(employeeId);
      } catch {
        return send(res, 502, { error: 'employee-service unavailable' });
      }
      if (!employee) return send(res, 404, { error: 'Employee not found' });
      const record = await repo.checkIn(employeeId);
      return send(res, 201, { ...record, employee });
    }

    const history = pathname.match(/^\/api\/attendance\/(\d+)$/);
    if (req.method === 'GET' && history) {
      return send(res, 200, await repo.listByEmployee(Number(history[1])));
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
