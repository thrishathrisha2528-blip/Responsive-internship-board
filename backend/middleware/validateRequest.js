const { createHttpError } = require('./errorHandler');
const logger = require('../logger');

const allowedModes = new Set(['Remote', 'Hybrid', 'On-site']);
const internshipFields = new Set([
  'id',
  'title',
  'domain',
  'mode',
  'location',
  'skills',
  'openings',
  'duration_weeks',
  'applications_open'
]);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function rejectUnknownFields(body, allowedFields) {
  if (Object.keys(body).some(field => !allowedFields.has(field))) {
    throw createHttpError(400, 'Request contains unsupported fields');
  }
}

function validateText(value, field, maxLength, { optional = false } = {}) {
  if (optional && (value === undefined || value === null || value === '')) {
    return null;
  }
  if (typeof value !== 'string') {
    throw createHttpError(400, `${field} must be a string`);
  }

  const text = value.trim();
  if (!text || text.length > maxLength) {
    throw createHttpError(400, `${field} is required and must be at most ${maxLength} characters`);
  }
  return text;
}

function validatePositiveInteger(value, field, { optional = false } = {}) {
  if (optional && (value === undefined || value === null)) {
    return null;
  }
  if (!Number.isInteger(value) || value <= 0) {
    throw createHttpError(400, `${field} must be a positive integer`);
  }
  return value;
}

function validateInternshipRequest({ requireId = false } = {}) {
  return (request, response, next) => {
    try {
      const body = request.body;
      if (!isObject(body)) {
        throw createHttpError(400, 'Request body must be a JSON object');
      }
      rejectUnknownFields(body, internshipFields);

      const id = requireId
        ? validateText(body.id, 'id', 50)
        : request.params.id;
      if (!requireId && body.id !== undefined && body.id !== id) {
        throw createHttpError(400, 'id cannot differ from the URL id');
      }
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/.test(id)) {
        throw createHttpError(400, 'id contains unsupported characters');
      }

      if (typeof body.mode !== 'string' || !allowedModes.has(body.mode)) {
        throw createHttpError(400, 'mode must be Remote, Hybrid, or On-site');
      }
      if (!Array.isArray(body.skills) || body.skills.length > 50) {
        throw createHttpError(400, 'skills must be an array of up to 50 strings');
      }
      const skills = body.skills.map(skill => validateText(skill, 'each skill', 80));

      let applicationsOpen = true;
      if (body.applications_open !== undefined) {
        if (body.applications_open === true || body.applications_open === 1) {
          applicationsOpen = true;
        } else if (body.applications_open === false || body.applications_open === 0) {
          applicationsOpen = false;
        } else {
          throw createHttpError(400, 'applications_open must be a boolean or 0/1');
        }
      }

      request.validatedInternship = {
        id,
        title: validateText(body.title, 'title', 200),
        domain: validateText(body.domain, 'domain', 100),
        mode: body.mode,
        location: validateText(body.location, 'location', 150, { optional: true }),
        skills,
        openings: validatePositiveInteger(body.openings, 'openings'),
        duration_weeks: validatePositiveInteger(body.duration_weeks, 'duration_weeks', { optional: true }),
        applications_open: applicationsOpen,
        applicationsOpenProvided: body.applications_open !== undefined
      };

      next();
    } catch (error) {
      next(error);
    }
  };
}

function parsePositiveQueryInteger(value, field, fallback, maximum) {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    throw createHttpError(400, `${field} must be a positive integer`);
  }

  const number = Number(value);
  if (!Number.isSafeInteger(number) || number > maximum) {
    throw createHttpError(400, `${field} must not exceed ${maximum}`);
  }
  return number;
}

function validateInternshipQuery(request, response, next) {
  try {
    const { page: rawPage, limit: rawLimit, search, domain, mode } = request.query;
    request.validatedQuery = {
      page: parsePositiveQueryInteger(rawPage, 'page', 1, 1000000),
      limit: parsePositiveQueryInteger(rawLimit, 'limit', 5, 100),
      search: search === undefined ? '' : validateText(search, 'search', 200, { optional: true }) || '',
      domain: domain === undefined ? '' : validateText(domain, 'domain', 100, { optional: true }) || '',
      mode: mode === undefined ? '' : validateText(mode, 'mode', 20, { optional: true }) || ''
    };
    if (request.validatedQuery.mode && !allowedModes.has(request.validatedQuery.mode)) {
      throw createHttpError(400, 'mode must be Remote, Hybrid, or On-site');
    }
    next();
  } catch (error) {
    next(error);
  }
}

function validateApplicationRequest(request, response, next) {
  try {
    const body = request.body;
    if (!isObject(body)) {
      throw createHttpError(400, 'Request body must be a JSON object');
    }
    const allowedFields = new Set([
      'internship_id',
      'applicant_name',
      'applicant_email',
      'applicant_phone',
      'college_name',
      'course_department',
      'year_of_study',
      'cover_letter'
    ]);
    rejectUnknownFields(body, allowedFields);

    const applicantName = validateText(body.applicant_name, 'applicant_name', 100);
    if (applicantName.length < 2) {
      throw createHttpError(400, 'applicant_name must contain at least 2 characters');
    }
    const applicantEmail = validateText(body.applicant_email, 'applicant_email', 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(applicantEmail)) {
      throw createHttpError(400, 'applicant_email must be a valid email address');
    }
    const applicantPhone = validateText(body.applicant_phone, 'applicant_phone', 20);
    const phoneDigits = applicantPhone.replace(/\D/g, '');
    if (!/^\+?[0-9\s().-]+$/.test(applicantPhone) || phoneDigits.length < 7 || phoneDigits.length > 15) {
      throw createHttpError(400, 'applicant_phone must be a valid phone number');
    }
    const yearOfStudy = body.year_of_study;
    if (!Number.isInteger(yearOfStudy) || yearOfStudy < 1 || yearOfStudy > 10) {
      throw createHttpError(400, 'year_of_study must be an integer between 1 and 10');
    }
    const coverLetter = validateText(body.cover_letter, 'cover_letter', 3000);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(coverLetter)) {
      throw createHttpError(400, 'cover_letter contains unsupported characters');
    }
    const collegeName = validateText(body.college_name, 'college_name', 150);
    const courseDepartment = validateText(body.course_department, 'course_department', 150);
    if (/[\u0000-\u001f\u007f]/.test(`${applicantName}${collegeName}${courseDepartment}`)) {
      throw createHttpError(400, 'Application text fields contain unsupported characters');
    }

    request.validatedApplication = {
      internship_id: validateText(body.internship_id, 'internship_id', 50),
      applicant_name: applicantName,
      applicant_email: applicantEmail,
      applicant_phone: applicantPhone,
      college_name: collegeName,
      course_department: courseDepartment,
      year_of_study: yearOfStudy,
      cover_letter: coverLetter
    };
    next();
  } catch (error) {
    logger.warn('application.submission.failed', {
      stage: 'validation',
      statusCode: Number.isInteger(error.statusCode) ? error.statusCode : 400
    });
    next(error);
  }
}

function validateAuthRequest(type) {
  const allowedFields = type === 'register'
    ? new Set(['name', 'email', 'password'])
    : new Set(['email', 'password']);

  return (request, response, next) => {
    try {
      const body = request.body;
      if (!isObject(body)) {
        throw createHttpError(400, 'Request body must be a JSON object');
      }
      rejectUnknownFields(body, allowedFields);

      const email = validateText(body.email, 'email', 254).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw createHttpError(400, 'email must be a valid email address');
      }
      if (typeof body.password !== 'string' ||
          body.password.length < 8 || body.password.length > 128 ||
          body.password.trim().length === 0) {
        throw createHttpError(400, 'password must contain 8 to 128 characters');
      }

      request.validatedAuth = {
        name: type === 'register' ? validateText(body.name, 'name', 100) : undefined,
        email,
        password: body.password
      };
      if (type === 'register' && request.validatedAuth.name.length < 2) {
        throw createHttpError(400, 'name must contain at least 2 characters');
      }
      if (type === 'register' && /[\u0000-\u001f\u007f]/.test(request.validatedAuth.name)) {
        throw createHttpError(400, 'name contains unsupported characters');
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

module.exports = {
  validateAuthRequest,
  validateApplicationRequest,
  validateInternshipQuery,
  validateInternshipRequest
};
