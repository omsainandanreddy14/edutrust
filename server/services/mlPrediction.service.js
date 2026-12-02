import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ML_SERVICE_DIR = path.resolve(__dirname, '../../ml-service');

const getMlServiceUrl = () => process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';
const isMlEnabled = () => process.env.ML_ENABLED === 'true' || process.env.ML_DEMO_MODE === 'true';
const getTimeoutMs = () => parseInt(process.env.ML_REQUEST_TIMEOUT_MS, 10) || 3000;
const getApiKey = () => process.env.ML_SERVICE_API_KEY || '';
const isProduction = () => process.env.NODE_ENV === 'production';

/**
 * Format extracted Mongoose student features into canonical 25-feature vector
 * required by Python ML service.
 */
export const formatFeaturesForMl = (feat) => {
  const totalEligible = feat.overallAttendance?.totalClasses || 0;
  const attended = feat.overallAttendance?.attendedClasses || 0;
  const absent = feat.overallAttendance?.absentClasses || 0;
  const completedAssessments = feat.dataCompleteness?.assessmentsRecorded || 0;
  const subDifficulties = (feat.academicPerformance?.subjectWise || [])
    .filter(s => s.averageMarks !== null && s.averageMarks < 40.0).length;

  return {
    overall_attendance_pct: feat.overallAttendance?.percentage !== null ? feat.overallAttendance.percentage : 0.0,
    total_eligible_sessions: totalEligible,
    attended_sessions: attended,
    absent_sessions: absent,
    recent_14d_attendance_pct: feat.attendanceTrend?.recentPercentage !== null ? feat.attendanceTrend.recentPercentage : 0.0,
    prev_14d_attendance_pct: feat.attendanceTrend?.previousPercentage !== null ? feat.attendanceTrend.previousPercentage : 0.0,
    attendance_decline_pct_points: feat.attendanceTrend?.declinePercentagePoints || 0.0,
    lowest_subject_attendance_pct: feat.lowestSubjectAttendance !== null ? feat.lowestSubjectAttendance : 0.0,
    subjects_below_threshold_count: feat.subjectsBelowThresholdCount || 0,
    current_consecutive_absences: feat.consecutiveAbsences?.currentStreak || 0,
    max_consecutive_absences: feat.consecutiveAbsences?.maxStreak || 0,
    absence_frequency: totalEligible > 0 ? Math.round((absent / totalEligible) * 1000) / 1000 : 0.0,
    is_trend_declining: feat.attendanceTrend?.trend === 'DECLINING' ? 1 : 0,

    avg_normalized_marks: feat.academicPerformance?.averageMarks !== null ? feat.academicPerformance.averageMarks : 0.0,
    recent_assessment_avg: feat.academicPerformance?.recentAverageMarks !== null ? feat.academicPerformance.recentAverageMarks : 0.0,
    prev_assessment_avg: feat.academicPerformance?.previousAverageMarks !== null ? feat.academicPerformance.previousAverageMarks : 0.0,
    academic_decline_points: feat.academicPerformance?.academicDeclinePoints || 0.0,
    completed_assessments_count: completedAssessments,
    assessment_participation_rate: Math.min(1.0, completedAssessments / 3),
    subjects_academic_difficulties_count: subDifficulties,

    attendance_records_count: totalEligible,
    assessment_results_count: completedAssessments,
    missing_attendance_indicator: totalEligible < 5 ? 1 : 0,
    missing_academic_indicator: completedAssessments === 0 ? 1 : 0,
    is_data_sufficient: feat.dataCompleteness?.status === 'SUFFICIENT' ? 1 : 0
  };
};

/**
 * Check health status of the Python FastAPI prediction service.
 */
export const checkMlServiceHealth = async () => {
  if (!isMlEnabled()) {
    return { status: 'DISABLED', available: false, reason: 'ML service is disabled in configuration (ML_ENABLED=false)' };
  }

  const timeoutMs = getTimeoutMs();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${getMlServiceUrl()}/health`, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        ...(getApiKey() ? { 'X-API-Key': getApiKey() } : {})
      },
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      return { status: 'UNHEALTHY', available: false, statusCode: res.status };
    }
    const data = await res.json();
    return { status: data.status, available: true, details: data };
  } catch (err) {
    clearTimeout(timeoutId);
    return {
      status: 'UNREACHABLE',
      available: false,
      reason: err.name === 'AbortError' ? 'ML service connection timed out' : err.message
    };
  }
};

/**
 * Request ML predictions for a single student.
 * Guarantees zero crashing on ML service downtime with graceful fallback.
 */
export const predictStudentRiskMl = async (features) => {
  if (!isMlEnabled()) {
    return {
      available: false,
      fallbackReason: 'ML predictions disabled in configuration (ML_ENABLED=false)'
    };
  }

  if (isProduction()) {
    // In production, refuse to execute unvalidated DEMO_ONLY models
    return {
      available: false,
      fallbackReason: 'Synthetic demonstration models cannot be evaluated in production environment'
    };
  }

  const payload = formatFeaturesForMl(features);
  const timeoutMs = getTimeoutMs();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${getMlServiceUrl()}/predict`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...(getApiKey() ? { 'X-API-Key': getApiKey() } : {})
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        available: false,
        fallbackReason: `ML service responded with HTTP ${res.status}: ${errText}`
      };
    }

    const prediction = await res.json();

    // Verify model status safety
    if (prediction.model_status !== 'VALIDATED' && prediction.model_status !== 'DEMO_ONLY') {
      return {
        available: false,
        fallbackReason: `Unrecognized model status: ${prediction.model_status}`
      };
    }

    return {
      available: true,
      prediction
    };
  } catch (err) {
    clearTimeout(timeoutId);
    const reason = err.name === 'AbortError'
      ? `ML service request timed out after ${timeoutMs}ms`
      : `Failed to connect to ML service at ${getMlServiceUrl()}: ${err.message}`;
    return {
      available: false,
      fallbackReason: reason
    };
  }
};

/**
 * Request batch ML predictions for multiple students.
 */
export const predictBatchRiskMl = async (featuresList) => {
  if (!isMlEnabled() || isProduction()) {
    return featuresList.map(() => ({
      available: false,
      fallbackReason: isProduction() ? 'Production model restriction' : 'ML disabled in configuration'
    }));
  }

  const payloadList = featuresList.map(formatFeaturesForMl);
  const timeoutMs = getTimeoutMs();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs * 2);

  try {
    const res = await fetch(`${getMlServiceUrl()}/predict/batch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...(getApiKey() ? { 'X-API-Key': getApiKey() } : {})
      },
      body: JSON.stringify({ students: payloadList }),
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      return featuresList.map(() => ({
        available: false,
        fallbackReason: `Batch ML call failed with status ${res.status}`
      }));
    }

    const data = await res.json();
    return (data.predictions || []).map(p => ({
      available: true,
      prediction: p
    }));
  } catch (err) {
    clearTimeout(timeoutId);
    return featuresList.map(() => ({
      available: false,
      fallbackReason: err.name === 'AbortError' ? 'Batch ML timeout' : err.message
    }));
  }
};

/**
 * Fetch comprehensive multi-model comparison metrics & EDA from FastAPI ML service,
 * with read-only fallback to saved model_comparison_metrics.json if ML service is offline.
 */
export const getMlComparisonData = async () => {
  const timeoutMs = getTimeoutMs();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${getMlServiceUrl()}/models/comparison`, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        ...(getApiKey() ? { 'X-API-Key': getApiKey() } : {})
      },
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      return { mlServiceLive: true, source: 'ml-service', data };
    }
  } catch (err) {
    clearTimeout(timeoutId);
  }

  // Fallback to persisted offline metrics report if FastAPI service is unreachable
  const reportPath = path.join(ML_SERVICE_DIR, 'reports', 'model_comparison_metrics.json');
  try {
    const raw = await fs.readFile(reportPath, 'utf-8');
    return { mlServiceLive: false, source: 'persisted-report', data: JSON.parse(raw) };
  } catch (readErr) {
    return { mlServiceLive: false, source: 'unavailable', data: null, error: 'Model comparison report not available' };
  }
};

/**
 * Fetch selected candidate model configuration.
 */
export const getMlSelectedModels = async () => {
  const timeoutMs = getTimeoutMs();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${getMlServiceUrl()}/models/selected`, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        ...(getApiKey() ? { 'X-API-Key': getApiKey() } : {})
      },
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      return { mlServiceLive: true, data: await res.json() };
    }
  } catch (err) {
    clearTimeout(timeoutId);
  }

  const selPath = path.join(ML_SERVICE_DIR, 'models', 'selected_models.json');
  try {
    const raw = await fs.readFile(selPath, 'utf-8');
    return { mlServiceLive: false, data: JSON.parse(raw) };
  } catch (readErr) {
    return { mlServiceLive: false, data: null };
  }
};

/**
 * Fetch PNG graph binary from ML service or local reports/graphs directory.
 */
export const getMlReportGraphBuffer = async (filename) => {
  if (!/^[a-zA-Z0-9_-]+\.png$/.test(filename)) {
    return null;
  }

  const timeoutMs = getTimeoutMs();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${getMlServiceUrl()}/reports/graphs/${encodeURIComponent(filename)}`, {
      method: 'GET',
      headers: {
        ...(getApiKey() ? { 'X-API-Key': getApiKey() } : {})
      },
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    if (res.ok) {
      const arrayBuf = await res.arrayBuffer();
      return Buffer.from(arrayBuf);
    }
  } catch (err) {
    clearTimeout(timeoutId);
  }

  const localPath = path.join(ML_SERVICE_DIR, 'reports', 'graphs', filename);
  try {
    return await fs.readFile(localPath);
  } catch {
    return null;
  }
};

/**
 * Compare predictions from all 3 algorithms (RF, LR, DT) side-by-side for demonstration/comparison.
 * Strictly returns live predictions from FastAPI /predict/compare without fabricating outputs on failure.
 */
export const compareStudentRiskMl = async (featuresOrPayload, isRawPayload = false) => {
  if (!isMlEnabled()) {
    return {
      available: false,
      reason: 'ML predictions disabled in configuration (ML_ENABLED=false)'
    };
  }

  const payload = isRawPayload ? featuresOrPayload : formatFeaturesForMl(featuresOrPayload);
  const timeoutMs = getTimeoutMs();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${getMlServiceUrl()}/predict/compare`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...(getApiKey() ? { 'X-API-Key': getApiKey() } : {})
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        available: false,
        reason: `ML service responded with HTTP ${res.status}: ${errText}`
      };
    }

    const comparison = await res.json();
    return {
      available: true,
      payload,
      comparison
    };
  } catch (err) {
    clearTimeout(timeoutId);
    return {
      available: false,
      reason: err.name === 'AbortError'
        ? `ML service timed out after ${timeoutMs}ms`
        : `ML service unreachable: ${err.message}`
    };
  }
};
