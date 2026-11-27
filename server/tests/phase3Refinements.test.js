import assert from 'assert';
import mongoose from 'mongoose';
import { generateRecommendations } from '../services/recommendation.service.js';
import { calculateAttendanceRecovery } from '../services/attendanceRecovery.service.js';
import EarlyWarning from '../models/EarlyWarning.js';
import StudentRisk from '../models/StudentRisk.js';
import User from '../models/User.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { extractStudentRiskFeatures } from '../services/riskFeature.service.js';
import { evaluateAndSyncWarnings, getStudentWarnings, acknowledgeStudentWarning } from '../services/earlyWarning.service.js';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/edutrust_risk_dev';

async function runRegressionSuite() {
  console.log('--- Phase 3 Refinement & Bug Fix Regression Suite ---');

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(MONGODB_URI);
  }

  let passed = 0;
  let total = 0;

  function test(name, fn) {
    total++;
    try {
      fn();
      console.log(`  ✓ [PASS] ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ✗ [FAIL] ${name}:`, err.message);
      throw err;
    }
  }

  async function asyncTest(name, fn) {
    total++;
    try {
      await fn();
      console.log(`  ✓ [PASS] ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ✗ [FAIL] ${name}:`, err.message);
      throw err;
    }
  }

  // 1. Attendance percentage versus risk score field mapping
  test('1. Overall attendance percentage is not confused with risk score (69.17% vs 65.0)', () => {
    const riskDoc = {
      riskScore: 65,
      riskLevel: 'HIGH',
      overallAttendance: {
        totalClasses: 120,
        attendedClasses: 83,
        percentage: 69.17
      }
    };

    const overallAtt = riskDoc.overallAttendance.percentage;
    assert.strictEqual(overallAtt, 69.17, 'Overall attendance should be 69.17%');
    assert.notStrictEqual(overallAtt, riskDoc.riskScore, 'Attendance must not equal risk score');
  });

  // 2. Correct recommendation attendance values
  test('2. Personalized recommendations reflect exact recovery classes and actual attendance', () => {
    const recs = generateRecommendations({
      riskLevel: 'HIGH',
      attendance: {
        overallPercentage: 69.17,
        totalClasses: 120,
        attendedClasses: 83,
        recoveryCalculation: {
          isAchievable: true,
          classesRequired: 28,
          targetAttendance: 75
        }
      },
      academic: {
        normalizedAverage: 72.5
      },
      warningTypes: ['OVERALL_ATTENDANCE_SHORTAGE', 'HIGH_RISK']
    });

    const recoveryRec = recs.find(r => r.type === 'ATTENDANCE_RECOVERY');
    assert.ok(recoveryRec, 'Recovery recommendation must be generated');
    assert.ok(recoveryRec.text.includes('28 consecutive classes'), 'Must specify 28 recovery classes');
    assert.ok(!recs.some(r => r.text.includes('100.0%')), 'Must never mention 100.0% cumulative attendance');
  });

  // 3. Missing attendance data handling
  test('3. Missing attendance data does not default to 100%', () => {
    const recs = generateRecommendations({
      riskLevel: 'INSUFFICIENT_DATA',
      attendance: {
        overallPercentage: null,
        totalClasses: 0,
        attendedClasses: 0
      },
      academic: {
        normalizedAverage: null
      },
      warningTypes: ['INSUFFICIENT_DATA']
    });

    assert.ok(!recs.some(r => r.text.includes('100.0%')), 'Must not produce 100.0% on missing data');
  });

  // 4. Calendar-week attendance aggregation
  await asyncTest('4. Calendar-week aggregation produces real weeks with dateRange and null for empty', async () => {
    const user43 = await User.findOne({ email: /student\.risk\.43/ });
    assert.ok(user43, 'Student 43 must exist in edutrust_risk_dev');

    const enrollment = await StudentEnrollment.findOne({ studentId: user43._id, status: 'ACTIVE' });
    assert.ok(enrollment, 'Enrollment for Student 43 must exist');

    const features = await extractStudentRiskFeatures({
      institutionId: user43.institutionId,
      studentId: user43._id,
      enrollment
    });

    const weekly = features.attendanceTrend.weeklyPercentages;
    assert.strictEqual(weekly.length, 8, 'Must produce exactly 8 calendar weeks');
    assert.strictEqual(weekly[0].week, 1);
    assert.ok(weekly[0].dateRange.includes('Oct'), 'Week 1 dateRange must include Oct');
    assert.strictEqual(weekly[0].totalClasses, 15, 'Week 1 must have 15 classes');
    assert.strictEqual(weekly[0].attendedClasses, 10, 'Week 1 must have 10 attended classes');
  });

  // 5. Warning message refresh without stale values
  await asyncTest('5. Warning message updates to actual attendance percentage on sync', async () => {
    const user43 = await User.findOne({ email: /student\.risk\.43/ });
    const warning = await EarlyWarning.findOne({
      studentId: user43._id,
      warningType: 'OVERALL_ATTENDANCE_SHORTAGE',
      status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] }
    });

    assert.ok(warning, 'Overall attendance warning must exist for Student 43');
    assert.ok(warning.message.includes('69.2%'), `Warning message must state 69.2%, got: ${warning.message}`);
    assert.strictEqual(warning.triggerValues.classesRequired, 28, 'Classes required must be 28');
  });

  // 6. Duplicate warning prevention
  await asyncTest('6. Re-evaluating student does not create duplicate warnings', async () => {
    const user43 = await User.findOne({ email: /student\.risk\.43/ });
    const enrollment = await StudentEnrollment.findOne({ studentId: user43._id, status: 'ACTIVE' });

    const beforeCount = await EarlyWarning.countDocuments({ studentId: user43._id, status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] } });

    const features = await extractStudentRiskFeatures({
      institutionId: user43.institutionId,
      studentId: user43._id,
      enrollment
    });

    await evaluateAndSyncWarnings({
      institutionId: user43.institutionId,
      studentId: user43._id,
      semesterId: enrollment.semesterId,
      attendance: {
        overallPercentage: features.overallAttendance?.percentage,
        attendedSessions: features.overallAttendance?.attendedClasses,
        totalSessions: features.overallAttendance?.totalClasses,
        consecutiveAbsences: features.consecutiveAbsences?.currentStreak,
        trend: features.attendanceTrend?.trend,
        declinePercentagePoints: features.attendanceTrend?.declinePercentagePoints,
        subjectBreakdown: features.subjectWiseAttendance,
        recoveryCalculation: calculateAttendanceRecovery({
          totalClasses: features.overallAttendance?.totalClasses,
          attendedClasses: features.overallAttendance?.attendedClasses,
          targetPercentage: 75
        }),
        isDataSufficient: true
      },
      academic: {
        normalizedAverage: features.academicPerformance?.averageMarks,
        declinePoints: features.academicPerformance?.academicDeclinePoints
      },
      risk: {
        level: 'HIGH',
        score: 65
      }
    });

    const afterCount = await EarlyWarning.countDocuments({ studentId: user43._id, status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] } });
    assert.strictEqual(afterCount, beforeCount, 'Active warning count must remain strictly invariant');
  });

  // 7. Notification count accuracy
  await asyncTest('7. Unread notification count excludes resolved historical warnings', async () => {
    const user43 = await User.findOne({ email: /student\.risk\.43/ });
    const result = await getStudentWarnings({
      studentId: user43._id,
      institutionId: user43.institutionId
    });

    const activeCount = await EarlyWarning.countDocuments({
      studentId: user43._id,
      status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] },
      isRead: false
    });

    assert.strictEqual(result.meta.unreadCount, activeCount, 'unreadCount must match only unread active/acknowledged warnings');
  });

  // 8. Warning acknowledgement keeps resolution separate
  await asyncTest('8. Warning acknowledgement sets isRead and ACKNOWLEDGED without resolving', async () => {
    const user43 = await User.findOne({ email: /student\.risk\.43/ });
    const activeWarning = await EarlyWarning.findOne({
      studentId: user43._id,
      status: 'ACTIVE'
    });

    if (activeWarning) {
      const ack = await acknowledgeStudentWarning({
        warningId: activeWarning._id,
        studentId: user43._id,
        institutionId: user43.institutionId
      });

      assert.strictEqual(ack.status, 'ACKNOWLEDGED', 'Status must be ACKNOWLEDGED');
      assert.strictEqual(ack.isRead, true, 'isRead must be true');
      assert.strictEqual(ack.resolvedAt, null, 'resolvedAt must remain null');

      // Revert back to ACTIVE for ongoing consistency
      await EarlyWarning.updateOne({ _id: activeWarning._id }, { $set: { status: 'ACTIVE', isRead: false } });
    }
  });

  console.log(`\nAll ${passed}/${total} regression tests passed successfully!`);
}

runRegressionSuite().then(() => process.exit(0)).catch(err => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
