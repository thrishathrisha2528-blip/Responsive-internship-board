const assert = require('node:assert/strict');
const { after, before, beforeEach, test: nodeTest } = require('node:test');
const express = require('express');
const request = require('supertest');
const { createSessionToken, hashSessionToken } = require('../auth/sessions');

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const test = testDatabaseUrl
  ? nodeTest
  : (name, fn) => nodeTest(name, {
    skip: 'Set TEST_DATABASE_URL to an isolated PostgreSQL test database; tests clear its application tables.'
  }, fn);

let app;
let pool;
let initializeDatabase;
let seedInternships;
let createApplicationRouter;

if (testDatabaseUrl) {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.NODE_ENV = 'test';
  process.env.CORS_ORIGINS = 'http://localhost:8000';
  process.env.APPLICATION_RATE_LIMIT_MAX = '100';

  app = require('../app');
  pool = require('../database/connection');
  ({ initializeDatabase, seedInternships } = require('../database/seed'));
  ({ createApplicationRouter } = require('../routes/applicationRoutes'));

  before(async () => {
    await initializeDatabase();
  });

  beforeEach(async () => {
    await pool.query(`
      TRUNCATE TABLE auth_sessions, users, applications, internships
      RESTART IDENTITY CASCADE
    `);
    await seedInternships(pool);
  });

  after(async () => {
    await pool.end();
  });
}

function newInternship(overrides = {}) {
  return {
    id: 'INT-106',
    title: 'Platform Intern',
    domain: 'Full Stack Development',
    mode: 'Remote',
    location: 'India',
    skills: ['Node.js', 'PostgreSQL'],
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

let applicationSessionSequence = 0;

async function createApplicationSessionCookie() {
  const user = await pool.query(`
    INSERT INTO users (name, email, password_hash)
    VALUES ($1, $2, $3)
    RETURNING id
  `, [
    'Application Tester',
    `application-tester-${++applicationSessionSequence}@example.com`,
    'x'.repeat(100)
  ]);
  const token = createSessionToken();
  const now = Date.now();
  await pool.query(`
    INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at)
    VALUES ($1, $2, $3, $4)
  `, [hashSessionToken(token), user.rows[0].id, now, now + 60 * 60 * 1000]);
  return `internhub_session=${token}`;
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
  assert.equal(response.body.data.database, 'postgresql');
});

test('registration stores a password hash and creates an authenticated session', async () => {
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
  const storedUserResult = await pool.query(
    'SELECT email, password_hash FROM users WHERE id = $1',
    [1]
  );
  const storedUser = storedUserResult.rows[0];
  assert.equal(storedUser.email, 'jordan@example.com');
  assert.notEqual(storedUser.password_hash, payload.password);
  assert.match(storedUser.password_hash, /^scrypt\$16384\$8\$1\$/);

  await request(app).post('/api/auth/register')
    .send({ ...payload, email: 'another@example.com' })
    .expect(201);
  const secondPasswordHash = await pool.query(
    'SELECT password_hash FROM users WHERE email = $1',
    ['another@example.com']
  );
  assert.notEqual(secondPasswordHash.rows[0].password_hash, storedUser.password_hash);

  const rawToken = registered.headers['set-cookie'][0].match(/internhub_session=([^;]+)/)[1];
  const storedSession = await pool.query(
    'SELECT token_hash FROM auth_sessions WHERE user_id = $1',
    [1]
  );
  assert.notEqual(storedSession.rows[0].token_hash, rawToken);

  const session = await agent.get('/api/auth/me').expect(200);
  assert.deepEqual(session.body.data.user, registered.body.data.user);
  assert.ok(session.headers['set-cookie'].some(cookie => /Path=\/api\/applications;/.test(cookie)));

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
  await pool.query('DELETE FROM auth_sessions');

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

  const loggedOut = await agent.post('/api/auth/logout').expect(200);
  assert.ok(loggedOut.headers['set-cookie'].some(cookie => /Path=\/api\/auth; Max-Age=0/.test(cookie)));
  assert.ok(loggedOut.headers['set-cookie'].some(cookie => /Path=\/api\/applications; Max-Age=0/.test(cookie)));
  const sessions = await pool.query('SELECT COUNT(*) AS count FROM auth_sessions');
  assert.equal(Number(sessions.rows[0].count), 0);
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
  const cookie = await createApplicationSessionCookie();
  await request(app)
    .post('/api/applications')
    .set('Cookie', cookie)
    .send(newApplication({ applicant_email: 'taylor@example.com' }))
    .expect(201);

  const deleted = await request(app).delete('/api/internships/INT-101').expect(200);
  assert.deepEqual(deleted.body.data, { id: 'INT-101' });
  const applications = await pool.query('SELECT COUNT(*) AS count FROM applications');
  assert.equal(Number(applications.rows[0].count), 0);

  const missing = await request(app).delete('/api/internships/INT-101').expect(404);
  assert.equal(missing.body.message, 'Internship not found');
});

test('POST /api/applications rejects unauthenticated submissions without creating records', async () => {
  const response = await request(app)
    .post('/api/applications')
    .send(newApplication())
    .expect(401);
  assert.deepEqual(response.body, {
    status: 'error',
    message: 'Authentication is required'
  });
  const applications = await pool.query('SELECT COUNT(*) AS count FROM applications');
  assert.equal(Number(applications.rows[0].count), 0);
});

test('POST /api/applications validates, stores, and prevents duplicate applications', async () => {
  const cookie = await createApplicationSessionCookie();
  const payload = newApplication();
  const created = await request(app)
    .post('/api/applications')
    .set('Cookie', cookie)
    .send(payload)
    .expect(201);
  assert.equal(created.body.status, 'success');
  assert.equal(created.body.data.internship_id, 'INT-101');
  assert.ok(created.body.data.created_at);
  assert.equal(Object.hasOwn(created.body.data, 'applicant_email'), false);
  assert.equal(Object.hasOwn(created.body.data, 'applicant_name'), false);
  const storedResult = await pool.query(`
    SELECT applicant_phone, college_name, course_department, year_of_study, cover_letter
    FROM applications WHERE id = $1
  `, [created.body.data.id]);
  assert.deepEqual(storedResult.rows[0], {
    applicant_phone: payload.applicant_phone,
    college_name: payload.college_name,
    course_department: payload.course_department,
    year_of_study: payload.year_of_study,
    cover_letter: payload.cover_letter
  });

  const duplicate = await request(app)
    .post('/api/applications')
    .set('Cookie', cookie)
    .send({ ...payload, applicant_email: 'taylor@example.com' })
    .expect(409);
  assert.match(duplicate.body.message, /already exists/i);

  const invalidEmail = await request(app)
    .post('/api/applications')
    .set('Cookie', cookie)
    .send({ ...payload, internship_id: 'INT-102', applicant_email: 'invalid' })
    .expect(400);
  assert.equal(invalidEmail.body.status, 'error');

  const invalidName = await request(app)
    .post('/api/applications')
    .set('Cookie', cookie)
    .send({ ...payload, internship_id: 'INT-102', applicant_name: '' })
    .expect(400);
  assert.equal(invalidName.body.status, 'error');

  const invalidPhone = await request(app)
    .post('/api/applications')
    .set('Cookie', cookie)
    .send({ ...payload, internship_id: 'INT-102', applicant_phone: '123' })
    .expect(400);
  assert.match(invalidPhone.body.message, /phone/i);

  const invalidYear = await request(app)
    .post('/api/applications')
    .set('Cookie', cookie)
    .send({ ...payload, internship_id: 'INT-102', year_of_study: 0 })
    .expect(400);
  assert.match(invalidYear.body.message, /year_of_study/i);

  const unknownField = await request(app)
    .post('/api/applications')
    .set('Cookie', cookie)
    .send({ ...payload, internal_flag: true })
    .expect(400);
  assert.match(unknownField.body.message, /unsupported fields/i);
});

test('applications reject missing internships and closed listings', async () => {
  const cookie = await createApplicationSessionCookie();
  const missing = await request(app)
    .post('/api/applications')
    .set('Cookie', cookie)
    .send(newApplication({ internship_id: 'INT-999', applicant_email: 'taylor@example.com' }))
    .expect(404);
  assert.equal(missing.body.message, 'Internship not found');

  await pool.query(
    'UPDATE internships SET applications_open = FALSE WHERE id = $1',
    ['INT-101']
  );
  const closed = await request(app)
    .post('/api/applications')
    .set('Cookie', cookie)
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
  const cookie = await createApplicationSessionCookie();

  for (let index = 0; index < 20; index += 1) {
    await request(limitedApp)
      .post('/api/applications')
      .set('Cookie', cookie)
      .send(newApplication({ applicant_email: `limit-${index}@example.com` }))
      .expect(201);
  }
  const limited = await request(limitedApp)
    .post('/api/applications')
    .set('Cookie', cookie)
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
  const cookie = await createApplicationSessionCookie();

  await request(limitedApp)
    .post('/api/applications')
    .set('Cookie', cookie)
    .send(newApplication({ applicant_email: 'limited@example.com' }))
    .expect(201);
  const limited = await request(limitedApp)
    .post('/api/applications')
    .set('Cookie', cookie)
    .send(newApplication({ applicant_email: 'another@example.com' }))
    .expect(429);
  assert.deepEqual(limited.body, {
    status: 'error',
    message: 'Too many applications submitted. Please try again later.'
  });
});

test('database initialization and internship seeding are idempotent', async () => {
  const initialized = await initializeDatabase();
  assert.equal(initialized.inserted, 0);
  assert.equal(initialized.total, 5);

  const result = await pool.query('SELECT title FROM internships WHERE id = $1', ['INT-101']);
  assert.equal(result.rows[0].title, 'Frontend Intern');
});
