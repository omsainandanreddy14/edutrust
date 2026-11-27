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
  recalculateStudentRiskAndWarnings,
  recalculateBatchStudents
} from '../services/riskRecalculation.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

const targetUri = process.env.RISK_MONGODB_URI || 'mongodb://127.0.0.1:27017/edutrust_risk_dev';

console.log('=======================================================');
console.log('STARTING PHASE 3 RISK RECALCULATION TEST SUITE');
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

  const studentA = await User.findOne({ email: 'student.risk.43@alpha.risk.edutrust.local' });
  const studentB = await User.findOne({ email: 'student.risk.1@alpha.risk.edutrust.local' });

  assert(studentA && studentB, 'Test accounts must exist');

  // Test 1: Single student recalculation updates StudentRisk and EarlyWarnings
  await runTest('Recalculation 1: Single student recalculation succeeds and returns synced warnings', async () => {
    const result = await recalculateStudentRiskAndWarnings({
      institutionId: studentA.institutionId,
      studentId: studentA._id
    });

    assert(result, 'Recalculation result should be returned');
    assert(result.riskDoc, 'Risk document must be saved/upserted');
    assert(Array.isArray(result.warnings), 'Warnings array must be returned');
    assert.strictEqual(String(result.riskDoc.studentId), String(studentA._id));
  });

  // Test 2: Bounded batch recalculation
  await runTest('Recalculation 2: Batch recalculation succeeds across multiple students', async () => {
    const results = await recalculateBatchStudents({
      institutionId: studentA.institutionId,
      studentIds: [studentA._id, studentB._id]
    });

    assert(Array.isArray(results));
    assert.strictEqual(results.length, 2);
    for (const r of results) {
      assert.strictEqual(r.status, 'fulfilled');
      assert(r.value.riskDoc);
    }
  });

  // Test 3: Safe execution during simulated ML outage
  await runTest('Recalculation 3: Graceful fallback when ML service port is unreachable', async () => {
    // Point ML service to a guaranteed non-existent local port
    const originalUrl = process.env.ML_SERVICE_URL;
    process.env.ML_SERVICE_URL = 'http://127.0.0.1:59999';

    try {
      const result = await recalculateStudentRiskAndWarnings({
        institutionId: studentB.institutionId,
        studentId: studentB._id
      });

      assert(result, 'Recalculation must still succeed via rule-based fallback');
      assert(result.riskDoc, 'Risk doc must still be generated');
      assert.strictEqual(result.riskDoc.predictionMethod, 'RULE_BASED');
    } finally {
      process.env.ML_SERVICE_URL = originalUrl;
    }
  });

  await mongoose.disconnect();

  console.log('=======================================================');
  console.log(`RECALCULATION TEST SUMMARY:`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log('=======================================================');

  if (failed > 0) process.exit(1);
};

run().catch(err => {
  console.error('Test suite failed unexpectedly:', err);
  process.exit(1);
});
