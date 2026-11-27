import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { loadProjectEnvironment } from './config/fabricConfig.js';

await loadProjectEnvironment();

import authRoutes from './routes/auth.routes.js';
import superAdminRoutes from './routes/superAdmin.routes.js';
import institutionRoutes from './routes/institution.routes.js';
import departmentRoutes from './routes/department.routes.js';
import userRoutes from './routes/user.routes.js';
import auditRoutes from './routes/audit.routes.js';
import programRoutes from './routes/program.routes.js';
import academicYearRoutes from './routes/academicYear.routes.js';
import semesterRoutes from './routes/semester.routes.js';
import sectionRoutes from './routes/section.routes.js';
import facultyAssignmentRoutes from './routes/facultyAssignment.routes.js';
import studentEnrollmentRoutes from './routes/studentEnrollment.routes.js';
import { requireAuth } from './middleware/auth.js';
import { getAcademicStructure } from './controllers/academic.controller.js';
import { errorHandler } from './middleware/errorHandler.js';
import module3Routes from './routes/module3.routes.js';
import integrityRoutes from './routes/integrity.routes.js';
import allocationRoutes from './routes/allocation.routes.js';
import timetableRoutes from './routes/timetable.routes.js';
import qrVerificationRoutes from './routes/qrVerification.routes.js';
import riskRoutes from './routes/risk.routes.js';
import warningRoutes from './routes/warning.routes.js';
import interventionRoutes from './routes/intervention.routes.js';


const app = express();

// Security Middlewares
app.use(helmet());

const allowedOrigins = (process.env.CORS_ORIGINS || process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('CORS origin is not allowed'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  })
);

// Body and Cookie Parsers
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser(process.env.COOKIE_SECRET));

// Rate Limiter for API endpoints
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 500, // max requests per windowMs
  message: {
    success: false,
    message: 'Too many requests from this IP, please try again after 15 minutes'
  }
});
app.use('/api/', apiLimiter);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'EduTrust Module 1 API is running smoothly',
    timestamp: new Date().toISOString()
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/super-admin', superAdminRoutes);
app.use('/api/institution', institutionRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/programs', programRoutes);
app.use('/api/academic-years', academicYearRoutes);
app.use('/api/semesters', semesterRoutes);
app.use('/api/sections', sectionRoutes);
app.use('/api/faculty-assignments', facultyAssignmentRoutes);
app.use('/api/student-enrollments', studentEnrollmentRoutes);
app.get('/api/academic-structure', requireAuth, getAcademicStructure);
app.use('/api/users', userRoutes);
app.use('/api/audit-logs', auditRoutes);
app.use('/api/module3', module3Routes);
app.use('/api/module4/integrity', integrityRoutes);
app.use('/api/allocation', allocationRoutes);
app.use('/api', qrVerificationRoutes);
app.use(qrVerificationRoutes);
app.use('/api', timetableRoutes);
app.use('/api', module3Routes);
app.use('/api/risk', riskRoutes);
app.use('/api/warnings', warningRoutes);
app.use('/api/interventions', interventionRoutes);

// 404 Handler for unknown API routes
app.use('/api/*', (req, res) => {
  res.status(404).json({
    success: false,
    message: `API Route '${req.originalUrl}' not found`
  });
});

// Centralized Error Middleware
app.use(errorHandler);

export default app;
