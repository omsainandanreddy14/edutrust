import mongoose from 'mongoose';
import '../models/Institution.js';
import '../models/Department.js';
import '../models/Program.js';
import '../models/AcademicYear.js';
import '../models/Semester.js';
import '../models/Section.js';
import '../models/Subject.js';
import '../models/User.js';
import '../models/AttendanceSession.js';
import '../models/AttendanceRecord.js';
import '../models/Assessment.js';
import '../models/AssessmentResult.js';
import '../models/FacultyAssignment.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import StudentRisk from '../models/StudentRisk.js';
import EarlyWarning from '../models/EarlyWarning.js';
import { extractStudentRiskFeatures } from '../services/riskFeature.service.js';
import { evaluateHybridRisk } from '../services/hybridRisk.service.js';
import { evaluateAndSyncWarnings } from '../services/earlyWarning.service.js';
import { validateDatabaseUri } from '../utils/dbSecurity.js';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/edutrust_risk_dev';

export const runInitialEarlyWarningGeneration = async () => {
  validateDatabaseUri(MONGODB_URI);
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(MONGODB_URI);
  }

  console.log(`[Early Warning Generator] Connected to database: ${MONGODB_URI}`);

  // Fetch all active enrollments across both synthetic institutions
  const enrollments = await StudentEnrollment.find({ status: 'ACTIVE' })
    .populate('institutionId', 'code name')
    .populate('studentId', 'fullName email')
    .populate('semesterId', 'code name')
    .lean();

  console.log(`Found ${enrollments.length} active enrollments to evaluate.`);

  let evaluatedCount = 0;
  for (const enrollment of enrollments) {
    try {
      const studentObjectId = enrollment.studentId._id;
      const institutionObjectId = enrollment.institutionId._id;

      const features = await extractStudentRiskFeatures({
        institutionId: institutionObjectId,
        studentId: studentObjectId,
        enrollment
      });

      const evaluation = await evaluateHybridRisk(features);

      const riskDoc = await StudentRisk.findOneAndUpdate(
        {
          institutionId: institutionObjectId,
          studentId: studentObjectId,
          semesterId: enrollment.semesterId._id
        },
        {
          $set: {
            institutionId: institutionObjectId,
            studentId: studentObjectId,
            enrollmentId: enrollment._id,
            departmentId: enrollment.departmentId,
            programId: enrollment.programId,
            academicYearId: enrollment.academicYearId,
            semesterId: enrollment.semesterId._id,
            sectionId: enrollment.sectionId,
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
            evaluatedBy: null
          }
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );

      await evaluateAndSyncWarnings({
        _id: riskDoc._id,
        institutionId: institutionObjectId,
        studentId: studentObjectId,
        semesterId: enrollment.semesterId._id,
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

      evaluatedCount++;
    } catch (err) {
      console.error(`Error evaluating student ${enrollment.studentId?._id}:`, err);
    }
  }

  console.log(`Successfully evaluated ${evaluatedCount} students.`);

  // Aggregate stats
  const totalWarnings = await EarlyWarning.countDocuments();
  const byInstitution = await EarlyWarning.aggregate([
    { $lookup: { from: 'institutions', localField: 'institutionId', foreignField: '_id', as: 'inst' } },
    { $unwind: '$inst' },
    { $group: { _id: '$inst.code', count: { $sum: 1 } } }
  ]);

  const byType = await EarlyWarning.aggregate([
    { $group: { _id: '$warningType', count: { $sum: 1 } } }
  ]);

  const bySeverity = await EarlyWarning.aggregate([
    { $group: { _id: '$severity', count: { $sum: 1 } } }
  ]);

  const byStatus = await EarlyWarning.aggregate([
    { $group: { _id: '$status', count: { $sum: 1 } } }
  ]);

  const distinctStudents = (await EarlyWarning.distinct('studentId')).length;

  const stats = {
    evaluatedCount,
    totalWarnings,
    distinctStudents,
    byInstitution: Object.fromEntries(byInstitution.map(i => [i._id, i.count])),
    byType: Object.fromEntries(byType.map(t => [t._id, t.count])),
    bySeverity: Object.fromEntries(bySeverity.map(s => [s._id, s.count])),
    byStatus: Object.fromEntries(byStatus.map(s => [s._id, s.count]))
  };

  console.log('=== ACTUAL EARLY WARNING GENERATION REPORT ===');
  console.log(JSON.stringify(stats, null, 2));

  return stats;
};

// Allow direct execution
if (process.argv[1]?.endsWith('generate-early-warnings.js')) {
  runInitialEarlyWarningGeneration()
    .then(() => process.exit(0))
    .catch(err => {
      console.error('Fatal error in generator:', err);
      process.exit(1);
    });
}
