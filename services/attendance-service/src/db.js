const { Pool } = require('pg');

function createRepo(connectionString) {
  const pool = new Pool({ connectionString, max: 5 });
  return {
    async ping() {
      await pool.query('SELECT 1');
    },
    async checkIn(employeeId) {
      const { rows } = await pool.query(
        'INSERT INTO attendance (employee_id) VALUES ($1) RETURNING id, employee_id, checked_in_at',
        [employeeId],
      );
      return rows[0];
    },
    async listByEmployee(employeeId) {
      const { rows } = await pool.query(
        'SELECT id, employee_id, checked_in_at FROM attendance WHERE employee_id = $1 ORDER BY checked_in_at DESC LIMIT 30',
        [employeeId],
      );
      return rows;
    },
    close: () => pool.end(),
  };
}

module.exports = { createRepo };
