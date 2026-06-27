const {
  advisoryLocksEnabled,
  cronIntervalMs,
  workerId
} = require("./config");
const { pool, migrate, startJob, completeJob, failJob } = require("./db");
const { simulateReportWork } = require("./work");

async function tryLock(client, jobId) {
  if (!advisoryLocksEnabled) return true;
  const result = await client.query(
    "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked",
    [jobId]
  );
  return result.rows[0].locked;
}

async function unlock(client, jobId) {
  if (!advisoryLocksEnabled) return;
  await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [
    jobId
  ]);
}

async function processJob(job) {
  const client = await pool.connect();
  let locked = false;
  try {
    locked = await tryLock(client, job.id);
    if (!locked) {
      console.log(`cron skipped locked job=${job.id}`);
      return;
    }

    const started = await startJob(client, {
      id: job.id,
      workerId,
      strategy: "CRON"
    });
    if (!started || started.status === "DONE") return;

    console.log(`cron started job=${job.id} priority=${job.priority}`);
    await simulateReportWork();
    await completeJob(client, { id: job.id, workerId, strategy: "CRON" });
    console.log(`cron completed job=${job.id}`);
  } catch (error) {
    console.error(`cron failed job=${job.id}`, error);
    await failJob(client, {
      id: job.id,
      workerId,
      strategy: "CRON",
      error: error.message
    });
  } finally {
    if (locked) await unlock(client, job.id);
    client.release();
  }
}

async function tick() {
  const result = await pool.query(
    `SELECT id, priority
       FROM jobs
      WHERE type = 'CRON' AND status = 'PENDING'
      ORDER BY priority ASC, submitted_at ASC`
  );

  if (result.rowCount) {
    console.log(`cron found ${result.rowCount} pending job(s)`);
  }

  for (const job of result.rows) {
    await processJob(job);
  }
}

async function main() {
  await migrate();
  console.log(
    `cron worker=${workerId} interval=${cronIntervalMs}ms advisoryLocks=${advisoryLocksEnabled}`
  );
  await tick();
  setInterval(() => {
    tick().catch((error) => console.error("cron tick failed", error));
  }, cronIntervalMs);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
