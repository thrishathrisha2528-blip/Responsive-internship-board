const assert = require('node:assert/strict');
const { after, test } = require('node:test');
const request = require('supertest');

process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:1/internhub_auth_test';
process.env.NODE_ENV = 'test';
process.env.CORS_ORIGINS = 'http://localhost:8000,http://127.0.0.1:8000';

const app = require('../app');
const pool = require('../database/connection');

after(async () => {
  await pool.end();
});

test('credentialed application preflights allow configured frontend origins', async () => {
  const response = await request(app)
    .options('/api/applications')
    .set('Origin', 'http://localhost:8000')
    .set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', 'content-type')
    .expect(204);

  assert.equal(response.headers['access-control-allow-origin'], 'http://localhost:8000');
  assert.equal(response.headers['access-control-allow-credentials'], 'true');
});

test('application submissions require an authenticated session', async () => {
  const response = await request(app)
    .post('/api/applications')
    .send({
      internship_id: 'INT-101',
      applicant_name: 'Taylor Applicant',
      applicant_email: 'taylor@example.com',
      applicant_phone: '+1 (415) 555-0123',
      college_name: 'Example University',
      course_department: 'Computer Science',
      year_of_study: 3,
      cover_letter: 'I am excited to apply and contribute to this internship.'
    })
    .expect(401);

  assert.deepEqual(response.body, {
    status: 'error',
    message: 'Authentication is required'
  });
});
