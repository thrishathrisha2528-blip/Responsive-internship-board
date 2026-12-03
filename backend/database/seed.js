const fs = require('node:fs');
const path = require('node:path');
const pool = require('./connection');
const withTransaction = require('./transaction');
const logger = require('../logger');

const seedRecords = [
  {
    id: 'INT-101',
    title: 'Frontend Intern',
    domain: 'Full Stack Development',
    mode: 'Remote',
    location: 'India',
    skills: ['HTML', 'CSS', 'JavaScript'],
    openings: 3
  },
  {
    id: 'INT-102',
    title: 'API Engineering Intern',
    domain: 'Full Stack Development',
    mode: 'Hybrid',
    location: 'Pune',
    skills: ['Node.js', 'SQL', 'Testing'],
    openings: 2
  },
  {
    id: 'INT-103',
    title: 'UI/UX Intern',
    domain: 'UI/UX',
    mode: 'Remote',
    location: 'India',
    skills: ['Figma', 'Research', 'Accessibility'],
    openings: 1
  },
  {
    id: 'INT-104',
    title: 'Data Analyst Intern',
    domain: 'Data Analytics',
    mode: 'On-site',
    location: 'Bengaluru',
    skills: ['Excel', 'SQL', 'Data visualisation'],
    openings: 2
  },
  {
    id: 'INT-105',
    title: 'Security Operations Intern',
    domain: 'Cyber Security',
    mode: 'Remote',
    location: 'India',
    skills: ['Linux', 'Logs', 'Networking'],
    openings: 1
  }
];

async function seedInternships(client) {
  let inserted = 0;
  for (const record of seedRecords) {
    const result = await client.query(`
      INSERT INTO internships (id, title, domain, mode, location, skills, openings)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
      ON CONFLICT (id) DO NOTHING
    `, [
      record.id,
      record.title,
      record.domain,
      record.mode,
      record.location,
      JSON.stringify(record.skills),
      record.openings
    ]);
    inserted += result.rowCount;
  }
  return inserted;
}

async function initializeDatabase() {
  return withTransaction(async client => {
    const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await client.query(schema);
    const inserted = await seedInternships(client);
    const total = await client.query('SELECT COUNT(*) AS count FROM internships');
    return { inserted, total: Number(total.rows[0].count) };
  });
}

if (require.main === module) {
  initializeDatabase()
    .then(({ inserted, total }) => {
      logger.info('database.initialized', { inserted, total });
      return pool.end();
    })
    .catch(async error => {
      logger.error('database.initialization.failed', {
        errorName: error.name || 'Error',
        errorCode: error.code
      });
      process.exitCode = 1;
      try {
        await pool.end();
      } catch (closeError) {
        logger.error('database.pool.close_failed', {
          errorName: closeError.name || 'Error',
          errorCode: closeError.code
        });
      }
    });
}

module.exports = { initializeDatabase, seedInternships };
