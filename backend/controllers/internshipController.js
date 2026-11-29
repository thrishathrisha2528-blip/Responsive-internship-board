const database = require('../database/connection');
const { createHttpError } = require('../middleware/errorHandler');

function toInternship(row) {
  return {
    id: row.id,
    title: row.title,
    domain: row.domain,
    mode: row.mode,
    location: row.location,
    skills: Array.isArray(row.skills) ? row.skills : JSON.parse(row.skills),
    openings: row.openings,
    duration_weeks: row.duration_weeks,
    applications_open: Boolean(row.applications_open)
  };
}

function toSafeCount(value) {
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error('Database returned an invalid internship count');
  }
  return count;
}

async function listInternships(request, response, next) {
  try {
    const { page, limit, search, domain, mode } = request.validatedQuery;
    const conditions = [];
    const parameters = [];
    const bind = value => {
      parameters.push(value);
      return `$${parameters.length}`;
    };

    if (search) {
      const searchParameter = bind(`%${search.toLowerCase()}%`);
      conditions.push(`(
        lower(title) LIKE ${searchParameter} OR
        lower(domain) LIKE ${searchParameter} OR
        lower(mode) LIKE ${searchParameter} OR
        lower(coalesce(location, '')) LIKE ${searchParameter} OR
        lower(skills::text) LIKE ${searchParameter}
      )`);
    }
    if (domain) {
      conditions.push(`lower(domain) = lower(${bind(domain)})`);
    }
    if (mode) {
      conditions.push(`mode = ${bind(mode)}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const totalResult = await database.query(
      `SELECT COUNT(*) AS count FROM internships ${where}`,
      parameters
    );
    const totalRecords = toSafeCount(totalResult.rows[0].count);
    const limitParameter = bind(limit);
    const offsetParameter = bind((page - 1) * limit);
    const rows = await database.query(`
      SELECT id, title, domain, mode, location, skills, openings, duration_weeks, applications_open
      FROM internships
      ${where}
      ORDER BY id
      LIMIT ${limitParameter} OFFSET ${offsetParameter}
    `, parameters);

    response.json({
      status: 'success',
      data: rows.rows.map(toInternship),
      pagination: {
        currentPage: page,
        limit,
        totalRecords,
        totalPages: Math.max(1, Math.ceil(totalRecords / limit))
      }
    });
  } catch (error) {
    next(error);
  }
}

async function getInternship(request, response, next) {
  try {
    const result = await database.query(`
      SELECT id, title, domain, mode, location, skills, openings, duration_weeks, applications_open
      FROM internships
      WHERE id = $1
    `, [request.params.id]);
    const row = result.rows[0];
    if (!row) {
      throw createHttpError(404, 'Internship not found');
    }
    response.json({ status: 'success', data: toInternship(row), pagination: null });
  } catch (error) {
    next(error);
  }
}

async function createInternship(request, response, next) {
  try {
    const internship = request.validatedInternship;
    const existing = await database.query(
      'SELECT id FROM internships WHERE id = $1',
      [internship.id]
    );
    if (existing.rowCount) {
      throw createHttpError(409, 'Internship ID already exists');
    }

    const inserted = await database.query(`
      INSERT INTO internships
        (id, title, domain, mode, location, skills, openings, duration_weeks, applications_open)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)
      RETURNING id, title, domain, mode, location, skills, openings, duration_weeks, applications_open
    `, [
      internship.id,
      internship.title,
      internship.domain,
      internship.mode,
      internship.location,
      JSON.stringify(internship.skills),
      internship.openings,
      internship.duration_weeks,
      internship.applications_open
    ]);

    response.status(201).json({
      status: 'success',
      data: toInternship(inserted.rows[0]),
      pagination: null
    });
  } catch (error) {
    next(error);
  }
}

async function updateInternship(request, response, next) {
  try {
    const internship = request.validatedInternship;
    const existingResult = await database.query(
      'SELECT * FROM internships WHERE id = $1',
      [request.params.id]
    );
    const existing = existingResult.rows[0];
    if (!existing) {
      throw createHttpError(404, 'Internship not found');
    }

    const updated = await database.query(`
      UPDATE internships
      SET title = $1,
          domain = $2,
          mode = $3,
          location = $4,
          skills = $5::jsonb,
          openings = $6,
          duration_weeks = $7,
          applications_open = $8
      WHERE id = $9
      RETURNING id, title, domain, mode, location, skills, openings, duration_weeks, applications_open
    `, [
      internship.title,
      internship.domain,
      internship.mode,
      internship.location,
      JSON.stringify(internship.skills),
      internship.openings,
      internship.duration_weeks,
      internship.applicationsOpenProvided
        ? internship.applications_open
        : existing.applications_open,
      request.params.id
    ]);

    response.json({ status: 'success', data: toInternship(updated.rows[0]), pagination: null });
  } catch (error) {
    next(error);
  }
}

async function deleteInternship(request, response, next) {
  try {
    const result = await database.query(
      'DELETE FROM internships WHERE id = $1',
      [request.params.id]
    );
    if (!result.rowCount) {
      throw createHttpError(404, 'Internship not found');
    }
    response.json({
      status: 'success',
      data: { id: request.params.id },
      pagination: null
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createInternship,
  deleteInternship,
  getInternship,
  listInternships,
  updateInternship
};
