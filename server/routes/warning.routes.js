import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/role.js';
import {
  getMyWarnings,
  getWarnings,
  getWarningSummary,
  getWarningById,
  acknowledgeWarning,
  markWarningAsRead,
  markAllWarningsAsRead
} from '../controllers/warning.controller.js';

const router = express.Router();

router.use(requireAuth);

const staffRoles = requireRole('SUPER_ADMIN', 'INSTITUTION_ADMIN', 'FACULTY');

// Static routes before parameterized routes
router.get('/me', requireRole('STUDENT'), getMyWarnings);
router.get('/summary', staffRoles, getWarningSummary);
router.get('/', staffRoles, getWarnings);
router.patch('/read-all', requireRole('STUDENT'), markAllWarningsAsRead);

// Parameterized routes
router.get('/:id', getWarningById);
router.patch('/:id/acknowledge', requireRole('STUDENT'), acknowledgeWarning);
router.patch('/:id/read', requireRole('STUDENT'), markWarningAsRead);

export default router;
