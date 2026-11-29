const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, beforeEach, test } = require('node:test');
const Database = require('better-sqlite3');
const express = require('express');
const request = require('supertest');

const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'internhub-api-test-'));
const databasePath = path.join(temporaryDirectory, 'test.sqlite');
process.env.DATABASE_PATH = databasePath;
process.env.NODE_ENV = 'test';
process.env.APPLICATION_RATE_LIMIT_MAX = '100';

const app = require('../app');
const database = require('../database/connection');
const { seedInternships } = require('../database/seed');
const { createApplicationRouter } = require('../routes/applicationRoutes');

before(() => {
  seedInternships(database);
});

beforeEach(() => {
  database.exec('DELETE FROM auth_sessions; DELETE FROM users; DELETE FROM applications; DELETE FROM internships;');
  seedInternships(database);
});

after(() => {
  if (database.open) {
    database.close();
  }
  fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

function newInternship(overrides = {}) {
  return {
    id: 'INT-106',
    title: 'Platform Intern',
    domain: 'Full Stack Development',
    mode: 'Remote',
    location: 'India',
    skills: ['Node.js', 'SQLite'],
    openings: 2,
    ...overrides
  };
}

function newApplication(overrides = {}) {
  return {
    internship_id: 'INT-101',
    applicant_name: 'Taylor Applicant',
    applicant_email: 'Taylor@example.com',
    applicant_phone: '+1 (415) 555-0123',
    college_name: 'Example University',
    course_department: 'Computer Science',
    year_of_study: 3,
    cover_letter: 'I am excited to apply and contribute to this internship.',
    ...overrides
  };
}

test('GET /api/internships lists seeded records with pagination metadata', async () => {
  const response = await request(app).get('/api/internships').expect(200);
  assert.equal(response.body.status, 'success');
  assert.equal(response.body.data.length, 5);
  assert.deepEqual(response.body.data.map(record => record.id), [
    'INT-101', 'INT-102', 'INT-103', 'INT-104', 'INT-105'
  ]);
  assert.deepEqual(response.body.pagination, {
    currentPage: 1,
    limit: 5,
    totalRecords: 5,
    totalPages: 1
  });
  assert.deepEqual(response.body.data[0].skills, ['HTML', 'CSS', 'JavaScript']);
  assert.equal(response.body.data[0].duration_weeks, null);
});

test('security headers are set and configured frontend origins receive CORS access', async () => {
  const response = await request(app)
    .get('/api/health')
    .set('Origin', 'http://localhost:8000')
    .expect(200);
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.equal(response.headers['x-powered-by'], undefined);
  assert.equal(response.headers['access-control-allow-origin'], 'http://localhost:8000');
  assert.equal(response.headers['access-control-allow-credentials'], 'true');
});

test('registration stores a password hash and creates a persistent authenticated session', async () => {
  const agent = request.agent(app);
  const payload = {
    name: 'Jordan Student',
    email: 'Jordan@example.com',
    password: 'a-secure-password'
  };
  const registered = await agent.post('/api/auth/register').send(payload).expect(201);
  assert.deepEqual(registered.body, {
    status: 'success',
    data: { user: { id: 1, name: payload.name, email: 'jordan@example.com' } }
  });
  assert.match(registered.headers['set-cookie'][0], /HttpOnly/i);
  assert.match(registered.headers['set-cookie'][0], /SameSite=Lax/i);
  const storedUser = database.prepare('SELECT email, password_hash FROM users WHERE id = ?').get(1);
  assert.equal(storedUser.email, 'jordan@example.com');
  assert.notEqual(storedUser.password_hash, payload.password);
  assert.match(storedUser.password_hash, /^scrypt\$16384\$8\$1\$/);
  await request(app).post('/api/auth/register')
    .send({ ...payload, email: 'another@example.com' })
    .expect(201);
  const secondPasswordHash = database.prepare(
    'SELECT password_hash FROM users WHERE email = ?'
  ).get('another@example.com').password_hash;
  assert.notEqual(secondPasswordHash, storedUser.password_hash);
  const rawToken = registered.headers['set-cookie'][0].match(/internhub_session=([^;]+)/)[1];
  const storedSession = database.prepare('SELECT token_hash FROM auth_sessions WHERE user_id = ?').get(1);
  assert.notEqual(storedSession.token_hash, rawToken);

  const session = await agent.get('/api/auth/me').expect(200);
  assert.deepEqual(session.body.data.user, registered.body.data.user);

  const duplicate = await agent.post('/api/auth/register')
    .send({ ...payload, email: payload.email.toUpperCase() })
    .expect(409);
  assert.match(duplicate.body.message, /already exists/i);
});

test('login rejects invalid credentials and logout invalidates the session', async () => {
  const agent = request.agent(app);
  const credentials = {
    name: 'Alex Applicant',
    email: 'alex@example.com',
    password: 'correct-horse-battery'
  };
  await agent.post('/api/auth/register').send(credentials).expect(201);
  database.prepare('DELETE FROM auth_sessions').run();

  const wrongPassword = await request(app)
    .post('/api/auth/login')
    .send({ email: credentials.email, password: 'incorrect-password' })
    .expect(401);
  assert.deepEqual(wrongPassword.body, {
    status: 'error',
    message: 'Email or password is incorrect'
  });
  await request(app)
    .post('/api/auth/login')
    .send({ email: 'missing@example.com', password: 'incorrect-password' })
    .expect(401);

  const loggedIn = await agent.post('/api/auth/login')
    .send({ email: credentials.email.toUpperCase(), password: credentials.password })
    .expect(200);
  assert.equal(loggedIn.body.data.user.email, credentials.email);
  await agent.get('/api/auth/me').expect(200);

  await agent.post('/api/auth/logout').expect(200);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM auth_sessions').get().count, 0);
  await agent.get('/api/auth/me').expect(401);
});

test('registration validates credentials and rejects unexpected fields', async () => {
  const invalidPassword = await request(app)
    .post('/api/auth/register')
    .send({ name: 'Sam Student', email: 'sam@example.com', password: 'short' })
    .expect(400);
  assert.match(invalidPassword.body.message, /password/i);

  const invalidEmail = await request(app)
    .post('/api/auth/register')
    .send({ name: 'Sam Student', email: 'not-an-email', password: 'a-secure-password' })
    .expect(400);
  assert.match(invalidEmail.body.message, /email/i);

  const unexpected = await request(app)
    .post('/api/auth/login')
    .send({ email: 'sam@example.com', password: 'a-secure-password', isAdmin: true })
    .expect(400);
  assert.match(unexpected.body.message, /unsupported fields/i);
});

test('unknown API routes return a safe error response', async () => {
  const response = await request(app).get('/api/missing').expect(404);
  assert.deepEqual(response.body, { status: 'error', message: 'API endpoint not found' });
});

test('list endpoint paginates and combines search, domain, and mode filters', async () => {
  const page = await request(app).get('/api/internships?page=2&limit=2').expect(200);
  assert.equal(page.body.data.length, 2);
  assert.deepEqual(page.body.pagination, {
    currentPage: 2,
    limit: 2,
    totalRecords: 5,
    totalPages: 3
  });

  const filtered = await request(app)
    .get('/api/internships?search=node.js&domain=Full%20Stack%20Development&mode=Hybrid')
    .expect(200);
  assert.deepEqual(filtered.body.data.map(record => record.id), ['INT-102']);
  assert.equal(filtered.body.pagination.totalRecords, 1);
});

test('list endpoint rejects invalid pagination and filter values', async () => {
  const invalidPage = await request(app).get('/api/internships?page=0').expect(400);
  assert.equal(invalidPage.body.status, 'error');
  const invalidMode = await request(app).get('/api/internships?mode=Anywhere').expect(400);
  assert.equal(invalidMode.body.status, 'error');
});

test('GET /api/internships/:id returns a record or a consistent 404', async () => {
  const found = await request(app).get('/api/internships/INT-103').expect(200);
  assert.equal(found.body.data.title, 'UI/UX Intern');
  assert.deepEqual(found.body.data.skills, ['Figma', 'Research', 'Accessibility']);

  const missing = await request(app).get('/api/internships/INT-999').expect(404);
  assert.deepEqual(missing.body, { status: 'error', message: 'Internship not found' });
});

test('POST /api/internships creates records and rejects invalid or duplicate input', async () => {
  const created = await request(app)
    .post('/api/internships')
    .send(newInternship({ duration_weeks: 12, applications_open: false }))
    .expect(201);
  assert.equal(created.body.data.id, 'INT-106');
  assert.equal(created.body.data.duration_weeks, 12);
  assert.equal(created.body.data.applications_open, false);

  const duplicate = await request(app)
    .post('/api/internships')
    .send(newInternship())
    .expect(409);
  assert.match(duplicate.body.message, /already exists/i);

  const invalid = await request(app)
    .post('/api/internships')
    .send(newInternship({ openings: 0 }))
    .expect(400);
  assert.match(invalid.body.message, /openings/i);

  const missing = await request(app)
    .post('/api/internships')
    .send({ id: 'INT-107', title: 'Incomplete' })
    .expect(400);
  assert.equal(missing.body.status, 'error');
});

test('PUT /api/internships/:id updates a record and reports missing records', async () => {
  const updated = await request(app)
    .put('/api/internships/INT-101')
    .send(newInternship({
      id: 'INT-101',
      title: 'Updated Frontend Intern',
      domain: 'Full Stack Development',
      mode: 'Hybrid',
      skills: ['HTML', 'CSS', 'TypeScript'],
      openings: 4
    }))
    .expect(200);
  assert.equal(updated.body.data.title, 'Updated Frontend Intern');
  assert.equal(updated.body.data.mode, 'Hybrid');
  assert.equal(updated.body.data.applications_open, true);

  const invalid = await request(app)
    .put('/api/internships/INT-101')
    .send(newInternship({ id: 'INT-101', mode: 'Anywhere' }))
    .expect(400);
  assert.equal(invalid.body.status, 'error');

  const missing = await request(app)
    .put('/api/internships/INT-999')
    .send(newInternship({ id: 'INT-999' }))
    .expect(404);
  assert.equal(missing.body.message, 'Internship not found');
});

test('DELETE /api/internships/:id removes the record and cascades applications', async () => {
  await request(app)
    .post('/api/applications')
    .send(newApplication({ applicant_email: 'taylor@example.com' }))
    .expect(201);

  const deleted = await request(app).delete('/api/internships/INT-101').expect(200);
  assert.deepEqual(deleted.body.data, { id: 'INT-101' });
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM applications').get().count, 0);

  const missing = await request(app).delete('/api/internships/INT-101').expect(404);
  assert.equal(missing.body.message, 'Internship not found');
});

test('POST /api/applications validates, stores, and prevents duplicate applications', async () => {
  const payload = newApplication();
  const created = await request(app).post('/api/applications').send(payload).expect(201);
  assert.equal(created.body.status, 'success');
  assert.equal(created.body.data.internship_id, 'INT-101');
  assert.ok(created.body.data.created_at);
  assert.equal(Object.hasOwn(created.body.data, 'applicant_email'), false);
  assert.equal(Object.hasOwn(created.body.data, 'applicant_name'), false);
  assert.deepEqual(database.prepare(`
    SELECT applicant_phone, college_name, course_department, year_of_study, cover_letter
    FROM applications WHERE id = ?
  `).get(created.body.data.id), {
    applicant_phone: payload.applicant_phone,
    college_name: payload.college_name,
    course_department: payload.course_department,
    year_of_study: payload.year_of_study,
    cover_letter: payload.cover_letter
  });

  const duplicate = await request(app)
    .post('/api/applications')
    .send({ ...payload, applicant_email: 'taylor@example.com' })
    .expect(409);
  assert.match(duplicate.body.message, /already exists/i);

  const invalidEmail = await request(app)
    .post('/api/applications')
    .send({ ...payload, internship_id: 'INT-102', applicant_email: 'invalid' })
    .expect(400);
  assert.equal(invalidEmail.body.status, 'error');

  const invalidName = await request(app)
    .post('/api/applications')
    .send({ ...payload, internship_id: 'INT-102', applicant_name: '' })
    .expect(400);
  assert.equal(invalidName.body.status, 'error');

  const invalidPhone = await request(app)
    .post('/api/applications')
    .send({ ...payload, internship_id: 'INT-102', applicant_phone: '123' })
    .expect(400);
  assert.match(invalidPhone.body.message, /phone/i);

  const invalidYear = await request(app)
    .post('/api/applications')
    .send({ ...payload, internship_id: 'INT-102', year_of_study: 0 })
    .expect(400);
  assert.match(invalidYear.body.message, /year_of_study/i);

  const unknownField = await request(app)
    .post('/api/applications')
    .send({ ...payload, internal_flag: true })
    .expect(400);
  assert.match(unknownField.body.message, /unsupported fields/i);
});

test('applications reject missing internships and closed listings', async () => {
  const missing = await request(app)
    .post('/api/applications')
    .send(newApplication({ internship_id: 'INT-999', applicant_email: 'taylor@example.com' }))
    .expect(404);
  assert.equal(missing.body.message, 'Internship not found');

  database.prepare('UPDATE internships SET applications_open = 0 WHERE id = ?').run('INT-101');
  const closed = await request(app)
    .post('/api/applications')
    .send(newApplication({ applicant_email: 'taylor@example.com' }))
    .expect(409);
  assert.match(closed.body.message, /closed/i);
});

test('default application rate limit allows 20 submissions per IP before returning 429', async () => {
  const configuredMaximum = process.env.APPLICATION_RATE_LIMIT_MAX;
  let applicationRouter;
  try {
    delete process.env.APPLICATION_RATE_LIMIT_MAX;
    applicationRouter = createApplicationRouter();
  } finally {
    if (configuredMaximum === undefined) {
      delete process.env.APPLICATION_RATE_LIMIT_MAX;
    } else {
      process.env.APPLICATION_RATE_LIMIT_MAX = configuredMaximum;
    }
  }

  const limitedApp = express();
  limitedApp.use(express.json());
  limitedApp.use('/api/applications', applicationRouter);

  for (let index = 0; index < 20; index += 1) {
    await request(limitedApp)
      .post('/api/applications')
      .send(newApplication({ applicant_email: `limit-${index}@example.com` }))
      .expect(201);
  }
  const limited = await request(limitedApp)
    .post('/api/applications')
    .send(newApplication({ applicant_email: 'limit-exceeded@example.com' }))
    .expect(429);
  assert.deepEqual(limited.body, {
    status: 'error',
    message: 'Too many applications submitted. Please try again later.'
  });
});

test('application submission returns a consistent rate-limit error after the configured limit', async () => {
  const limitedApp = express();
  limitedApp.use(express.json());
  limitedApp.use('/api/applications', createApplicationRouter({ limit: 1, windowMs: 60_000 }));

  await request(limitedApp)
    .post('/api/applications')
    .send(newApplication({ applicant_email: 'limited@example.com' }))
    .expect(201);
  const limited = await request(limitedApp)
    .post('/api/applications')
    .send(newApplication({ applicant_email: 'another@example.com' }))
    .expect(429);
  assert.deepEqual(limited.body, {
    status: 'error',
    message: 'Too many applications submitted. Please try again later.'
  });
});

test('database startup migration preserves existing application rows', () => {
  const legacyDatabasePath = path.join(temporaryDirectory, 'legacy.sqlite');
  const legacyDatabase = new Database(legacyDatabasePath);
  legacyDatabase.exec(`
    CREATE TABLE internships (
      id TEXT PRIMARY KEY,
      domain TEXT NOT NULL,
      mode TEXT NOT NULL
    );
    CREATE TABLE applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      internship_id TEXT NOT NULL,
      applicant_name TEXT NOT NULL,
      applicant_email TEXT COLLATE NOCASE NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (internship_id, applicant_email)
    );
    INSERT INTO internships (id, domain, mode) VALUES ('INT-OLD', 'Engineering', 'Remote');
    INSERT INTO applications (internship_id, applicant_name, applicant_email)
    VALUES ('INT-OLD', 'Legacy Applicant', 'legacy@example.test');
  `);
  legacyDatabase.close();

  const migrationScript = [
    "const db = require('./database/connection');",
    "const columns = db.pragma('table_info(applications)').map(column => column.name);",
    "const row = db.prepare('SELECT count(*) AS count, applicant_phone FROM applications').get();",
    "const authTables = db.prepare(\"SELECT count(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('users', 'auth_sessions')\").get().count;",
    "console.log(JSON.stringify({ columns, count: row.count, phoneIsNull: row.applicant_phone === null, authTables }));",
    'db.close();'
  ].join('\n');
  const migration = spawnSync(process.execPath, ['-e', migrationScript], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, DATABASE_PATH: legacyDatabasePath },
    encoding: 'utf8'
  });

  assert.equal(migration.status, 0, migration.stderr);
  const result = JSON.parse(migration.stdout);
  assert.equal(result.count, 1);
  assert.equal(result.phoneIsNull, true);
  assert.equal(result.authTables, 2);
  assert.ok(result.columns.includes('cover_letter'));
});

test('seed command is idempotent and records persist after reopening SQLite', () => {
  assert.equal(seedInternships(database), 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM internships').get().count, 5);
  database.close();

  const reopened = new Database(databasePath);
  reopened.pragma('foreign_keys = ON');
  assert.equal(reopened.prepare('SELECT COUNT(*) AS count FROM internships').get().count, 5);
  assert.equal(reopened.prepare('SELECT title FROM internships WHERE id = ?').get('INT-101').title, 'Frontend Intern');
  reopened.close();
});
