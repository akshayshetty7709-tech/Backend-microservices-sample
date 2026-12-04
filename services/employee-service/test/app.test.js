const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app');

function fakes() {
  const rows = [
    { id: 1, name: 'Asha Rao', department: 'Engineering' },
    { id: 2, name: 'Vikram Shah', department: 'HR' },
  ];
  const store = new Map();
  const calls = { list: 0 };
  return {
    calls,
    store,
    repo: {
      ping: async () => {},
      list: async () => { calls.list += 1; return rows; },
      get: async (id) => rows.find((r) => r.id === id) || null,
      create: async (e) => ({ id: 3, ...e }),
    },
    cache: {
      get: async (k) => store.get(k) || null,
      set: async (k, v) => { store.set(k, v); },
      del: async (k) => { store.delete(k); },
    },
  };
}

async function withServer(deps, fn) {
  const server = createApp({ ...deps, env: { APP_ENV: 'test', APP_MESSAGE: 'hi' } }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    server.close();
  }
}

test('health reports db up and env values', async () => {
  const f = fakes();
  await withServer(f, async (base) => {
    const body = await (await fetch(`${base}/health`)).json();
    assert.deepStrictEqual(
      { status: body.status, db: body.db, env: body.env, message: body.message },
      { status: 'ok', db: 'up', env: 'test', message: 'hi' },
    );
  });
});

test('health returns 503 when the database is down', async () => {
  const f = fakes();
  f.repo.ping = async () => { throw new Error('down'); };
  await withServer(f, async (base) => {
    const res = await fetch(`${base}/health`);
    assert.strictEqual(res.status, 503);
  });
});

test('list uses cache after the first request', async () => {
  const f = fakes();
  await withServer(f, async (base) => {
    const first = await fetch(`${base}/api/employees`);
    assert.strictEqual(first.headers.get('x-cache'), 'MISS');
    assert.strictEqual((await first.json()).length, 2);
    const second = await fetch(`${base}/api/employees`);
    assert.strictEqual(second.headers.get('x-cache'), 'HIT');
    assert.strictEqual(f.calls.list, 1);
  });
});

test('get by id returns the employee or 404', async () => {
  await withServer(fakes(), async (base) => {
    assert.strictEqual((await (await fetch(`${base}/api/employees/2`)).json()).name, 'Vikram Shah');
    assert.strictEqual((await fetch(`${base}/api/employees/99`)).status, 404);
  });
});

test('create validates input and invalidates the cache', async () => {
  const f = fakes();
  await withServer(f, async (base) => {
    await fetch(`${base}/api/employees`); // warm cache
    assert.strictEqual(f.store.size, 1);

    const bad = await fetch(`${base}/api/employees`, { method: 'POST', body: JSON.stringify({ name: 'x' }) });
    assert.strictEqual(bad.status, 400);

    const invalid = await fetch(`${base}/api/employees`, { method: 'POST', body: '{nope' });
    assert.strictEqual(invalid.status, 400);

    const ok = await fetch(`${base}/api/employees`, {
      method: 'POST',
      body: JSON.stringify({ name: 'Meera', department: 'Finance' }),
    });
    assert.strictEqual(ok.status, 201);
    assert.strictEqual((await ok.json()).id, 3);
    assert.strictEqual(f.store.size, 0);
  });
});

test('unknown route is 404 and repo errors are 500', async () => {
  const f = fakes();
  f.repo.list = async () => { throw new Error('boom'); };
  const originalError = console.error;
  console.error = () => {};
  try {
    await withServer(f, async (base) => {
      assert.strictEqual((await fetch(`${base}/nope`)).status, 404);
      assert.strictEqual((await fetch(`${base}/api/employees`)).status, 500);
    });
  } finally {
    console.error = originalError;
  }
});
