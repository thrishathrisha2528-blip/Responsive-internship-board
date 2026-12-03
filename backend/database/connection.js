const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { Pool } = require('pg');
const logger = require('../logger');

if (!process.env.DATABASE_URL) {
  logger.error('database.configuration.failed', {
    reason: 'DATABASE_URL is not configured'
  });
  throw new Error('DATABASE_URL must be configured before starting the API');
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

pool.on('error', error => {
  logger.error('database.pool.error', {
    errorName: error.name || 'Error',
    errorCode: error.code
  });
});

module.exports = pool;
