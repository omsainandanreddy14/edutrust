import mongoose from 'mongoose';
import EarlyWarning from '../models/EarlyWarning.js';
import StudentRisk from '../models/StudentRisk.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import {
  getStudentWarnings,
  getInstitutionWarnings,
  getWarningSummary as fetchWarningSummary,
  acknowledgeStudentWarning
} from '../services/earlyWarning.service.js';
import { generateRecommendations } from '../services/recommendation.service.js';
import { getFacultyAuthorizedSectionIds } from '../services/intervention.service.js';
import { resolveStudentActiveEnrollment } from '../utils/academicTerm.js';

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
 * GET /api/warnings/me
 * Authenticated student's own warnings + personalized recommendations
 */
export const getMyWarnings = async (req, res, next) => {
  try {
    const studentId = req.user.id;
    const institutionId = req.user.institutionId;
    const { status, page = 1, limit = 20 } = req.query;

    const activeEnrollment = await resolveStudentActiveEnrollment(studentId, institutionId);

    const activeSemesterId = activeEnrollment?.semesterId
      ? (activeEnrollment.semesterId._id || activeEnrollment.semesterId)
      : null;

    const result = await getStudentWarnings({
      studentId,
      institutionId,
      semesterId: activeSemesterId,
      status,
      page,
      limit
    });

    // Prioritize student's risk doc for their current active term
    let latestRisk = null;
    if (activeEnrollment?.semesterId) {
      latestRisk = await StudentRisk.findOne({
        studentId,
        institutionId,
        semesterId: activeEnrollment.semesterId
      }).lean();
    }
    if (!latestRisk) {
      latestRisk = await StudentRisk.findOne({
        studentId,
        institutionId
      }).sort({ evaluationTimestamp: -1, updatedAt: -1 }).lean();
    }

    const activeWarningTypes = result.warnings
      .filter(w => w.status !== 'RESOLVED')
      .map(w => w.warningType);

    const riskLevel = latestRisk
      ? (latestRisk.riskLevel || latestRisk.risk?.level || 'LOW')
      : 'NOT_EVALUATED';

    const overallAttPct = latestRisk?.overallAttendance?.percentage ?? (typeof latestRisk?.overallAttendance === 'number' ? latestRisk.overallAttendance : null);
    const recommendations = generateRecommendations({
      riskLevel,
      attendance: {
        overallPercentage: overallAttPct,
        totalClasses: latestRisk?.overallAttendance?.totalClasses ?? 0,
        attendedClasses: latestRisk?.overallAttendance?.attendedClasses ?? 0,
        trend: latestRisk?.attendanceTrend?.trend ?? 'INSUFFICIENT_DATA',
        consecutiveAbsences: latestRisk?.consecutiveAbsences?.currentStreak ?? 0,
        subjectBreakdown: latestRisk?.subjectWiseAttendance || [],
        recoveryCalculation: latestRisk?.attendanceRecovery || {}
      },
      academic: {
        normalizedAverage: latestRisk?.academicPerformance?.averageMarks ?? null,
        declinePoints: latestRisk?.academicPerformance?.academicDeclinePoints ?? 0,
        subjectPerformance: latestRisk?.academicPerformance?.subjectWise || []
      },
      triggeredRules: latestRisk?.triggeredRules || latestRisk?.risk?.triggeredRules || [],
      warningTypes: activeWarningTypes
    });

    res.status(200).json({
      success: true,
      data: result.warnings,
      recommendations,
      riskAssessment: latestRisk ? {
        riskLevel,
        riskScore: (riskLevel === 'INSUFFICIENT_DATA' || riskLevel === 'NOT_EVALUATED')
          ? null
          : (latestRisk.riskScore ?? latestRisk.risk?.score ?? null),
        reasons: latestRisk.riskReasons || latestRisk.risk?.reasons || [],
        evaluatedAt: latestRisk.evaluatedAt || latestRisk.evaluationTimestamp || latestRisk.updatedAt,
        attendance: {
          overallPercentage: latestRisk.overallAttendance?.percentage ?? (typeof latestRisk.overallAttendance === 'number' ? latestRisk.overallAttendance : null),
          totalClasses: latestRisk.overallAttendance?.totalClasses ?? 0,
          attendedClasses: latestRisk.overallAttendance?.attendedClasses ?? 0,
          trend: latestRisk.attendanceTrend?.trend ?? 'STABLE',
          weeklyHistory: (latestRisk.attendanceTrend?.weeklyPercentages || []).map(w => ({
            week: w.week,
            dateRange: w.dateRange || `Week ${w.week}`,
            percentage: w.percentage,
            totalClasses: w.totalClasses,
            attendedClasses: w.attendedClasses || 0
          })),
          consecutiveAbsences: latestRisk.consecutiveAbsences?.currentStreak ?? 0,
          declinePercentagePoints: latestRisk.attendanceTrend?.declinePercentagePoints ?? 0,
          subjectBreakdown: (latestRisk.subjectWiseAttendance || []).map(s => ({
            subjectId: s.subjectId,
            subjectCode: s.subjectCode,
            subjectName: s.subjectName,
            totalClasses: s.totalClasses ?? 0,
            attendedClasses: s.attendedClasses ?? 0,
            percentage: typeof s.percentage === 'number' ? s.percentage : null
          })),
          recoveryCalculation: latestRisk.attendanceRecovery
        },
        academic: {
          normalizedAverage: latestRisk.academicPerformance?.averageMarks ?? null,
          subjectPerformance: (latestRisk.academicPerformance?.subjectWise || []).map(s => ({
            subjectCode: s.subjectCode,
            subjectName: s.subjectName,
            averageMarks: s.averageMarks,
            totalAssessments: s.totalAssessments
          }))
        }
      } : {
        riskLevel: 'NOT_EVALUATED',
        riskScore: null,
        reasons: ['No risk evaluation has been performed for this student yet.'],
        evaluatedAt: null,
        attendance: {
          overallPercentage: null,
          totalClasses: 0,
          attendedClasses: 0,
          trend: 'INSUFFICIENT_DATA',
          weeklyHistory: [],
          consecutiveAbsences: 0,
          declinePercentagePoints: 0,
          subjectBreakdown: [],
          recoveryCalculation: {
            targetAttendance: 75,
            classesRequired: null,
            currentAttendance: null,
            isAchievable: true,
            note: 'No attendance records recorded yet.'
          }
        },
        academic: {
          normalizedAverage: null,
          subjectPerformance: []
        }
      },
      pagination: result.pagination,
      meta: result.meta
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/warnings
 * Filterable warnings list for authorized faculty & institution admins
 */
export const getWarnings = async (req, res, next) => {
  try {
    const { institutionId } = getTenantScope(req);
    const {
      studentId,
      subjectId,
      semesterId,
      severity,
      warningType,
      status,
      page = 1,
      limit = 25
    } = req.query;

    // If faculty, enforce assignment filter
    let assignedFilterStudentId = studentId;
    if (req.user.role === 'FACULTY') {
      const authorizedSections = await getFacultyAuthorizedSectionIds(req.user.id, institutionId);
      const enrollments = await StudentEnrollment.find({
        institutionId,
        sectionId: { $in: authorizedSections },
        status: 'ACTIVE'
      }).select('studentId').lean();

      const authorizedStudentIds = enrollments.map(e => String(e.studentId));

      if (studentId) {
        if (!authorizedStudentIds.includes(String(studentId))) {
          throw fail(403, 'Unauthorized: Student is not in your assigned sections');
        }
      } else {
        // Limit query to authorized students
        return res.status(200).json({
          success: true,
          ...(await getInstitutionWarnings({
            institutionId,
            studentId: { $in: authorizedStudentIds },
            subjectId,
            semesterId,
            severity,
            warningType,
            status,
            page,
            limit
          }))
        });
      }
    }

    const result = await getInstitutionWarnings({
      institutionId,
      studentId: assignedFilterStudentId,
      subjectId,
      semesterId,
      severity,
      warningType,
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
 * GET /api/warnings/summary
 * Institution or Faculty warning statistics
 */
export const getWarningSummary = async (req, res, next) => {
  try {
    const { institutionId } = getTenantScope(req);
    let assignedStudentIds = null;

    if (req.user.role === 'FACULTY') {
      const authorizedSections = await getFacultyAuthorizedSectionIds(req.user.id, institutionId);
      const enrollments = await StudentEnrollment.find({
        institutionId,
        sectionId: { $in: authorizedSections },
        status: 'ACTIVE'
      }).select('studentId').lean();
      assignedStudentIds = enrollments.map(e => e.studentId);
    }

    const summary = await fetchWarningSummary(institutionId, assignedStudentIds);

    res.status(200).json({
      success: true,
      data: summary
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/warnings/:id
 * Single warning details
 */
export const getWarningById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw fail(400, 'Invalid warning id');
    }

    const { institutionId } = getTenantScope(req);
    const warning = await EarlyWarning.findOne({ _id: id, institutionId })
      .populate('studentId', 'fullName email')
      .populate('subjectId', 'name code')
      .populate('semesterId', 'code name');

    if (!warning) {
      throw fail(404, 'Warning not found');
    }

    // Role checks
    if (req.user.role === 'STUDENT' && String(warning.studentId._id) !== String(req.user.id)) {
      throw fail(403, 'Unauthorized access to student warning');
    }

    if (req.user.role === 'FACULTY') {
      const authorizedSections = await getFacultyAuthorizedSectionIds(req.user.id, institutionId);
      const enrollment = await StudentEnrollment.findOne({
        institutionId,
        studentId: warning.studentId._id,
        status: 'ACTIVE'
      }).lean();

      if (!enrollment || !authorizedSections.includes(String(enrollment.sectionId))) {
        throw fail(403, 'Faculty is not assigned to this student\'s section');
      }
    }

    res.status(200).json({
      success: true,
      data: warning
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/warnings/:id/acknowledge
 * Student acknowledges their own warning
 */
export const acknowledgeWarning = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw fail(400, 'Invalid warning id');
    }

    const updated = await acknowledgeStudentWarning({
      warningId: id,
      studentId: req.user.id,
      institutionId: req.user.institutionId
    });

    res.status(200).json({
      success: true,
      message: 'Warning acknowledged successfully',
      data: updated
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/warnings/:id/read
 * Mark warning as read
 */
export const markWarningAsRead = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw fail(400, 'Invalid warning id');
    }

    const warning = await EarlyWarning.findOneAndUpdate(
      {
        _id: id,
        studentId: req.user.id,
        institutionId: req.user.institutionId
      },
      { $set: { isRead: true } },
      { new: true }
    );

    if (!warning) {
      throw fail(404, 'Warning not found or unauthorized');
    }

    res.status(200).json({
      success: true,
      data: warning
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/warnings/read-all
 * Mark all unread warnings for authenticated student as read
 */
export const markAllWarningsAsRead = async (req, res, next) => {
  try {
    const studentId = req.user.id;
    const institutionId = req.user.institutionId;

    await EarlyWarning.updateMany(
      {
        studentId,
        institutionId,
        isRead: false
      },
      { $set: { isRead: true } }
    );

    res.status(200).json({
      success: true,
      message: 'All notifications marked as read'
    });
  } catch (error) {
    next(error);
  }
};
