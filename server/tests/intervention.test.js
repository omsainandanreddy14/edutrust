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
import { FacultyAssignment } from '../models/FacultyAssignment.js';
import Intervention from '../models/Intervention.js';
import EarlyWarning from '../models/EarlyWarning.js';
import {
  createIntervention,
  updateIntervention,
  getStudentVisibleInterventions,
  getStaffInterventions
} from '../services/intervention.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

const targetUri = process.env.RISK_MONGODB_URI || 'mongodb://127.0.0.1:27017/edutrust_risk_dev';

console.log('=======================================================');
console.log('STARTING PHASE 3 INTERVENTION MANAGEMENT TEST SUITE');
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

  const studentAlpha = await User.findOne({ email: 'student.risk.43@alpha.risk.edutrust.local' });
  const studentBeta = await User.findOne({ email: 'student.risk.99@beta.risk.edutrust.local' });
  const facultyAssigned = await User.findOne({ email: 'faculty.vance@alpha.risk.edutrust.local' });
  const facultyUnassigned = await User.findOne({ email: 'faculty.thorne@alpha.risk.edutrust.local' });
  const facultyBeta = await User.findOne({ email: 'faculty.oswald@beta.risk.edutrust.local' });
  const adminAlpha = await User.findOne({ email: 'admin@alpha.risk.edutrust.local' });

  assert(studentAlpha && studentBeta && facultyAssigned && facultyUnassigned && facultyBeta && adminAlpha, 'Test accounts must exist in edutrust_risk_dev');

  let createdInterventionId = null;

  // Test 1: Authorized intervention creation by assigned faculty
  await runTest('Intervention 1: Assigned faculty successfully records academic intervention', async () => {
    const intervention = await createIntervention({
      institutionId: facultyAssigned.institutionId,
      actorUser: facultyAssigned,
      studentId: studentAlpha._id,
      interventionType: 'ATTENDANCE_COUNSELING',
      notes: 'Confidential mentoring note: student struggled with transportation.',
      studentVisibleSummary: 'Discussed schedule adjustments and consecutive class attendance plan.',
      followUpDate: '2026-12-05'
    });

    assert(intervention && intervention._id);
    assert.strictEqual(intervention.status, 'PENDING');
    assert.strictEqual(intervention.interventionType, 'ATTENDANCE_COUNSELING');
    createdInterventionId = intervention._id;
  });

  // Test 2: Unassigned faculty cannot record intervention for student in another section
  await runTest('Intervention 2: Unassigned faculty access rejected with 403', async () => {
    let threw = false;
    try {
      await createIntervention({
        institutionId: facultyUnassigned.institutionId,
        actorUser: facultyUnassigned,
        studentId: studentAlpha._id, // Faculty Thorne does NOT teach student 43's section!
        interventionType: 'ACADEMIC_GUIDANCE',
        notes: 'Test note',
        studentVisibleSummary: 'Test summary'
      });
    } catch (err) {
      threw = true;
      assert.strictEqual(err.status, 403);
    }
    assert(threw, 'Should throw 403 when faculty is not assigned to student section');
  });

  // Test 3: Cross-institution intervention creation is strictly rejected
  await runTest('Intervention 3: Cross-institution intervention creation rejected with 404', async () => {
    let threw = false;
    try {
      await createIntervention({
        institutionId: facultyAssigned.institutionId,
        actorUser: facultyAssigned,
        studentId: studentBeta._id, // Belongs to Beta!
        interventionType: 'ATTENDANCE_COUNSELING',
        notes: 'Cross-institution attempt',
        studentVisibleSummary: 'Cross-institution attempt'
      });
    } catch (err) {
      threw = true;
      assert.strictEqual(err.status, 404);
    }
    assert(threw, 'Cross-institution student reference must be rejected');
  });

  // Test 4: Student queries their own interventions - private faculty notes must be omitted
  await runTest('Intervention 4: Student query excludes private faculty notes', async () => {
    const result = await getStudentVisibleInterventions({
      studentId: studentAlpha._id,
      institutionId: studentAlpha.institutionId
    });

    assert(result.interventions.length > 0, 'Student should have at least 1 intervention');
    const target = result.interventions.find(i => String(i._id) === String(createdInterventionId));
    assert(target, 'Target intervention must be found');
    assert.strictEqual(target.notes, undefined, 'Private notes field must NOT be present in student query result');
    assert(target.studentVisibleSummary, 'Student-visible summary must be present');
  });

  // Test 5: Status update and follow-up tracking
  await runTest('Intervention 5: Update intervention status to COMPLETED with outcome notes', async () => {
    const updated = await updateIntervention({
      interventionId: createdInterventionId,
      institutionId: facultyAssigned.institutionId,
      actorUser: facultyAssigned,
      updateData: {
        status: 'COMPLETED',
        outcome: 'Student attended subsequent classes regularly and improved eligibility.'
      }
    });

    assert.strictEqual(updated.status, 'COMPLETED');
    assert.strictEqual(updated.outcome, 'Student attended subsequent classes regularly and improved eligibility.');
  });

  // Test 6: Cross-institution intervention update rejected
  await runTest('Intervention 6: Cross-institution intervention update blocked with 404', async () => {
    let threw = false;
    try {
      await updateIntervention({
        interventionId: createdInterventionId,
        institutionId: facultyBeta.institutionId, // Institution Beta trying to update Alpha's intervention!
        actorUser: facultyBeta,
        updateData: { status: 'IN_PROGRESS' }
      });
    } catch (err) {
      threw = true;
      assert.strictEqual(err.status, 404);
    }
    assert(threw, 'Foreign institution must not be able to update another institution intervention');
  });

  await mongoose.disconnect();

  console.log('=======================================================');
  console.log(`INTERVENTION TEST SUMMARY:`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log('=======================================================');

  if (failed > 0) process.exit(1);
};

run().catch(err => {
  console.error('Test suite failed unexpectedly:', err);
  process.exit(1);
});
