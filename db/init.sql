-- Runs once, when the Postgres volume is first created.
-- (Schema changes after that need a migration; see docs/PIPELINE.md.)
CREATE TABLE IF NOT EXISTS employees (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  department TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attendance (
  id            SERIAL PRIMARY KEY,
  employee_id   INTEGER NOT NULL REFERENCES employees(id),
  checked_in_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_attendance_employee ON attendance (employee_id, checked_in_at DESC);

INSERT INTO employees (name, department) VALUES
  ('Asha Rao', 'Engineering'),
  ('Vikram Shah', 'HR');
