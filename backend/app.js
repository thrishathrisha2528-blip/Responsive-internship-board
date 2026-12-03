const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const internshipRoutes = require('./routes/internshipRoutes');
const { createApplicationRouter } = require('./routes/applicationRoutes');
const authRoutes = require('./routes/authRoutes');
const { createHttpError, errorHandler } = require('./middleware/errorHandler');
const requestLogger = require('./middleware/requestLogger');

const app = express();
app.set('trust proxy', 1);
const allowedOrigins = (process.env.CORS_ORIGINS ||
  'http://localhost:8000,http://127.0.0.1:8000')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

app.disable('x-powered-by');
app.use(requestLogger);
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
  console.log('Request Origin:', origin);
  console.log('Allowed Origins:', allowedOrigins);

  const isAllowed = !origin || allowedOrigins.includes(origin);

  console.log('Origin Allowed:', isAllowed);

  callback(null, isAllowed);
},
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type']
}));
app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (request, response) => {
  response.json({
    status: 'success',
    data: { service: 'internhub-api', database: 'postgresql' },
    pagination: null
  });
});
app.use('/api/auth', authRoutes);
app.use('/api/internships', internshipRoutes);
app.use('/api/applications', createApplicationRouter());
app.use((request, response, next) => {
  next(createHttpError(404, 'API endpoint not found'));
});
app.use(errorHandler);

module.exports = app;
