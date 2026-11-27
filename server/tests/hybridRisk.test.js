import assert from 'assert';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

import { User } from '../models/User.js';
import { Institution } from '../models/Institution.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { extractStudentRiskFeatures } from '../services/riskFeature.service.js';
import { evaluateHybridRisk } from '../services/hybridRisk.service.js';
import { predictStudentRiskMl, formatFeaturesForMl } from '../services/mlPrediction.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

const targetUri = process.env.RISK_MONGODB_URI || 'mongodb://127.0.0.1:27017/edutrust_risk_dev';

console.log('=======================================================');
console.log('STARTING PHASE 2 HYBRID RISK PREDICTION TEST SUITE');
console.log(`Connecting to database: ${targetUri}`);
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

const runSuite = async () => {
  await mongoose.connect(targetUri);

  const studentHigh = await User.findOne({ email: 'student.risk.43@alpha.risk.edutrust.local' });
  const studentLow = await User.findOne({ email: 'student.risk.1@alpha.risk.edutrust.local' });
  const studentInsuf = await User.findOne({ email: 'student.risk.99@beta.risk.edutrust.local' });

  assert(studentHigh && studentLow, 'Test fixture students must exist in database');

  const enrollmentHigh = await StudentEnrollment.findOne({ studentId: studentHigh._id, status: 'ACTIVE' });
  const enrollmentLow = await StudentEnrollment.findOne({ studentId: studentLow._id, status: 'ACTIVE' });

  const featHigh = await extractStudentRiskFeatures({
    institutionId: studentHigh.institutionId,
    studentId: studentHigh._id,
    enrollment: enrollmentHigh
  });

  const featLow = await extractStudentRiskFeatures({
    institutionId: studentLow.institutionId,
    studentId: studentLow._id,
    enrollment: enrollmentLow
  });

  // --- Part 1: Feature Formatter & Schema Compatibility ---
  console.log('\n--- Part 1: ML Feature Formatter & Schema ---');

  await runTest('Formatter 1: Canonical 25 features are strictly numeric or binary indicators', () => {
    const formatted = formatFeaturesForMl(featHigh);
    assert.strictEqual(typeof formatted.overall_attendance_pct, 'number');
    assert.strictEqual(typeof formatted.total_eligible_sessions, 'number');
    assert.strictEqual(typeof formatted.recent_14d_attendance_pct, 'number');
    assert.strictEqual(typeof formatted.avg_normalized_marks, 'number');
    assert.strictEqual(typeof formatted.absence_frequency, 'number');
    assert.strictEqual(typeof formatted.is_trend_declining, 'number');
    assert.strictEqual(typeof formatted.is_data_sufficient, 'number');
    assert.strictEqual(Object.keys(formatted).length, 25);
  });

  await runTest('Formatter 2: Contains zero identifying PII (no names, emails, ids)', () => {
    const formatted = formatFeaturesForMl(featHigh);
    assert.strictEqual(formatted.name, undefined);
    assert.strictEqual(formatted.email, undefined);
    assert.strictEqual(formatted.studentId, undefined);
    assert.strictEqual(formatted.institutionId, undefined);
  });

  // --- Part 2: Hybrid Policy & Safety Rules ---
  console.log('\n--- Part 2: Hybrid Risk Policy & Downgrade Prevention ---');

  await runTest('Policy 1: Existing HIGH rule-based risk is NEVER downgraded', async () => {
    const result = await evaluateHybridRisk(featHigh);
    assert.strictEqual(result.ruleBasedRisk.level, 'HIGH');
    assert.strictEqual(result.finalRiskLevel, 'HIGH');
  });

  await runTest('Policy 2: DEMO_ONLY models preserve operational risk level', async () => {
    const result = await evaluateHybridRisk(featLow);
    // When model_status is DEMO_ONLY, finalRiskLevel must equal ruleBasedRisk.level
    assert.strictEqual(result.finalRiskLevel, result.ruleBasedRisk.level);
    assert.strictEqual(result.predictionMethod, 'RULE_BASED');
  });

  await runTest('Policy 3: Separate fields for current rule score and future probability', async () => {
    const result = await evaluateHybridRisk(featHigh);
    assert('ruleBasedRisk' in result);
    assert('mlPrediction' in result);
    assert.strictEqual(typeof result.ruleBasedRisk.score, 'number');
    assert(result.mlPrediction !== null);
  });

  await runTest('Policy 4: Insufficient data students never evaluate to LOW risk', async () => {
    const enrollmentInsuf = await StudentEnrollment.findOne({ studentId: studentInsuf._id, status: 'ACTIVE' });
    const featInsuf = await extractStudentRiskFeatures({
      institutionId: studentInsuf.institutionId,
      studentId: studentInsuf._id,
      enrollment: enrollmentInsuf
    });
    const result = await evaluateHybridRisk(featInsuf);
    assert.strictEqual(result.finalRiskLevel, 'INSUFFICIENT_DATA');
    assert.notStrictEqual(result.finalRiskLevel, 'LOW');
  });

  // --- Part 3: Fallback Mechanism on Missing / Down ML Service ---
  console.log('\n--- Part 3: Graceful Fallback Handling ---');

  await runTest('Fallback 1: Unreachable ML port falls back to RULE_BASED without crashing', async () => {
    const originalUrl = process.env.ML_SERVICE_URL;
    process.env.ML_SERVICE_URL = 'http://127.0.0.1:59999'; // unreachable dead port

    const result = await evaluateHybridRisk(featLow);
    assert.strictEqual(result.predictionMethod, 'RULE_BASED');
    assert.strictEqual(result.finalRiskLevel, result.ruleBasedRisk.level);
    assert(result.fallbackReason !== null, 'Expected fallbackReason to be populated');

    process.env.ML_SERVICE_URL = originalUrl;
  });

  await runTest('Fallback 2: Disabled ML flag (ML_ENABLED=false) safely uses rule-based engine', async () => {
    const origEnabled = process.env.ML_ENABLED;
    const origDemo = process.env.ML_DEMO_MODE;
    process.env.ML_ENABLED = 'false';
    process.env.ML_DEMO_MODE = 'false';

    const result = await predictStudentRiskMl(featLow);
    assert.strictEqual(result.available, false);
    assert(result.fallbackReason.includes('disabled'));

    process.env.ML_ENABLED = origEnabled;
    process.env.ML_DEMO_MODE = origDemo;
  });

  await runTest('Fallback 3: Refuses DEMO_ONLY synthetic models in production environment', async () => {
    const origEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';

    const result = await predictStudentRiskMl(featLow);
    assert.strictEqual(result.available, false);
    assert(result.fallbackReason.includes('production'));

    process.env.NODE_ENV = origEnv;
  });

  console.log('\n=======================================================');
  console.log('HYBRID RISK TEST SUMMARY:');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log('=======================================================');

  await mongoose.disconnect();
  if (failed > 0) process.exit(1);
};

runSuite().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
