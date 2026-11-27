import { evaluateRisk } from './riskEngine.service.js';
import { predictStudentRiskMl } from './mlPrediction.service.js';

/**
 * Hybrid Risk Prediction Service
 * 
 * Harmonizes deterministic rule-based evaluation with predictive Random Forest ML.
 * Enforces strict safety policies:
 * 1. Existing HIGH rule-based risk is NEVER downgraded.
 * 2. Unvalidated demonstration models (DEMO_ONLY) do not alter operational risk levels.
 * 3. Graceful, silent fallback to RULE_BASED evaluation on any ML unavailability or timeout.
 * 4. Separate, distinct fields for current rule-based score vs future probability.
 */
export const evaluateHybridRisk = async (features, customConfig = {}) => {
  // 1. Evaluate standard deterministic rule-based risk
  const ruleResult = evaluateRisk(features, customConfig);

  // 2. Query Python ML Prediction Service (handles timeouts and downtime internally)
  const mlResult = await predictStudentRiskMl(features);

  // Default fallback state
  let mlPrediction = {
    attendanceShortageProbability: null,
    attendanceShortagePrediction: null,
    attendanceHorizonDays: 14,
    attendancePredictionStatus: 'UNAVAILABLE',
    academicDifficultyProbability: null,
    academicDifficultyPrediction: null,
    academicHorizonDays: 30,
    academicPredictionStatus: 'UNAVAILABLE',
    modelVersion: null,
    featureSchemaVersion: null,
    modelStatus: 'UNAVAILABLE',
    predictionTimestamp: null,
    explanations: [],
    topFeatureContributions: {},
    unavailableReasons: []
  };

  let predictionMethod = 'RULE_BASED';
  let fallbackReason = null;
  let finalRiskLevel = ruleResult.riskLevel;

  if (mlResult.available && mlResult.prediction) {
    const p = mlResult.prediction;
    mlPrediction = {
      attendanceShortageProbability: p.attendance_shortage_probability,
      attendanceShortagePrediction: p.attendance_shortage_prediction,
      attendanceHorizonDays: p.attendance_horizon_days,
      attendancePredictionStatus: p.attendance_prediction_status,
      academicDifficultyProbability: p.academic_difficulty_probability,
      academicDifficultyPrediction: p.academic_difficulty_prediction,
      academicHorizonDays: p.academic_horizon_days,
      academicPredictionStatus: p.academic_prediction_status,
      modelVersion: p.model_version,
      featureSchemaVersion: p.feature_schema_version,
      modelStatus: p.model_status,
      predictionTimestamp: p.prediction_timestamp,
      explanations: p.explanations || [],
      topFeatureContributions: p.top_feature_contributions || {},
      unavailableReasons: p.unavailable_reasons || []
    };

    // Policy: DEMO_ONLY models return predictions for inspection, but do NOT alter operational risk levels
    if (p.model_status === 'DEMO_ONLY') {
      predictionMethod = 'RULE_BASED';
      finalRiskLevel = ruleResult.riskLevel;
    } else if (p.model_status === 'VALIDATED') {
      predictionMethod = 'HYBRID';
      // Safety rule: HIGH risk can never be downgraded
      if (ruleResult.riskLevel === 'HIGH') {
        finalRiskLevel = 'HIGH';
      } else if (ruleResult.riskLevel === 'LOW' && (p.attendance_shortage_probability >= 0.70 || p.academic_difficulty_probability >= 0.70)) {
        // High future shortage likelihood upgrades to MEDIUM for proactive advisory
        finalRiskLevel = 'MEDIUM';
      } else {
        finalRiskLevel = ruleResult.riskLevel;
      }
    }
  } else {
    predictionMethod = 'RULE_BASED';
    fallbackReason = mlResult.fallbackReason || 'ML service returned unavailable';
    mlPrediction.unavailableReasons.push(fallbackReason);
  }

  // Preserve edge-case safety: Insufficient data students must never evaluate to LOW
  if (ruleResult.riskLevel === 'INSUFFICIENT_DATA') {
    finalRiskLevel = 'INSUFFICIENT_DATA';
  }

  return {
    ...ruleResult,
    finalRiskLevel,
    predictionMethod,
    fallbackReason,
    ruleBasedRisk: {
      score: ruleResult.riskScore,
      level: ruleResult.riskLevel
    },
    mlPrediction
  };
};
