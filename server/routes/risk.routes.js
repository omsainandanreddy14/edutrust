import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/role.js';
import {
  evaluateSingleStudent,
  evaluateAllStudents,
  getStudentsRiskList,
  getStudentRiskDetails,
  getRiskDashboard,
  getMyRiskAssessment,
  getMlModelComparison,
  getMlSelectedModelsController,
  getMlComparisonGraph,
  compareMlPredictions
} from '../controllers/risk.controller.js';

const router = express.Router();

// Enforce authentication on all risk endpoints
router.use(requireAuth);

const staffRoles = requireRole('SUPER_ADMIN', 'INSTITUTION_ADMIN', 'FACULTY');

// Multi-Model ML Comparison & Evaluation endpoints (DEMO_ONLY analytics for authorized staff/admins)
router.get('/ml/comparison', staffRoles, getMlModelComparison);
router.get('/ml/selected', staffRoles, getMlSelectedModelsController);
router.get('/ml/graphs/:filename', staffRoles, getMlComparisonGraph);
router.post('/ml/compare-predict', staffRoles, compareMlPredictions);

// Evaluation endpoints
router.post('/evaluate/:studentId', staffRoles, evaluateSingleStudent);
router.post('/evaluate-all', staffRoles, evaluateAllStudents);

// Query and dashboard endpoints
router.get('/students', staffRoles, getStudentsRiskList);
router.get('/dashboard', staffRoles, getRiskDashboard);
router.get('/dashboard/stats', staffRoles, getRiskDashboard);
router.get('/me', requireRole('STUDENT'), getMyRiskAssessment);
router.get('/students/:studentId', requireRole('SUPER_ADMIN', 'INSTITUTION_ADMIN', 'FACULTY', 'STUDENT'), getStudentRiskDetails);

export default router;
