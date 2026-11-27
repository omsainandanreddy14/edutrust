import mongoose from 'mongoose';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { User } from '../models/User.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { AttendanceRecord } from '../models/AttendanceRecord.js';
import { AssessmentResult } from '../models/AssessmentResult.js';
import { Institution } from '../models/Institution.js';
import { Department } from '../models/Department.js';
import { extractStudentRiskFeatures } from '../services/riskFeature.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '../.env') });
dotenv.config();

// Enforce explicit safe development database safety check
const targetUri = process.env.RISK_MONGODB_URI || 'mongodb://127.0.0.1:27017/edutrust_risk_dev';
const isSafeDevDb = /(127\.0\.0\.1|localhost).*(risk_dev|test)/i.test(targetUri);
if (!isSafeDevDb || /prod|production|live/i.test(targetUri)) {
  console.error(`[Security Guard] Refusing export: Target URI "${targetUri}" is not an allowed local development/test database.`);
  process.exit(1);
}

// 3 Observation Snapshots as specified in Section 6
const SNAPSHOT_CONFIGS = [
  {
    snapshotId: 'SNAP_1',
    description: 'Weeks 1-4 history -> Weeks 5-6 future outcome',
    cutoffDate: '2026-11-01T23:59:59.999Z',
    futureAttendanceEnd: '2026-11-15T23:59:59.999Z', // 14 days
    futureAcademicEnd: '2026-12-01T23:59:59.999Z'     // 30 days
  },
  {
    snapshotId: 'SNAP_2',
    description: 'Weeks 1-5 history -> Weeks 6-7 future outcome',
    cutoffDate: '2026-11-08T23:59:59.999Z',
    futureAttendanceEnd: '2026-11-22T23:59:59.999Z', // 14 days
    futureAcademicEnd: '2026-12-08T23:59:59.999Z'     // 30 days
  },
  {
    snapshotId: 'SNAP_3',
    description: 'Weeks 1-6 history -> Weeks 7-8 future outcome',
    cutoffDate: '2026-11-15T23:59:59.999Z',
    futureAttendanceEnd: '2026-11-27T23:59:59.999Z', // 12-14 days (end of seeded 8 weeks)
    futureAcademicEnd: '2026-12-15T23:59:59.999Z'     // 30 days
  }
];

export const exportRiskDataset = async () => {
  console.log('=======================================================');
  console.log('EDUTRUST HISTORICAL ML DATASET EXTRACTION');
  console.log(`Connecting to: ${targetUri}`);
  console.log('=======================================================');

  await mongoose.connect(targetUri);

  // Fetch all synthetic students
  const students = await User.find({ role: 'STUDENT' })
    .populate('institutionId', 'code name')
    .populate('departmentId', 'code name')
    .sort({ email: 1 })
    .lean();

  console.log(`[Fetch] Found ${students.length} students in database.`);

  const studentEnrollments = await StudentEnrollment.find({
    studentId: { $in: students.map(s => s._id) },
    status: 'ACTIVE'
  }).lean();

  const enrollmentMap = new Map();
  studentEnrollments.forEach(e => {
    enrollmentMap.set(String(e.studentId), e);
  });

  const dataset = [];
  let excludedInsufficientFuture = 0;
  let academicLabelAvailableCount = 0;
  let attendanceLabelAvailableCount = 0;

  for (let idx = 0; idx < students.length; idx++) {
    const student = students[idx];
    const enrollment = enrollmentMap.get(String(student._id));
    if (!enrollment) continue;

    // Pseudonymous grouping identifier for leakage-free splitting (never an input feature)
    const anonStudentId = `STUDENT_${String(idx + 1).padStart(3, '0')}`;
    const instCode = student.institutionId?.code || 'UNKNOWN';
    const deptCode = student.departmentId?.code || 'UNKNOWN';

    for (const snap of SNAPSHOT_CONFIGS) {
      const cutoffTime = new Date(snap.cutoffDate).getTime();
      const futureAttEndTime = new Date(snap.futureAttendanceEnd).getTime();
      const futureAcadEndTime = new Date(snap.futureAcademicEnd).getTime();

      // 1. Extract historical features up to cutoffDate
      const feat = await extractStudentRiskFeatures({
        institutionId: student.institutionId._id || student.institutionId,
        studentId: student._id,
        enrollment,
        attendanceThreshold: 75,
        cutoffDate: snap.cutoffDate
      });

      // 2. Fetch future attendance records strictly in (cutoffDate, futureAttendanceEnd]
      const futureAttendanceRecords = await AttendanceRecord.find({
        institutionId: student.institutionId._id || student.institutionId,
        enrollmentId: enrollment._id
      })
        .populate({
          path: 'sessionId',
          match: {
            date: {
              $gt: new Date(snap.cutoffDate),
              $lte: new Date(snap.futureAttendanceEnd)
            }
          },
          select: 'date type status facultyAssignmentId'
        })
        .lean();

      const validFutureAtt = futureAttendanceRecords.filter(r => r.sessionId && r.sessionId.date);
      const futureTotalAttSessions = validFutureAtt.length;
      const futureAttendedSessions = validFutureAtt.filter(r => ['PRESENT', 'LATE'].includes(r.status)).length;
      const futureAttPct = futureTotalAttSessions > 0
        ? Math.round((futureAttendedSessions / futureTotalAttSessions) * 10000) / 100
        : null;

      // Target 1: Future Attendance Shortage (Horizon: next 14 days)
      // Require at least 4 recorded sessions in future window for reliable label
      let futureAttendanceShortage = null;
      if (futureTotalAttSessions >= 4) {
        futureAttendanceShortage = futureAttPct < 75.0 ? 1 : 0;
        attendanceLabelAvailableCount++;
      } else {
        excludedInsufficientFuture++;
      }

      // 3. Fetch future assessment results strictly in (cutoffDate, futureAcademicEnd]
      const futureAssessmentResults = await AssessmentResult.find({
        institutionId: student.institutionId._id || student.institutionId,
        enrollmentId: enrollment._id,
        status: { $in: ['PUBLISHED', 'CORRECTED'] }
      })
        .populate({
          path: 'assessmentId',
          match: {
            assessmentDate: {
              $gt: new Date(snap.cutoffDate),
              $lte: new Date(snap.futureAcademicEnd)
            }
          },
          select: 'assessmentDate maxMarks passingMarks'
        })
        .lean();

      const validFutureAcad = futureAssessmentResults.filter(r => r.assessmentId && r.assessmentId.maxMarks > 0);
      let futureAcademicDifficulty = null;
      let futureAvgMarks = null;

      if (validFutureAcad.length >= 1) {
        const sumNorm = validFutureAcad.reduce((sum, r) => {
          const norm = Math.min(100, Math.max(0, (r.marks / r.assessmentId.maxMarks) * 100));
          return sum + norm;
        }, 0);
        futureAvgMarks = Math.round((sumNorm / validFutureAcad.length) * 100) / 100;
        // Academic passing threshold is 40%
        futureAcademicDifficulty = futureAvgMarks < 40.0 ? 1 : 0;
        academicLabelAvailableCount++;
      }

      // Map subjects with academic difficulties in historical period
      const subDifficulties = (feat.academicPerformance?.subjectWise || [])
        .filter(s => s.averageMarks !== null && s.averageMarks < 40.0).length;

      // Participation rate: completed assessments / 3 (since 3 assessments were scheduled)
      const completedAssessments = feat.dataCompleteness?.assessmentsRecorded || 0;
      const totalEligibleSessions = feat.overallAttendance?.totalClasses || 0;
      const attendedSessions = feat.overallAttendance?.attendedClasses || 0;
      const absentSessions = feat.overallAttendance?.absentClasses || 0;

      // Row representation
      const row = {
        // --- Grouping & Metadata (NOT used as model training features) ---
        student_id_anon: anonStudentId,
        snapshot_id: snap.snapshotId,
        institution_code: instCode,
        department_code: deptCode,
        cutoff_date: snap.cutoffDate,

        // --- Model Input Features ---
        // 1. Attendance Features
        overall_attendance_pct: feat.overallAttendance?.percentage !== null ? feat.overallAttendance.percentage : 0.0,
        total_eligible_sessions: totalEligibleSessions,
        attended_sessions: attendedSessions,
        absent_sessions: absentSessions,
        recent_14d_attendance_pct: feat.attendanceTrend?.recentPercentage !== null ? feat.attendanceTrend.recentPercentage : 0.0,
        prev_14d_attendance_pct: feat.attendanceTrend?.previousPercentage !== null ? feat.attendanceTrend.previousPercentage : 0.0,
        attendance_decline_pct_points: feat.attendanceTrend?.declinePercentagePoints || 0.0,
        lowest_subject_attendance_pct: feat.lowestSubjectAttendance !== null ? feat.lowestSubjectAttendance : 0.0,
        subjects_below_threshold_count: feat.subjectsBelowThresholdCount || 0,
        current_consecutive_absences: feat.consecutiveAbsences?.currentStreak || 0,
        max_consecutive_absences: feat.consecutiveAbsences?.maxStreak || 0,
        absence_frequency: totalEligibleSessions > 0 ? Math.round((absentSessions / totalEligibleSessions) * 1000) / 1000 : 0.0,
        is_trend_declining: feat.attendanceTrend?.trend === 'DECLINING' ? 1 : 0,

        // 2. Academic Features
        avg_normalized_marks: feat.academicPerformance?.averageMarks !== null ? feat.academicPerformance.averageMarks : 0.0,
        recent_assessment_avg: feat.academicPerformance?.recentAverageMarks !== null ? feat.academicPerformance.recentAverageMarks : 0.0,
        prev_assessment_avg: feat.academicPerformance?.previousAverageMarks !== null ? feat.academicPerformance.previousAverageMarks : 0.0,
        academic_decline_points: feat.academicPerformance?.academicDeclinePoints || 0.0,
        completed_assessments_count: completedAssessments,
        assessment_participation_rate: Math.min(1.0, completedAssessments / 3),
        subjects_academic_difficulties_count: subDifficulties,

        // 3. Data Quality Features
        attendance_records_count: totalEligibleSessions,
        assessment_results_count: completedAssessments,
        missing_attendance_indicator: totalEligibleSessions < 5 ? 1 : 0,
        missing_academic_indicator: completedAssessments === 0 ? 1 : 0,
        is_data_sufficient: feat.dataCompleteness?.status === 'SUFFICIENT' ? 1 : 0,

        // --- Targets / Labels ---
        future_attendance_shortage: futureAttendanceShortage,
        future_attendance_sessions_count: futureTotalAttSessions,
        future_attendance_pct: futureAttPct,
        future_academic_difficulty: futureAcademicDifficulty,
        future_academic_results_count: validFutureAcad.length,
        future_avg_marks: futureAvgMarks
      };

      dataset.push(row);
    }
  }

  console.log(`[Extracted] Total Candidate Snapshots: ${dataset.length}`);
  console.log(`[Labels] Valid Future Attendance Labels: ${attendanceLabelAvailableCount}`);
  console.log(`[Labels] Valid Future Academic Labels: ${academicLabelAvailableCount}`);
  console.log(`[Excluded] Incomplete Attendance Prediction Windows: ${excludedInsufficientFuture}`);

  // Create datasets folder in ml-service
  const outputDir = path.join(__dirname, '../../ml-service/datasets');
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // 1. Write JSON
  const jsonPath = path.join(outputDir, 'risk_features_dataset.json');
  fs.writeFileSync(jsonPath, JSON.stringify(dataset, null, 2), 'utf8');
  console.log(`[Saved] JSON Dataset -> ${jsonPath}`);

  // 2. Write CSV
  if (dataset.length > 0) {
    const headers = Object.keys(dataset[0]);
    const csvLines = [headers.join(',')];
    dataset.forEach(row => {
      const line = headers.map(h => {
        const val = row[h];
        if (val === null || val === undefined) return '';
        if (typeof val === 'string' && val.includes(',')) return `"${val}"`;
        return val;
      }).join(',');
      csvLines.push(line);
    });
    const csvPath = path.join(outputDir, 'risk_features_dataset.csv');
    fs.writeFileSync(csvPath, csvLines.join('\n'), 'utf8');
    console.log(`[Saved] CSV Dataset -> ${csvPath}`);
  }

  // 3. Summary stats
  const posAttCount = dataset.filter(r => r.future_attendance_shortage === 1).length;
  const negAttCount = dataset.filter(r => r.future_attendance_shortage === 0).length;
  const nullAttCount = dataset.filter(r => r.future_attendance_shortage === null).length;

  const posAcadCount = dataset.filter(r => r.future_academic_difficulty === 1).length;
  const negAcadCount = dataset.filter(r => r.future_academic_difficulty === 0).length;
  const nullAcadCount = dataset.filter(r => r.future_academic_difficulty === null).length;

  const summary = {
    totalStudents: students.length,
    totalSnapshots: dataset.length,
    snapshotsPerStudent: SNAPSHOT_CONFIGS.length,
    attendanceTarget: {
      positiveShortage: posAttCount,
      negativeNoShortage: negAttCount,
      unavailable: nullAttCount,
      validPercentage: Math.round(((posAttCount + negAttCount) / dataset.length) * 1000) / 10
    },
    academicTarget: {
      positiveDifficulty: posAcadCount,
      negativeNoDifficulty: negAcadCount,
      unavailable: nullAcadCount,
      validPercentage: Math.round(((posAcadCount + negAcadCount) / dataset.length) * 1000) / 10
    },
    observationWindows: SNAPSHOT_CONFIGS
  };

  const summaryPath = path.join(outputDir, 'dataset_summary.json');
  fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf8');
  console.log(`[Saved] Summary -> ${summaryPath}`);

  console.log('=======================================================');
  console.log('DATASET EXTRACTION COMPLETE');
  console.log(`Attendance Target Distribution: Shortage=${posAttCount}, NoShortage=${negAttCount}, Null=${nullAttCount}`);
  console.log(`Academic Target Distribution:   Difficulty=${posAcadCount}, NoDifficulty=${negAcadCount}, Null=${nullAcadCount}`);
  console.log('=======================================================');

  await mongoose.disconnect();
};

// Execute if run directly
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  exportRiskDataset().catch(err => {
    console.error('Fatal export error:', err);
    process.exit(1);
  });
}
