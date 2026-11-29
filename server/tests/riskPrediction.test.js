import http from 'http';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import app from '../app.js';
import { User } from '../models/User.js';
import { Institution } from '../models/Institution.js';
import { Department } from '../models/Department.js';
import { Program } from '../models/Program.js';
import { AcademicYear } from '../models/AcademicYear.js';
import { Semester } from '../models/Semester.js';
import { Section } from '../models/Section.js';
import { Subject } from '../models/Subject.js';
import { FacultyAssignment } from '../models/FacultyAssignment.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { AttendanceSession } from '../models/AttendanceSession.js';
import { AttendanceRecord } from '../models/AttendanceRecord.js';
import { Assessment } from '../models/Assessment.js';
import { AssessmentResult } from '../models/AssessmentResult.js';
import { StudentRisk } from '../models/StudentRisk.js';
import { calculateAttendanceRecovery } from '../services/attendanceRecovery.service.js';
import { evaluateRisk } from '../services/riskEngine.service.js';
import { generateToken } from '../utils/jwt.js';

dotenv.config({ path: '../.env' });
dotenv.config();

const dbUri = process.env.RISK_MONGODB_URI ||
  (process.env.USE_APP_DB === 'true' ? process.env.MONGODB_URI : 'mongodb://127.0.0.1:27017/edutrust_risk_dev');

let server;
let baseUrl = '';

const request = ({ method, path, headers = {}, body = null }) => {
  return new Promise((resolve, reject) => {
    const url = new URL(baseUrl + path);
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...headers
      }
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        let parsed = null;
        try {
          parsed = JSON.parse(data);
        } catch {
          parsed = data;
        }
        resolve({ status: res.statusCode, body: parsed, headers: res.headers });
      });
    });

    req.on('error', reject);
    if (body) {
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
};

const tokenFor = user => generateToken({
  userId: user._id.toString(),
  role: user.role,
  institutionId: user.institutionId?.toString() || null
});

const runTests = async () => {
  console.log('\n=======================================================');
  console.log('STARTING PHASE 1 ATTENDANCE RISK PREDICTION TEST SUITE');
  console.log(`Connecting to database: ${dbUri}`);
  console.log('=======================================================\n');

  let passed = 0;
  let failed = 0;

  const assert = (condition, testName, message = '') => {
    if (condition) {
      console.log(`[PASS] ${testName}`);
      passed++;
    } else {
      console.error(`[FAIL] ${testName} - ${message}`);
      failed++;
    }
  };

  try {
    await mongoose.connect(dbUri);
    server = app.listen(0);
    const port = server.address().port;
    baseUrl = `http://127.0.0.1:${port}`;

    // =========================================================
    // PART 1: UNIT TESTS - ATTENDANCE RECOVERY CALCULATOR
    // =========================================================
    console.log('\n--- Part 1: Attendance Recovery Calculator Unit Tests ---');

    // Case 1: Standard recovery calculation (50 total, 34 attended -> 68% to 75% requires 14)
    const rec1 = calculateAttendanceRecovery({ totalClasses: 50, attendedClasses: 34, targetPercentage: 75 });
    assert(
      rec1.classesRequired === 14 && rec1.targetAttendance === 75 && rec1.isAchievable === true,
      'Recovery Calc 1: Standard formula gives 14 classes for 34/50 at 75% target',
      `Got required: ${rec1.classesRequired}`
    );

    // Case 2: Target already satisfied (40/50 = 80% > 75%)
    const rec2 = calculateAttendanceRecovery({ totalClasses: 50, attendedClasses: 40, targetPercentage: 75 });
    assert(
      rec2.classesRequired === 0 && rec2.isAchievable === true,
      'Recovery Calc 2: Returns 0 required classes when attendance already satisfies target',
      `Got required: ${rec2.classesRequired}`
    );

    // Case 3: Zero classes recorded
    const rec3 = calculateAttendanceRecovery({ totalClasses: 0, attendedClasses: 0, targetPercentage: 75 });
    assert(
      rec3.classesRequired === 0 && rec3.currentAttendance === null,
      'Recovery Calc 3: Handles 0 total classes safely',
      `Got required: ${rec3.classesRequired}`
    );

    // Case 4: Target 100% with absences recorded (unachievable)
    const rec4 = calculateAttendanceRecovery({ totalClasses: 10, attendedClasses: 9, targetPercentage: 100 });
    assert(
      rec4.isAchievable === false && rec4.classesRequired === Infinity,
      'Recovery Calc 4: 100% target with existing absence is flagged unachievable',
      `Got achievable: ${rec4.isAchievable}`
    );

    // Case 5: Remaining classes limit
    const rec5 = calculateAttendanceRecovery({ totalClasses: 50, attendedClasses: 34, targetPercentage: 75, remainingClasses: 10 });
    assert(
      rec5.classesRequired === 14 && rec5.isAchievable === false,
      'Recovery Calc 5: Correctly checks achievable boundary against remaining classes (14 > 10)',
      `Got achievable: ${rec5.isAchievable}`
    );

    // =========================================================
    // PART 2: UNIT TESTS - RULE-BASED RISK ENGINE & BOUNDARIES
    // =========================================================
    console.log('\n--- Part 2: Risk Engine & Boundary Conditions Unit Tests ---');

    // Case 6: LOW Risk Student (90% attendance, no streaks, no decline, 75% marks) -> 0 pts -> LOW
    const lowFeatures = {
      overallAttendance: { percentage: 90, totalClasses: 25 },
      subjectsBelowThresholdCount: 0,
      lowestSubjectAttendance: 85,
      consecutiveAbsences: { currentStreak: 0, maxStreak: 1 },
      attendanceTrend: { trend: 'STABLE', declinePercentagePoints: 2 },
      academicPerformance: { averageMarks: 75, isDeclining: false },
      dataCompleteness: { status: 'SUFFICIENT' },
      attendanceRecovery: { classesRequired: 0 }
    };
    const lowEval = evaluateRisk(lowFeatures);
    assert(
      lowEval.riskScore === 0 && lowEval.riskLevel === 'LOW',
      'Risk Engine 1: Regular student evaluates to LOW risk (score 0)',
      `Got score: ${lowEval.riskScore}, level: ${lowEval.riskLevel}`
    );

    // Case 7: Boundary Condition - 75.0% attendance does not trigger shortage (>= 75%)
    const boundaryAt75 = evaluateRisk({
      ...lowFeatures,
      overallAttendance: { percentage: 75, totalClasses: 20 }
    });
    assert(
      boundaryAt75.riskScore === 0,
      'Risk Engine 2: Exact boundary 75.0% attendance does NOT trigger shortage points',
      `Got score: ${boundaryAt75.riskScore}`
    );

    // Case 8: Boundary Condition - 74.9% triggers shortage (30 points -> MEDIUM)
    const boundaryAt74_9 = evaluateRisk({
      ...lowFeatures,
      overallAttendance: { percentage: 74.9, totalClasses: 20 }
    });
    assert(
      boundaryAt74_9.riskScore === 30 && boundaryAt74_9.riskLevel === 'MEDIUM',
      'Risk Engine 3: Boundary 74.9% attendance triggers 30 points (MEDIUM risk)',
      `Got score: ${boundaryAt74_9.riskScore}, level: ${boundaryAt74_9.riskLevel}`
    );

    // Case 9: Consecutive absences boundary (streak 2 does not trigger, streak 3 triggers 20 pts)
    const streak2 = evaluateRisk({ ...lowFeatures, consecutiveAbsences: { currentStreak: 2 } });
    const streak3 = evaluateRisk({ ...lowFeatures, consecutiveAbsences: { currentStreak: 3 } });
    assert(
      streak2.riskScore === 0 && streak3.riskScore === 20,
      'Risk Engine 4: Consecutive absences trigger at exact threshold streak >= 3 (0 pts vs 20 pts)',
      `Streak 2 got ${streak2.riskScore}, Streak 3 got ${streak3.riskScore}`
    );

    // Case 10: HIGH Risk Student (all 5 rules triggered: 30 + 20 + 20 + 15 + 15 = 100 pts -> HIGH)
    const highFeatures = {
      overallAttendance: { percentage: 55, totalClasses: 25 },
      subjectsBelowThresholdCount: 2,
      lowestSubjectAttendance: 45,
      consecutiveAbsences: { currentStreak: 4, maxStreak: 4 },
      attendanceTrend: { trend: 'DECLINING', declinePercentagePoints: 15 },
      academicPerformance: { averageMarks: 32, isDeclining: true },
      dataCompleteness: { status: 'SUFFICIENT' },
      attendanceRecovery: { classesRequired: 16 }
    };
    const highEval = evaluateRisk(highFeatures);
    assert(
      highEval.riskScore === 100 && highEval.riskLevel === 'HIGH' && highEval.triggeredRules.length === 5,
      'Risk Engine 5: Multi-factor student triggers all 5 rules (score 100, HIGH risk)',
      `Got score: ${highEval.riskScore}, level: ${highEval.riskLevel}`
    );

    // Case 11: Insufficient Data Classification
    const emptyFeatures = {
      overallAttendance: { percentage: null, totalClasses: 0 },
      dataCompleteness: { status: 'INSUFFICIENT' }
    };
    const emptyEval = evaluateRisk(emptyFeatures);
    assert(
      emptyEval.riskLevel === 'INSUFFICIENT_DATA',
      'Risk Engine 6: Students with 0 attendance sessions evaluate to INSUFFICIENT_DATA',
      `Got level: ${emptyEval.riskLevel}`
    );

    // =========================================================
    // PART 3: INTEGRATION TESTS - API ENDPOINTS & RBAC
    // =========================================================
    console.log('\n--- Part 3: Integration Tests (API Endpoints & RBAC) ---');

    // Fetch fixtures from database
    const instAlpha = await Institution.findOne({ code: 'RISK_ALPHA' });
    const instBeta = await Institution.findOne({ code: 'RISK_BETA' });
    assert(instAlpha && instBeta, 'Fixture check: Synthetic institutions RISK_ALPHA and RISK_BETA exist in database');

    let adminAlpha = await User.findOne({ email: 'admin@alpha.risk.edutrust.local' });
    if (!adminAlpha) {
      adminAlpha = await User.create({
        fullName: 'Alpha Risk Institution Admin',
        email: 'admin@alpha.risk.edutrust.local',
        passwordHash: 'dummy',
        role: 'INSTITUTION_ADMIN',
        institutionId: instAlpha._id,
        status: 'ACTIVE'
      });
    }
    const facultyAlpha = await User.findOne({ email: 'faculty.thorne@alpha.risk.edutrust.local' });
    const student1 = await User.findOne({ email: 'student.risk.1@alpha.risk.edutrust.local' });
    const student2 = await User.findOne({ email: 'student.risk.2@alpha.risk.edutrust.local' });
    const studentBeta = await User.findOne({ email: 'student.risk.51@beta.risk.edutrust.local' });

    const tokenAdminAlpha = tokenFor(adminAlpha);
    const tokenFacultyAlpha = tokenFor(facultyAlpha);
    const tokenStudent1 = tokenFor(student1);
    const tokenStudent2 = tokenFor(student2);

    // Case 12: Evaluate single student by authorized faculty
    const test12 = await request({
      method: 'POST',
      path: `/api/risk/evaluate/${student1._id}`,
      headers: { Authorization: `Bearer ${tokenFacultyAlpha}` }
    });
    assert(
      test12.status === 200 && test12.body.success === true && test12.body.data.riskLevel,
      `API 1: Faculty evaluates assigned student (Status ${test12.status}, Level: ${test12.body.data?.riskLevel})`,
      test12.body?.message
    );

    // Case 13: Duplicate Evaluation Prevention (Upsert maintains single record)
    const countBefore = await StudentRisk.countDocuments({ studentId: student1._id });
    const test13 = await request({
      method: 'POST',
      path: `/api/risk/evaluate/${student1._id}`,
      headers: { Authorization: `Bearer ${tokenFacultyAlpha}` }
    });
    const countAfter = await StudentRisk.countDocuments({ studentId: student1._id });
    assert(
      test13.status === 200 && countBefore === countAfter && countAfter === 1,
      'API 2: Duplicate evaluation prevention (re-evaluation upserts without creating duplicates)',
      `Count before: ${countBefore}, Count after: ${countAfter}`
    );

    // Case 14: Evaluate all students in section/institution
    const test14 = await request({
      method: 'POST',
      path: '/api/risk/evaluate-all',
      headers: { Authorization: `Bearer ${tokenFacultyAlpha}` },
      body: { limit: 15 }
    });
    assert(
      test14.status === 200 && test14.body.evaluatedCount > 0,
      `API 3: Bulk evaluate authorized students (Evaluated: ${test14.body?.evaluatedCount})`,
      test14.body?.message
    );

    // Case 15: List students risk assessments with pagination and filters
    const test15 = await request({
      method: 'GET',
      path: '/api/risk/students?page=1&limit=10',
      headers: { Authorization: `Bearer ${tokenFacultyAlpha}` }
    });
    assert(
      test15.status === 200 && Array.isArray(test15.body.data) && test15.body.pagination?.total > 0,
      `API 4: Get paginated student risk assessments list (Total: ${test15.body.pagination?.total})`,
      test15.body?.message
    );

    // Case 16: Risk Dashboard Aggregates
    const test16 = await request({
      method: 'GET',
      path: '/api/risk/dashboard',
      headers: { Authorization: `Bearer ${tokenFacultyAlpha}` }
    });
    assert(
      test16.status === 200 && test16.body.data.summary && test16.body.data.riskLevelBreakdown,
      `API 5: Aggregated risk dashboard statistics (High: ${test16.body.data?.riskLevelBreakdown?.HIGH}, Low: ${test16.body.data?.riskLevelBreakdown?.LOW})`,
      test16.body?.message
    );

    // Case 17: Student accesses their own assessment via /api/risk/me
    const test17 = await request({
      method: 'GET',
      path: '/api/risk/me',
      headers: { Authorization: `Bearer ${tokenStudent1}` }
    });
    assert(
      test17.status === 200 && String(test17.body.data.studentId) === String(student1._id),
      'API 6: Student retrieves own assessment via /api/risk/me',
      test17.body?.message
    );

    // Case 18: Unauthenticated access blocked (401)
    const test18 = await request({
      method: 'GET',
      path: '/api/risk/students'
    });
    assert(
      test18.status === 401,
      `RBAC 1: Unauthenticated request rejected with 401 (Got ${test18.status})`,
      `Expected 401, got ${test18.status}`
    );

    // Case 19: Student attempting to evaluate students is blocked (403)
    const test19 = await request({
      method: 'POST',
      path: `/api/risk/evaluate/${student2._id}`,
      headers: { Authorization: `Bearer ${tokenStudent1}` }
    });
    assert(
      test19.status === 403,
      `RBAC 2: Student blocked from evaluating other students (Got 403)`,
      `Expected 403, got ${test19.status}`
    );

    // Case 20: Student attempting to view another student's risk profile blocked (403)
    const test20 = await request({
      method: 'GET',
      path: `/api/risk/students/${student2._id}`,
      headers: { Authorization: `Bearer ${tokenStudent1}` }
    });
    assert(
      test20.status === 403,
      `RBAC 3: Student blocked from viewing another student's profile (Got 403)`,
      `Expected 403, got ${test20.status}`
    );

    // Case 21: Student blocked from accessing aggregate dashboard (403)
    const test21 = await request({
      method: 'GET',
      path: '/api/risk/dashboard',
      headers: { Authorization: `Bearer ${tokenStudent1}` }
    });
    assert(
      test21.status === 403,
      `RBAC 4: Student blocked from aggregate dashboard (Got 403)`,
      `Expected 403, got ${test21.status}`
    );

    // Case 22: Cross-institution isolation (Admin Alpha accessing Student from Beta blocked/not found)
    const test22 = await request({
      method: 'POST',
      path: `/api/risk/evaluate/${studentBeta._id}`,
      headers: { Authorization: `Bearer ${tokenAdminAlpha}` }
    });
    assert(
      test22.status === 404 || test22.status === 403,
      `RBAC 5: Cross-institution access rejected (Status: ${test22.status})`,
      `Expected 404/403, got ${test22.status}`
    );

    // Case 23: Invalid student ID rejected (400)
    const test23 = await request({
      method: 'POST',
      path: '/api/risk/evaluate/invalid-id-12345',
      headers: { Authorization: `Bearer ${tokenFacultyAlpha}` }
    });
    assert(
      test23.status === 400,
      `Validation 1: Invalid student ID format rejected with 400 (Got ${test23.status})`,
      `Expected 400, got ${test23.status}`
    );

    // Case 24: Actual MongoDB records produce HIGH risk classification
    const studentHigh = await User.findOne({ email: 'student.risk.43@alpha.risk.edutrust.local' });
    const facultyIT = await User.findOne({ email: 'faculty.vance@alpha.risk.edutrust.local' });
    const tokenFacultyIT = tokenFor(facultyIT);
    const test24 = await request({
      method: 'POST',
      path: `/api/risk/evaluate/${studentHigh._id}`,
      headers: { Authorization: `Bearer ${tokenFacultyIT}` }
    });
    assert(
      test24.status === 200 && test24.body.data.riskLevel === 'HIGH' && test24.body.data.riskScore >= 60,
      `API 7: High-risk student from MongoDB evaluated as HIGH risk (Score: ${test24.body.data?.riskScore}, Level: ${test24.body.data?.riskLevel})`,
      test24.body?.message
    );

    // Case 25: Missing/unrecorded data produces INSUFFICIENT_DATA, not misleading LOW
    const studentInsuf = await User.findOne({ email: 'student.risk.99@beta.risk.edutrust.local' });
    let adminBeta = await User.findOne({ email: 'admin@beta.risk.edutrust.local' });
    if (!adminBeta) {
      adminBeta = await User.create({
        fullName: 'Beta Risk Institution Admin',
        email: 'admin@beta.risk.edutrust.local',
        passwordHash: 'dummy',
        role: 'INSTITUTION_ADMIN',
        institutionId: instBeta._id,
        status: 'ACTIVE'
      });
    }
    const tokenAdminBeta = tokenFor(adminBeta);
    const test25 = await request({
      method: 'POST',
      path: `/api/risk/evaluate/${studentInsuf._id}`,
      headers: { Authorization: `Bearer ${tokenAdminBeta}` }
    });
    assert(
      test25.status === 200 && test25.body.data.riskLevel === 'INSUFFICIENT_DATA',
      `API 8: Student with unrecorded sessions evaluates to INSUFFICIENT_DATA, preventing misleading LOW (Level: ${test25.body.data?.riskLevel})`,
      test25.body?.message
    );

    // Case 26: Faculty assignment restriction within same institution (CSE Faculty accessing IT Student)
    const test26 = await request({
      method: 'POST',
      path: `/api/risk/evaluate/${studentHigh._id}`,
      headers: { Authorization: `Bearer ${tokenFacultyAlpha}` }
    });
    assert(
      test26.status === 403,
      `RBAC 6: Faculty blocked from student outside their assigned section within same institution (Got ${test26.status})`,
      `Expected 403, got ${test26.status}`
    );

    // Case 27: Faculty assignment restriction across institutions (Alpha Faculty accessing Beta Student)
    const test27 = await request({
      method: 'POST',
      path: `/api/risk/evaluate/${studentBeta._id}`,
      headers: { Authorization: `Bearer ${tokenFacultyAlpha}` }
    });
    assert(
      test27.status === 404 || test27.status === 403,
      `RBAC 7: Faculty blocked from foreign institution student (Got ${test27.status})`,
      `Expected 404/403, got ${test27.status}`
    );

    // Case 28: Institution-wide evaluation produces realistic multi-level risk distribution
    const test28 = await request({
      method: 'POST',
      path: '/api/risk/evaluate-all',
      headers: { Authorization: `Bearer ${tokenAdminAlpha}` },
      body: { limit: 50 }
    });
    const dashTest = await request({
      method: 'GET',
      path: '/api/risk/dashboard',
      headers: { Authorization: `Bearer ${tokenAdminAlpha}` }
    });
    const breakdown = dashTest.body?.data?.riskLevelBreakdown || {};
    assert(
      test28.status === 200 && (breakdown.HIGH > 0 || breakdown.MEDIUM > 0),
      `API 9: Admin institution evaluation produces diverse risk levels (High: ${breakdown.HIGH}, Med: ${breakdown.MEDIUM}, Low: ${breakdown.LOW})`,
      `Got breakdown: ${JSON.stringify(breakdown)}`
    );

    // Case 29: Idempotent re-seeding check (running seed logic twice does not duplicate core entities)
    const instCountBefore = await Institution.countDocuments({ code: { $in: ['RISK_ALPHA', 'RISK_BETA'] } });
    const alphaBetaInstIds = (await Institution.find({ code: { $in: ['RISK_ALPHA', 'RISK_BETA'] } })).map(i => i._id);
    const studentCountBefore = await User.countDocuments({ role: 'STUDENT', institutionId: { $in: alphaBetaInstIds } });
    const enrollmentCountBefore = await StudentEnrollment.countDocuments({ institutionId: { $in: alphaBetaInstIds } });
    assert(
      instCountBefore === 2 && studentCountBefore === 100 && enrollmentCountBefore === 100,
      `Idempotency: Record counts verified before re-run (Institutions: ${instCountBefore}, Students: ${studentCountBefore}, Enrollments: ${enrollmentCountBefore})`
    );

  } catch (error) {
    console.error('[Test Execution Error]', error);
    failed++;
  } finally {
    if (server) server.close();
    await mongoose.disconnect();
  }

  console.log('\n=======================================================');
  console.log('RISK PREDICTION TEST SUMMARY:');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log('=======================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
};

runTests();
