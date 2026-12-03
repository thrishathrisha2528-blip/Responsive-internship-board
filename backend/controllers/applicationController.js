const database = require('../database/connection');
const { createHttpError } = require('../middleware/errorHandler');
const logger = require('../logger');

async function createApplication(request, response, next) {
  try {
    const application = request.validatedApplication;
    const internshipResult = await database.query(`
      SELECT id, applications_open
      FROM internships
      WHERE id = $1
    `, [application.internship_id]);
    const internship = internshipResult.rows[0];

    if (!internship) {
      throw createHttpError(404, 'Internship not found');
    }
    if (!internship.applications_open) {
      throw createHttpError(409, 'Applications are closed for this internship');
    }

    const duplicate = await database.query(`
      SELECT id FROM applications
      WHERE internship_id = $1 AND lower(applicant_email) = lower($2)
    `, [application.internship_id, application.applicant_email]);
    if (duplicate.rowCount) {
      throw createHttpError(409, 'An application already exists for this internship and email');
    }

    const created = await database.query(`
      INSERT INTO applications (
        internship_id,
        applicant_name,
        applicant_email,
        applicant_phone,
        college_name,
        course_department,
        year_of_study,
        cover_letter
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING id, internship_id,
        to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') AS created_at
    `, [
      application.internship_id,
      application.applicant_name,
      application.applicant_email,
      application.applicant_phone,
      application.college_name,
      application.course_department,
      application.year_of_study,
      application.cover_letter
    ]);

    response.status(201).json({
      status: 'success',
      data: created.rows[0],
      pagination: null
    });
    logger.info('application.submission.succeeded');
  } catch (error) {
    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : undefined;
    const details = {
      statusCode,
      errorName: error.name || 'Error',
      errorCode: error.code
    };
    if (statusCode && statusCode < 500) {
      logger.warn('application.submission.failed', details);
    } else {
      logger.error('application.submission.failed', details);
    }
    next(error);
  }
}

module.exports = { createApplication };
