const app = require('./app');
const pool = require('./database/connection');
const { initializeDatabase } = require('./database/seed');

const port = Number(process.env.PORT) || 3000;

async function startServer() {
  const { inserted, total } = await initializeDatabase();
  console.log(`Database initialized: ${inserted} internships inserted, ${total} present.`);

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`InternHub API listening on port ${port}`);
  });

  server.on('error', error => {
    console.error(`Unable to start InternHub API (${error.code || error.name})`);
    process.exitCode = 1;
  });
}

startServer().catch(error => {
  console.error(`Unable to initialize InternHub API (${error.code || error.name})`);
  process.exitCode = 1;
  pool.end();
});
