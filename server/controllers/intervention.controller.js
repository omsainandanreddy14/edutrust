import mongoose from 'mongoose';
import Intervention from '../models/Intervention.js';
import {
  createIntervention,
  updateIntervention,
  getStudentVisibleInterventions,
  getStaffInterventions,
  getFacultyAuthorizedSectionIds
} from '../services/intervention.service.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';

const fail = (status, message) => {
  const err = new Error(message);
  err.status = status;
  return err;
};

const getTenantScope = (req) => {
  if (req.user.role === 'SUPER_ADMIN') {
    if (req.query.institutionId && mongoose.Types.ObjectId.isValid(req.query.institutionId)) {
      return { institutionId: new mongoose.Types.ObjectId(req.query.institutionId) };
    }
    return {};
  }
  if (!req.user.institutionId) {
    throw fail(403, 'User does not belong to a valid institution');
  }
  return { institutionId: new mongoose.Types.ObjectId(req.user.institutionId) };
};

/**
 * POST /api/interventions
 * Create an intervention record
 */
export const createInterventionHandler = async (req, res, next) => {
  try {
    const { institutionId } = getTenantScope(req);
    const {
      studentId,
      semesterId,
      warningId,
      interventionType,
      notes,
      studentVisibleSummary,
      followUpDate,
      status
    } = req.body;

    if (!studentId || !interventionType || !notes || !studentVisibleSummary) {
      throw fail(400, 'studentId, interventionType, notes, and studentVisibleSummary are required');
    }

    const intervention = await createIntervention({
      institutionId,
      actorUser: req.user,
      studentId,
      semesterId,
      warningId,
      interventionType,
      notes,
      studentVisibleSummary,
      followUpDate,
      status
    });

    res.status(201).json({
      success: true,
      message: 'Intervention recorded successfully',
      data: intervention
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/interventions
 * Staff query for interventions
 */
export const getInterventionsHandler = async (req, res, next) => {
  try {
    const { institutionId } = getTenantScope(req);
    const { studentId, status, page = 1, limit = 20 } = req.query;

    const result = await getStaffInterventions({
      institutionId,
      actorUser: req.user,
      studentId,
      status,
      page,
      limit
    });

    res.status(200).json({
      success: true,
      ...result
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/interventions/me
 * Student view of interventions (private faculty notes stripped)
 */
export const getMyInterventionsHandler = async (req, res, next) => {
  try {
    const studentId = req.user.id;
    const institutionId = req.user.institutionId;
    const { page = 1, limit = 20 } = req.query;

    const result = await getStudentVisibleInterventions({
      studentId,
      institutionId,
      page,
      limit
    });

    res.status(200).json({
      success: true,
      ...result
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/interventions/:id
 * Single intervention view with role filtering
 */
export const getInterventionByIdHandler = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw fail(400, 'Invalid intervention id');
    }

    const { institutionId } = getTenantScope(req);
    const query = { _id: id, institutionId };

    let intervention;
    if (req.user.role === 'STUDENT') {
      // Must belong to this student, without notes
      intervention = await Intervention.findOne({ ...query, studentId: req.user.id })
        .select('-notes')
        .populate('facultyId', 'fullName email')
        .populate('warningId', 'title severity warningType');
    } else {
      intervention = await Intervention.findOne(query)
        .populate('studentId', 'fullName email')
        .populate('facultyId', 'fullName email')
        .populate('warningId', 'title severity warningType');

      if (intervention && req.user.role === 'FACULTY') {
        const isAuthor = String(intervention.facultyId._id || intervention.facultyId) === String(req.user.id);
        if (!isAuthor) {
          const authorizedSections = await getFacultyAuthorizedSectionIds(req.user.id, institutionId);
          const enrollment = await StudentEnrollment.findOne({
            studentId: intervention.studentId._id || intervention.studentId,
            institutionId,
            status: 'ACTIVE'
          }).lean();
          if (!enrollment || !authorizedSections.includes(String(enrollment.sectionId))) {
            throw fail(403, 'Unauthorized access to intervention');
          }
        }
      }
    }

    if (!intervention) {
      throw fail(404, 'Intervention not found or unauthorized');
    }

    res.status(200).json({
      success: true,
      data: intervention
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/interventions/:id
 * Update an intervention (status, notes, student guidance, follow-up, outcome)
 */
export const updateInterventionHandler = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { institutionId } = getTenantScope(req);

    const updated = await updateIntervention({
      interventionId: id,
      institutionId,
      actorUser: req.user,
      updateData: req.body
    });

    res.status(200).json({
      success: true,
      message: 'Intervention updated successfully',
      data: updated
    });
  } catch (error) {
    next(error);
  }
};
