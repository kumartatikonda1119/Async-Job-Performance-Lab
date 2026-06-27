const { Pool } = require("pg");
const { databaseUrl } = require("./config");

const pool = new Pool({ connectionString: databaseUrl });

async function migrate() {
  await pool.query(`
    CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

    CREATE TABLE IF NOT EXISTS jobs (
      id UUID PRIMARY KEY,
      type VARCHAR(10) NOT NULL CHECK (type IN ('CRON', 'QUEUE')),
      priority INT NOT NULL DEFAULT 10 CHECK (priority BETWEEN 1 AND 10),
      status VARCHAR(10) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'ACTIVE', 'DONE', 'FAILED')),
      submitted_at BIGINT NOT NULL,
      started_at BIGINT NULL,
      completed_at BIGINT NULL,
      worker_id VARCHAR(128) NULL,
      attempts INT NOT NULL DEFAULT 0,
      user_id VARCHAR(128) NULL,
      last_error TEXT NULL
    );

    CREATE TABLE IF NOT EXISTS execution_logs (
      id BIGSERIAL PRIMARY KEY,
      job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      worker_id VARCHAR(128) NOT NULL,
      strategy VARCHAR(10) NOT NULL,
      event VARCHAR(32) NOT NULL,
      created_at BIGINT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_jobs_pending_cron
      ON jobs (priority ASC, submitted_at ASC)
      WHERE status = 'PENDING' AND type = 'CRON';

    CREATE INDEX IF NOT EXISTS idx_jobs_benchmark
      ON jobs (type, submitted_at, started_at, completed_at);

    CREATE UNIQUE INDEX IF NOT EXISTS idx_execution_once_started
      ON execution_logs(job_id)
      WHERE event = 'STARTED';
  `);
}

async function createJob({ id, type, priority = 10, userId = null }) {
  const submittedAt = Date.now();
  const result = await pool.query(
    `INSERT INTO jobs (id, type, priority, status, submitted_at, user_id)
     VALUES ($1, $2, $3, 'PENDING', $4, $5)
     RETURNING id, status, type, priority, submitted_at`,
    [id, type, priority, submittedAt, userId]
  );
  return result.rows[0];
}

async function startJob(client, { id, workerId, strategy }) {
  const now = Date.now();
  const result = await client.query(
    `UPDATE jobs
       SET status = 'ACTIVE',
           started_at = COALESCE(started_at, $2),
           worker_id = $3,
           attempts = attempts + 1,
           last_error = NULL
     WHERE id = $1 AND status IN ('PENDING', 'ACTIVE')
     RETURNING *`,
    [id, now, workerId]
  );

  if (!result.rowCount) return null;

  await client.query(
    `INSERT INTO execution_logs (job_id, worker_id, strategy, event, created_at)
     VALUES ($1, $2, $3, 'STARTED', $4)
     ON CONFLICT DO NOTHING`,
    [id, workerId, strategy, now]
  );

  return result.rows[0];
}

async function completeJob(client, { id, workerId, strategy }) {
  const now = Date.now();
  const result = await client.query(
    `UPDATE jobs
       SET status = 'DONE', completed_at = $2, worker_id = $3
     WHERE id = $1
     RETURNING *`,
    [id, now, workerId]
  );
  await client.query(
    `INSERT INTO execution_logs (job_id, worker_id, strategy, event, created_at)
     VALUES ($1, $2, $3, 'DONE', $4)`,
    [id, workerId, strategy, now]
  );
  return result.rows[0];
}

async function failJob(client, { id, workerId, strategy, error }) {
  const now = Date.now();
  const result = await client.query(
    `UPDATE jobs
       SET status = 'FAILED', completed_at = $2, worker_id = $3, last_error = $4
     WHERE id = $1
     RETURNING *`,
    [id, now, workerId, error]
  );
  await client.query(
    `INSERT INTO execution_logs (job_id, worker_id, strategy, event, created_at)
     VALUES ($1, $2, $3, 'FAILED', $4)`,
    [id, workerId, strategy, now]
  );
  return result.rows[0];
}

module.exports = {
  pool,
  migrate,
  createJob,
  startJob,
  completeJob,
  failJob
};
