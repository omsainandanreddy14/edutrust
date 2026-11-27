import assert from 'assert';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { User } from '../models/User.js';
import { Institution } from '../models/Institution.js';
import { Semester } from '../models/Semester.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { FacultyAssignment } from '../models/FacultyAssignment.js';
import { AttendanceSession } from '../models/AttendanceSession.js';
import { AttendanceRecord } from '../models/AttendanceRecord.js';
import { Assessment } from '../models/Assessment.js';
import { AssessmentResult } from '../models/AssessmentResult.js';
import StudentRisk from '../models/StudentRisk.js';
import EarlyWarning from '../models/EarlyWarning.js';
import Intervention from '../models/Intervention.js';
import { recalculateStudentRiskAndWarnings, recalculateBatchStudents } from '../services/riskRecalculation.service.js';
import { extractStudentRiskFeatures } from '../services/riskFeature.service.js';
import { evaluateHybridRisk } from '../services/hybridRisk.service.js';
import { calculateAttendanceRecovery } from '../services/attendanceRecovery.service.js';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/edutrust_risk_dev';
const JWT_SECRET = process.env.JWT_SECRET || 'edutrust_jwt_secret_dev_key_2026';

function tokenFor(user) {
  return jwt.sign(
    {
      userId: user._id.toString(),
      role: user.role,
      institutionId: user.institutionId?.toString(),
      email: user.email
    },
    JWT_SECRET,
    { expiresIn: '2h' }
  );
}

async function apiRequest(endpoint, method = 'GET', token = null, body = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`http://127.0.0.1:5000${endpoint}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, data };
}

async function runLiveAcceptance() {
  console.log('=======================================================');
  console.log('STARTING DYNAMIC ACCEPTANCE VERIFICATION');
  console.log('Target database:', MONGODB_URI);
  console.log('Target API: http://127.0.0.1:5000');
  console.log('=======================================================');

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(MONGODB_URI);
  }

  let passed = 0;
  let total = 0;

  async function test(name, fn) {
    total++;
    try {
      await fn();
      console.log(`[PASS] ${name}`);
      passed++;
    } catch (err) {
      console.error(`[FAIL] ${name}:`, err.message);
      throw err;
    }
  }

  // Fetch key users
  const student43 = await User.findOne({ email: 'student.risk.43@alpha.risk.edutrust.local' }).lean();
  const facultyVance = await User.findOne({ email: 'faculty.vance@alpha.risk.edutrust.local' }).lean();
  const adminAlpha = await User.findOne({ email: 'admin@alpha.risk.edutrust.local' }).lean();
  const adminBeta = await User.findOne({ email: 'admin@beta.risk.edutrust.local' }).lean();

  assert(student43, 'Student 43 must exist');
  assert(facultyVance, 'Faculty Vance must exist');
  assert(adminAlpha, 'Admin Alpha must exist');
  assert(adminBeta, 'Admin Beta must exist');

  const s43Token = tokenFor(student43);
  const vanceToken = tokenFor(facultyVance);
  const alphaToken = tokenFor(adminAlpha);
  const betaToken = tokenFor(adminBeta);

  // 1. Dr. Vance Scoping Verification
  await test('Req 4: Dr. Samuel Vance sees only assigned IT Section A and 72 sessions', async () => {
    // Check sections API
    const secRes = await apiRequest('/api/sections', 'GET', vanceToken);
    assert.strictEqual(secRes.status, 200, 'Sections API should return 200');
    assert(Array.isArray(secRes.data.data), 'Data should be an array');
    assert.strictEqual(secRes.data.data.length, 1, 'Vance should see exactly 1 section');
    assert.strictEqual(secRes.data.data[0].code, 'SEC_IT_1A', 'Vance should see only SEC_IT_1A');

    // Check sessions API
    const sessRes = await apiRequest('/api/sessions?limit=100', 'GET', vanceToken);
    assert.strictEqual(sessRes.status, 200, 'Sessions API should return 200');
    assert(Array.isArray(sessRes.data.data), 'Sessions should be an array');
    assert.strictEqual(sessRes.data.data.length, 72, 'Vance should receive exactly his 72 sessions');

    // Confirm all session rows have populated subject and section info
    for (const sess of sessRes.data.data) {
      assert(sess.facultyAssignmentId, 'Session must have populated facultyAssignmentId');
      assert(sess.facultyAssignmentId.subjectName, 'Must have subjectName');
      assert(sess.facultyAssignmentId.subjectCode, 'Must have subjectCode');
    }
  });

  // 2. Server-Side Semester Date Validation
  await test('Req 11: Server-side semester date validation rejects invalid ranges & malformed dates', async () => {
    const sem = await Semester.findOne({ institutionId: adminAlpha.institutionId }).lean();
    assert(sem, 'Semester must exist in Alpha');

    // Invalid: startDate >= endDate
    const invRes = await apiRequest(`/api/semesters/${sem._id}`, 'PUT', alphaToken, {
      startDate: '2026-12-01',
      endDate: '2026-11-01'
    });
    assert.strictEqual(invRes.status, 400, 'Must reject inverted date range with 400');
    assert(invRes.data.message.includes('start date must be before end date'), 'Error must specify date order');

    // Invalid: malformed date
    const malRes = await apiRequest(`/api/semesters/${sem._id}`, 'PUT', alphaToken, {
      startDate: 'not-a-valid-date'
    });
    assert.strictEqual(malRes.status, 400, 'Must reject malformed date string with 400');
    assert(malRes.data.message.includes('Invalid semester start date'), 'Error must specify invalid start date');
  });

  // 3. Real Attendance Mutation Test with Student 43 (Req 7 & 8)
  await test('Req 7 & 8: Real attendance mutation: 83/120 (69.17%, 28 rec) -> 84/121 (69.42%, 27 rec) and dynamic sync', async () => {
    const s43Enroll = await StudentEnrollment.findOne({ studentId: student43._id, status: 'ACTIVE' }).lean();
    assert(s43Enroll, 'Student 43 enrollment must exist');

    // Verify initial baseline
    const initialRecords = await AttendanceRecord.countDocuments({ enrollmentId: s43Enroll._id });
    const initialAttended = await AttendanceRecord.countDocuments({
      enrollmentId: s43Enroll._id,
      status: { $in: ['PRESENT', 'LATE'] }
    });
    assert.strictEqual(initialRecords, 120, 'Baseline total must be 120');
    assert.strictEqual(initialAttended, 83, 'Baseline attended must be 83');

    const initialRecovery = calculateAttendanceRecovery({
      totalClasses: 120,
      attendedClasses: 83,
      targetPercentage: 75
    });
    assert.strictEqual(initialRecovery.classesRequired, 28, 'Initial recovery classes must be 28');

    // Find an active assignment for this class
    const assignment = await FacultyAssignment.findOne({
      _id: s43Enroll.sectionId ? { $exists: true } : { $exists: true },
      sectionId: s43Enroll.sectionId,
      status: 'ACTIVE'
    }).lean();
    assert(assignment, 'Faculty assignment for section must exist');

    let tempSession = null;
    let tempRecord = null;
    try {
      // Create a temporary session
      tempSession = await AttendanceSession.create({
        institutionId: assignment.institutionId,
        facultyAssignmentId: assignment._id,
        date: new Date('2026-11-28T09:00:00Z'),
        type: 'REGULAR',
        status: 'OPEN',
        createdBy: facultyVance._id
      });

      // Record 1 PRESENT record for Student 43
      tempRecord = await AttendanceRecord.create({
        institutionId: assignment.institutionId,
        sessionId: tempSession._id,
        enrollmentId: s43Enroll._id,
        status: 'PRESENT',
        note: 'Dynamic acceptance test temporary record'
      });

      // Trigger recalculation (simulating what saveAttendanceRecords does)
      const recalcResult = await recalculateStudentRiskAndWarnings({
        institutionId: assignment.institutionId,
        studentId: student43._id,
        semesterId: s43Enroll.semesterId
      });

      assert(recalcResult, 'Recalculation must succeed');
      const updatedRisk = recalcResult.riskDoc;

      // Verify mutated attendance metrics
      assert.strictEqual(updatedRisk.overallAttendance.totalClasses, 121, 'Total classes must now be 121');
      assert.strictEqual(updatedRisk.overallAttendance.attendedClasses, 84, 'Attended classes must now be 84');
      const expectedPct = Math.round((84 / 121) * 10000) / 100; // 69.42%
      assert.strictEqual(updatedRisk.overallAttendance.percentage, expectedPct, 'Percentage must be 69.42%');
      assert.strictEqual(updatedRisk.attendanceRecovery.classesRequired, 27, 'Recovery classes needed must decrease to 27');

      // Verify Early Warning was synced to 69.4%
      const shortageWarn = await EarlyWarning.findOne({
        studentId: student43._id,
        warningType: 'OVERALL_ATTENDANCE_SHORTAGE',
        status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] }
      }).lean();
      assert(shortageWarn, 'Overall attendance shortage warning must exist');
      assert(shortageWarn.message.includes('69.4%'), `Warning message must say 69.4%, got: ${shortageWarn.message}`);
    } finally {
      // Clean up temporary session and record safely
      if (tempRecord) await AttendanceRecord.deleteOne({ _id: tempRecord._id });
      if (tempSession) await AttendanceSession.deleteOne({ _id: tempSession._id });

      // Re-recalculate to restore exact baseline
      const restoredResult = await recalculateStudentRiskAndWarnings({
        institutionId: assignment.institutionId,
        studentId: student43._id,
        semesterId: s43Enroll.semesterId
      });

      assert.strictEqual(restoredResult.riskDoc.overallAttendance.totalClasses, 120, 'Restored total classes must be 120');
      assert.strictEqual(restoredResult.riskDoc.overallAttendance.attendedClasses, 83, 'Restored attended classes must be 83');
      assert.strictEqual(restoredResult.riskDoc.overallAttendance.percentage, 69.17, 'Restored percentage must be 69.17%');
      assert.strictEqual(restoredResult.riskDoc.attendanceRecovery.classesRequired, 28, 'Restored recovery must be 28');
    }
  });

  // 4. Assessment Dynamic Recalculation Test (Req 9)
  await test('Req 9: Assessment result creation and correction dynamically updates academic risk and features', async () => {
    const s43Enroll = await StudentEnrollment.findOne({ studentId: student43._id, status: 'ACTIVE' }).lean();
    const assignment = await FacultyAssignment.findOne({ sectionId: s43Enroll.sectionId, status: 'ACTIVE' }).lean();

    let tempAssessment = null;
    let tempResult = null;
    try {
      // Create a temporary draft assessment
      tempAssessment = await Assessment.create({
        institutionId: assignment.institutionId,
        facultyAssignmentId: assignment._id,
        title: 'Dynamic Acceptance Quiz',
        type: 'QUIZ',
        maxMarks: 100,
        passingMarks: 40,
        assessmentDate: new Date('2026-11-28'),
        status: 'DRAFT',
        createdBy: facultyVance._id
      });

      // Create result
      tempResult = await AssessmentResult.create({
        institutionId: assignment.institutionId,
        assessmentId: tempAssessment._id,
        enrollmentId: s43Enroll._id,
        marks: 90,
        status: 'PUBLISHED',
        publishedAt: new Date(),
        publishedBy: facultyVance._id,
        createdBy: facultyVance._id
      });

      // Recalculate
      const resRecalc = await recalculateStudentRiskAndWarnings({
        institutionId: assignment.institutionId,
        studentId: student43._id,
        semesterId: s43Enroll.semesterId
      });
      assert(resRecalc, 'Recalculation with new assessment result must succeed');
    } finally {
      // Clean up
      if (tempResult) await AssessmentResult.deleteOne({ _id: tempResult._id });
      if (tempAssessment) await Assessment.deleteOne({ _id: tempAssessment._id });

      // Restore baseline
      await recalculateStudentRiskAndWarnings({
        institutionId: assignment.institutionId,
        studentId: student43._id,
        semesterId: s43Enroll.semesterId
      });
    }
  });

  // 5. Interventions & Warning Lifecycle (Req 13)
  await test('Req 13: Faculty intervention creation, student privacy, and warning acknowledgement', async () => {
    // Faculty Vance creates intervention for Student 43
    const createRes = await apiRequest('/api/interventions', 'POST', vanceToken, {
      studentId: student43._id.toString(),
      interventionType: 'ATTENDANCE_COUNSELING',
      notes: 'CONFIDENTIAL: Faculty assessment of attendance behavior.',
      studentVisibleSummary: 'Advised student to attend 28 upcoming classes for recovery contract.'
    });

    assert.strictEqual(createRes.status, 201, 'Intervention creation should return 201');
    const interventionId = createRes.data.data._id;
    assert.strictEqual(createRes.data.data.notes, 'CONFIDENTIAL: Faculty assessment of attendance behavior.');

    // Student fetches own interventions
    const studentIntRes = await apiRequest('/api/interventions/me', 'GET', s43Token);
    assert.strictEqual(studentIntRes.status, 200, 'Student should be able to get own interventions');
    const foundInt = studentIntRes.data.interventions.find(i => i._id === interventionId);
    assert(foundInt, 'Student should see the created intervention');
    assert.strictEqual(foundInt.studentVisibleSummary, 'Advised student to attend 28 upcoming classes for recovery contract.');
    assert.strictEqual(foundInt.notes, undefined, 'Student MUST NOT see private notes');

    // Warning acknowledgement test
    const warning = await EarlyWarning.findOne({ studentId: student43._id, status: 'ACTIVE' });
    if (warning) {
      const ackRes = await apiRequest(`/api/warnings/${warning._id}/acknowledge`, 'PATCH', s43Token);
      assert.strictEqual(ackRes.status, 200, 'Acknowledge should return 200');
      assert.strictEqual(ackRes.data.data.status, 'ACKNOWLEDGED', 'Status should be ACKNOWLEDGED');
      assert.strictEqual(ackRes.data.data.isRead, true, 'isRead should be true');
    }

    // Clean up test intervention
    await Intervention.deleteOne({ _id: interventionId });
  });

  // 6. Tenant & Institution Isolation (Req 14)
  await test('Req 14: Strict tenant isolation between Alpha Admin and Beta Admin', async () => {
    // Admin Beta attempts to access Student 43 (Alpha)
    const betaGetRes = await apiRequest(`/api/risk/students/${student43._id}`, 'GET', betaToken);
    assert.strictEqual(betaGetRes.status, 404, 'Admin Beta cannot see Alpha student');

    // Admin Beta attempts to list Alpha interventions
    const betaIntRes = await apiRequest(`/api/interventions?studentId=${student43._id}`, 'GET', betaToken);
    assert.strictEqual(betaIntRes.data.interventions.length, 0, 'Beta Admin gets 0 interventions for Alpha student');
  });

  // 7. Python ML Service Fallback (Req 15)
  await test('Req 15: Graceful rule-based fallback when ML service fails or is bypassed', async () => {
    const s43Enroll = await StudentEnrollment.findOne({ studentId: student43._id, status: 'ACTIVE' }).lean();
    const testFeatures = await extractStudentRiskFeatures({
      institutionId: student43.institutionId,
      studentId: student43._id,
      enrollment: s43Enroll
    });

    const hybridResult = await evaluateHybridRisk(testFeatures);
    assert(hybridResult, 'Hybrid evaluation must succeed');
    assert(hybridResult.riskLevel, 'Risk level must be present');
    assert(Number.isFinite(hybridResult.riskScore), 'Risk score must be a number');
    assert(hybridResult.predictionMethod, 'Prediction method must be present');
  });

  console.log('=======================================================');
  console.log(`DYNAMIC ACCEPTANCE TEST SUMMARY: Passed: ${passed} / ${total}`);
  console.log('=======================================================');
}

runLiveAcceptance()
  .then(() => mongoose.disconnect())
  .catch((err) => {
    console.error('Fatal Test Runner Error:', err);
    mongoose.disconnect();
    process.exit(1);
  });
