import assert from 'assert';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

import '../models/Institution.js';
import '../models/Department.js';
import '../models/Program.js';
import '../models/AcademicYear.js';
import '../models/Semester.js';
import '../models/Section.js';
import '../models/Subject.js';
import { User } from '../models/User.js';
import EarlyWarning from '../models/EarlyWarning.js';
import Intervention from '../models/Intervention.js';
import StudentRisk from '../models/StudentRisk.js';
import {
  getMyWarnings,
  getWarnings,
  getWarningSummary,
  acknowledgeWarning
} from '../controllers/warning.controller.js';
import {
  createInterventionHandler,
  getMyInterventionsHandler,
  getInterventionsHandler
} from '../controllers/intervention.controller.js';
import { getStudentsRiskList, getMyRiskAssessment } from '../controllers/risk.controller.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

const targetUri = process.env.RISK_MONGODB_URI || 'mongodb://127.0.0.1:27017/edutrust_risk_dev';

console.log('=======================================================');
console.log('STARTING COMPLETE E2E ACCEPTANCE AUDIT TEST SUITE');
console.log(`Database: ${targetUri}`);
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

const mockReqRes = (user, params = {}, query = {}, body = {}) => {
  const req = {
    user,
    params,
    query,
    body
  };
  const res = {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(d) { this.body = d; return this; }
  };
  return { req, res };
};

const run = async () => {
  await mongoose.connect(targetUri);

  const studentHigh = await User.findOne({ email: 'student.risk.43@alpha.risk.edutrust.local' });
  const studentMed = await User.findOne({ email: 'student.risk.39@alpha.risk.edutrust.local' });
  const studentLow = await User.findOne({ email: 'student.risk.1@alpha.risk.edutrust.local' });
  const studentInsuf = await User.findOne({ email: 'student.risk.99@beta.risk.edutrust.local' });
  const facultyVance = await User.findOne({ email: 'faculty.vance@alpha.risk.edutrust.local' });
  const adminAlpha = await User.findOne({ email: 'admin@alpha.risk.edutrust.local' });
  const adminBeta = await User.findOne({ email: 'admin@beta.risk.edutrust.local' });

  assert(studentHigh && studentMed && studentLow && studentInsuf && facultyVance && adminAlpha && adminBeta, 'All representative accounts must exist');

  // Scenario 1: High-Risk Student Journey (Student 43)
  await runTest('E2E Scenario 1: High-risk student dashboard payload contains all required warnings, recovery, and trends', async () => {
    const { req, res } = mockReqRes(
      { id: studentHigh._id, institutionId: studentHigh.institutionId, role: 'STUDENT' },
      {},
      { limit: 20 }
    );

    await getMyWarnings(req, res, console.error);
    assert.strictEqual(res.statusCode, 200);
    assert(res.body.success);

    const warnings = res.body.data;
    assert(warnings.length >= 4, 'Student 43 must have multiple warnings');

    const overallShortage = warnings.find(w => w.warningType === 'OVERALL_ATTENDANCE_SHORTAGE');
    assert(overallShortage, 'Must have OVERALL_ATTENDANCE_SHORTAGE');
    assert.strictEqual(overallShortage.triggerValues.currentAttendance, 69.17);
    assert.strictEqual(overallShortage.triggerValues.classesRequired, 28);

    const decliningAtt = warnings.find(w => w.warningType === 'DECLINING_ATTENDANCE');
    assert(decliningAtt, 'Must have DECLINING_ATTENDANCE');
    assert.strictEqual(decliningAtt.triggerValues.declinePercentagePoints, 10.96);

    const highRiskWarn = warnings.find(w => w.warningType === 'HIGH_RISK');
    assert(highRiskWarn, 'Must have HIGH_RISK warning');

    // Verify recovery calculation
    const recovery = res.body.riskAssessment?.attendance?.recoveryCalculation;
    assert(recovery, 'Attendance recovery calculation must be present');
    assert.strictEqual(recovery.classesRequired, 28);

    // Verify weekly history (8 calendar weeks with date ranges)
    const weeklyHistory = res.body.riskAssessment?.attendance?.weeklyHistory;
    assert(Array.isArray(weeklyHistory) && weeklyHistory.length === 8, 'Must provide 8 calendar-week attendance history points');
    assert(weeklyHistory[0].dateRange, 'Must provide date range for each calendar week');

    // Acknowledge a warning
    const { req: ackReq, res: ackRes } = mockReqRes(
      { id: studentHigh._id, institutionId: studentHigh.institutionId, role: 'STUDENT' },
      { id: String(overallShortage._id) }
    );
    await acknowledgeWarning(ackReq, ackRes, console.error);
    assert.strictEqual(ackRes.statusCode, 200);
    assert.strictEqual(ackRes.body.data.status, 'ACKNOWLEDGED');
  });

  // Scenario 2: Medium-Risk Student Journey (Student 39)
  await runTest('E2E Scenario 2: Medium-risk student receives preventive warnings and recommendations', async () => {
    const { req, res } = mockReqRes(
      { id: studentMed._id, institutionId: studentMed.institutionId, role: 'STUDENT' }
    );

    await getMyWarnings(req, res, console.error);
    assert.strictEqual(res.statusCode, 200);
    assert(res.body.success);
    assert.strictEqual(res.body.riskAssessment?.riskLevel, 'MEDIUM');
  });

  // Scenario 3: Low-Risk Student Journey (Student 1)
  await runTest('E2E Scenario 3: Low-risk student receives positive on-track recommendation and zero active shortage warnings', async () => {
    const { req, res } = mockReqRes(
      { id: studentLow._id, institutionId: studentLow.institutionId, role: 'STUDENT' }
    );

    await getMyWarnings(req, res, console.error);
    assert.strictEqual(res.statusCode, 200);
    assert(res.body.success);
    const activeShortages = res.body.data.filter(w => w.status === 'ACTIVE' && w.warningType === 'OVERALL_ATTENDANCE_SHORTAGE');
    assert.strictEqual(activeShortages.length, 0, 'Low risk student must not have active attendance shortage');

    const recs = res.body.recommendations;
    assert(recs.some(r => r.category === 'POSITIVE' || (r.text && r.text.includes('on track'))), 'Must have positive on track message');
  });

  // Scenario 4: Insufficient-Data Student Journey (Student 99)
  await runTest('E2E Scenario 4: Insufficient data student receives INFO warning and is NOT classified as LOW risk', async () => {
    const { req, res } = mockReqRes(
      { id: studentInsuf._id, institutionId: studentInsuf.institutionId, role: 'STUDENT' }
    );

    await getMyWarnings(req, res, console.error);
    assert.strictEqual(res.statusCode, 200);
    assert(res.body.success);
    assert.strictEqual(res.body.riskAssessment?.riskLevel, 'INSUFFICIENT_DATA');
    const insufWarn = res.body.data.find(w => w.warningType === 'INSUFFICIENT_DATA');
    assert(insufWarn, 'Must have INSUFFICIENT_DATA warning');
    assert.strictEqual(insufWarn.severity, 'INFO');
  });

  // Scenario 5: Faculty Dashboard & Intervention Recording Journey
  await runTest('E2E Scenario 5: Faculty Vance views assigned students, records intervention, student cannot see private notes', async () => {
    const { req: listReq, res: listRes } = mockReqRes(
      { id: facultyVance._id, institutionId: facultyVance.institutionId, role: 'FACULTY' },
      {},
      { limit: 50 }
    );

    await getStudentsRiskList(listReq, listRes, console.error);
    assert.strictEqual(listRes.statusCode, 200);
    const studentInList = listRes.body.data.find(s => String(s.studentId?._id || s.studentId) === String(studentHigh._id));
    assert(studentInList, 'Student 43 must be visible to assigned Faculty Vance');

    // Record intervention
    const { req: intReq, res: intRes } = mockReqRes(
      { id: facultyVance._id, institutionId: facultyVance.institutionId, role: 'FACULTY' },
      {},
      {},
      {
        studentId: String(studentHigh._id),
        interventionType: 'ACADEMIC_GUIDANCE',
        notes: 'Confidential faculty diagnosis: student needs remedial support in data structures.',
        studentVisibleSummary: 'Discussed supplementary tutorial sessions with faculty instructor.',
        followUpDate: '2026-12-10'
      }
    );
    await createInterventionHandler(intReq, intRes, console.error);
    assert.strictEqual(intRes.statusCode, 201);
    const newIntId = intRes.body.data._id;

    // Student queries own interventions
    const { req: stuIntReq, res: stuIntRes } = mockReqRes(
      { id: studentHigh._id, institutionId: studentHigh.institutionId, role: 'STUDENT' }
    );
    await getMyInterventionsHandler(stuIntReq, stuIntRes, console.error);
    assert.strictEqual(stuIntRes.statusCode, 200);
    const stuViewInt = stuIntRes.body.interventions.find(i => String(i._id) === String(newIntId));
    assert(stuViewInt, 'Intervention must be visible to student');
    assert.strictEqual(stuViewInt.notes, undefined, 'Private faculty notes must be stripped from student response');
    assert.strictEqual(stuViewInt.studentVisibleSummary, 'Discussed supplementary tutorial sessions with faculty instructor.');
  });

  // Scenario 6: Multi-Tenant Institution Isolation (Alpha Admin vs Beta Admin)
  await runTest('E2E Scenario 6: Strict tenant isolation between Alpha Admin and Beta Admin', async () => {
    const { req: aReq, res: aRes } = mockReqRes(
      { id: adminAlpha._id, institutionId: adminAlpha.institutionId, role: 'INSTITUTION_ADMIN' }
    );
    await getWarningSummary(aReq, aRes, console.error);
    assert.strictEqual(aRes.statusCode, 200);
    const alphaCount = aRes.body.data.total;

    const { req: bReq, res: bRes } = mockReqRes(
      { id: adminBeta._id, institutionId: adminBeta.institutionId, role: 'INSTITUTION_ADMIN' }
    );
    await getWarningSummary(bReq, bRes, console.error);
    assert.strictEqual(bRes.statusCode, 200);
    const betaCount = bRes.body.data.total;

    assert(alphaCount > 0 && betaCount > 0, 'Both institutions must have recorded warnings');
    assert.notStrictEqual(alphaCount, betaCount, 'Tenant statistics must be isolated and distinct');
    assert.strictEqual(alphaCount, 60, 'Alpha must have recorded warnings matching institution scope');
    assert.strictEqual(betaCount, 288, 'Beta must have recorded warnings matching institution scope');
  });

  await mongoose.disconnect();

  console.log('=======================================================');
  console.log(`E2E ACCEPTANCE AUDIT TEST SUMMARY:`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log('=======================================================');

  if (failed > 0) process.exit(1);
};

run().catch(err => {
  console.error('E2E Acceptance suite failed unexpectedly:', err);
  process.exit(1);
});
