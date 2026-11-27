import mongoose from 'mongoose';
import EarlyWarning from '../models/EarlyWarning.js';
import { calculateAttendanceRecovery } from './attendanceRecovery.service.js';
import { generateRecommendations } from './recommendation.service.js';

/**
 * Evaluates a student's risk metrics and manages early warning lifecycle.
 * Preserves resolved history and prevents duplicate active warnings.
 */
export const evaluateAndSyncWarnings = async (riskAssessment) => {
  if (!riskAssessment || !riskAssessment.studentId || !riskAssessment.institutionId) {
    return [];
  }

  const {
    institutionId,
    studentId,
    semesterId,
    _id: riskAssessmentId,
    attendance = {},
    academic = {},
    risk = {}
  } = riskAssessment;

  const currentRiskLevel = risk.level || 'LOW';
  const overallAtt = attendance.overallPercentage;
  const isSufficient = attendance.isDataSufficient !== false && overallAtt !== null;
  const consecutiveAbsences = attendance.consecutiveAbsences || 0;
  const trend = attendance.trend || 'STABLE';
  const declinePoints = attendance.declinePercentagePoints || 0;
  const avgMarks = academic.normalizedAverage;
  const academicDecline = academic.declinePoints || 0;
  const subjectBreakdown = attendance.subjectBreakdown || [];

  const candidates = [];

  // 1. INSUFFICIENT_DATA Warning
  if (!isSufficient || currentRiskLevel === 'INSUFFICIENT_DATA') {
    candidates.push({
      warningType: 'INSUFFICIENT_DATA',
      severity: 'INFO',
      subjectId: null,
      title: 'Insufficient Academic & Attendance Data',
      message: 'Attendance and assessment records are currently insufficient to evaluate risk reliably. Minimum 3 sessions required.',
      recommendation: 'Ensure all class attendance and coursework submissions are recorded by your department.',
      triggerValues: {
        totalSessions: attendance.totalSessions || 0,
        minRequired: 3
      }
    });
  } else {
    // 2. OVERALL_ATTENDANCE_SHORTAGE
    if (overallAtt < 75) {
      const rec = attendance.recoveryCalculation || calculateAttendanceRecovery({
        totalClasses: attendance.totalSessions || 0,
        attendedClasses: attendance.attendedSessions || 0,
        targetPercentage: 75
      });
      const severity = overallAtt < 65 ? 'CRITICAL' : 'WARNING';
      candidates.push({
        warningType: 'OVERALL_ATTENDANCE_SHORTAGE',
        severity,
        subjectId: null,
        title: 'Overall Attendance Shortage',
        message: `Your cumulative attendance is ${overallAtt.toFixed(1)}%, which is below the mandatory 75% threshold.`,
        recommendation: rec.isAchievable && rec.classesRequired > 0
          ? `Attend the next ${rec.classesRequired} consecutive classes without absence to regain eligibility.`
          : 'Attend all remaining classes without absence to maximize your attendance percentage.',
        triggerValues: {
          currentAttendance: overallAtt,
          targetAttendance: 75,
          classesRequired: rec.classesRequired || 0
        }
      });
    }

    // 3. SUBJECT_ATTENDANCE_SHORTAGE
    for (const sub of subjectBreakdown) {
      if (sub.percentage < 75) {
        const subRec = calculateAttendanceRecovery({
          totalClasses: sub.totalClasses,
          attendedClasses: sub.attendedClasses,
          targetPercentage: 75
        });
        const severity = sub.percentage < 60 ? 'CRITICAL' : 'WARNING';
        candidates.push({
          warningType: 'SUBJECT_ATTENDANCE_SHORTAGE',
          severity,
          subjectId: sub.subjectId || null,
          title: `Attendance Shortage in ${sub.subjectCode}`,
          message: `Attendance in ${sub.subjectName} (${sub.subjectCode}) is ${sub.percentage.toFixed(1)}%, falling below the required 75%.`,
          recommendation: subRec.isAchievable && subRec.classesRequired > 0
            ? `Attend the next ${subRec.classesRequired} consecutive sessions of ${sub.subjectCode} to recover to 75%.`
            : `Prioritize attending every scheduled session of ${sub.subjectCode}.`,
          triggerValues: {
            subjectCode: sub.subjectCode,
            subjectName: sub.subjectName,
            currentAttendance: sub.percentage,
            targetAttendance: 75,
            classesRequired: subRec.classesRequired || 0
          }
        });
      }
    }

    // 4. CONSECUTIVE_ABSENCES
    if (consecutiveAbsences >= 3) {
      const severity = consecutiveAbsences >= 5 ? 'CRITICAL' : 'WARNING';
      candidates.push({
        warningType: 'CONSECUTIVE_ABSENCES',
        severity,
        subjectId: null,
        title: 'Consecutive Absence Streak Detected',
        message: `You have accumulated ${consecutiveAbsences} consecutive class absences across recent scheduled lectures.`,
        recommendation: 'Resume class attendance immediately and consult your faculty mentor regarding missed topics.',
        triggerValues: {
          consecutiveAbsences,
          threshold: 3
        }
      });
    }

    // 5. DECLINING_ATTENDANCE
    if (trend === 'DECLINING' || declinePoints >= 10) {
      candidates.push({
        warningType: 'DECLINING_ATTENDANCE',
        severity: 'WARNING',
        subjectId: null,
        title: 'Declining Attendance Trajectory',
        message: `Your recent 14-day attendance dropped by ${declinePoints.toFixed(1)} percentage points compared to the previous period.`,
        recommendation: 'Stabilize your attendance by establishing a consistent daily schedule for upcoming lectures.',
        triggerValues: {
          declinePercentagePoints: declinePoints,
          recentAttendance: attendance.recent14dPercentage || null,
          priorAttendance: attendance.prior14dPercentage || null
        }
      });
    }

    // 6. ACADEMIC_DIFFICULTY
    if (avgMarks !== null && avgMarks < 40) {
      const severity = avgMarks < 30 ? 'CRITICAL' : 'WARNING';
      candidates.push({
        warningType: 'ACADEMIC_DIFFICULTY',
        severity,
        subjectId: null,
        title: 'Academic Performance Below Passing Benchmark',
        message: `Your normalized assessment average is ${avgMarks.toFixed(1)}%, falling below the 40% academic passing standard.`,
        recommendation: 'Seek subject-specific tutoring and consult faculty instructors during office hours.',
        triggerValues: {
          normalizedAverage: avgMarks,
          passingThreshold: 40
        }
      });
    }

    // 7. DECLINING_ACADEMIC_PERFORMANCE
    if (academicDecline >= 10) {
      candidates.push({
        warningType: 'DECLINING_ACADEMIC_PERFORMANCE',
        severity: 'WARNING',
        subjectId: null,
        title: 'Declining Assessment Results',
        message: `Your recent assessment marks dropped by ${academicDecline.toFixed(1)} points compared to previous assessments.`,
        recommendation: 'Review test feedback with your course instructors and focus on weak topic areas.',
        triggerValues: {
          declinePoints: academicDecline
        }
      });
    }

    // 8. HIGH_RISK
    if (currentRiskLevel === 'HIGH') {
      candidates.push({
        warningType: 'HIGH_RISK',
        severity: 'CRITICAL',
        subjectId: null,
        title: 'High Overall Academic Risk Status',
        message: 'Multiple attendance and academic risk factors have reached critical thresholds. Urgent faculty intervention is advised.',
        recommendation: 'Contact your assigned faculty mentor and academic counselor immediately to create a recovery plan.',
        triggerValues: {
          riskScore: risk.score || 0,
          riskLevel: 'HIGH'
        }
      });
    }
  }

  // Fetch currently unresolved warnings for this student and semester
  const existingUnresolved = await EarlyWarning.find({
    institutionId,
    studentId,
    semesterId,
    status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] }
  });

  const processedWarnings = [];
  const activeCandidateKeys = new Set();

  // Process candidate warnings
  for (const candidate of candidates) {
    const subKey = candidate.subjectId ? candidate.subjectId.toString() : 'null';
    const key = `${candidate.warningType}_${subKey}`;
    activeCandidateKeys.add(key);

    const existing = existingUnresolved.find(w => {
      const wSubKey = w.subjectId ? w.subjectId.toString() : 'null';
      return w.warningType === candidate.warningType && wSubKey === subKey;
    });

    if (existing) {
      // Condition still exists - update metadata and refresh detection timestamp
      existing.lastDetectedAt = new Date();
      existing.triggerValues = candidate.triggerValues;
      existing.recommendation = candidate.recommendation;
      existing.riskAssessmentId = riskAssessmentId;
      // Upgrade severity if condition worsened
      if (candidate.severity === 'CRITICAL' && existing.severity !== 'CRITICAL') {
        existing.severity = 'CRITICAL';
      }
      await existing.save();
      processedWarnings.push(existing);
    } else {
      // Create new ACTIVE warning
      const newWarning = await EarlyWarning.create({
        institutionId,
        studentId,
        semesterId,
        subjectId: candidate.subjectId,
        warningType: candidate.warningType,
        severity: candidate.severity,
        title: candidate.title,
        message: candidate.message,
        recommendation: candidate.recommendation,
        riskAssessmentId,
        triggerValues: candidate.triggerValues,
        source: 'RULE_BASED',
        status: 'ACTIVE',
        firstDetectedAt: new Date(),
        lastDetectedAt: new Date()
      });
      processedWarnings.push(newWarning);
    }
  }

  // Resolve warnings that are no longer triggered, provided sufficient updated data exists
  if (isSufficient) {
    for (const w of existingUnresolved) {
      const wSubKey = w.subjectId ? w.subjectId.toString() : 'null';
      const key = `${w.warningType}_${wSubKey}`;

      if (!activeCandidateKeys.has(key)) {
        // Condition cleared with sufficient evidence - resolve warning
        w.status = 'RESOLVED';
        w.resolvedAt = new Date();
        w.lastDetectedAt = new Date();
        await w.save();
      }
    }
  }

  return processedWarnings;
};

/**
 * Acknowledge an active warning by student
 */
export const acknowledgeStudentWarning = async ({ warningId, studentId, institutionId }) => {
  const warning = await EarlyWarning.findOne({
    _id: warningId,
    studentId,
    institutionId
  });

  if (!warning) {
    const error = new Error('Warning not found or unauthorized');
    error.status = 404;
    throw error;
  }

  if (warning.status === 'ACTIVE') {
    warning.status = 'ACKNOWLEDGED';
    warning.acknowledgedAt = new Date();
    warning.isRead = true;
    await warning.save();
  }

  return warning;
};

/**
 * Query warnings for student dashboard
 */
export const getStudentWarnings = async ({
  studentId,
  institutionId,
  status = null,
  page = 1,
  limit = 20
}) => {
  const query = {
    studentId,
    institutionId
  };

  if (status) {
    query.status = status;
  }

  const skip = (Math.max(1, parseInt(page, 10)) - 1) * parseInt(limit, 10);
  const total = await EarlyWarning.countDocuments(query);
  const warnings = await EarlyWarning.find(query)
    .populate('subjectId', 'name code')
    .sort({ status: 1, severity: 1, lastDetectedAt: -1 })
    .skip(skip)
    .limit(parseInt(limit, 10));

  const activeCount = await EarlyWarning.countDocuments({
    studentId,
    institutionId,
    status: 'ACTIVE'
  });

  const unreadCount = await EarlyWarning.countDocuments({
    studentId,
    institutionId,
    isRead: false
  });

  return {
    warnings,
    pagination: {
      total,
      page: parseInt(page, 10),
      pages: Math.ceil(total / limit) || 1,
      limit: parseInt(limit, 10)
    },
    meta: {
      activeCount,
      unreadCount
    }
  };
};

/**
 * Institution-wide warning queries for faculty / admins
 */
export const getInstitutionWarnings = async ({
  institutionId,
  studentId = null,
  subjectId = null,
  semesterId = null,
  severity = null,
  warningType = null,
  status = null,
  page = 1,
  limit = 25
}) => {
  const query = { institutionId };

  if (studentId) query.studentId = studentId;
  if (subjectId) query.subjectId = subjectId;
  if (semesterId) query.semesterId = semesterId;
  if (severity) query.severity = severity;
  if (warningType) query.warningType = warningType;
  if (status) query.status = status;

  const skip = (Math.max(1, parseInt(page, 10)) - 1) * parseInt(limit, 10);
  const total = await EarlyWarning.countDocuments(query);
  const warnings = await EarlyWarning.find(query)
    .populate('studentId', 'fullName email')
    .populate('subjectId', 'name code')
    .sort({ lastDetectedAt: -1 })
    .skip(skip)
    .limit(parseInt(limit, 10));

  return {
    warnings,
    pagination: {
      total,
      page: parseInt(page, 10),
      pages: Math.ceil(total / limit) || 1,
      limit: parseInt(limit, 10)
    }
  };
};

/**
 * Aggregated institution-scoped warning summary
 */
export const getWarningSummary = async (institutionId, assignedStudentIds = null) => {
  const match = { institutionId: new mongoose.Types.ObjectId(institutionId) };
  if (Array.isArray(assignedStudentIds) && assignedStudentIds.length > 0) {
    match.studentId = { $in: assignedStudentIds.map(id => new mongoose.Types.ObjectId(id)) };
  }

  const [statusCounts, severityCounts, typeCounts] = await Promise.all([
    EarlyWarning.aggregate([
      { $match: match },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]),
    EarlyWarning.aggregate([
      { $match: { ...match, status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] } } },
      { $group: { _id: '$severity', count: { $sum: 1 } } }
    ]),
    EarlyWarning.aggregate([
      { $match: { ...match, status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] } } },
      { $group: { _id: '$warningType', count: { $sum: 1 } } }
    ])
  ]);

  const summary = {
    total: 0,
    active: 0,
    acknowledged: 0,
    resolved: 0,
    critical: 0,
    warning: 0,
    info: 0,
    byType: {}
  };

  statusCounts.forEach(s => {
    summary.total += s.count;
    if (s._id === 'ACTIVE') summary.active = s.count;
    if (s._id === 'ACKNOWLEDGED') summary.acknowledged = s.count;
    if (s._id === 'RESOLVED') summary.resolved = s.count;
  });

  severityCounts.forEach(s => {
    if (s._id === 'CRITICAL') summary.critical = s.count;
    if (s._id === 'WARNING') summary.warning = s.count;
    if (s._id === 'INFO') summary.info = s.count;
  });

  typeCounts.forEach(t => {
    summary.byType[t._id] = t.count;
  });

  return summary;
};
