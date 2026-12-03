const pool = require('./connection');
const logger = require('../logger');

async function withTransaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      logger.error('database.transaction.rollback_failed', {
        errorName: rollbackError.name || 'Error',
        errorCode: rollbackError.code
      });
    }
    throw error;
  } finally {
    client.release();
  }
}

module.exports = withTransaction;
