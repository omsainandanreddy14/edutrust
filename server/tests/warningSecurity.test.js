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
import EarlyWarning from '../models/EarlyWarning.js';
import {
  getMyWarnings,
  getWarnings,
  getWarningById,
  acknowledgeWarning
} from '../controllers/warning.controller.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

const targetUri = process.env.RISK_MONGODB_URI || 'mongodb://127.0.0.1:27017/edutrust_risk_dev';

console.log('=======================================================');
console.log('STARTING PHASE 3 WARNING SECURITY & TENANT ISOLATION TEST SUITE');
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

const mockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    }
  };
  return res;
};

const run = async () => {
  await mongoose.connect(targetUri);

  const studentA = await User.findOne({ email: 'student.risk.43@alpha.risk.edutrust.local' });
  const studentB = await User.findOne({ email: 'student.risk.1@alpha.risk.edutrust.local' });
  const studentBeta = await User.findOne({ email: 'student.risk.99@beta.risk.edutrust.local' });
  const adminA = await User.findOne({ email: 'admin@alpha.risk.edutrust.local' });
  const adminB = await User.findOne({ email: 'admin@beta.risk.edutrust.local' });

  assert(studentA && studentB && studentBeta && adminA && adminB, 'Test accounts must exist');

  const warningA = await EarlyWarning.findOne({ studentId: studentA._id });
  assert(warningA, 'Warning for student A must exist');

  // Test 1: Student cannot access other students' warning details
  await runTest('Security 1: Student B blocked from viewing Student A warning by ID', async () => {
    const req = {
      user: { id: studentB._id, role: 'STUDENT', institutionId: studentB.institutionId },
      params: { id: String(warningA._id) },
      query: {}
    };
    const res = mockRes();
    let errorCaught = null;

    await getWarningById(req, res, (err) => { errorCaught = err; });

    assert(errorCaught, 'Should throw an error');
    assert.strictEqual(errorCaught.status, 403);
    assert(errorCaught.message.includes('Unauthorized'));
  });

  // Test 2: Student cannot acknowledge another student's warning
  await runTest('Security 2: Student B blocked from acknowledging Student A warning', async () => {
    const req = {
      user: { id: studentB._id, role: 'STUDENT', institutionId: studentB.institutionId },
      params: { id: String(warningA._id) }
    };
    const res = mockRes();
    let errorCaught = null;

    await acknowledgeWarning(req, res, (err) => { errorCaught = err; });

    assert(errorCaught, 'Should throw an error');
    assert.strictEqual(errorCaught.status, 404);
  });

  // Test 3: Admin B cannot view Institution A warning by ID (Institution isolation)
  await runTest('Security 3: Admin B cannot view Institution A warning by ID (tenant boundary)', async () => {
    const req = {
      user: { id: adminB._id, role: 'INSTITUTION_ADMIN', institutionId: adminB.institutionId },
      params: { id: String(warningA._id) },
      query: {}
    };
    const res = mockRes();
    let errorCaught = null;

    await getWarningById(req, res, (err) => { errorCaught = err; });

    assert(errorCaught, 'Should throw error when querying foreign institution warning');
    assert.strictEqual(errorCaught.status, 404);
  });

  // Test 4: Admin A querying warnings list only receives Institution Alpha warnings
  await runTest('Security 4: Admin A warnings list strictly scoped to Institution Alpha', async () => {
    const req = {
      user: { id: adminA._id, role: 'INSTITUTION_ADMIN', institutionId: adminA.institutionId },
      query: { limit: 100 }
    };
    const res = mockRes();
    let errorCaught = null;

    await getWarnings(req, res, (err) => { errorCaught = err; });

    assert(!errorCaught, 'Should execute successfully');
    assert(res.body && Array.isArray(res.body.warnings));
    for (const w of res.body.warnings) {
      assert.strictEqual(String(w.institutionId), String(adminA.institutionId));
    }
  });

  // Test 5: Invalid ObjectId in warning ID route handled safely
  await runTest('Security 5: Malformed ObjectId handled safely with 400 Bad Request', async () => {
    const req = {
      user: { id: adminA._id, role: 'INSTITUTION_ADMIN', institutionId: adminA.institutionId },
      params: { id: 'invalid-warning-id-999' },
      query: {}
    };
    const res = mockRes();
    let errorCaught = null;

    await getWarningById(req, res, (err) => { errorCaught = err; });

    assert(errorCaught, 'Should throw validation error');
    assert.strictEqual(errorCaught.status, 400);
  });

  await mongoose.disconnect();

  console.log('=======================================================');
  console.log(`WARNING SECURITY TEST SUMMARY:`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log('=======================================================');

  if (failed > 0) process.exit(1);
};

run().catch(err => {
  console.error('Test suite failed unexpectedly:', err);
  process.exit(1);
});
