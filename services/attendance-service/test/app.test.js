const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app');

function deps() {
  const records = [];
  return {
    records,
    repo: {
      ping: async () => {},
      checkIn: async (employeeId) => {
        const r = { id: records.length + 1, employee_id: employeeId, checked_in_at: '2026-12-04T09:00:00Z' };
        records.push(r);
        return r;
      },
      listByEmployee: async (id) => records.filter((r) => r.employee_id === id),
    },
    employees: {
      get: async (id) => (id === 1 ? { id: 1, name: 'Asha Rao', department: 'Engineering' } : null),
    },
  };
}

async function withServer(d, fn) {
  const server = createApp({ ...d, env: { APP_ENV: 'test' } }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    server.close();
  }
}

const post = (url, body) => fetch(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

test('health ok and 503 when db is down', async () => {
  const d = deps();
  await withServer(d, async (base) => {
    assert.strictEqual((await (await fetch(`${base}/health`)).json()).service, 'attendance-service');
  });
  d.repo.ping = async () => { throw new Error('down'); };
  await withServer(d, async (base) => {
    assert.strictEqual((await fetch(`${base}/health`)).status, 503);
  });
});

test('check-in stores a record for a valid employee', async () => {
  const d = deps();
  await withServer(d, async (base) => {
    const res = await post(`${base}/api/attendance/check-in`, { employeeId: 1 });
    assert.strictEqual(res.status, 201);
    const body = await res.json();
    assert.strictEqual(body.employee.name, 'Asha Rao');
    assert.strictEqual(d.records.length, 1);

    const history = await (await fetch(`${base}/api/attendance/1`)).json();
    assert.strictEqual(history.length, 1);
  });
});

test('check-in rejects bad input, unknown employees and employee-service outages', async () => {
  const d = deps();
  await withServer(d, async (base) => {
    assert.strictEqual((await post(`${base}/api/attendance/check-in`, { employeeId: 'abc' })).status, 400);
    assert.strictEqual((await post(`${base}/api/attendance/check-in`, '{bad')).status, 400);
    assert.strictEqual((await post(`${base}/api/attendance/check-in`, { employeeId: 42 })).status, 404);
    assert.strictEqual(d.records.length, 0);
  });
  d.employees.get = async () => { throw new Error('connection refused'); };
  await withServer(d, async (base) => {
    assert.strictEqual((await post(`${base}/api/attendance/check-in`, { employeeId: 1 })).status, 502);
  });
});

test('unknown route is 404 and repo errors are 500', async () => {
  const d = deps();
  d.repo.listByEmployee = async () => { throw new Error('boom'); };
  const originalError = console.error;
  console.error = () => {};
  try {
    await withServer(d, async (base) => {
      assert.strictEqual((await fetch(`${base}/nope`)).status, 404);
      assert.strictEqual((await fetch(`${base}/api/attendance/1`)).status, 500);
    });
  } finally {
    console.error = originalError;
  }
});
