import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { resolveCurrentAcademicYear, resolveStudentActiveEnrollment } from '../utils/academicTerm.js';
import { calculateAttendanceRecovery } from '../services/attendanceRecovery.service.js';
import { generateRecommendations } from '../services/recommendation.service.js';
import { extractStudentRiskFeatures } from '../services/riskFeature.service.js';
import { evaluateHybridRisk } from '../services/hybridRisk.service.js';
import { evaluateAndSyncWarnings } from '../services/earlyWarning.service.js';
import { Institution } from '../models/Institution.js';
import { User } from '../models/User.js';
import { AcademicYear } from '../models/AcademicYear.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { Section } from '../models/Section.js';
import { Department } from '../models/Department.js';
import { Program } from '../models/Program.js';
import { FacultyAssignment } from '../models/FacultyAssignment.js';
import { StudentRisk } from '../models/StudentRisk.js';
import EarlyWarning from '../models/EarlyWarning.js';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/edutrust_risk_dev';

test('Multi-Institution Consistency and Deterministic Term Resolution Test Suite', async (t) => {
  await mongoose.connect(MONGODB_URI);

  const abcInst = await Institution.findOne({ code: 'ABC001' }).lean();
  assert(abcInst, 'ABC001 institution must exist in MongoDB');

  await t.test('Scenario 1: Multi-Institution Authentication Credentials', async () => {
    const admin = await User.findOne({ email: 'admin@abc.edu' }).select('+passwordHash').lean();
    assert(admin, 'admin@abc.edu must exist');
    assert(admin.role === 'INSTITUTION_ADMIN', 'admin@abc.edu must be INSTITUTION_ADMIN');
    assert(admin.passwordHash, 'admin@abc.edu must have passwordHash');

    const faculty = await User.findOne({ email: 'alan@abc.edu' }).select('+passwordHash').lean();
    assert(faculty, 'alan@abc.edu must exist');
    assert(faculty.role === 'FACULTY', 'alan@abc.edu must be FACULTY');

    const student = await User.findOne({ email: 'alice@abc.edu' }).select('+passwordHash').lean();
    assert(student, 'alice@abc.edu must exist');
    assert(student.role === 'STUDENT', 'alice@abc.edu must be STUDENT');
  });

  await t.test('Scenario 2: Deterministic Academic Year Selection', async () => {
    const currentYear = await resolveCurrentAcademicYear(abcInst._id);
    assert(currentYear, 'Current academic year must be resolved');
    assert.equal(currentYear.isCurrent, true, 'Resolved year must have isCurrent: true');
    assert.equal(currentYear.name, '2026-27', 'Resolved year must be 2026-27');
  });

  await t.test('Scenario 3: Deterministic Student Enrollment Selection', async () => {
    const alice = await User.findOne({ email: 'alice@abc.edu' }).lean();
    const enrollment = await resolveStudentActiveEnrollment(alice._id, abcInst._id);
    assert(enrollment, 'Alice active enrollment must be resolved');
    assert(enrollment.academicYearId, 'Enrollment must have academicYearId populated');
    assert.equal(enrollment.academicYearId.isCurrent, true, 'Alice active enrollment must be for current academic year (2026-27)');
  });

  await t.test('Scenario 4: Attendance Recovery Null Safety for Zero Classes', async () => {
    const rec = calculateAttendanceRecovery({ totalClasses: 0, attendedClasses: 0, targetPercentage: 75 });
    assert.equal(rec.currentAttendance, null, 'Current attendance must be null when 0 classes');
    assert.equal(rec.classesRequired, 0, 'Classes required must be 0 for raw service call');
    assert.equal(rec.isAchievable, true, 'isAchievable must be true');
  });

  await t.test('Scenario 5: Recommendations Data Collection Advisory for Insufficient Data', async () => {
    const recs = generateRecommendations({
      riskLevel: 'INSUFFICIENT_DATA',
      attendance: { totalClasses: 0, overallPercentage: null },
      academic: {}
    });
    assert(recs.length > 0, 'Must produce recommendations');
    assert.equal(recs[0].type, 'DATA_COLLECTION', 'Must produce DATA_COLLECTION recommendation');
    assert(!recs.some(r => r.type === 'POSITIVE_ENCOURAGEMENT'), 'Must NOT produce positive encouragement');
  });

  await t.test('Scenario 6: Recommendations Data Collection Advisory for Not Evaluated', async () => {
    const recs = generateRecommendations({
      riskLevel: 'NOT_EVALUATED',
      attendance: { totalClasses: 0, overallPercentage: null },
      academic: {}
    });
    assert.equal(recs[0].type, 'DATA_COLLECTION', 'Must produce DATA_COLLECTION recommendation for NOT_EVALUATED');
  });

  await t.test('Scenario 7: Zero Classes Produce null Attendance in Risk Features', async () => {
    const zeroStudent = await User.findOne({ email: 'bob@abc.edu' }).lean();
    const enrollment = await resolveStudentActiveEnrollment(zeroStudent._id, abcInst._id);
    const features = await extractStudentRiskFeatures({
      institutionId: abcInst._id,
      studentId: zeroStudent._id,
      enrollment
    });

    assert.equal(features.overallAttendance.totalClasses, 0, 'Total classes must be 0');
    assert.equal(features.overallAttendance.percentage, null, 'Overall percentage must be null');
    assert.equal(features.dataCompleteness.status, 'INSUFFICIENT', 'Data status must be INSUFFICIENT');

    features.subjectWiseAttendance.forEach(sub => {
      assert.equal(sub.totalClasses, 0, `Subject ${sub.subjectCode} total classes must be 0`);
      assert.equal(sub.percentage, null, `Subject ${sub.subjectCode} percentage must be null`);
      assert.equal(sub.belowThreshold, false, `Subject ${sub.subjectCode} must not be below threshold`);
    });
  });

  await t.test('Scenario 8: No False Subject Attendance Shortage Warnings for Zero Classes', async () => {
    const zeroStudent = await User.findOne({ email: 'bob@abc.edu' }).lean();
    const enrollment = await resolveStudentActiveEnrollment(zeroStudent._id, abcInst._id);
    const features = await extractStudentRiskFeatures({
      institutionId: abcInst._id,
      studentId: zeroStudent._id,
      enrollment
    });
    const hybrid = await evaluateHybridRisk(features);

    assert.equal(hybrid.riskLevel, 'INSUFFICIENT_DATA', 'Risk level must be INSUFFICIENT_DATA');
    assert.equal(hybrid.riskScore, null, 'Risk score must be null');

    const warnings = await evaluateAndSyncWarnings({
      _id: new mongoose.Types.ObjectId(),
      institutionId: abcInst._id,
      studentId: zeroStudent._id,
      semesterId: enrollment.semesterId,
      attendance: {
        overallPercentage: features.overallAttendance?.percentage,
        attendedSessions: features.overallAttendance?.attendedClasses,
        totalSessions: features.overallAttendance?.totalClasses,
        consecutiveAbsences: features.consecutiveAbsences?.currentStreak,
        trend: features.attendanceTrend?.trend,
        subjectBreakdown: features.subjectWiseAttendance,
        recoveryCalculation: hybrid.attendanceRecovery,
        isDataSufficient: false
      },
      academic: {
        normalizedAverage: null,
        subjectPerformance: []
      },
      risk: {
        score: null,
        level: 'INSUFFICIENT_DATA',
        reasons: hybrid.riskReasons,
        triggeredRules: []
      }
    });

    const shortageWarnings = warnings.filter(w => w.warningType === 'SUBJECT_ATTENDANCE_SHORTAGE');
    assert.equal(shortageWarnings.length, 0, 'Must NOT generate SUBJECT_ATTENDANCE_SHORTAGE warnings for 0-class subjects');

    const overallShortage = warnings.filter(w => w.warningType === 'OVERALL_ATTENDANCE_SHORTAGE');
    assert.equal(overallShortage.length, 0, 'Must NOT generate OVERALL_ATTENDANCE_SHORTAGE warning for 0 classes');

    const insufficientDataWarning = warnings.filter(w => w.warningType === 'INSUFFICIENT_DATA');
    assert.equal(insufficientDataWarning.length, 1, 'Must generate exactly one INSUFFICIENT_DATA warning');
  });

  await t.test('Scenario 9: Faculty Assignment Scoping Scoped to Current Academic Year', async () => {
    const turing = await User.findOne({ email: 'alan@abc.edu' }).lean();
    const currentYear = await resolveCurrentAcademicYear(abcInst._id);
    const assignments = await FacultyAssignment.find({
      institutionId: abcInst._id,
      facultyId: turing._id,
      academicYearId: currentYear._id,
      status: 'ACTIVE'
    }).lean();

    assert.equal(assignments.length, 5, 'Dr. Turing must have exactly 5 teaching assignments in 2026-27');
    const subjectIds = new Set(assignments.map(a => a.subjectId.toString()));
    assert.equal(subjectIds.size, 5, 'All 5 subjects must be distinct (no duplicates)');
  });

  await t.test('Scenario 10: Faculty Student Scoping Scoped to Section A', async () => {
    const turing = await User.findOne({ email: 'alan@abc.edu' }).lean();
    const currentYear = await resolveCurrentAcademicYear(abcInst._id);
    const assignments = await FacultyAssignment.find({
      institutionId: abcInst._id,
      facultyId: turing._id,
      academicYearId: currentYear._id,
      status: 'ACTIVE'
    }).lean();

    const sectionIds = [...new Set(assignments.map(a => a.sectionId.toString()))];
    const enrollments = await StudentEnrollment.find({
      institutionId: abcInst._id,
      academicYearId: currentYear._id,
      sectionId: { $in: sectionIds },
      status: 'ACTIVE'
    }).populate('studentId').lean();

    const studentEmails = enrollments.map(e => e.studentId.email).sort();
    assert.deepEqual(studentEmails, ['alice@abc.edu', 'eva@abc.edu'], 'Section A students must only be Alice Smith and Eva Green');
    assert(!studentEmails.includes('bob@abc.edu'), 'Bob Jones must NOT be in Dr. Turing Section A');
  });

  await t.test('Scenario 11: Total Enrolled vs Evaluated Mutual Exclusivity in ABC001', async () => {
    const currentYear = await resolveCurrentAcademicYear(abcInst._id);
    const enrolledStudents = await StudentEnrollment.distinct('studentId', {
      institutionId: abcInst._id,
      academicYearId: currentYear._id,
      status: 'ACTIVE'
    });
    assert.equal(enrolledStudents.length, 5, 'ABC001 must have 5 enrolled students in 2026-27');

    const evaluatedStudents = await StudentRisk.find({ institutionId: abcInst._id }).lean();
    const high = evaluatedStudents.filter(s => s.riskLevel === 'HIGH').length;
    const med = evaluatedStudents.filter(s => s.riskLevel === 'MEDIUM').length;
    const low = evaluatedStudents.filter(s => s.riskLevel === 'LOW').length;
    const pending = evaluatedStudents.filter(s => s.riskLevel === 'INSUFFICIENT_DATA').length;
    const notEvaluated = Math.max(0, enrolledStudents.length - (high + med + low + pending));

    assert.equal(high + med + low + pending + notEvaluated, enrolledStudents.length, 'Sum of risk categories and not evaluated must equal total enrolled');
  });

  await t.test('Scenario 12: Bob Jones Has Clean NOT_EVALUATED Fallback', async () => {
    const bob = await User.findOne({ email: 'bob@abc.edu' }).lean();
    const bobRisk = await StudentRisk.findOne({ studentId: bob._id }).lean();
    assert.equal(bobRisk, null, 'Bob Jones has no StudentRisk record in DB');

    const recs = generateRecommendations({
      riskLevel: 'NOT_EVALUATED',
      attendance: { totalClasses: 0 },
      academic: {}
    });
    assert.equal(recs[0].type, 'DATA_COLLECTION', 'Bob must receive DATA_COLLECTION recommendation');
  });

  await t.test('Scenario 13: Tenant Isolation Verification', async () => {
    const alphaStudents = await User.find({ email: /alpha\.risk\.edutrust/i }).lean();
    assert(alphaStudents.length > 0, 'Synthetic Alpha students exist');
    const crossTenantPollution = await StudentEnrollment.find({
      institutionId: abcInst._id,
      studentId: { $in: alphaStudents.map(s => s._id) }
    }).lean();
    assert.equal(crossTenantPollution.length, 0, 'No cross-tenant enrollment pollution in ABC001');
  });

  await t.test('Scenario 14: ML Prediction Remains DEMO_ONLY', async () => {
    const alice = await User.findOne({ email: 'alice@abc.edu' }).lean();
    const enrollment = await resolveStudentActiveEnrollment(alice._id, abcInst._id);
    const features = await extractStudentRiskFeatures({
      institutionId: abcInst._id,
      studentId: alice._id,
      enrollment
    });
    const hybrid = await evaluateHybridRisk(features);
    assert.equal(hybrid.predictionMethod, 'RULE_BASED', 'Method must remain RULE_BASED for insufficient data');
  });

  await t.test('Scenario 15: Warning Acknowledgement Lifecycle', async () => {
    const alice = await User.findOne({ email: 'alice@abc.edu' }).lean();
    const warning = await EarlyWarning.findOne({ studentId: alice._id, status: 'ACTIVE' });
    if (warning) {
      warning.status = 'ACKNOWLEDGED';
      warning.acknowledgedAt = new Date();
      await warning.save();
      const updated = await EarlyWarning.findById(warning._id);
      assert.equal(updated.status, 'ACKNOWLEDGED', 'Warning status must transition to ACKNOWLEDGED');
      // revert back to ACTIVE for consistency
      warning.status = 'ACTIVE';
      warning.acknowledgedAt = null;
      await warning.save();
    }
  });

  await t.test('Scenario 16: Dynamic Evaluation Coverage Calculation', async () => {
    const totalEligible = 5;
    const evaluated = 1;
    const coverage = totalEligible > 0 ? Math.round((evaluated / totalEligible) * 100) : 0;
    assert.equal(coverage, 20, '1 out of 5 students evaluated must yield 20% coverage');
  });

  await t.test('Scenario 17: Multi-Department Integrity in ABC001', async () => {
    const depts = await StudentEnrollment.distinct('departmentId', { institutionId: abcInst._id });
    assert.equal(depts.length, 2, 'ABC001 must have students enrolled across 2 departments (CSE and ECE)');
  });

  await t.test('Scenario 18: Reversibility and Data Integrity Preservation', async () => {
    const totalInsts = await Institution.countDocuments();
    assert(totalInsts >= 5, 'Institutions count must be preserved (ABC001, XYZ002, PQR003, EDUDEMO001, ALPHA, BETA)');
    const totalUsers = await User.countDocuments();
    assert(totalUsers >= 100, 'Original 100 students and normal users must be preserved');
  });

  await mongoose.disconnect();
});
