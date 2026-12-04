const { Pool } = require('pg');

function createRepo(connectionString) {
  const pool = new Pool({ connectionString, max: 5 });
  const columns = 'id, name, department';
  return {
    async ping() {
      await pool.query('SELECT 1');
    },
    async list() {
      const { rows } = await pool.query(`SELECT ${columns} FROM employees ORDER BY id`);
      return rows;
    },
    async get(id) {
      const { rows } = await pool.query(`SELECT ${columns} FROM employees WHERE id = $1`, [id]);
      return rows[0] || null;
    },
    async create({ name, department }) {
      const { rows } = await pool.query(
        `INSERT INTO employees (name, department) VALUES ($1, $2) RETURNING ${columns}`,
        [name, department],
      );
      return rows[0];
    },
    close: () => pool.end(),
  };
}

module.exports = { createRepo };
