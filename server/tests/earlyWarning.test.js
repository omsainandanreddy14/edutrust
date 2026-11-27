import assert from 'assert';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

import '../models/Institution.js';
import '../models/Department.js';
import '../models/Program.js';
import '../models/AcademicYear.js';
import '../models/Semester.js';
import '../models/Section.js';
import '../models/Subject.js';
import { User } from '../models/User.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import StudentRisk from '../models/StudentRisk.js';
import EarlyWarning from '../models/EarlyWarning.js';
import {
  evaluateAndSyncWarnings,
  acknowledgeStudentWarning,
  getStudentWarnings,
  getWarningSummary
} from '../services/earlyWarning.service.js';
import { generateRecommendations } from '../services/recommendation.service.js';
import { calculateAttendanceRecovery } from '../services/attendanceRecovery.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

const targetUri = process.env.RISK_MONGODB_URI || 'mongodb://127.0.0.1:27017/edutrust_risk_dev';

console.log('=======================================================');
console.log('STARTING PHASE 3 EARLY WARNING ENGINE TEST SUITE');
console.log(`Target database: ${targetUri}`);
console.log('=======================================================');

let passed = 0;
let failed = 0;

const runTest = async (name, fn) => {
  try {
    await fn();
    console.log(`[PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`[FAIL] ${name}:`, err.message);
    failed++;
  }
};

const run = async () => {
  await mongoose.connect(targetUri);

  const studentHigh = await User.findOne({ email: 'student.risk.43@alpha.risk.edutrust.local' });
  const studentLow = await User.findOne({ email: 'student.risk.1@alpha.risk.edutrust.local' });
  const studentInsuf = await User.findOne({ email: 'student.risk.99@beta.risk.edutrust.local' });

  assert(studentHigh && studentLow && studentInsuf, 'Test students 43, 1, and 99 must exist in edutrust_risk_dev');

  const enrollmentHigh = await StudentEnrollment.findOne({ studentId: studentHigh._id, status: 'ACTIVE' });

  // Test 1: Overall attendance shortage triggers WARNING or CRITICAL
  await runTest('Rule 1: Overall attendance < 75% generates OVERALL_ATTENDANCE_SHORTAGE', async () => {
    const mockRisk = {
      institutionId: studentHigh.institutionId,
      studentId: studentHigh._id,
      semesterId: enrollmentHigh.semesterId,
      attendance: {
        overallPercentage: 68.5,
        totalSessions: 40,
        attendedSessions: 27,
        consecutiveAbsences: 0,
        trend: 'STABLE',
        subjectBreakdown: []
      },
      academic: { normalizedAverage: 65 },
      risk: { level: 'MEDIUM', score: 30 }
    };

    const warnings = await evaluateAndSyncWarnings(mockRisk);
    const overallWarn = warnings.find(w => w.warningType === 'OVERALL_ATTENDANCE_SHORTAGE');
    assert(overallWarn, 'Should generate OVERALL_ATTENDANCE_SHORTAGE');
    assert.strictEqual(overallWarn.severity, 'WARNING');
    assert(overallWarn.triggerValues.currentAttendance === 68.5);
  });

  // Test 2: Critical severity when attendance < 65%
  await runTest('Rule 2: Overall attendance < 65% escalates severity to CRITICAL', async () => {
    const mockRisk = {
      institutionId: studentHigh.institutionId,
      studentId: studentHigh._id,
      semesterId: enrollmentHigh.semesterId,
      attendance: {
        overallPercentage: 58.0,
        totalSessions: 40,
        attendedSessions: 23,
        consecutiveAbsences: 0,
        trend: 'STABLE',
        subjectBreakdown: []
      },
      academic: { normalizedAverage: 65 },
      risk: { level: 'HIGH', score: 65 }
    };

    const warnings = await evaluateAndSyncWarnings(mockRisk);
    const overallWarn = warnings.find(w => w.warningType === 'OVERALL_ATTENDANCE_SHORTAGE');
    assert(overallWarn, 'Should have overall warning');
    assert.strictEqual(overallWarn.severity, 'CRITICAL');
  });

  // Test 3: Subject-specific attendance shortages
  await runTest('Rule 3: Individual subject below 75% triggers SUBJECT_ATTENDANCE_SHORTAGE with subject metadata', async () => {
    const fakeSubId = new mongoose.Types.ObjectId();
    const mockRisk = {
      institutionId: studentHigh.institutionId,
      studentId: studentHigh._id,
      semesterId: enrollmentHigh.semesterId,
      attendance: {
        overallPercentage: 82.0,
        totalSessions: 50,
        attendedSessions: 41,
        consecutiveAbsences: 0,
        trend: 'STABLE',
        subjectBreakdown: [
          {
            subjectId: fakeSubId,
            subjectCode: 'CS301',
            subjectName: 'Algorithms',
            percentage: 58.3,
            attendedClasses: 7,
            totalClasses: 12
          }
        ]
      },
      academic: { normalizedAverage: 75 },
      risk: { level: 'MEDIUM', score: 20 }
    };

    const warnings = await evaluateAndSyncWarnings(mockRisk);
    const subWarn = warnings.find(w => w.warningType === 'SUBJECT_ATTENDANCE_SHORTAGE' && w.triggerValues?.subjectCode === 'CS301');
    assert(subWarn, 'Should generate subject shortage warning for CS301');
    assert.strictEqual(subWarn.severity, 'CRITICAL', '58.3% is < 60%, so severity should be CRITICAL');
    assert.strictEqual(subWarn.triggerValues.currentAttendance, 58.3);
  });

  // Test 4: Consecutive absence streak detection
  await runTest('Rule 4: Consecutive absence streak >= 3 generates CONSECUTIVE_ABSENCES', async () => {
    const mockRisk = {
      institutionId: studentHigh.institutionId,
      studentId: studentHigh._id,
      semesterId: enrollmentHigh.semesterId,
      attendance: {
        overallPercentage: 78.0,
        totalSessions: 40,
        attendedSessions: 31,
        consecutiveAbsences: 4,
        trend: 'STABLE',
        subjectBreakdown: []
      },
      academic: { normalizedAverage: 60 },
      risk: { level: 'MEDIUM', score: 20 }
    };

    const warnings = await evaluateAndSyncWarnings(mockRisk);
    const streakWarn = warnings.find(w => w.warningType === 'CONSECUTIVE_ABSENCES');
    assert(streakWarn, 'Should generate CONSECUTIVE_ABSENCES warning');
    assert.strictEqual(streakWarn.triggerValues.consecutiveAbsences, 4);
    assert.strictEqual(streakWarn.severity, 'WARNING');
  });

  // Test 5: Declining attendance trend detection
  await runTest('Rule 5: Decline >= 10 percentage points triggers DECLINING_ATTENDANCE', async () => {
    const mockRisk = {
      institutionId: studentHigh.institutionId,
      studentId: studentHigh._id,
      semesterId: enrollmentHigh.semesterId,
      attendance: {
        overallPercentage: 80.0,
        totalSessions: 40,
        attendedSessions: 32,
        consecutiveAbsences: 0,
        trend: 'DECLINING',
        declinePercentagePoints: 12.5,
        recent14dPercentage: 68.0,
        prior14dPercentage: 80.5,
        subjectBreakdown: []
      },
      academic: { normalizedAverage: 65 },
      risk: { level: 'MEDIUM', score: 20 }
    };

    const warnings = await evaluateAndSyncWarnings(mockRisk);
    const decWarn = warnings.find(w => w.warningType === 'DECLINING_ATTENDANCE');
    assert(decWarn, 'Should generate DECLINING_ATTENDANCE warning');
    assert.strictEqual(decWarn.triggerValues.declinePercentagePoints, 12.5);
  });

  // Test 6: Academic difficulty below 40% benchmark
  await runTest('Rule 6: Normalized marks < 40% triggers ACADEMIC_DIFFICULTY', async () => {
    const mockRisk = {
      institutionId: studentHigh.institutionId,
      studentId: studentHigh._id,
      semesterId: enrollmentHigh.semesterId,
      attendance: {
        overallPercentage: 85.0,
        totalSessions: 40,
        attendedSessions: 34,
        consecutiveAbsences: 0,
        trend: 'STABLE',
        subjectBreakdown: []
      },
      academic: { normalizedAverage: 32.5 },
      risk: { level: 'MEDIUM', score: 25 }
    };

    const warnings = await evaluateAndSyncWarnings(mockRisk);
    const acadWarn = warnings.find(w => w.warningType === 'ACADEMIC_DIFFICULTY');
    assert(acadWarn, 'Should generate ACADEMIC_DIFFICULTY warning');
    assert.strictEqual(acadWarn.triggerValues.normalizedAverage, 32.5);
  });

  // Test 7: Insufficient data generates INFO warning without falsely classifying as LOW risk
  await runTest('Rule 7: Insufficient data (< 3 sessions) generates INSUFFICIENT_DATA INFO warning', async () => {
    const mockRisk = {
      institutionId: studentInsuf.institutionId,
      studentId: studentInsuf._id,
      semesterId: enrollmentHigh.semesterId,
      attendance: {
        overallPercentage: null,
        totalSessions: 1,
        attendedSessions: 1,
        consecutiveAbsences: 0,
        isDataSufficient: false,
        subjectBreakdown: []
      },
      academic: { normalizedAverage: null },
      risk: { level: 'INSUFFICIENT_DATA', score: 0 }
    };

    const warnings = await evaluateAndSyncWarnings(mockRisk);
    const insufWarn = warnings.find(w => w.warningType === 'INSUFFICIENT_DATA');
    assert(insufWarn, 'Should generate INSUFFICIENT_DATA warning');
    assert.strictEqual(insufWarn.severity, 'INFO');
  });

  // Test 8: Idempotent duplicate prevention
  await runTest('Lifecycle 1: Re-evaluating student does not produce duplicate active warnings', async () => {
    const mockRisk = {
      institutionId: studentHigh.institutionId,
      studentId: studentHigh._id,
      semesterId: enrollmentHigh.semesterId,
      attendance: {
        overallPercentage: 62.0,
        totalSessions: 40,
        attendedSessions: 25,
        consecutiveAbsences: 0,
        trend: 'STABLE',
        subjectBreakdown: []
      },
      academic: { normalizedAverage: 55 },
      risk: { level: 'HIGH', score: 60 }
    };

    await evaluateAndSyncWarnings(mockRisk);
    const count1 = await EarlyWarning.countDocuments({
      studentId: studentHigh._id,
      warningType: 'OVERALL_ATTENDANCE_SHORTAGE',
      status: 'ACTIVE'
    });

    await evaluateAndSyncWarnings(mockRisk);
    const count2 = await EarlyWarning.countDocuments({
      studentId: studentHigh._id,
      warningType: 'OVERALL_ATTENDANCE_SHORTAGE',
      status: 'ACTIVE'
    });

    assert.strictEqual(count1, count2, 'Re-evaluation must not create duplicate active warnings');
    assert.strictEqual(count1, 1, 'Should have exactly 1 active warning');
  });

  // Test 9: Warning acknowledgement
  await runTest('Lifecycle 2: Student can acknowledge active warning', async () => {
    const activeWarn = await EarlyWarning.findOne({
      studentId: studentHigh._id,
      status: 'ACTIVE'
    });
    assert(activeWarn, 'Should have at least one active warning');

    const updated = await acknowledgeStudentWarning({
      warningId: activeWarn._id,
      studentId: studentHigh._id,
      institutionId: studentHigh.institutionId
    });

    assert.strictEqual(updated.status, 'ACKNOWLEDGED');
    assert(updated.acknowledgedAt !== null);
    assert.strictEqual(updated.isRead, true);
  });

  // Test 10: Automatic warning resolution when student recovers with sufficient data
  await runTest('Lifecycle 3: Warning resolves when evidence confirms condition cleared', async () => {
    // Simulate student attending future classes and reaching 80% attendance
    const recoveredRisk = {
      institutionId: studentHigh.institutionId,
      studentId: studentHigh._id,
      semesterId: enrollmentHigh.semesterId,
      attendance: {
        overallPercentage: 80.0,
        totalSessions: 45,
        attendedSessions: 36,
        consecutiveAbsences: 0,
        trend: 'IMPROVING',
        isDataSufficient: true,
        subjectBreakdown: []
      },
      academic: { normalizedAverage: 65 },
      risk: { level: 'LOW', score: 0 }
    };

    await evaluateAndSyncWarnings(recoveredRisk);

    const resolvedWarn = await EarlyWarning.findOne({
      studentId: studentHigh._id,
      warningType: 'OVERALL_ATTENDANCE_SHORTAGE'
    });

    assert(resolvedWarn, 'Warning record must be preserved');
    assert.strictEqual(resolvedWarn.status, 'RESOLVED', 'Warning must be resolved');
    assert(resolvedWarn.resolvedAt !== null, 'Must record resolved timestamp');
  });

  // Test 11: Missing data does NOT resolve existing warnings
  await runTest('Lifecycle 4: Missing or unavailable data does NOT resolve existing warnings', async () => {
    // Re-create a warning
    const shortageRisk = {
      institutionId: studentHigh.institutionId,
      studentId: studentHigh._id,
      semesterId: enrollmentHigh.semesterId,
      attendance: {
        overallPercentage: 69.17,
        totalSessions: 120,
        attendedSessions: 83,
        consecutiveAbsences: 0,
        isDataSufficient: true,
        subjectBreakdown: [],
        recoveryCalculation: { classesRequired: 28 }
      },
      academic: { normalizedAverage: 65 },
      risk: { level: 'HIGH', score: 65 }
    };
    await evaluateAndSyncWarnings(shortageRisk);

    // Now evaluate with missing data (null percentage)
    const missingDataRisk = {
      institutionId: studentHigh.institutionId,
      studentId: studentHigh._id,
      semesterId: enrollmentHigh.semesterId,
      attendance: {
        overallPercentage: null,
        totalSessions: 0,
        attendedSessions: 0,
        isDataSufficient: false,
        subjectBreakdown: []
      },
      academic: { normalizedAverage: null },
      risk: { level: 'INSUFFICIENT_DATA', score: 0 }
    };
    await evaluateAndSyncWarnings(missingDataRisk);

    const checkWarn = await EarlyWarning.findOne({
      studentId: studentHigh._id,
      warningType: 'OVERALL_ATTENDANCE_SHORTAGE',
      status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] }
    });
    assert(checkWarn, 'Warning must remain active/acknowledged despite missing data');

    // Resync actual complete Student 43 features so dev database is left in verified state
    const { extractStudentRiskFeatures } = await import('../services/riskFeature.service.js');
    const features43 = await extractStudentRiskFeatures({
      institutionId: studentHigh.institutionId,
      studentId: studentHigh._id,
      enrollment: enrollmentHigh
    });
    await evaluateAndSyncWarnings({
      institutionId: studentHigh.institutionId,
      studentId: studentHigh._id,
      semesterId: enrollmentHigh.semesterId,
      attendance: {
        overallPercentage: features43.overallAttendance?.percentage,
        attendedSessions: features43.overallAttendance?.attendedClasses,
        totalSessions: features43.overallAttendance?.totalClasses,
        consecutiveAbsences: features43.consecutiveAbsences?.currentStreak,
        trend: features43.attendanceTrend?.trend,
        declinePercentagePoints: features43.attendanceTrend?.declinePercentagePoints,
        subjectBreakdown: features43.subjectWiseAttendance,
        recoveryCalculation: { targetAttendance: 75, classesRequired: 28, isAchievable: true },
        isDataSufficient: true
      },
      academic: {
        normalizedAverage: features43.academicPerformance?.averageMarks,
        declinePoints: features43.academicPerformance?.academicDeclinePoints
      },
      risk: {
        level: 'HIGH',
        score: 65
      }
    });
  });

  // Test 12: Personalized recommendation service
  await runTest('Recommendations: Generates deterministic actionable recommendations', async () => {
    const recs = generateRecommendations({
      riskLevel: 'HIGH',
      attendance: {
        overallPercentage: 69.17,
        consecutiveAbsences: 3,
        trend: 'DECLINING',
        recoveryCalculation: { classesRequired: 28, isAchievable: true },
        subjectBreakdown: [{ subjectCode: 'CS101', subjectName: 'Intro to CS', percentage: 50 }]
      },
      academic: { normalizedAverage: 35.0 },
      warningTypes: ['OVERALL_ATTENDANCE_SHORTAGE', 'CONSECUTIVE_ABSENCES', 'ACADEMIC_DIFFICULTY', 'HIGH_RISK']
    });

    assert(Array.isArray(recs) && recs.length >= 3, 'Should produce multiple targeted recommendations');
    const attRec = recs.find(r => r.type === 'ATTENDANCE_RECOVERY');
    assert(attRec && attRec.text.includes('28 consecutive classes'), 'Should specify 28 recovery classes');
  });

  // Test 13: Positive recommendation for low-risk student
  await runTest('Recommendations: Produces positive reinforcement for low-risk student', async () => {
    const recs = generateRecommendations({
      riskLevel: 'LOW',
      attendance: { overallPercentage: 88.0, consecutiveAbsences: 0, trend: 'IMPROVING' },
      academic: { normalizedAverage: 78.0 },
      warningTypes: []
    });

    assert.strictEqual(recs.length, 1);
    assert.strictEqual(recs[0].type, 'POSITIVE_ENCOURAGEMENT');
    assert(recs[0].text.includes("on track"));
  });

  await mongoose.disconnect();

  console.log('=======================================================');
  console.log(`EARLY WARNING TEST SUMMARY:`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log('=======================================================');

  if (failed > 0) process.exit(1);
};

run().catch(err => {
  console.error('Test suite failed unexpectedly:', err);
  process.exit(1);
});
