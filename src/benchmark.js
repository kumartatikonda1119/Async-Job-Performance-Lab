const fs = require("fs/promises");
const path = require("path");
const { apiBaseUrl, benchmarkJobCount } = require("./config");
const { migrate, pool } = require("./db");
const { sleep } = require("./work");

async function postExport(type, index) {
  const response = await fetch(`${apiBaseUrl}/api/export`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type,
      priority: (index % 10) + 1,
      user_id: `benchmark-${type.toLowerCase()}-${Date.now()}-${index}`
    })
  });
  if (!response.ok) {
    throw new Error(`POST /api/export failed: ${response.status}`);
  }
  return response.json();
}

async function submitBatch(type) {
  const jobs = [];
  for (let i = 0; i < benchmarkJobCount; i += 1) {
    jobs.push(await postExport(type, i));
  }
  return jobs.map((job) => job.job_id);
}

async function waitForJobs(ids) {
  const deadline = Date.now() + 20 * 60 * 1000;
  while (Date.now() < deadline) {
    const result = await pool.query(
      `SELECT COUNT(*)::int AS remaining
         FROM jobs
        WHERE id = ANY($1::uuid[])
          AND (started_at IS NULL OR status IN ('PENDING', 'ACTIVE'))`,
      [ids]
    );
    if (result.rows[0].remaining === 0) return;
    await sleep(1000);
  }
  throw new Error(`timed out waiting for ${ids.length} jobs`);
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, index))];
}

async function statsFor(ids) {
  const result = await pool.query(
    `SELECT submitted_at, started_at, completed_at
       FROM jobs
      WHERE id = ANY($1::uuid[])
        AND started_at IS NOT NULL`,
    [ids]
  );

  const latencies = result.rows.map((row) => row.started_at - row.submitted_at);
  const completedTimes = result.rows
    .map((row) => row.completed_at)
    .filter(Boolean)
    .map(Number);
  const submittedTimes = result.rows.map((row) => Number(row.submitted_at));
  const durationMs =
    Math.max(...completedTimes) - Math.min(...submittedTimes) || 1;

  return {
    avg_latency_ms:
      latencies.reduce((sum, value) => sum + value, 0) / latencies.length,
    p95_latency_ms: percentile(latencies, 95),
    total_throughput_jobs_per_min: (result.rowCount / durationMs) * 60000
  };
}

async function runFor(type) {
  console.log(`submitting ${benchmarkJobCount} ${type} jobs`);
  const ids = await submitBatch(type);
  await waitForJobs(ids);
  return statsFor(ids);
}

async function main() {
  await migrate();
  const cronStats = await runFor("CRON");
  const queueStats = await runFor("QUEUE");

  const output = {
    cron_stats: cronStats,
    queue_stats: queueStats
  };

  const outputPath = path.join(process.cwd(), "output", "benchmarking.json");
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`);
  console.log(JSON.stringify(output, null, 2));
  await pool.end();
}

main().catch(async (error) => {
  console.error(error);
  await pool.end();
  process.exit(1);
});
