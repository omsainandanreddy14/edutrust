import mongoose from 'mongoose';
import { StudentRisk } from '../models/StudentRisk.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { FacultyAssignment } from '../models/FacultyAssignment.js';
import { User } from '../models/User.js';
import { extractStudentRiskFeatures } from '../services/riskFeature.service.js';
import { evaluateRisk } from '../services/riskEngine.service.js';
import { evaluateHybridRisk } from '../services/hybridRisk.service.js';
import { evaluateAndSyncWarnings } from '../services/earlyWarning.service.js';
import { resolveCurrentAcademicYear, resolveStudentActiveEnrollment } from '../utils/academicTerm.js';
import { logAudit } from '../utils/auditLogger.js';
import {
  formatFeaturesForMl,
  getMlComparisonData,
  getMlSelectedModels,
  getMlReportGraphBuffer,
  compareStudentRiskMl
} from '../services/mlPrediction.service.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const oid = (v, name = 'id') => {
  if (!mongoose.Types.ObjectId.isValid(v)) throw fail(400, `Invalid ${name}`);
  return new mongoose.Types.ObjectId(v);
};

/**
 * Validate and derive institution scope based on authenticated actor.
 * Never trusts client-supplied institutionId for non-superadmins.
 */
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
 * Check if a faculty member is authorized to access a given section or student.
 */
const getFacultyAuthorizedSections = async (facultyId, institutionId) => {
  const assignments = await FacultyAssignment.find({
    institutionId,
    facultyId,
    status: 'ACTIVE'
  }).select('sectionId').lean();

  return assignments.map(a => String(a.sectionId));
};

/**
 * Helper to evaluate and persist a single student's risk profile.
 */
const evaluateAndSaveStudent = async (studentId, req) => {
  const studentObjectId = oid(studentId, 'studentId');
  const tenantScope = getTenantScope(req);

  // 1. Fetch student user
  const student = await User.findOne({
    _id: studentObjectId,
    role: 'STUDENT',
    ...(tenantScope.institutionId ? { institutionId: tenantScope.institutionId } : {})
  }).lean();

  if (!student) {
    throw fail(404, 'Student not found in your authorized institution');
  }

  // 2. Fetch active enrollment (deterministic term resolution)
  const enrollment = await resolveStudentActiveEnrollment(studentObjectId, student.institutionId);

  if (!enrollment) {
    throw fail(404, 'No active enrollment found for this student');
  }

  // 3. Faculty authorization check
  if (req.user.role === 'FACULTY') {
    const authorizedSections = await getFacultyAuthorizedSections(req.user.id, student.institutionId);
    const studentSectionId = String(enrollment.sectionId?._id || enrollment.sectionId);
    if (!authorizedSections.includes(studentSectionId)) {
      throw fail(403, 'Faculty is not assigned to teach this student\'s section');
    }
  }

  // 4. Extract features
  const features = await extractStudentRiskFeatures({
    institutionId: student.institutionId,
    studentId: studentObjectId,
    enrollment
  });

  // 5. Evaluate risk using hybrid engine (evaluates rules + ML with safe fallback)
  const evaluation = await evaluateHybridRisk(features);

  // 6. Safe upsert into StudentRisk
  const riskDoc = await StudentRisk.findOneAndUpdate(
    {
      institutionId: student.institutionId,
      studentId: studentObjectId,
      semesterId: enrollment.semesterId
    },
    {
      $set: {
        institutionId: student.institutionId,
        studentId: studentObjectId,
        enrollmentId: enrollment._id,
        departmentId: enrollment.departmentId?._id || enrollment.departmentId,
        programId: enrollment.programId?._id || enrollment.programId,
        academicYearId: enrollment.academicYearId?._id || enrollment.academicYearId,
        semesterId: enrollment.semesterId?._id || enrollment.semesterId,
        sectionId: enrollment.sectionId?._id || enrollment.sectionId,
        overallAttendance: features.overallAttendance,
        subjectWiseAttendance: features.subjectWiseAttendance,
        lowestSubjectAttendance: features.lowestSubjectAttendance,
        subjectsBelowThresholdCount: features.subjectsBelowThresholdCount,
        consecutiveAbsences: features.consecutiveAbsences,
        attendanceTrend: features.attendanceTrend,
        academicPerformance: features.academicPerformance,
        riskScore: evaluation.riskScore,
        riskLevel: evaluation.riskLevel,
        finalRiskLevel: evaluation.finalRiskLevel,
        ruleBasedRisk: evaluation.ruleBasedRisk,
        mlPrediction: evaluation.mlPrediction,
        fallbackReason: evaluation.fallbackReason,
        triggeredRules: evaluation.triggeredRules,
        riskReasons: evaluation.riskReasons,
        attendanceRecovery: evaluation.attendanceRecovery,
        recommendation: evaluation.recommendation,
        dataCompleteness: features.dataCompleteness,
        predictionMethod: evaluation.predictionMethod,
        ruleVersion: evaluation.ruleVersion,
        evaluationTimestamp: evaluation.evaluationTimestamp,
        evaluatedBy: req.user.id
      }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).populate([
    { path: 'studentId', select: 'fullName email registrationNumber profilePhoto' },
    { path: 'departmentId', select: 'name code' },
    { path: 'sectionId', select: 'name code' }
  ]).lean();

  // Audit log
  await logAudit({
    req,
    institutionId: student.institutionId,
    action: 'STUDENT_RISK_EVALUATED',
    entityType: 'StudentRisk',
    entityId: riskDoc._id,
    metadata: {
      studentId: studentObjectId,
      riskScore: evaluation.riskScore,
      riskLevel: evaluation.riskLevel,
      predictionMethod: evaluation.predictionMethod
    }
  });

  // Sync early warnings for student
  try {
    await evaluateAndSyncWarnings({
      _id: riskDoc._id,
      institutionId: student.institutionId,
      studentId: studentObjectId,
      semesterId: enrollment.semesterId,
      attendance: {
        overallPercentage: features.overallAttendance?.percentage ?? features.overallAttendance,
        attendedSessions: features.overallAttendance?.attendedClasses ?? features.attendedSessions,
        totalSessions: features.overallAttendance?.totalClasses ?? features.totalSessions,
        consecutiveAbsences: features.consecutiveAbsences?.currentStreak ?? features.consecutiveAbsences,
        trend: features.attendanceTrend?.trend ?? features.attendanceTrend,
        declinePercentagePoints: features.attendanceTrend?.declinePercentagePoints ?? features.declinePercentagePoints,
        recent14dPercentage: features.attendanceTrend?.recentPercentage,
        prior14dPercentage: features.attendanceTrend?.previousPercentage,
        subjectBreakdown: features.subjectWiseAttendance,
        recoveryCalculation: evaluation.attendanceRecovery,
        isDataSufficient: features.dataCompleteness?.status !== 'INSUFFICIENT' && (features.overallAttendance?.totalClasses ?? 0) >= 3
      },
      academic: {
        normalizedAverage: features.academicPerformance?.averageMarks ?? features.academicPerformance?.normalizedAverage,
        declinePoints: features.academicPerformance?.academicDeclinePoints ?? features.academicPerformance?.declinePoints,
        subjectPerformance: features.academicPerformance?.subjectWise ?? features.academicPerformance?.subjectBreakdown
      },
      risk: {
        score: evaluation.riskScore,
        level: evaluation.finalRiskLevel || evaluation.riskLevel,
        reasons: evaluation.riskReasons,
        triggeredRules: evaluation.triggeredRules
      }
    });
  } catch (warningErr) {
    console.error('[Warning Sync Error]', warningErr.message);
  }

  return formatRiskResponse(riskDoc, student);
};

/**
 * Format risk assessment into standard user response
 */
const formatRiskResponse = (riskDoc, studentDoc = null) => {
  const student = studentDoc || riskDoc.studentId;
  const totalClasses = riskDoc.overallAttendance?.totalClasses ?? 0;
  const overallAtt = typeof riskDoc.overallAttendance?.percentage === 'number'
    ? riskDoc.overallAttendance.percentage
    : (typeof riskDoc.overallAttendance === 'number' ? riskDoc.overallAttendance : (totalClasses > 0 ? 0 : null));

  return {
    _id: riskDoc._id,
    studentId: student?._id || riskDoc.studentId,
    studentName: student?.fullName || 'Student',
    studentEmail: student?.email || '',
    registrationNumber: student?.registrationNumber || '',
    institutionId: riskDoc.institutionId,
    department: riskDoc.departmentId,
    section: riskDoc.sectionId,
    overallAttendance: overallAtt,
    totalClasses: totalClasses,
    attendedClasses: riskDoc.overallAttendance?.attendedClasses ?? 0,
    lowestSubjectAttendance: typeof riskDoc.lowestSubjectAttendance === 'number'
      ? riskDoc.lowestSubjectAttendance
      : (totalClasses > 0 ? 0 : null),
    consecutiveAbsences: riskDoc.consecutiveAbsences?.currentStreak ?? 0,
    maxConsecutiveAbsences: riskDoc.consecutiveAbsences?.maxStreak ?? 0,
    attendanceDecline: riskDoc.attendanceTrend?.declinePercentagePoints ?? 0,
    attendanceTrend: riskDoc.attendanceTrend?.trend ?? 'INSUFFICIENT_DATA',
    averageMarks: riskDoc.academicPerformance?.averageMarks ?? null,
    riskScore: (riskDoc.riskLevel === 'INSUFFICIENT_DATA' || riskDoc.riskLevel === 'NOT_EVALUATED') ? null : riskDoc.riskScore,
    riskLevel: riskDoc.riskLevel,
    predictionMethod: riskDoc.predictionMethod || 'RULE_BASED',
    ruleVersion: riskDoc.ruleVersion || '1.0.0',
    riskReasons: riskDoc.riskReasons || [],
    triggeredRules: riskDoc.triggeredRules || [],
    subjectWiseAttendance: (riskDoc.subjectWiseAttendance || []).map(s => ({
      subjectId: s.subjectId,
      subjectCode: s.subjectCode || 'SUB',
      subjectName: s.subjectName || 'Subject',
      totalClasses: s.totalClasses ?? 0,
      attendedClasses: s.attendedClasses ?? 0,
      percentage: typeof s.percentage === 'number' ? s.percentage : null,
      belowThreshold: !!s.belowThreshold
    })),
    academicPerformance: riskDoc.academicPerformance || {},
    attendanceRecovery: {
      targetAttendance: riskDoc.attendanceRecovery?.targetAttendance ?? 75,
      classesRequired: totalClasses > 0 ? (riskDoc.attendanceRecovery?.classesRequired ?? 0) : null,
      currentAttendance: overallAtt,
      isAchievable: riskDoc.attendanceRecovery?.isAchievable ?? true,
      note: riskDoc.attendanceRecovery?.note || ''
    },
    recommendation: riskDoc.recommendation || '',
    dataStatus: riskDoc.dataCompleteness?.status || (totalClasses === 0 ? 'INSUFFICIENT' : 'SUFFICIENT'),
    evaluationTimestamp: riskDoc.evaluationTimestamp || riskDoc.updatedAt
  };
};

// ==========================================
// CONTROLLER HANDLERS
// ==========================================

/**
 * POST /api/risk/evaluate/:studentId
 * Evaluate risk for an individual student.
 */
export const evaluateSingleStudent = async (req, res, next) => {
  try {
    if (['STUDENT'].includes(req.user.role)) {
      throw fail(403, 'Students are not authorized to trigger risk evaluations');
    }

    const { studentId } = req.params;
    const result = await evaluateAndSaveStudent(studentId, req);

    res.status(200).json({
      success: true,
      message: 'Student risk evaluated successfully',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/risk/evaluate-all
 * Bulk evaluate authorized students in bounded chunks.
 */
export const evaluateAllStudents = async (req, res, next) => {
  try {
    if (['STUDENT'].includes(req.user.role)) {
      throw fail(403, 'Students are not authorized to trigger bulk risk evaluations');
    }

    const tenantScope = getTenantScope(req);
    const query = { status: 'ACTIVE', ...tenantScope };

    // Faculty is scoped to their authorized sections
    if (req.user.role === 'FACULTY') {
      const authorizedSections = await getFacultyAuthorizedSections(req.user.id, req.user.institutionId);
      if (authorizedSections.length === 0) {
        return res.status(200).json({
          success: true,
          message: 'No active sections assigned to this faculty',
          count: 0,
          data: []
        });
      }
      query.sectionId = { $in: authorizedSections };
    }

    // Optional filters
    if (req.body.departmentId && mongoose.Types.ObjectId.isValid(req.body.departmentId)) {
      query.departmentId = new mongoose.Types.ObjectId(req.body.departmentId);
    }
    if (req.body.semesterId && mongoose.Types.ObjectId.isValid(req.body.semesterId)) {
      query.semesterId = new mongoose.Types.ObjectId(req.body.semesterId);
    }
    if (req.body.sectionId && mongoose.Types.ObjectId.isValid(req.body.sectionId)) {
      query.sectionId = new mongoose.Types.ObjectId(req.body.sectionId);
    }

    // Enforce bounded batch limit (max 200 per invocation)
    const limit = Math.min(200, Math.max(1, Number(req.body.limit || req.query.limit) || 100));
    const enrollments = await StudentEnrollment.find(query).limit(limit).lean();

    const evaluations = [];
    const errors = [];

    // Process in bounded sequential chunks of 5 to protect database connection pool
    for (const e of enrollments) {
      try {
        const evaluated = await evaluateAndSaveStudent(e.studentId, req);
        evaluations.push(evaluated);
      } catch (err) {
        errors.push({ studentId: e.studentId, error: err.message });
      }
    }

    res.status(200).json({
      success: true,
      message: `Evaluated ${evaluations.length} students successfully`,
      totalTargeted: enrollments.length,
      evaluatedCount: evaluations.length,
      errorCount: errors.length,
      data: evaluations
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/risk/students
 * Retrieve paginated student risk evaluations with filters.
 */
export const getStudentsRiskList = async (req, res, next) => {
  try {
    if (req.user.role === 'STUDENT') {
      throw fail(403, 'Students can only access their own risk assessment via /api/risk/me');
    }

    const tenantScope = getTenantScope(req);
    const query = { ...tenantScope };

    // Faculty scoping
    if (req.user.role === 'FACULTY') {
      const authorizedSections = await getFacultyAuthorizedSections(req.user.id, req.user.institutionId);
      query.sectionId = { $in: authorizedSections };
    }

    // Filters
    if (req.query.riskLevel && ['LOW', 'MEDIUM', 'HIGH', 'INSUFFICIENT_DATA'].includes(req.query.riskLevel.toUpperCase())) {
      query.riskLevel = req.query.riskLevel.toUpperCase();
    }
    if (req.query.departmentId && mongoose.Types.ObjectId.isValid(req.query.departmentId)) {
      query.departmentId = new mongoose.Types.ObjectId(req.query.departmentId);
    }
    if (req.query.semesterId && mongoose.Types.ObjectId.isValid(req.query.semesterId)) {
      query.semesterId = new mongoose.Types.ObjectId(req.query.semesterId);
    }
    if (req.query.sectionId && mongoose.Types.ObjectId.isValid(req.query.sectionId)) {
      query.sectionId = new mongoose.Types.ObjectId(req.query.sectionId);
    }

    // Pagination
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const [records, total] = await Promise.all([
      StudentRisk.find(query)
        .populate({ path: 'studentId', select: 'fullName email registrationNumber profilePhoto' })
        .populate({ path: 'departmentId', select: 'name code' })
        .populate({ path: 'sectionId', select: 'name code' })
        .sort({ riskScore: -1, evaluationTimestamp: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      StudentRisk.countDocuments(query)
    ]);

    let formattedData = records.map(r => formatRiskResponse(r));

    // For faculty view: ensure all students in assigned sections are visible even if pending evaluation
    if (req.user.role === 'FACULTY' && (!req.query.riskLevel || req.query.riskLevel === 'ALL' || req.query.riskLevel === 'INSUFFICIENT_DATA')) {
      const authorizedSections = await getFacultyAuthorizedSections(req.user.id, req.user.institutionId);
      const currentYear = await resolveCurrentAcademicYear(req.user.institutionId);
      const enrollQuery = {
        institutionId: req.user.institutionId,
        sectionId: { $in: authorizedSections },
        status: 'ACTIVE'
      };
      if (currentYear) enrollQuery.academicYearId = currentYear._id;
      let enrolled = await StudentEnrollment.find(enrollQuery)
        .populate({ path: 'studentId', select: 'fullName email registrationNumber profilePhoto' })
        .populate({ path: 'departmentId', select: 'name code' })
        .populate({ path: 'sectionId', select: 'name code' })
        .lean();

      if (enrolled.length === 0 && currentYear) {
        delete enrollQuery.academicYearId;
        enrolled = await StudentEnrollment.find(enrollQuery)
          .populate({ path: 'studentId', select: 'fullName email registrationNumber profilePhoto' })
          .populate({ path: 'departmentId', select: 'name code' })
          .populate({ path: 'sectionId', select: 'name code' })
          .lean();
      }

      const existingStudentIds = new Set(formattedData.map(d => String(d.studentId?._id || d.studentId)));
      const missingStudents = enrolled.filter(e => e.studentId && !existingStudentIds.has(String(e.studentId._id || e.studentId)));

      const synthesized = missingStudents.map(e => ({
        _id: e._id,
        studentId: e.studentId?._id || e.studentId,
        studentName: e.studentId?.fullName || 'Student',
        studentEmail: e.studentId?.email || '',
        registrationNumber: e.studentId?.registrationNumber || '',
        institutionId: req.user.institutionId,
        department: e.departmentId,
        section: e.sectionId,
        overallAttendance: null,
        totalClasses: 0,
        attendedClasses: 0,
        lowestSubjectAttendance: null,
        consecutiveAbsences: 0,
        maxConsecutiveAbsences: 0,
        attendanceDecline: 0,
        attendanceTrend: 'INSUFFICIENT_DATA',
        averageMarks: null,
        riskScore: null,
        riskLevel: 'INSUFFICIENT_DATA',
        predictionMethod: 'RULE_BASED',
        ruleVersion: '1.0.0',
        riskReasons: ['Academic data collection in progress (minimum 3 sessions required)'],
        triggeredRules: [],
        subjectWiseAttendance: [],
        academicPerformance: {},
        attendanceRecovery: {
          targetAttendance: 75,
          classesRequired: null,
          currentAttendance: null,
          isAchievable: true,
          note: 'No classes recorded yet'
        },
        recommendation: 'Academic data collection in progress.',
        dataStatus: 'INSUFFICIENT',
        evaluationTimestamp: e.updatedAt || e.createdAt
      }));

      formattedData = [...formattedData, ...synthesized];
    }

    res.status(200).json({
      success: true,
      data: formattedData,
      pagination: {
        page,
        limit,
        total: Math.max(total, formattedData.length),
        totalPages: Math.ceil(Math.max(total, formattedData.length) / limit)
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/risk/students/:studentId
 * Retrieve individual student risk evaluation details.
 */
export const getStudentRiskDetails = async (req, res, next) => {
  try {
    const studentObjectId = oid(req.params.studentId, 'studentId');

    // Student self-access check
    if (req.user.role === 'STUDENT' && String(req.user.id) !== String(studentObjectId)) {
      throw fail(403, 'Unauthorized access: Students can only view their own risk profile');
    }

    const tenantScope = getTenantScope(req);
    const activeEnrollment = await resolveStudentActiveEnrollment(studentObjectId, tenantScope.institutionId);

    let riskDoc = null;
    if (activeEnrollment?.semesterId) {
      riskDoc = await StudentRisk.findOne({
        studentId: studentObjectId,
        semesterId: activeEnrollment.semesterId,
        ...(tenantScope.institutionId ? { institutionId: tenantScope.institutionId } : {})
      })
        .populate({ path: 'studentId', select: 'fullName email registrationNumber profilePhoto' })
        .populate({ path: 'departmentId', select: 'name code' })
        .populate({ path: 'sectionId', select: 'name code' })
        .lean();
    }

    if (!riskDoc) {
      riskDoc = await StudentRisk.findOne({
        studentId: studentObjectId,
        ...(tenantScope.institutionId ? { institutionId: tenantScope.institutionId } : {})
      })
        .sort({ evaluationTimestamp: -1, updatedAt: -1 })
        .populate({ path: 'studentId', select: 'fullName email registrationNumber profilePhoto' })
        .populate({ path: 'departmentId', select: 'name code' })
        .populate({ path: 'sectionId', select: 'name code' })
        .lean();
    }

    // If not found yet, auto-evaluate if student exists
    if (!riskDoc) {
      if (req.user.role === 'STUDENT') {
        const autoEvaluated = await evaluateAndSaveStudent(studentObjectId, {
          user: { role: 'STUDENT', id: req.user.id, institutionId: req.user.institutionId }
        });
        return res.status(200).json({ success: true, data: autoEvaluated });
      }
      return res.status(404).json({ success: false, message: 'No risk assessment found for this student. Run evaluate first.' });
    }

    // Faculty assignment verification
    if (req.user.role === 'FACULTY') {
      const authorizedSections = await getFacultyAuthorizedSections(req.user.id, riskDoc.institutionId);
      if (!authorizedSections.includes(String(riskDoc.sectionId?._id || riskDoc.sectionId))) {
        throw fail(403, 'Faculty is not authorized to view this student\'s risk profile');
      }
    }

    res.status(200).json({
      success: true,
      data: formatRiskResponse(riskDoc)
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/risk/dashboard
 * Aggregated risk statistics for institution admin, faculty, or super admin.
 */
export const getRiskDashboard = async (req, res, next) => {
  try {
    if (req.user.role === 'STUDENT') {
      throw fail(403, 'Students are not authorized to access aggregated risk dashboards');
    }

    const tenantScope = getTenantScope(req);
    const query = { ...tenantScope };

    if (req.user.role === 'FACULTY') {
      const authorizedSections = await getFacultyAuthorizedSections(req.user.id, req.user.institutionId);
      query.sectionId = { $in: authorizedSections };
    }

    if (req.query.departmentId && mongoose.Types.ObjectId.isValid(req.query.departmentId)) {
      query.departmentId = new mongoose.Types.ObjectId(req.query.departmentId);
    }
    if (req.query.semesterId && mongoose.Types.ObjectId.isValid(req.query.semesterId)) {
      query.semesterId = new mongoose.Types.ObjectId(req.query.semesterId);
    }

    // Determine total eligible and enrolled students dynamically for the institution
    const currentYear = await resolveCurrentAcademicYear(tenantScope.institutionId);
    const enrollmentScope = { status: 'ACTIVE', ...tenantScope };
    if (currentYear) {
      enrollmentScope.academicYearId = currentYear._id;
    }
    if (req.user.role === 'FACULTY') {
      const authorizedSections = await getFacultyAuthorizedSections(req.user.id, req.user.institutionId);
      enrollmentScope.sectionId = { $in: authorizedSections };
    }
    if (req.query.departmentId && mongoose.Types.ObjectId.isValid(req.query.departmentId)) {
      enrollmentScope.departmentId = new mongoose.Types.ObjectId(req.query.departmentId);
    }
    if (req.query.semesterId && mongoose.Types.ObjectId.isValid(req.query.semesterId)) {
      enrollmentScope.semesterId = new mongoose.Types.ObjectId(req.query.semesterId);
    }

    let distinctEnrolledStudents = await StudentEnrollment.distinct('studentId', enrollmentScope);
    let totalEnrolled = distinctEnrolledStudents.length;

    if (totalEnrolled === 0 && currentYear) {
      const fallbackScope = { ...enrollmentScope };
      delete fallbackScope.academicYearId;
      distinctEnrolledStudents = await StudentEnrollment.distinct('studentId', fallbackScope);
      totalEnrolled = distinctEnrolledStudents.length;
    }

    const totalEligible = totalEnrolled;

    const [
      totalEvaluated,
      highRiskCount,
      mediumRiskCount,
      lowRiskCount,
      insufficientDataCount,
      overallStats,
      highRiskStudents
    ] = await Promise.all([
      StudentRisk.countDocuments(query),
      StudentRisk.countDocuments({ ...query, riskLevel: 'HIGH' }),
      StudentRisk.countDocuments({ ...query, riskLevel: 'MEDIUM' }),
      StudentRisk.countDocuments({ ...query, riskLevel: 'LOW' }),
      StudentRisk.countDocuments({ ...query, riskLevel: 'INSUFFICIENT_DATA' }),
      StudentRisk.aggregate([
        { $match: { ...query, 'overallAttendance.percentage': { $ne: null } } },
        {
          $group: {
            _id: null,
            averageAttendance: { $avg: '$overallAttendance.percentage' },
            averageRiskScore: { $avg: '$riskScore' },
            attendanceShortageCount: {
              $sum: {
                $cond: [{ $lt: ['$overallAttendance.percentage', 75] }, 1, 0]
              }
            },
            consecutiveAbsenceCount: {
              $sum: {
                $cond: [{ $gte: ['$consecutiveAbsences.currentStreak', 3] }, 1, 0]
              }
            },
            decliningAttendanceCount: {
              $sum: {
                $cond: [{ $eq: ['$attendanceTrend.trend', 'DECLINING'] }, 1, 0]
              }
            }
          }
        }
      ]),
      StudentRisk.find({ ...query, riskLevel: 'HIGH' })
        .populate({ path: 'studentId', select: 'fullName email registrationNumber profilePhoto' })
        .populate({ path: 'departmentId', select: 'name code' })
        .sort({ riskScore: -1 })
        .limit(10)
        .lean()
    ]);

    const notEvaluatedCount = Math.max(0, totalEligible - totalEvaluated);
    const coveragePercentage = totalEligible > 0
      ? Math.round((totalEvaluated / totalEligible) * 1000) / 10
      : (totalEvaluated > 0 ? 100 : 0);

    const stats = overallStats[0] || {
      averageAttendance: 0,
      averageRiskScore: 0,
      attendanceShortageCount: 0,
      consecutiveAbsenceCount: 0,
      decliningAttendanceCount: 0
    };

    res.status(200).json({
      success: true,
      data: {
        summary: {
          totalEnrolled,
          totalEligible,
          totalEvaluated,
          notEvaluatedCount,
          coveragePercentage,
          highRiskCount,
          mediumRiskCount,
          lowRiskCount,
          insufficientDataCount,
          averageAttendance: Math.round((stats.averageAttendance || 0) * 100) / 100,
          averageRiskScore: Math.round((stats.averageRiskScore || 0) * 100) / 100
        },
        riskDistribution: {
          HIGH: highRiskCount,
          MEDIUM: mediumRiskCount,
          LOW: lowRiskCount,
          INSUFFICIENT_DATA: insufficientDataCount,
          NOT_EVALUATED: notEvaluatedCount
        },
        riskLevelBreakdown: {
          HIGH: highRiskCount,
          MEDIUM: mediumRiskCount,
          LOW: lowRiskCount,
          INSUFFICIENT_DATA: insufficientDataCount,
          NOT_EVALUATED: notEvaluatedCount
        },
        indicators: {
          attendanceShortageCount: stats.attendanceShortageCount || 0,
          consecutiveAbsenceCount: stats.consecutiveAbsenceCount || 0,
          decliningAttendanceCount: stats.decliningAttendanceCount || 0
        },
        criticalStudents: highRiskStudents.map(r => formatRiskResponse(r))
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/risk/me
 * Student retrieves their own risk evaluation.
 */
export const getMyRiskAssessment = async (req, res, next) => {
  try {
    if (req.user.role !== 'STUDENT') {
      throw fail(403, 'Only students can access their personal assessment via /api/risk/me');
    }

    req.params.studentId = req.user.id;
    return getStudentRiskDetails(req, res, next);
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/risk/ml/comparison
 * Authorized staff/admins retrieve multi-model evaluation metrics & dataset EDA.
 */
export const getMlModelComparison = async (req, res, next) => {
  try {
    if (req.user.role === 'STUDENT') {
      throw fail(403, 'Students are not authorized to access ML model comparison analytics');
    }

    const result = await getMlComparisonData();
    if (!result.data) {
      return res.status(503).json({
        success: false,
        message: result.error || 'ML model comparison metrics are currently unavailable'
      });
    }

    res.status(200).json({
      success: true,
      mlServiceLive: result.mlServiceLive,
      source: result.source,
      data: result.data
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/risk/ml/selected
 * Retrieve selected candidate model configuration and justification.
 */
export const getMlSelectedModelsController = async (req, res, next) => {
  try {
    if (req.user.role === 'STUDENT') {
      throw fail(403, 'Unauthorized');
    }

    const result = await getMlSelectedModels();
    if (!result.data) {
      return res.status(404).json({
        success: false,
        message: 'Selected model configuration not found'
      });
    }

    res.status(200).json({
      success: true,
      mlServiceLive: result.mlServiceLive,
      data: result.data
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/risk/ml/graphs/:filename
 * Securely streams generated PNG evaluation graphs for authorized staff/admins.
 */
export const getMlComparisonGraph = async (req, res, next) => {
  try {
    if (req.user.role === 'STUDENT') {
      throw fail(403, 'Unauthorized');
    }

    const { filename } = req.params;
    if (!/^[a-zA-Z0-9_-]+\.png$/.test(filename)) {
      throw fail(400, 'Invalid graph filename');
    }

    const buffer = await getMlReportGraphBuffer(filename);
    if (!buffer) {
      throw fail(404, 'Requested graph not found');
    }

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(buffer);
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/risk/ml/compare-predict
 * Side-by-side demonstration prediction across Random Forest, Logistic Regression, and Decision Tree.
 * Supports either { studentId } (real tenant-scoped student telemetry) or { features } (manual telemetry).
 * Strictly read-only DEMO_ONLY; never mutates operational StudentRisk documents.
 */
export const compareMlPredictions = async (req, res, next) => {
  try {
    if (req.user.role === 'STUDENT') {
      throw fail(403, 'Students are not authorized to run comparative ML simulations');
    }

    const { studentId, features: customFeatures } = req.body || {};
    let mlPayload = null;
    let studentMeta = null;
    let ruleBasedReference = null;

    if (studentId) {
      const studentObjectId = oid(studentId, 'studentId');
      const tenantScope = getTenantScope(req);

      const student = await User.findOne({
        _id: studentObjectId,
        role: 'STUDENT',
        ...(tenantScope.institutionId ? { institutionId: tenantScope.institutionId } : {})
      }).lean();

      if (!student) {
        throw fail(404, 'Student not found in your authorized institution');
      }

      const enrollment = await resolveStudentActiveEnrollment(studentObjectId, student.institutionId);
      if (!enrollment) {
        throw fail(404, 'No active enrollment found for this student');
      }

      if (req.user.role === 'FACULTY') {
        const authorizedSections = await getFacultyAuthorizedSections(req.user.id, student.institutionId);
        const studentSectionId = String(enrollment.sectionId?._id || enrollment.sectionId);
        if (!authorizedSections.includes(studentSectionId)) {
          throw fail(403, 'Faculty is not assigned to teach this student\'s section');
        }
      }

      const extracted = await extractStudentRiskFeatures({
        institutionId: student.institutionId,
        studentId: studentObjectId,
        enrollment
      });
      mlPayload = formatFeaturesForMl(extracted);
      const ruleEval = evaluateRisk(extracted);

      studentMeta = {
        studentId: student._id,
        fullName: student.fullName,
        email: student.email,
        registrationNumber: student.registrationNumber || ''
      };
      ruleBasedReference = {
        riskLevel: ruleEval.riskLevel,
        riskScore: ruleEval.riskScore,
        dataStatus: extracted.dataCompleteness?.status || 'UNKNOWN',
        reasons: ruleEval.riskReasons || []
      };
    } else if (customFeatures && typeof customFeatures === 'object') {
      mlPayload = customFeatures;
    } else {
      throw fail(400, 'Either studentId or features object must be provided');
    }

    const mlResult = await compareStudentRiskMl(mlPayload, true);

    res.status(200).json({
      success: true,
      mlServiceAvailable: mlResult.available,
      fallbackReason: mlResult.available ? null : mlResult.reason,
      student: studentMeta,
      inputFeatures: mlPayload,
      ruleBasedReference,
      comparison: mlResult.available ? mlResult.comparison : null
    });
  } catch (error) {
    next(error);
  }
};
