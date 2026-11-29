const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const backendDirectory = path.resolve(__dirname, '..');
const configuredPath = process.env.DATABASE_PATH;
const databasePath = configuredPath
  ? path.resolve(backendDirectory, configuredPath)
  : path.join(__dirname, 'internships.sqlite');

if (databasePath !== ':memory:') {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
}

const database = new Database(databasePath);
database.pragma('foreign_keys = ON');
database.pragma('busy_timeout = 5000');
database.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

const applicationColumns = {
  applicant_phone: 'TEXT CHECK (applicant_phone IS NULL OR length(applicant_phone) BETWEEN 7 AND 20)',
  college_name: 'TEXT CHECK (college_name IS NULL OR length(trim(college_name)) BETWEEN 1 AND 150)',
  course_department: 'TEXT CHECK (course_department IS NULL OR length(trim(course_department)) BETWEEN 1 AND 150)',
  year_of_study: "INTEGER CHECK (year_of_study IS NULL OR (typeof(year_of_study) = 'integer' AND year_of_study BETWEEN 1 AND 10))",
  cover_letter: 'TEXT CHECK (cover_letter IS NULL OR length(trim(cover_letter)) BETWEEN 1 AND 3000)'
};
const existingApplicationColumns = new Set(
  database.pragma('table_info(applications)').map(column => column.name)
);
for (const [column, definition] of Object.entries(applicationColumns)) {
  if (!existingApplicationColumns.has(column)) {
    database.exec(`ALTER TABLE applications ADD COLUMN ${column} ${definition}`);
  }
}

module.exports = database;
