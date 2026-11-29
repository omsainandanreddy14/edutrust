import mongoose from 'mongoose';
import User from '../models/User.js';
import StudentRisk from '../models/StudentRisk.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { extractStudentRiskFeatures } from './riskFeature.service.js';
import { evaluateHybridRisk } from './hybridRisk.service.js';
import { evaluateAndSyncWarnings } from './earlyWarning.service.js';
import { resolveStudentActiveEnrollment } from '../utils/academicTerm.js';

/**
 * Recalculates risk and syncs early warnings for a single affected student.
 * Bounded, resilient to ML outages, and safe against concurrent overwrites.
 */
export const recalculateStudentRiskAndWarnings = async ({
  institutionId,
  studentId,
  semesterId = null
}) => {
  if (!studentId || !institutionId) return null;

  try {
    const studentObjectId = new mongoose.Types.ObjectId(studentId);
    const institutionObjectId = new mongoose.Types.ObjectId(institutionId);

    // 1. Fetch enrollment
    let enrollment = null;
    if (semesterId) {
      enrollment = await StudentEnrollment.findOne({
        institutionId: institutionObjectId,
        studentId: studentObjectId,
        semesterId: new mongoose.Types.ObjectId(semesterId),
        status: 'ACTIVE'
      }).lean();
    }
    if (!enrollment) {
      enrollment = await resolveStudentActiveEnrollment(studentObjectId, institutionObjectId);
    }
    if (!enrollment) {
      return null;
    }

    // 2. Extract features up to now
    const features = await extractStudentRiskFeatures({
      institutionId: institutionObjectId,
      studentId: studentObjectId,
      enrollment
    });

    // 3. Evaluate risk using hybrid engine (with automatic rule-based fallback)
    const evaluation = await evaluateHybridRisk(features);

    // 4. Upsert StudentRisk document
    const riskDoc = await StudentRisk.findOneAndUpdate(
      {
        institutionId: institutionObjectId,
        studentId: studentObjectId,
        semesterId: enrollment.semesterId
      },
      {
        $set: {
          institutionId: institutionObjectId,
          studentId: studentObjectId,
          enrollmentId: enrollment._id,
          departmentId: enrollment.departmentId,
          programId: enrollment.programId,
          academicYearId: enrollment.academicYearId,
          semesterId: enrollment.semesterId,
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
          predictionMethod: evaluation.predictionMethod,
          fallbackReason: evaluation.fallbackReason,
          attendanceRecovery: evaluation.attendanceRecovery,
          recommendation: evaluation.recommendation,
          dataCompleteness: features.dataCompleteness,
          evaluationTimestamp: evaluation.evaluationTimestamp || new Date(),
          evaluatedAt: evaluation.evaluatedAt || new Date(),
          attendance: evaluation.attendance,
          academic: evaluation.academic,
          risk: evaluation.risk,
          mlPrediction: evaluation.mlPrediction
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // 5. Sync early warnings based on updated risk assessment
    const syncedWarnings = await evaluateAndSyncWarnings(riskDoc);

    return {
      riskDoc,
      warnings: syncedWarnings
    };
  } catch (err) {
    console.error(`[Recalculation Error] Failed for student ${studentId}:`, err.message);
    // Non-blocking for caller: attendance / assessment saving must succeed even if recalculation has error
    return null;
  }
};

/**
 * Bounded batch recalculation for multiple affected students (e.g., after taking attendance for a class).
 */
export const recalculateBatchStudents = async ({
  institutionId,
  studentIds = [],
  semesterId = null
}) => {
  if (!Array.isArray(studentIds) || studentIds.length === 0) return [];

  // Limit concurrency to 5 students at a time to prevent database lock contention
  const results = [];
  const chunkSize = 5;

  for (let i = 0; i < studentIds.length; i += chunkSize) {
    const chunk = studentIds.slice(i, i + chunkSize);
    const promises = chunk.map(id =>
      recalculateStudentRiskAndWarnings({
        institutionId,
        studentId: id,
        semesterId
      })
    );
    const chunkResults = await Promise.allSettled(promises);
    results.push(...chunkResults);
  }

  return results;
};
