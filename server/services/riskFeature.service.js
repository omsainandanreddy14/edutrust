import { AttendanceSession } from '../models/AttendanceSession.js';
import { AttendanceRecord } from '../models/AttendanceRecord.js';
import { Assessment } from '../models/Assessment.js';
import { AssessmentResult } from '../models/AssessmentResult.js';
import { FacultyAssignment } from '../models/FacultyAssignment.js';
import { Subject } from '../models/Subject.js';
import { calculateAttendanceRecovery } from './attendanceRecovery.service.js';

const ATTENDANCE_THRESHOLD_DEFAULT = 75;
const MIN_SESSIONS_FOR_TREND = 2; // Minimum sessions in each 14-day window for trend analysis
const MIN_SESSIONS_FOR_SUFFICIENT_DATA = 5;

/**
 * Extract comprehensive attendance and academic features for an enrolled student.
 * 
 * @param {Object} params
 * @param {string|mongoose.Types.ObjectId} params.institutionId
 * @param {string|mongoose.Types.ObjectId} params.studentId
 * @param {Object} params.enrollment - StudentEnrollment document
 * @param {number} [params.attendanceThreshold=75]
 * @returns {Promise<Object>} Extracted features
 */
export const extractStudentRiskFeatures = async ({
  institutionId,
  studentId,
  enrollment,
  attendanceThreshold = ATTENDANCE_THRESHOLD_DEFAULT,
  cutoffDate = null
}) => {
  if (!enrollment || !enrollment._id) {
    throw new Error('Valid enrollment record is required to extract risk features');
  }

  const enrollmentId = enrollment._id;
  const sectionId = enrollment.sectionId;
  const semesterId = enrollment.semesterId;

  // 1. Fetch relevant faculty assignments for the student's section/semester
  const assignments = await FacultyAssignment.find({
    institutionId,
    sectionId,
    semesterId,
    status: 'ACTIVE'
  }).populate('subjectId', 'name code credits').lean();

  const assignmentIds = assignments.map(a => a._id);
  const assignmentMap = new Map();
  assignments.forEach(a => {
    assignmentMap.set(String(a._id), a);
  });

  // 2. Fetch all closed attendance records for this student's enrollment
  const attendanceRecords = await AttendanceRecord.find({
    institutionId,
    enrollmentId
  })
    .populate({
      path: 'sessionId',
      select: 'date type status facultyAssignmentId topic'
    })
    .lean();

  // Filter only records that have a valid linked session (and on or before cutoff if provided)
  const cutoffTime = cutoffDate ? new Date(cutoffDate).getTime() : null;
  const validRecords = attendanceRecords
    .filter(r => r.sessionId && r.sessionId.date && (!cutoffTime || new Date(r.sessionId.date).getTime() <= cutoffTime))
    .sort((a, b) => new Date(a.sessionId.date) - new Date(b.sessionId.date));

  // --- OVERALL ATTENDANCE ---
  const totalClasses = validRecords.length;
  const attendedClasses = validRecords.filter(r => ['PRESENT', 'LATE'].includes(r.status)).length;
  const absentClasses = validRecords.filter(r => r.status === 'ABSENT').length;
  const excusedClasses = validRecords.filter(r => r.status === 'EXCUSED').length;
  const overallPercentage = totalClasses > 0
    ? Math.round((attendedClasses / totalClasses) * 10000) / 100
    : null;

  // --- SUBJECT-WISE ATTENDANCE ---
  const recordsByAssignment = new Map();
  validRecords.forEach(record => {
    const assignId = String(record.sessionId.facultyAssignmentId);
    if (!recordsByAssignment.has(assignId)) {
      recordsByAssignment.set(assignId, []);
    }
    recordsByAssignment.get(assignId).push(record);
  });

  const subjectWiseAttendance = [];
  let lowestSubjectAttendance = null;
  let subjectsBelowThresholdCount = 0;

  assignments.forEach(a => {
    const assignId = String(a._id);
    const records = recordsByAssignment.get(assignId) || [];
    const subTotal = records.length;
    const subAttended = records.filter(r => ['PRESENT', 'LATE'].includes(r.status)).length;
    const subAbsent = records.filter(r => r.status === 'ABSENT').length;
    const subPercentage = subTotal > 0
      ? Math.round((subAttended / subTotal) * 10000) / 100
      : null;

    const isBelow = subPercentage !== null && subPercentage < attendanceThreshold;
    if (isBelow) {
      subjectsBelowThresholdCount += 1;
    }

    if (subPercentage !== null) {
      if (lowestSubjectAttendance === null || subPercentage < lowestSubjectAttendance) {
        lowestSubjectAttendance = subPercentage;
      }
    }

    subjectWiseAttendance.push({
      subjectId: a.subjectId?._id || a.subjectId || null,
      subjectCode: a.subjectCode || a.subjectId?.code || 'SUB',
      subjectName: a.subjectName || a.subjectId?.name || 'Subject',
      facultyAssignmentId: a._id,
      totalClasses: subTotal,
      attendedClasses: subAttended,
      absentClasses: subAbsent,
      percentage: subPercentage,
      belowThreshold: isBelow
    });
  });

  // --- CONSECUTIVE ABSENCES ---
  // validRecords is sorted chronologically ascending
  let currentStreak = 0;
  let maxStreak = 0;
  let runningStreak = 0;

  for (let i = 0; i < validRecords.length; i++) {
    const status = validRecords[i].status;
    if (status === 'ABSENT') {
      runningStreak += 1;
      if (runningStreak > maxStreak) {
        maxStreak = runningStreak;
      }
    } else {
      runningStreak = 0;
    }
  }

  // Current streak counting backwards from the most recent session
  for (let i = validRecords.length - 1; i >= 0; i--) {
    if (validRecords[i].status === 'ABSENT') {
      currentStreak += 1;
    } else {
      break;
    }
  }

  const hasRepeatedAbsences = maxStreak >= 3;

  // --- ATTENDANCE TREND ANALYSIS ---
  // Group into calendar weekly percentages and 14-day rolling comparison windows
  const now = cutoffTime
    ? new Date(cutoffDate)
    : (validRecords.length > 0
      ? new Date(validRecords[validRecords.length - 1].sessionId.date)
      : new Date());

  const MS_PER_DAY = 24 * 60 * 60 * 1000;
  const recentWindowStart = new Date(now.getTime() - (14 * MS_PER_DAY));
  const previousWindowStart = new Date(now.getTime() - (28 * MS_PER_DAY));

  const recentSessions = [];
  const previousSessions = [];

  // Group attendance records by actual calendar weeks (Monday through Sunday)
  const weeklyMap = new Map();
  if (validRecords.length > 0) {
    const earliestDate = new Date(validRecords[0].sessionId.date);
    const dayOfWeek = earliestDate.getUTCDay();
    const diffToMonday = (dayOfWeek === 0 ? -6 : 1) - dayOfWeek;
    const semesterMonday = new Date(earliestDate);
    semesterMonday.setUTCDate(earliestDate.getUTCDate() + diffToMonday);
    semesterMonday.setUTCHours(0, 0, 0, 0);

    const latestDate = new Date(validRecords[validRecords.length - 1].sessionId.date);
    const totalWeeks = Math.max(1, Math.floor((latestDate.getTime() - semesterMonday.getTime()) / (7 * MS_PER_DAY)) + 1);

    const formatDate = (dt) => dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    for (let w = 1; w <= totalWeeks; w++) {
      const wStart = new Date(semesterMonday);
      wStart.setUTCDate(semesterMonday.getUTCDate() + (w - 1) * 7);
      const wEnd = new Date(wStart);
      wEnd.setUTCDate(wStart.getUTCDate() + 6);
      weeklyMap.set(w, {
        week: w,
        dateRange: `${formatDate(wStart)} - ${formatDate(wEnd)}`,
        total: 0,
        attended: 0
      });
    }

    validRecords.forEach((record) => {
      const sDate = new Date(record.sessionId.date);
      const diffMs = sDate.getTime() - semesterMonday.getTime();
      const weekNum = Math.max(1, Math.floor(diffMs / (7 * MS_PER_DAY)) + 1);

      if (weeklyMap.has(weekNum)) {
        const w = weeklyMap.get(weekNum);
        w.total += 1;
        if (['PRESENT', 'LATE'].includes(record.status)) {
          w.attended += 1;
        }
      }

      if (sDate >= recentWindowStart && sDate <= now) {
        recentSessions.push(record);
      } else if (sDate >= previousWindowStart && sDate < recentWindowStart) {
        previousSessions.push(record);
      }
    });
  }

  const weeklyPercentages = Array.from(weeklyMap.values()).map((val) => ({
    week: val.week,
    dateRange: val.dateRange,
    percentage: val.total > 0 ? Math.round((val.attended / val.total) * 10000) / 100 : null,
    totalClasses: val.total,
    attendedClasses: val.attended
  }));

  let recentPercentage = null;
  let previousPercentage = null;
  let declinePercentagePoints = 0;
  let trend = 'INSUFFICIENT_DATA';

  if (recentSessions.length >= MIN_SESSIONS_FOR_TREND && previousSessions.length >= MIN_SESSIONS_FOR_TREND) {
    const recentAttended = recentSessions.filter(r => ['PRESENT', 'LATE'].includes(r.status)).length;
    const prevAttended = previousSessions.filter(r => ['PRESENT', 'LATE'].includes(r.status)).length;
    recentPercentage = Math.round((recentAttended / recentSessions.length) * 10000) / 100;
    previousPercentage = Math.round((prevAttended / previousSessions.length) * 10000) / 100;
    declinePercentagePoints = Math.round((previousPercentage - recentPercentage) * 100) / 100;

    if (declinePercentagePoints >= 10) {
      trend = 'DECLINING';
    } else if (declinePercentagePoints <= -10) {
      trend = 'IMPROVING';
    } else {
      trend = 'STABLE';
    }
  }

  // --- ACADEMIC PERFORMANCE ANALYSIS ---
  // Fetch published assessment results for this student
  const results = await AssessmentResult.find({
    institutionId,
    enrollmentId,
    status: { $in: ['PUBLISHED', 'CORRECTED'] }
  })
    .populate({
      path: 'assessmentId',
      select: 'title type maxMarks passingMarks assessmentDate facultyAssignmentId'
    })
    .lean();

  const validResults = results
    .filter(r => r.assessmentId && r.assessmentId.maxMarks > 0 && (!cutoffTime || new Date(r.assessmentId.assessmentDate || r.createdAt).getTime() <= cutoffTime))
    .sort((a, b) => new Date(a.assessmentId.assessmentDate || a.createdAt) - new Date(b.assessmentId.assessmentDate || b.createdAt));

  let totalNormalizedMarks = 0;
  const subjectMarksMap = new Map();
  const normalizedResults = [];

  validResults.forEach(r => {
    const maxMarks = r.assessmentId.maxMarks;
    const normalized = Math.min(100, Math.max(0, (r.marks / maxMarks) * 100));
    totalNormalizedMarks += normalized;
    normalizedResults.push({
      date: new Date(r.assessmentId.assessmentDate || r.createdAt),
      normalizedMarks: normalized,
      assignmentId: String(r.assessmentId.facultyAssignmentId)
    });

    const assignId = String(r.assessmentId.facultyAssignmentId);
    if (!subjectMarksMap.has(assignId)) {
      subjectMarksMap.set(assignId, { sum: 0, count: 0 });
    }
    const sm = subjectMarksMap.get(assignId);
    sm.sum += normalized;
    sm.count += 1;
  });

  const totalAssessments = validResults.length;
  const averageMarks = totalAssessments > 0
    ? Math.round((totalNormalizedMarks / totalAssessments) * 100) / 100
    : null;

  // Recent vs previous performance comparison
  let recentAverageMarks = null;
  let previousAverageMarks = null;
  let academicDeclinePoints = 0;
  let isAcademicDeclining = false;

  if (normalizedResults.length >= 2) {
    const mid = Math.floor(normalizedResults.length / 2);
    const prevGroup = normalizedResults.slice(0, mid);
    const recentGroup = normalizedResults.slice(mid);

    const prevSum = prevGroup.reduce((acc, curr) => acc + curr.normalizedMarks, 0);
    const recentSum = recentGroup.reduce((acc, curr) => acc + curr.normalizedMarks, 0);

    previousAverageMarks = Math.round((prevSum / prevGroup.length) * 100) / 100;
    recentAverageMarks = Math.round((recentSum / recentGroup.length) * 100) / 100;
    academicDeclinePoints = Math.round((previousAverageMarks - recentAverageMarks) * 100) / 100;
    isAcademicDeclining = academicDeclinePoints >= 10;
  }

  const subjectWisePerformance = assignments.map(a => {
    const sm = subjectMarksMap.get(String(a._id));
    return {
      subjectCode: a.subjectCode,
      subjectName: a.subjectName,
      averageMarks: sm && sm.count > 0 ? Math.round((sm.sum / sm.count) * 100) / 100 : null,
      totalAssessments: sm ? sm.count : 0
    };
  });

  // --- ATTENDANCE RECOVERY ---
  const attendanceRecovery = calculateAttendanceRecovery({
    totalClasses,
    attendedClasses,
    targetPercentage: attendanceThreshold
  });

  // --- DATA SUFFICIENCY ---
  const indicatorsAvailable = [];
  const indicatorsMissing = [];

  if (totalClasses >= MIN_SESSIONS_FOR_SUFFICIENT_DATA) {
    indicatorsAvailable.push('OVERALL_ATTENDANCE', 'SUBJECT_WISE_ATTENDANCE', 'CONSECUTIVE_ABSENCES');
  } else if (totalClasses > 0) {
    indicatorsAvailable.push('PARTIAL_ATTENDANCE');
    indicatorsMissing.push('SUFFICIENT_ATTENDANCE_HISTORY');
  } else {
    indicatorsMissing.push('OVERALL_ATTENDANCE', 'SUBJECT_WISE_ATTENDANCE', 'CONSECUTIVE_ABSENCES');
  }

  if (trend !== 'INSUFFICIENT_DATA') {
    indicatorsAvailable.push('ATTENDANCE_TREND');
  } else {
    indicatorsMissing.push('ATTENDANCE_TREND');
  }

  if (totalAssessments > 0) {
    indicatorsAvailable.push('ACADEMIC_PERFORMANCE');
  } else {
    indicatorsMissing.push('ACADEMIC_PERFORMANCE');
  }

  let dataStatus = 'SUFFICIENT';
  if (totalClasses === 0 && totalAssessments === 0) {
    dataStatus = 'INSUFFICIENT';
  } else if (totalClasses < MIN_SESSIONS_FOR_SUFFICIENT_DATA || totalAssessments === 0) {
    dataStatus = 'PARTIAL';
  }

  return {
    studentId,
    enrollmentId,
    departmentId: enrollment.departmentId,
    programId: enrollment.programId,
    academicYearId: enrollment.academicYearId,
    semesterId: enrollment.semesterId,
    sectionId: enrollment.sectionId,
    overallAttendance: {
      totalClasses,
      attendedClasses,
      absentClasses,
      excusedClasses,
      percentage: overallPercentage
    },
    subjectWiseAttendance,
    lowestSubjectAttendance: lowestSubjectAttendance !== null ? lowestSubjectAttendance : (totalClasses > 0 ? 0 : null),
    subjectsBelowThresholdCount,
    consecutiveAbsences: {
      currentStreak,
      maxStreak,
      hasRepeatedAbsences
    },
    attendanceTrend: {
      recentPercentage,
      previousPercentage,
      declinePercentagePoints,
      trend,
      weeklyPercentages
    },
    academicPerformance: {
      averageMarks,
      recentAverageMarks,
      previousAverageMarks,
      academicDeclinePoints,
      isDeclining: isAcademicDeclining,
      subjectWise: subjectWisePerformance
    },
    attendanceRecovery,
    dataCompleteness: {
      status: dataStatus,
      attendanceSessionsRecorded: totalClasses,
      assessmentsRecorded: totalAssessments,
      indicatorsAvailable,
      indicatorsMissing
    }
  };
};
