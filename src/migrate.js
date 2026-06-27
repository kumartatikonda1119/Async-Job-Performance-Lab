const { migrate, pool } = require("./db");

migrate()
  .then(async () => {
    console.log("database migration complete");
    await pool.end();
  })
  .catch(async (error) => {
    console.error(error);
    await pool.end();
    process.exit(1);
  });
