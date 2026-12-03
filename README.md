# InternHub — Responsive Internship Board

InternHub is a responsive internship board built around the official EdVyro internship records. A static frontend consumes a Node.js REST API backed by PostgreSQL.

## Project overview

The application supports browsing and applying to internships, account registration and login, and internship record management through the API. Internship data and applications are persisted in PostgreSQL.

### Features

- Search, filter, sort, and paginate API-backed internship listings.
- Responsive internship cards, application dialog, and sign-in/sign-up flows.
- Server-side validation and persistence for internship and application records.
- Session-based authentication with secure, HttpOnly cookies.
- Structured backend logs and a JSON health endpoint.
- Accessible controls, labeled fields, keyboard operation, and visible focus styles.

## Technology stack

- **Frontend:** HTML, CSS, vanilla JavaScript; Tailwind CSS and icon/font assets loaded from CDNs.
- **Backend:** Node.js 20+, Express 4, Helmet, CORS, and express-rate-limit.
- **Database:** PostgreSQL through `pg`; the deployed database is hosted on Supabase.
- **Authentication:** Node.js `scrypt`, random session tokens, and PostgreSQL-backed sessions.
- **Testing:** Node.js built-in test runner and Supertest.

## System architecture

```text
Browser
  └── Static frontend (index.html; GitHub Pages or local HTTP server)
        └── fetch requests + credentialed CORS
              └── Express REST API (validation, security middleware, sessions, logging)
                    └── pg connection pool
                          └── PostgreSQL (Supabase)
```

In production, the frontend and API are hosted separately. The frontend's `api-base-url` meta value selects the API URL; the browser sends the session cookie with credentialed requests.

## Project structure

```text
InterHub/
├── index.html
├── README.md
├── .gitignore
├── screenshots/
│   ├── intern 1.jpg
│   └── intern 2.jpg
└── backend/
    ├── .env.example
    ├── package.json
    ├── package-lock.json
    ├── app.js
    ├── logger.js
    ├── server.js
    ├── auth/
    │   └── passwords.js
    ├── controllers/
    │   ├── authController.js
    │   ├── applicationController.js
    │   └── internshipController.js
    ├── database/
    │   ├── connection.js
    │   ├── schema.sql
    │   ├── seed.js
    │   └── transaction.js
    ├── middleware/
    │   ├── authenticateSession.js
    │   ├── errorHandler.js
    │   ├── requestLogger.js
    │   └── validateRequest.js
    ├── routes/
    │   ├── authRoutes.js
    │   ├── applicationRoutes.js
    │   └── internshipRoutes.js
    └── tests/
        ├── api.test.js
        └── sessionCookie.test.js
```

## Local frontend server

No frontend build or package installation is needed. Serve the project root so the page has an allowed CORS origin:

```powershell
py -m http.server 8000
```

Open <http://localhost:8000>. The page requests its API from `http://localhost:3000/api`; set the `api-base-url` meta value in `index.html` to the deployed API URL when publishing the frontend. Never place the database connection string in frontend code. Tailwind CSS, Google Fonts, and Material Symbols are loaded from CDNs and require an internet connection.

## Local installation and startup

Prerequisites: Git, Node.js 20 or newer, npm, and access to a PostgreSQL database.

Clone the repository and create a PostgreSQL database (for example, a Supabase project). From PowerShell:

```powershell
git clone https://github.com/thrishathrisha2528-blip/Responsive-internship-board.git
Set-Location Responsive-internship-board
Set-Location backend
npm ci
Copy-Item .env.example .env
# Edit .env and set DATABASE_URL before continuing.
npm run db:init
npm start
```

The API listens on `PORT` (default `3000`). Startup initializes the PostgreSQL schema and inserts any missing official records. `npm run db:init` explicitly performs the same idempotent initialization; `npm run db:seed` is an alias.

For development with Node's watch mode, run `npm run dev` from `backend/`. Run the frontend server described above in a separate terminal; the local frontend calls `http://localhost:3000/api`.

### Environment variables

[`backend/.env.example`](backend/.env.example) contains example settings and no database credentials:

```dotenv
PORT=3000
NODE_ENV=development
DATABASE_URL=
CORS_ORIGINS=http://localhost:8000,http://127.0.0.1:8000,https://thrishathrisha2528-blip.github.io
APPLICATION_RATE_LIMIT_MAX=20
APPLICATION_RATE_LIMIT_WINDOW_MS=900000
```

Copy it to `backend/.env`, set `DATABASE_URL` using the connection string from your PostgreSQL provider, and adjust values if needed. Keep the connection string private and do not commit `.env`. Render provides `PORT`; set `NODE_ENV=production` there. `CORS_ORIGINS` is a comma-separated exact-origin allowlist. The application limiter defaults to 20 submissions per IP per 15 minutes.

## Seed data and persistence

The PostgreSQL database contains four application tables:

- `internships`: ID, title, domain, mode, location, JSONB skills, openings, optional duration in weeks, and whether applications are open.
- `applications`: generated ID, internship foreign key, applicant name/email/phone, college, course/department, year of study, cover letter, and creation timestamp. A case-insensitive internship/email unique index prevents duplicates; deleting an internship cascades to its applications.
- `users`: account name, case-insensitive unique email, scrypt password hash, and creation timestamp. Passwords are never stored in plain text.
- `auth_sessions`: SHA-256 hashes of random session tokens and their creation/expiry timestamps. Deleting a user cascades to their sessions.

The initializer inserts the five supplied EdVyro records (`INT-101` through `INT-105`). No company, stipend, duration, or other unsupplied listing data is invented. `duration_weeks` is `null` for these records, and `applications_open` defaults to `true`. Seeding uses `ON CONFLICT DO NOTHING`, so repeated initialization does not overwrite existing records. PostgreSQL schema changes should be applied as explicit migrations; initialization does not convert or import the old SQLite database.

## API

All responses use a JSON envelope:

```json
{
  "status": "success",
  "data": {},
  "pagination": null
}
```

Errors use:

```json
{
  "status": "error",
  "message": "Internship not found"
}
```

### Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health check |
| `POST` | `/api/auth/register` | Create an account and start a session |
| `POST` | `/api/auth/login` | Validate credentials and start a session |
| `GET` | `/api/auth/me` | Return the currently authenticated user |
| `POST` | `/api/auth/logout` | Revoke the current session |
| `GET` | `/api/internships` | List, search, filter, and paginate internships |
| `GET` | `/api/internships/:id` | Get one internship |
| `POST` | `/api/internships` | Create an internship |
| `PUT` | `/api/internships/:id` | Update an internship |
| `DELETE` | `/api/internships/:id` | Delete an internship and its applications |
| `POST` | `/api/applications` | Create an application (authenticated users only) |

### Health check and logging

`GET /api/health` returns the service name and configured database type:

```json
{
  "status": "success",
  "data": {
    "service": "internhub-api",
    "database": "postgresql"
  },
  "pagination": null
}
```

This endpoint reports service metadata; it does not query PostgreSQL to confirm database connectivity. For example, check it locally with `curl.exe http://localhost:3000/api/health`.

The backend writes structured JSON logs for startup and shutdown, HTTP method/route/status/duration, PostgreSQL errors, application submission outcomes, and unexpected server errors. Info and warning entries go to stdout; error entries go to stderr. Request bodies, query strings, credentials, and applicant details are not logged.

Registration accepts `name`, `email`, and `password`; login accepts `email` and `password`. Passwords must contain 8–128 characters. Successful signup and login return a safe user object and set a random, HttpOnly session cookie. Only a hash of the token is stored in PostgreSQL; sessions expire after seven days. The browser sends the cookie with credentialed requests. Development uses `SameSite=Lax`; production uses `SameSite=None; Secure` for the separately hosted GitHub Pages frontend and HTTPS API. Some browsers restrict third-party cookies, so a custom frontend/API domain under the same site is preferable. Authentication routes are rate-limited to ten attempts per IP per 15 minutes.

Submitting an application requires a valid signed-in session. The frontend prompts visitors to log in before displaying the application form, and the API independently rejects unauthenticated submissions. The server issues path-scoped session cookies for `/api/auth` and `/api/applications`, keeping the cookie off internship-listing requests. `/api/auth/me` refreshes the application-scoped cookie for existing sessions without extending their expiry; logout clears both cookies.

`GET /api/internships` accepts `page` (default `1`), `limit` (default `5`, maximum `100`), `search`, `domain`, and `mode` (`Remote`, `Hybrid`, or `On-site`). Search is case-insensitive across title, domain, mode, location, and skills. Search and filters combine with AND semantics.

List responses include pagination metadata:

```json
{
  "status": "success",
  "data": [],
  "pagination": {
    "currentPage": 1,
    "limit": 5,
    "totalRecords": 5,
    "totalPages": 1
  }
}
```

### Create or update an internship

`POST /api/internships` requires `id`, `title`, `domain`, `mode`, `skills` (an array of strings), and positive integer `openings`. `location`, positive integer `duration_weeks`, and boolean `applications_open` are optional. `PUT` accepts the same listing fields; when `applications_open` is omitted, its existing value is retained. An omitted `duration_weeks` is stored as `null`.

```powershell
curl.exe -X POST http://localhost:3000/api/internships `
  -H "Content-Type: application/json" `
  -d '{"id":"INT-106","title":"Platform Intern","domain":"Full Stack Development","mode":"Remote","location":"India","skills":["Node.js","PostgreSQL"],"openings":2,"duration_weeks":12}'
```

```powershell
curl.exe -X PUT http://localhost:3000/api/internships/INT-106 `
  -H "Content-Type: application/json" `
  -d '{"id":"INT-106","title":"Platform Engineering Intern","domain":"Full Stack Development","mode":"Hybrid","location":"Pune","skills":["Node.js","SQL"],"openings":2,"duration_weeks":12}'
```

### Applications

`POST /api/applications` requires `internship_id`, `applicant_name`, `applicant_email`, `applicant_phone`, `college_name`, `course_department`, integer `year_of_study` (1–10), and `cover_letter`. The server validates and trims text, checks phone/email/year formats, rejects unexpected fields, verifies the internship exists and is open, and rejects duplicate applications with `409 Conflict`. Successful responses include the application ID, internship ID, and timestamp, but omit applicant personal information. Requests are limited by the configured per-IP rate limit; `429` responses use the standard JSON error envelope.

```powershell
curl.exe -X POST http://localhost:3000/api/applications `
  -H "Content-Type: application/json" `
  -d '{"internship_id":"INT-101","applicant_name":"Alex Applicant","applicant_email":"alex@example.com","applicant_phone":"+1 (415) 555-0123","college_name":"Example University","course_department":"Computer Science","year_of_study":3,"cover_letter":"I am excited to apply and contribute to this internship."}'
```

### API examples

Run these commands while the server is running:

```powershell
# List internships
curl.exe "http://localhost:3000/api/internships"

# Page 2, two records per page
curl.exe "http://localhost:3000/api/internships?page=2&limit=2"

# Combined search and filters
curl.exe --get "http://localhost:3000/api/internships" `
  --data-urlencode "search=API Engineering" `
  --data-urlencode "domain=Full Stack Development" `
  --data-urlencode "mode=Hybrid"

# Get one internship
curl.exe "http://localhost:3000/api/internships/INT-102"

# Missing internship returns 404
curl.exe "http://localhost:3000/api/internships/INT-999"

# Delete an internship (and cascade-delete its applications)
curl.exe -X DELETE "http://localhost:3000/api/internships/INT-106"

# Invalid input returns 400
curl.exe -X POST http://localhost:3000/api/internships `
  -H "Content-Type: application/json" `
  -d '{"id":"INT-107","title":"Invalid listing","domain":"Data","mode":"Remote","skills":[],"openings":0}'
```

Repeat the successful application command with the same internship and email to receive `409 Conflict` for a duplicate.

Successful creation returns `201`; validation failures return `400`; missing records return `404`; duplicate IDs/applications and closed applications return `409`. Unexpected server errors use a generic `500` response and do not expose database details.

## Frontend and API integration

The page fetches all internship pages from `GET /api/internships` (100 records per request, following and validating pagination metadata), then feeds those records into the existing card renderer, search, filters, sorting, and pagination. It displays loading, empty, network/API error, and retry states. The Apply Now dialog validates all required fields in the browser and submits to `POST /api/applications`; the server repeats validation and persists the record. A successful response omits applicant data. Login and signup submit to the authentication API, retain the HttpOnly session cookie, and take users to the internship dashboard after successful authentication. The profile control exposes the signed-in account and logout.

## Deploy the backend to Render with Supabase

1. Create a Supabase PostgreSQL project and copy its connection string from the Supabase dashboard. Keep it private.
2. Create a Render Web Service from this repository with root directory `backend`, build command `npm ci`, and start command `npm start`.
3. Configure `DATABASE_URL` with the Supabase connection string, `NODE_ENV=production`, and `CORS_ORIGINS=https://thrishathrisha2528-blip.github.io`. Render supplies `PORT`.
4. Set the frontend's `api-base-url` meta value in `index.html` to the Render API's HTTPS URL ending in `/api`. This changes only the API endpoint, not the frontend design.
5. Supabase direct connections require IPv6 or an IPv4 add-on. If the Render service is IPv4-only, use the Supabase shared session pooler connection string. Use the connection string provided by Supabase; do not put it in frontend files.
6. The current schema initializer creates tables and seeds the five internship records, but does not import data from the old SQLite file. Export/import any existing applications, accounts, and sessions before cutover. If sessions are not imported, users must sign in again.

Production authentication uses a cross-site cookie (`SameSite=None; Secure`). Browsers that block third-party cookies may prevent login from GitHub Pages on its default domain; using a custom frontend domain and an API subdomain under the same site is the more reliable option.

## Mobile responsiveness, accessibility, and frontend behavior

The frontend includes viewport-specific layouts for desktop, tablet, and mobile screen sizes. It has dynamic cards, combined search and filters, sorting, pagination, empty/error feedback, keyboard-operable controls, labeled form inputs, and visible focus styles. The preview buttons are retained as demos; the actual listing loading/error/retry feedback is driven by API requests.

Screenshots:

![InternHub desktop page](<screenshots/intern 1.jpg>)

![InternHub internship listings](<screenshots/intern 2.jpg>)

## Security checklist

- Helmet sets secure HTTP headers; credentialed CORS allows only configured frontend origins.
- SQL uses prepared statements; application submissions have server-side format, length, and allowed-field validation.
- Passwords use Node.js scrypt with per-password random salts; session tokens are random, HttpOnly cookies and only their hashes are persisted.
- PostgreSQL enforces a case-insensitive unique internship/email pair; rate limiting returns `429` for excessive submissions.
- Database errors are replaced with generic client responses; applicant fields are not logged or returned.
- Configuration is read from environment variables; `.env` and database files are gitignored.

## Automated testing

Run tests from the backend directory:

```powershell
Set-Location backend
npm test
```

The API integration tests require `TEST_DATABASE_URL` to point to a dedicated PostgreSQL test database. Set it in PowerShell before running `npm test`. The suite clears and reseeds tables before each integration test; never use a production database. Without this variable, database-dependent tests are skipped.

### Current local test status

Last run on 2026-12-01: **18 tests total, 1 passed, 17 skipped, 0 failed**. The passing test covers session-cookie behavior; the PostgreSQL integration tests were skipped because `TEST_DATABASE_URL` was not set. This is not a full integration-test pass.

## Live application and source repository

- **Live frontend:** [InternHub on GitHub Pages](https://thrishathrisha2528-blip.github.io/Responsive-internship-board/)
- **Backend API:** [InternHub API on Render](https://internhub-api-fqoz.onrender.com)
- **Health endpoint:** [GET /api/health](https://internhub-api-fqoz.onrender.com/api/health)
- **GitHub repository:** [thrishathrisha2528-blip/Responsive-internship-board](https://github.com/thrishathrisha2528-blip/Responsive-internship-board)

Live endpoint check on 2026-12-01: `/api/health` returned a success response, and `GET /api/internships?limit=5` returned the five seeded EdVyro records. This verifies those API responses at the time checked; it is not an end-to-end browser or application-submission test.

## Known limitations

- The health endpoint reports the service and configured database type but does not check database connectivity.
- Database integration tests require an isolated PostgreSQL database and clear/reseed its tables.
- Initialization creates the PostgreSQL schema and seeds the five supplied internships; it does not migrate records from the legacy SQLite database. Existing users, sessions, and applications need a separate migration if they must be retained.
- Google Fonts, Material Symbols, and Tailwind CSS are loaded from CDNs and require an internet connection.
- Production authentication uses a cross-site `SameSite=None; Secure` cookie. Browsers that block third-party cookies may prevent sign-in when the frontend and API are on separate sites; a custom frontend domain and API subdomain under the same site is preferable.
