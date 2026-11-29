CREATE TABLE IF NOT EXISTS internships (
  id TEXT PRIMARY KEY NOT NULL
    CHECK (length(trim(id)) BETWEEN 1 AND 50),
  title TEXT NOT NULL
    CHECK (length(trim(title)) BETWEEN 1 AND 200),
  domain TEXT NOT NULL
    CHECK (length(trim(domain)) BETWEEN 1 AND 100),
  mode TEXT NOT NULL
    CHECK (mode IN ('Remote', 'Hybrid', 'On-site')),
  location TEXT
    CHECK (location IS NULL OR length(location) <= 150),
  skills TEXT NOT NULL
    CHECK (json_valid(skills) AND json_type(skills) = 'array'),
  openings INTEGER NOT NULL
    CHECK (typeof(openings) = 'integer' AND openings > 0),
  duration_weeks INTEGER
    CHECK (duration_weeks IS NULL OR (typeof(duration_weeks) = 'integer' AND duration_weeks > 0)),
  applications_open INTEGER NOT NULL DEFAULT 1
    CHECK (applications_open IN (0, 1))
);

CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  internship_id TEXT NOT NULL
    REFERENCES internships(id) ON DELETE CASCADE,
  applicant_name TEXT NOT NULL
    CHECK (length(trim(applicant_name)) BETWEEN 2 AND 100),
  applicant_email TEXT COLLATE NOCASE NOT NULL
    CHECK (length(applicant_email) BETWEEN 3 AND 254),
  applicant_phone TEXT
    CHECK (applicant_phone IS NULL OR length(applicant_phone) BETWEEN 7 AND 20),
  college_name TEXT
    CHECK (college_name IS NULL OR length(trim(college_name)) BETWEEN 1 AND 150),
  course_department TEXT
    CHECK (course_department IS NULL OR length(trim(course_department)) BETWEEN 1 AND 150),
  year_of_study INTEGER
    CHECK (year_of_study IS NULL OR (typeof(year_of_study) = 'integer' AND year_of_study BETWEEN 1 AND 10)),
  cover_letter TEXT
    CHECK (cover_letter IS NULL OR length(trim(cover_letter)) BETWEEN 1 AND 3000),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (internship_id, applicant_email)
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL
    CHECK (length(trim(name)) BETWEEN 2 AND 100),
  email TEXT COLLATE NOCASE NOT NULL UNIQUE
    CHECK (length(trim(email)) BETWEEN 3 AND 254),
  password_hash TEXT NOT NULL
    CHECK (length(password_hash) BETWEEN 100 AND 200),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL
    CHECK (length(token_hash) = 64),
  user_id INTEGER NOT NULL
    REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_internships_domain ON internships(domain);
CREATE INDEX IF NOT EXISTS idx_internships_mode ON internships(mode);
CREATE INDEX IF NOT EXISTS idx_applications_internship_id ON applications(internship_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions(user_id);
