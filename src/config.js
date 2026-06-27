require("dotenv").config();

module.exports = {
  apiPort: Number(process.env.API_PORT || 3000),
  databaseUrl:
    process.env.DATABASE_URL ||
    "postgres://async_lab:async_lab@localhost:5432/async_lab",
  redisUrl: process.env.REDIS_URL || "redis://localhost:6379",
  cronIntervalMs: Number(process.env.CRON_INTERVAL_MS || 10000),
  advisoryLocksEnabled:
    String(process.env.ADVISORY_LOCKS_ENABLED || "true").toLowerCase() ===
    "true",
  queueConcurrency: Number(process.env.QUEUE_CONCURRENCY || 3),
  workerId:
    process.env.WORKER_ID ||
    `${process.env.npm_lifecycle_event || "worker"}-${process.pid}`,
  benchmarkJobCount: Number(process.env.BENCHMARK_JOB_COUNT || 100),
  apiBaseUrl: process.env.API_BASE_URL || "http://localhost:3000"
};
