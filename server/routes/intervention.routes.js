import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/role.js';
import {
  createInterventionHandler,
  getInterventionsHandler,
  getMyInterventionsHandler,
  getInterventionByIdHandler,
  updateInterventionHandler
} from '../controllers/intervention.controller.js';

const router = express.Router();

router.use(requireAuth);

const staffRoles = requireRole('SUPER_ADMIN', 'INSTITUTION_ADMIN', 'FACULTY');

// Static routes
router.get('/me', requireRole('STUDENT'), getMyInterventionsHandler);
router.get('/', staffRoles, getInterventionsHandler);
router.post('/', staffRoles, createInterventionHandler);

// Parameterized routes
router.get('/:id', getInterventionByIdHandler);
router.patch('/:id', staffRoles, updateInterventionHandler);

export default router;
