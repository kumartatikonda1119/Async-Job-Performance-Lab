const { Queue } = require("bullmq");
const IORedis = require("ioredis");
const { redisUrl } = require("./config");

const connection = new IORedis(redisUrl, {
  maxRetriesPerRequest: null
});

const exportQueue = new Queue("export-jobs", {
  connection,
  defaultJobOptions: {
    attempts: 4,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 1000,
    removeOnFail: 1000
  }
});

module.exports = { connection, exportQueue };
