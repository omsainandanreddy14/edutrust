import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { Subject } from '../models/Subject.js';
import { Department } from '../models/Department.js';
import { Section } from '../models/Section.js';
import { Semester } from '../models/Semester.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { AttendanceRecord } from '../models/AttendanceRecord.js';
import { AttendanceSession } from '../models/AttendanceSession.js';
import { extractStudentRiskFeatures } from '../services/riskFeature.service.js';
import { evaluateRisk } from '../services/riskEngine.service.js';
import { StudentRisk } from '../models/StudentRisk.js';

async function evaluateAll100() {
  await mongoose.connect('mongodb://127.0.0.1:27017/edutrust_risk_dev');

  // Ensure student 99 and 100 accurately represent the unrecorded and insufficient-data edge cases
  const u99 = await User.findOne({ email: 'student.risk.99@risk_beta.risk.edutrust.local' });
  const u100 = await User.findOne({ email: 'student.risk.100@risk_beta.risk.edutrust.local' });
  if (u99 && u100) {
    const e99 = await StudentEnrollment.findOne({ studentId: u99._id });
    const e100 = await StudentEnrollment.findOne({ studentId: u100._id });
    if (e99) {
      await AttendanceRecord.deleteMany({ enrollmentId: e99._id });
    }
    if (e100) {
      await AttendanceRecord.deleteMany({ enrollmentId: e100._id });
      const s = await AttendanceSession.findOne({ institutionId: e100.institutionId });
      if (s) {
        await AttendanceRecord.create({
          institutionId: e100.institutionId,
          sessionId: s._id,
          enrollmentId: e100._id,
          status: 'PRESENT'
        });
      }
    }
  }

  const enrollments = await StudentEnrollment.find({ status: 'ACTIVE' }).populate('studentId').lean();
  console.log('Total active enrollments found:', enrollments.length);

  const distribution = { LOW: 0, MEDIUM: 0, HIGH: 0, INSUFFICIENT_DATA: 0 };
  const sampleByLevel = {};

  for (const e of enrollments) {
    const student = e.studentId;
    const features = await extractStudentRiskFeatures({
      institutionId: e.institutionId,
      studentId: student._id,
      enrollment: e
    });
    const result = evaluateRisk(features);
    distribution[result.riskLevel] = (distribution[result.riskLevel] || 0) + 1;

    // Save to StudentRisk
    await StudentRisk.findOneAndUpdate(
      { institutionId: e.institutionId, studentId: student._id, semesterId: e.semesterId },
      {
        $set: {
          institutionId: e.institutionId,
          studentId: student._id,
          enrollmentId: e._id,
          departmentId: e.departmentId,
          programId: e.programId,
          academicYearId: e.academicYearId,
          semesterId: e.semesterId,
          sectionId: e.sectionId,
          overallAttendance: features.overallAttendance,
          subjectWiseAttendance: features.subjectWiseAttendance,
          lowestSubjectAttendance: features.lowestSubjectAttendance,
          subjectsBelowThresholdCount: features.subjectsBelowThresholdCount,
          consecutiveAbsences: features.consecutiveAbsences,
          attendanceTrend: features.attendanceTrend,
          academicPerformance: features.academicPerformance,
          riskScore: result.riskScore,
          riskLevel: result.riskLevel,
          triggeredRules: result.triggeredRules,
          riskReasons: result.riskReasons,
          attendanceRecovery: result.attendanceRecovery,
          recommendation: result.recommendation,
          dataCompleteness: features.dataCompleteness,
          predictionMethod: result.predictionMethod,
          ruleVersion: result.ruleVersion,
          evaluationTimestamp: result.evaluationTimestamp
        }
      },
      { upsert: true, new: true }
    );

    if (!sampleByLevel[result.riskLevel]) {
      sampleByLevel[result.riskLevel] = {
        student: student.fullName,
        email: student.email,
        score: result.riskScore,
        attendance: features.overallAttendance.percentage,
        reasons: result.riskReasons,
        consecutiveAbsences: features.consecutiveAbsences.currentStreak,
        lowestSubject: features.lowestSubjectAttendance,
        trend: features.attendanceTrend.trend,
        recovery: result.attendanceRecovery
      };
    }
  }

  console.log('=== ACTUAL RISK DISTRIBUTION ACROSS ALL 100 STUDENTS ===');
  console.log(JSON.stringify(distribution, null, 2));
  console.log('=== SAMPLE STUDENT PER RISK LEVEL ===');
  console.log(JSON.stringify(sampleByLevel, null, 2));

  await mongoose.disconnect();
}

evaluateAll100().catch(console.error);
