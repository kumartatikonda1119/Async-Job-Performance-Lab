const { Worker, QueueEvents } = require("bullmq");
const { workerId, queueConcurrency } = require("./config");
const { connection } = require("./queue");
const { pool, migrate, startJob, completeJob, failJob } = require("./db");
const { simulateReportWork } = require("./work");

function shouldFail(job) {
  return job.data.userId === "FORCE_FAIL" || Math.random() < 0.2;
}

async function processQueueJob(job) {
  const jobId = job.data.jobId;
  const client = await pool.connect();

  try {
    await startJob(client, { id: jobId, workerId, strategy: "QUEUE" });
    console.log(
      `queue started job=${jobId} bullAttempt=${job.attemptsMade + 1} priority=${job.opts.priority}`
    );

    await simulateReportWork();

    if (shouldFail(job)) {
      throw new Error("simulated queue worker failure");
    }

    await completeJob(client, { id: jobId, workerId, strategy: "QUEUE" });
    console.log(`queue completed job=${jobId}`);
  } catch (error) {
    const finalAttempt = job.attemptsMade + 1 >= job.opts.attempts;
    if (finalAttempt) {
      await failJob(client, {
        id: jobId,
        workerId,
        strategy: "QUEUE",
        error: error.message
      });
      console.error(`queue permanently failed job=${jobId}`, error);
    } else {
      await client.query(
        `UPDATE jobs
            SET status = 'PENDING', last_error = $2
          WHERE id = $1`,
        [jobId, error.message]
      );
      console.warn(`queue retry scheduled job=${jobId}: ${error.message}`);
    }
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  await migrate();

  const worker = new Worker("export-jobs", processQueueJob, {
    connection,
    concurrency: queueConcurrency,
    stalledInterval: 5000,
    lockDuration: 15000
  });

  const events = new QueueEvents("export-jobs", { connection });
  events.on("stalled", ({ jobId }) => {
    console.warn(`queue stalled job=${jobId}; BullMQ will re-enqueue it`);
  });
  worker.on("failed", (job, error) => {
    console.warn(`bullmq failed job=${job && job.id}: ${error.message}`);
  });

  console.log(`queue worker=${workerId} concurrency=${queueConcurrency}`);

  process.on("SIGTERM", async () => {
    await worker.close();
    await events.close();
    await connection.quit();
    await pool.end();
    process.exit(0);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
