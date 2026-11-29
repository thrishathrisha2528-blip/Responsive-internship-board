# InternHub — Responsive Internship Board

InternHub is a responsive internship board with a framework-free HTML/CSS/JavaScript frontend and a separate Node.js REST API. Internship listings and application submissions are loaded from and saved through the backend; the existing cards, filters, navigation, modal style, and responsive layout are retained.

Architecture: the static `index.html` served by a local web server calls the Express REST API, which validates requests and reads/writes the SQLite database.

## Technology

- Frontend: HTML, CSS, vanilla JavaScript
- Backend: Node.js 20+, Express 4, Helmet, CORS, express-rate-limit
- Database: SQLite via `better-sqlite3`
- Tests: Node's built-in test runner and Supertest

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
    │   └── seed.js
    ├── middleware/
    │   ├── authenticateSession.js
    │   ├── errorHandler.js
    │   └── validateRequest.js
    ├── routes/
    │   ├── authRoutes.js
    │   ├── applicationRoutes.js
    │   └── internshipRoutes.js
    └── tests/
        └── api.test.js
```

The SQLite database file is created locally at `backend/database/internships.sqlite` and is intentionally ignored by Git.

## Run the frontend

No frontend build or package installation is needed. Serve the project root so the page has an allowed CORS origin:

```powershell
py -m http.server 8000
```

Open <http://localhost:8000>. The page requests its API from `http://localhost:3000/api`; change the `api-base-url` meta value in `index.html` when using a different API URL. Tailwind CSS, Google Fonts, and Material Symbols are loaded from CDNs and require an internet connection.

## Install and start the API

Prerequisites: Node.js 20 or newer and npm.

From PowerShell:

```powershell
Set-Location backend
npm ci
Copy-Item .env.example .env
npm run db:init
npm start
```

The API listens at <http://localhost:3000>. `npm run db:init` creates or migrates the schema and inserts the official records. It is safe to run again: existing seed IDs are not duplicated or overwritten. `npm run db:seed` is an alias for the same idempotent seed operation.

For development with Node's watch mode, use `npm run dev`. To run the automated tests, use `npm test` from `backend/`; they create a temporary database and do not change the local application database.

### Environment variables

`backend/.env.example` contains:

```dotenv
PORT=3000
DATABASE_PATH=./database/internships.sqlite
CORS_ORIGINS=http://localhost:8000,http://127.0.0.1:8000
APPLICATION_RATE_LIMIT_MAX=20
APPLICATION_RATE_LIMIT_WINDOW_MS=900000
```

Copy it to `backend/.env` and adjust values if needed. `CORS_ORIGINS` is a comma-separated origin allowlist. The application limiter defaults to 20 submissions per IP per 15 minutes. Relative database paths are resolved from the `backend` directory. Do not commit `.env` or database files.

## Seed data and persistence

The database contains four application tables:

- `internships`: ID, title, domain, mode, location, JSON skills, openings, optional duration in weeks, and whether applications are open.
- `applications`: auto-incremented ID, internship foreign key, applicant name/email/phone, college, course/department, year of study, cover letter, and creation timestamp. The internship/email pair is unique, and deleting an internship cascades to its applications.
- `users`: account name, case-insensitive unique email, scrypt password hash, and creation timestamp. Passwords are never stored in plain text.
- `auth_sessions`: SHA-256 hashes of random session tokens and their creation/expiry timestamps. Deleting a user cascades to their sessions.

The seed command inserts the five supplied EdVyro records (`INT-101` through `INT-105`). No company, stipend, duration, or other unsupplied listing data is invented. `duration_weeks` is `null` for these records, and `applications_open` uses its database default of `true`.

The default SQLite file persists across API server restarts. Seed insertion uses `INSERT OR IGNORE`, so reseeding does not duplicate or replace existing records. On startup, `connection.js` safely creates the authentication tables and adds any new application columns to an existing database; old application rows retain `NULL` for fields not collected by the previous form.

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
| `POST` | `/api/applications` | Create an application |

Registration accepts `name`, `email`, and `password`; login accepts `email` and `password`. Passwords must contain 8–128 characters. Successful signup and login return a safe user object and set a random, HttpOnly, SameSite=Lax cookie. Only a hash of the token is stored in SQLite; sessions expire after seven days. The browser sends the cookie with credentialed requests. Production deployments also mark it Secure and should use HTTPS. Authentication routes are rate-limited to ten attempts per IP per 15 minutes.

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
  -d '{"id":"INT-106","title":"Platform Intern","domain":"Full Stack Development","mode":"Remote","location":"India","skills":["Node.js","SQLite"],"openings":2,"duration_weeks":12}'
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

## Accessibility and frontend features

The frontend retains its responsive layout, dynamic cards, combined search and filters, sorting, pagination, empty/error feedback, keyboard-operable controls, labeled form inputs, and visible focus styles. The preview buttons are retained as demos; the actual listing loading/error/retry feedback is driven by API requests.

Screenshots:

![InternHub desktop page](<screenshots/intern 1.jpg>)

![InternHub internship listings](<screenshots/intern 2.jpg>)

## Security checklist

- Helmet sets secure HTTP headers; credentialed CORS allows only configured frontend origins.
- SQL uses prepared statements; application submissions have server-side format, length, and allowed-field validation.
- Passwords use Node.js scrypt with per-password random salts; session tokens are random, HttpOnly cookies and only their hashes are persisted.
- SQLite enforces a unique internship/email pair; rate limiting returns `429` for excessive submissions.
- Database errors are replaced with generic client responses; applicant fields are not logged or returned.
- Configuration is read from environment variables; `.env` and database files are gitignored.

## Verification

- `npm test`: 18 API integration tests cover authentication registration/login/logout, password hashing, listing retrieval/pagination, security headers/CORS, safe API errors, listing CRUD, valid and invalid applications, duplicate prevention, default and configured rate limits, safe schema migration, closed/missing internships, seed idempotency, and SQLite persistence.
- Latest test run: 18 passed, 0 failed.
- `npm run db:init`: initializes/migrates the local database and inserts any missing seed records.
- Browser verification: live API cards and pagination, empty response, network failure/retry, mocked `429` feedback, successful application submission, invalid form values, account signup, invalid-credential feedback, successful login/dashboard redirect, and logout were exercised. No horizontal overflow appeared at 360px, 768px, or 1440px. A mocked two-page, 101-record response also rendered and paginated correctly.
- The live application check was removed after verification; the existing database remains at five internship records and zero applications. Automated API tests use temporary SQLite databases.

## Deployed URL

<https://thrishathrisha2528-blip.github.io/Responsive-internship-board/>

This is the frontend deployment only; the local backend and SQLite database are not deployed there.
