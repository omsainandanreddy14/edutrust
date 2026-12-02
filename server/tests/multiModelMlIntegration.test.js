import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { User } from '../models/User.js';

dotenv.config();

const BASE_URL = 'http://127.0.0.1:5000';
const ML_URL = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';
const PASSWORD = process.env.LOCAL_DEV_SEED_PASSWORD || 'MyEduTrust@123';

async function login(email) {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD })
  });
  const data = await res.json();
  assert.equal(res.status, 200, `Login failed for ${email}`);
  return { token: data.token, user: data.data.user };
}

test('Multi-Model ML Integration & Security Verification Suite', async (t) => {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/edutrust_risk_dev');

  const mlHealthRes = await fetch(`${ML_URL}/health`);
  assert.equal(mlHealthRes.status, 200);
  const mlHealth = await mlHealthRes.json();
  assert.equal(mlHealth.status, 'healthy');
  assert.equal(mlHealth.loaded_models_count, 6);

  const adminAuth = await login('admin@abc.edu');
  const facultyAuth = await login('alan@abc.edu');
  const studentAuth = await login('eva@abc.edu');
  const betaAdminAuth = await login('admin@beta.risk.edutrust.local');

  await t.test('1. Admin & Faculty retrieve live multi-model comparison and EDA metrics', async () => {
    const res = await fetch(`${BASE_URL}/api/risk/ml/comparison`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` }
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.mlServiceLive, true);
    assert.equal(body.data.model_status, 'DEMO_ONLY');
    assert.equal(body.data.eda.total_records, 300);
    assert.equal(body.data.eda.unique_students, 100);
    assert.deepEqual(body.data.algorithms, ['random_forest', 'logistic_regression', 'decision_tree']);
    assert.ok(body.data.objectives.attendance.selection.selected_algorithm);
    assert.ok(body.data.objectives.academic.selection.selected_algorithm);
  });

  await t.test('2. Authorized user retrieves selected models and PNG graph stream', async () => {
    const selRes = await fetch(`${BASE_URL}/api/risk/ml/selected`, {
      headers: { Authorization: `Bearer ${facultyAuth.token}` }
    });
    assert.equal(selRes.status, 200);
    const selData = await selRes.json();
    assert.ok(selData.data.selected.attendance.algorithm);
    assert.ok(selData.data.selected.academic.algorithm);

    const imgRes = await fetch(`${BASE_URL}/api/risk/ml/graphs/cm_all_models.png`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` }
    });
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get('content-type'), 'image/png');
    const buf = await imgRes.arrayBuffer();
    assert(buf.byteLength > 1000, 'Graph PNG must not be empty');
  });

  await t.test('3. Side-by-side prediction comparison on real ABC University student (Eva Green)', async () => {
    const eva = await User.findOne({ email: 'eva@abc.edu' }).lean();
    assert.ok(eva);

    const res = await fetch(`${BASE_URL}/api/risk/ml/compare-predict`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${facultyAuth.token}`
      },
      body: JSON.stringify({ studentId: eva._id.toString() })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.mlServiceAvailable, true);
    assert.equal(body.comparison.model_status, 'DEMO_ONLY');
    assert.equal(body.comparison.attendance_sufficient, true);

    for (const algo of ['random_forest', 'logistic_regression', 'decision_tree']) {
      const p = body.comparison.attendance_predictions[algo];
      assert.equal(p.status, 'AVAILABLE');
      assert(p.probability >= 0 && p.probability <= 1);
    }
  });

  await t.test('4. Safe handling of insufficient data edge case', async () => {
    const res = await fetch(`${BASE_URL}/api/risk/ml/compare-predict`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`
      },
      body: JSON.stringify({
        features: {
          overall_attendance_pct: 100,
          total_eligible_sessions: 2,
          attended_sessions: 2,
          absent_sessions: 0,
          recent_14d_attendance_pct: 0,
          prev_14d_attendance_pct: 0,
          attendance_decline_pct_points: 0,
          lowest_subject_attendance_pct: 0,
          subjects_below_threshold_count: 0,
          current_consecutive_absences: 0,
          max_consecutive_absences: 0,
          absence_frequency: 0,
          is_trend_declining: 0,
          avg_normalized_marks: 0,
          recent_assessment_avg: 0,
          prev_assessment_avg: 0,
          academic_decline_points: 0,
          completed_assessments_count: 0,
          assessment_participation_rate: 0,
          subjects_academic_difficulties_count: 0,
          attendance_records_count: 2,
          assessment_results_count: 0,
          missing_attendance_indicator: 1,
          missing_academic_indicator: 1,
          is_data_sufficient: 0
        }
      })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.comparison.attendance_sufficient, false);
    assert.equal(body.comparison.academic_sufficient, false);
    assert.equal(body.comparison.attendance_predictions.random_forest.status, 'INSUFFICIENT_DATA');
    assert.equal(body.comparison.academic_predictions.logistic_regression.status, 'INSUFFICIENT_DATA');
  });

  await t.test('5. RBAC & Multi-Institution Isolation Enforcement', async () => {
    // Student blocked (403)
    const stuCompRes = await fetch(`${BASE_URL}/api/risk/ml/comparison`, {
      headers: { Authorization: `Bearer ${studentAuth.token}` }
    });
    assert.equal(stuCompRes.status, 403);

    const stuPredRes = await fetch(`${BASE_URL}/api/risk/ml/compare-predict`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentAuth.token}`
      },
      body: JSON.stringify({ studentId: studentAuth.user._id })
    });
    assert.equal(stuPredRes.status, 403);

    // Cross-institution Admin blocked from querying ABC student (404)
    const eva = await User.findOne({ email: 'eva@abc.edu' }).lean();
    const crossRes = await fetch(`${BASE_URL}/api/risk/ml/compare-predict`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${betaAdminAuth.token}`
      },
      body: JSON.stringify({ studentId: eva._id.toString() })
    });
    assert.equal(crossRes.status, 404);
  });

  await mongoose.disconnect();
});
