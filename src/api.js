const express = require("express");
const { randomUUID } = require("crypto");
const { ExpressAdapter } = require("@bull-board/express");
const { createBullBoard } = require("@bull-board/api");
const { BullMQAdapter } = require("@bull-board/api/bullMQAdapter");
const { apiPort } = require("./config");
const { migrate, createJob, pool } = require("./db");
const { exportQueue } = require("./queue");

function parseExportRequest(body) {
  const type = String(body.type || "").toUpperCase();
  const priority = body.priority == null ? 10 : Number(body.priority);

  if (!["CRON", "QUEUE"].includes(type)) {
    const error = new Error("type must be CRON or QUEUE");
    error.status = 400;
    throw error;
  }
  if (!Number.isInteger(priority) || priority < 1 || priority > 10) {
    const error = new Error("priority must be an integer from 1 to 10");
    error.status = 400;
    throw error;
  }

  return {
    type,
    priority,
    userId: body.user_id == null ? null : String(body.user_id)
  };
}

async function main() {
  await migrate();

  const app = express();
  app.use(express.json());

  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath("/admin/queues");
  createBullBoard({
    queues: [new BullMQAdapter(exportQueue)],
    serverAdapter
  });
  app.use("/admin/queues", serverAdapter.getRouter());

  app.get("/health", async (_req, res) => {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  });

  app.post("/api/export", async (req, res, next) => {
    try {
      const payload = parseExportRequest(req.body || {});
      const id = randomUUID();
      const job = await createJob({ id, ...payload });

      if (payload.type === "QUEUE") {
        await exportQueue.add(
          "export",
          { jobId: id, userId: payload.userId },
          { jobId: id, priority: payload.priority }
        );
      }

      res.status(201).json({
        job_id: job.id,
        status: job.status,
        type: job.type
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/jobs/:id", async (req, res, next) => {
    try {
      const result = await pool.query("SELECT * FROM jobs WHERE id = $1", [
        req.params.id
      ]);
      if (!result.rowCount) return res.status(404).json({ error: "not found" });
      res.json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  });

  app.use((error, _req, res, _next) => {
    res.status(error.status || 500).json({ error: error.message });
  });

  app.listen(apiPort, () => {
    console.log(`api listening on ${apiPort}`);
    console.log(`bull board available at /admin/queues`);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
