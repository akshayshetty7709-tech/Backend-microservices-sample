const { createApp } = require('./app');
const { createRepo } = require('./db');
const { createEmployeeClient } = require('./employeeClient');

const port = Number(process.env.PORT) || 3001;
const repo = createRepo(process.env.DATABASE_URL);
const employees = createEmployeeClient(process.env.EMPLOYEE_SERVICE_URL || 'http://employee-service:3000');

const server = createApp({ repo, employees }).listen(port, () =>
  console.log(`attendance-service listening on ${port}`),
);

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`${signal} received, shutting down`);
    server.close(async () => {
      await repo.close();
      process.exit(0);
    });
  });
}
