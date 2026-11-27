import assert from 'assert';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

import { User } from '../models/User.js';
import { StudentRisk } from '../models/StudentRisk.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { evaluateHybridRisk } from '../services/hybridRisk.service.js';
import { extractStudentRiskFeatures } from '../services/riskFeature.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

const targetUri = process.env.RISK_MONGODB_URI || 'mongodb://127.0.0.1:27017/edutrust_risk_dev';

console.log('=======================================================');
console.log('STARTING PHASE 2 ML SERVICE OUTAGE & FALLBACK TEST SUITE');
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

const runFallbackSuite = async () => {
  await mongoose.connect(targetUri);

  // Force ML service to point to a closed/offline port to simulate complete service outage
  const originalUrl = process.env.ML_SERVICE_URL;
  process.env.ML_SERVICE_URL = 'http://127.0.0.1:58888'; // Guaranteed closed port

  const students = await User.find({ role: 'STUDENT' }).limit(5);

  for (const s of students) {
    const enrollment = await StudentEnrollment.findOne({ studentId: s._id, status: 'ACTIVE' });
    if (!enrollment) continue;

    const feat = await extractStudentRiskFeatures({
      institutionId: s.institutionId,
      studentId: s._id,
      enrollment
    });

    await runTest(`Outage Resilience: Student ${s.email} evaluates smoothly during complete Python outage`, async () => {
      const evaluation = await evaluateHybridRisk(feat);

      // Must not throw or crash
      assert(evaluation !== null);
      assert.strictEqual(evaluation.predictionMethod, 'RULE_BASED');
      assert(['LOW', 'MEDIUM', 'HIGH', 'INSUFFICIENT_DATA'].includes(evaluation.finalRiskLevel));
      assert(evaluation.fallbackReason !== null);
      assert.strictEqual(evaluation.mlPrediction.attendancePredictionStatus, 'UNAVAILABLE');
      assert.strictEqual(evaluation.mlPrediction.academicPredictionStatus, 'UNAVAILABLE');
    });
  }

  process.env.ML_SERVICE_URL = originalUrl;

  console.log('\n=======================================================');
  console.log('FALLBACK TEST SUMMARY:');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log('=======================================================');

  await mongoose.disconnect();
  if (failed > 0) process.exit(1);
};

runFallbackSuite().catch(err => {
  console.error('Fatal fallback test error:', err);
  process.exit(1);
});
