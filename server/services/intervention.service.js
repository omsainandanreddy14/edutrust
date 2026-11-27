import mongoose from 'mongoose';
import Intervention from '../models/Intervention.js';
import EarlyWarning from '../models/EarlyWarning.js';
import User from '../models/User.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { FacultyAssignment } from '../models/FacultyAssignment.js';

const fail = (status, message) => {
  const err = new Error(message);
  err.status = status;
  return err;
};

/**
 * Retrieve sections that a faculty member is assigned to teach.
 */
export const getFacultyAuthorizedSectionIds = async (facultyId, institutionId) => {
  const assignments = await FacultyAssignment.find({
    institutionId,
    facultyId,
    status: 'ACTIVE'
  }).select('sectionId').lean();

  return assignments.map(a => String(a.sectionId));
};

/**
 * Create a new intervention with strict RBAC & multi-tenant isolation.
 */
export const createIntervention = async ({
  institutionId,
  actorUser,
  studentId,
  semesterId,
  warningId = null,
  interventionType,
  notes,
  studentVisibleSummary,
  followUpDate = null,
  status = 'PENDING'
}) => {
  if (!mongoose.Types.ObjectId.isValid(studentId)) {
    throw fail(400, 'Invalid studentId');
  }

  // 1. Verify student exists in the same institution
  const student = await User.findOne({
    _id: studentId,
    institutionId,
    role: 'STUDENT'
  }).lean();

  if (!student) {
    throw fail(404, 'Student not found in your authorized institution');
  }

  // 2. Fetch student's enrollment
  const enrollmentQuery = {
    studentId,
    institutionId,
    status: 'ACTIVE'
  };
  if (semesterId && mongoose.Types.ObjectId.isValid(semesterId)) {
    enrollmentQuery.semesterId = semesterId;
  }
  const enrollment = await StudentEnrollment.findOne(enrollmentQuery).lean();
  if (!enrollment) {
    throw fail(400, 'Student has no active enrollment for the specified semester');
  }

  // 3. Faculty permission check
  if (actorUser.role === 'FACULTY') {
    const authorizedSections = await getFacultyAuthorizedSectionIds(actorUser.id, institutionId);
    if (!authorizedSections.includes(String(enrollment.sectionId))) {
      throw fail(403, 'Faculty is not assigned to this student\'s section');
    }
  }

  // 4. Verify warningId if provided
  if (warningId) {
    if (!mongoose.Types.ObjectId.isValid(warningId)) {
      throw fail(400, 'Invalid warningId');
    }
    const warning = await EarlyWarning.findOne({
      _id: warningId,
      institutionId,
      studentId
    }).lean();
    if (!warning) {
      throw fail(404, 'Referenced warning not found or belongs to another student');
    }
  }

  // 5. Create intervention
  const intervention = await Intervention.create({
    institutionId,
    studentId,
    facultyId: actorUser.id,
    semesterId: enrollment.semesterId,
    warningId: warningId || null,
    interventionType,
    notes: notes.trim(),
    studentVisibleSummary: studentVisibleSummary.trim(),
    followUpDate: followUpDate ? new Date(followUpDate) : null,
    status
  });

  return intervention;
};

/**
 * Update an existing intervention
 */
export const updateIntervention = async ({
  interventionId,
  institutionId,
  actorUser,
  updateData = {}
}) => {
  if (!mongoose.Types.ObjectId.isValid(interventionId)) {
    throw fail(400, 'Invalid interventionId');
  }

  const intervention = await Intervention.findOne({
    _id: interventionId,
    institutionId
  });

  if (!intervention) {
    throw fail(404, 'Intervention not found in your institution');
  }

  // Check authorization
  if (actorUser.role === 'FACULTY') {
    // Must be either the creating faculty or assigned to student's section
    const isAuthor = String(intervention.facultyId) === String(actorUser.id);
    if (!isAuthor) {
      const enrollment = await StudentEnrollment.findOne({
        studentId: intervention.studentId,
        institutionId,
        status: 'ACTIVE'
      }).lean();
      const authorizedSections = await getFacultyAuthorizedSectionIds(actorUser.id, institutionId);
      if (!enrollment || !authorizedSections.includes(String(enrollment.sectionId))) {
        throw fail(403, 'Unauthorized: You are not assigned to this student or intervention');
      }
    }
  } else if (actorUser.role !== 'INSTITUTION_ADMIN' && actorUser.role !== 'SUPER_ADMIN') {
    throw fail(403, 'Students cannot update interventions');
  }

  if (updateData.status) {
    intervention.status = updateData.status;
  }
  if (updateData.notes) {
    intervention.notes = updateData.notes.trim();
  }
  if (updateData.studentVisibleSummary) {
    intervention.studentVisibleSummary = updateData.studentVisibleSummary.trim();
  }
  if (updateData.followUpDate !== undefined) {
    intervention.followUpDate = updateData.followUpDate ? new Date(updateData.followUpDate) : null;
  }
  if (updateData.outcome !== undefined) {
    intervention.outcome = updateData.outcome ? updateData.outcome.trim() : null;
  }

  await intervention.save();
  return intervention;
};

/**
 * Retrieve interventions visible to student (private faculty notes omitted).
 */
export const getStudentVisibleInterventions = async ({
  studentId,
  institutionId,
  page = 1,
  limit = 20
}) => {
  const query = { studentId, institutionId };
  const skip = (Math.max(1, parseInt(page, 10)) - 1) * parseInt(limit, 10);
  const total = await Intervention.countDocuments(query);

  const interventions = await Intervention.find(query)
    .select('-notes') // Hide private faculty notes from student
    .populate('facultyId', 'fullName email')
    .populate('warningId', 'title severity warningType')
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(parseInt(limit, 10));

  return {
    interventions,
    pagination: {
      total,
      page: parseInt(page, 10),
      pages: Math.ceil(total / limit) || 1,
      limit: parseInt(limit, 10)
    }
  };
};

/**
 * Query interventions for faculty or admin with full details.
 */
export const getStaffInterventions = async ({
  institutionId,
  actorUser,
  studentId = null,
  status = null,
  page = 1,
  limit = 20
}) => {
  const query = { institutionId };

  if (studentId && mongoose.Types.ObjectId.isValid(studentId)) {
    query.studentId = studentId;
  }

  if (status) {
    query.status = status;
  }

  // If faculty, limit to assigned students or own interventions
  if (actorUser.role === 'FACULTY') {
    const authorizedSections = await getFacultyAuthorizedSectionIds(actorUser.id, institutionId);
    const assignedEnrollments = await StudentEnrollment.find({
      institutionId,
      sectionId: { $in: authorizedSections },
      status: 'ACTIVE'
    }).select('studentId').lean();

    const assignedStudentIds = assignedEnrollments.map(e => e.studentId);
    query.$or = [
      { facultyId: actorUser.id },
      { studentId: { $in: assignedStudentIds } }
    ];
  }

  const skip = (Math.max(1, parseInt(page, 10)) - 1) * parseInt(limit, 10);
  const total = await Intervention.countDocuments(query);

  const interventions = await Intervention.find(query)
    .populate('studentId', 'fullName email')
    .populate('facultyId', 'fullName email')
    .populate('warningId', 'title severity warningType')
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(parseInt(limit, 10));

  return {
    interventions,
    pagination: {
      total,
      page: parseInt(page, 10),
      pages: Math.ceil(total / limit) || 1,
      limit: parseInt(limit, 10)
    }
  };
};
