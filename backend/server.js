const app = require('./app');
const pool = require('./database/connection');
const { initializeDatabase } = require('./database/seed');
const logger = require('./logger');

const port = Number(process.env.PORT) || 3000;
let server;
let shuttingDown = false;

async function startServer() {
  const { inserted, total } = await initializeDatabase();
  logger.info('database.initialized', { inserted, total });

  server = app.listen(port, '0.0.0.0', () => {
    logger.info('server.started', { port });
  });

  server.on('error', error => {
    logger.error('server.listen.failed', {
      errorName: error.name || 'Error',
      errorCode: error.code
    });
    process.exitCode = 1;
    void shutdown('server_error');
  });
}

async function shutdown(reason) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  logger.info('server.shutdown.started', { reason });

  let shutdownFailed = false;
  try {
    if (server && server.listening) {
      await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
      });
    }
  } catch (error) {
    logger.error('server.shutdown.failed', {
      reason,
      phase: 'http',
      errorName: error.name || 'Error',
      errorCode: error.code
    });
    shutdownFailed = true;
  }

  try {
    await pool.end();
  } catch (error) {
    logger.error('server.shutdown.failed', {
      reason,
      phase: 'database',
      errorName: error.name || 'Error',
      errorCode: error.code
    });
    shutdownFailed = true;
  }

  if (shutdownFailed) {
    process.exitCode = 1;
  } else {
    logger.info('server.shutdown.completed', { reason });
  }
}

process.once('SIGINT', () => {
  void shutdown('SIGINT');
});
process.once('SIGTERM', () => {
  void shutdown('SIGTERM');
});

startServer().catch(error => {
  logger.error('database.initialization.failed', {
    errorName: error.name || 'Error',
    errorCode: error.code
  });
  process.exitCode = 1;
  void pool.end().catch(closeError => {
    logger.error('database.pool.close_failed', {
      errorName: closeError.name || 'Error',
      errorCode: closeError.code
    });
  });
});
