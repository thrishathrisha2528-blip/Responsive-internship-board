const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL must be configured before starting the API');
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

pool.on('error', error => {
  console.error(`Unexpected PostgreSQL pool error (${error.code || error.name})`);
});

module.exports = pool;
