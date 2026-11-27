/**
 * Rule-Based Risk Prediction Engine
 * 
 * Evaluates student attendance and academic performance features against configurable
 * risk rules and determines the overall risk level and actionable recovery plans.
 */

export const DEFAULT_RISK_CONFIG = {
  version: '1.0.0',
  thresholds: {
    overallAttendance: 75,       // % below which rule triggers
    subjectAttendance: 75,       // % below which rule triggers
    consecutiveAbsences: 3,     // current streak threshold
    attendanceDecline: 10,      // percentage points decline threshold
    lowAcademicMarks: 40,       // % average normalized marks below which rule triggers
    academicDecline: 10         // percentage points decline (explanatory)
  },
  weights: {
    overallAttendanceShortage: 30,
    subjectWiseShortage: 20,
    consecutiveAbsences: 20,
    attendanceDecline: 15,
    lowAcademicPerformance: 15
  },
  classificationRanges: {
    lowMax: 29,
    mediumMax: 59,
    highMax: 100
  }
};

/**
 * Evaluate features against the rule-based risk engine.
 * 
 * @param {Object} features - Output from extractStudentRiskFeatures
 * @param {Object} [customConfig] - Optional custom risk configuration overrides
 * @returns {Object} Risk evaluation result
 */
export const evaluateRisk = (features, customConfig = {}) => {
  const config = {
    ...DEFAULT_RISK_CONFIG,
    ...customConfig,
    thresholds: { ...DEFAULT_RISK_CONFIG.thresholds, ...(customConfig.thresholds || {}) },
    weights: { ...DEFAULT_RISK_CONFIG.weights, ...(customConfig.weights || {}) },
    classificationRanges: { ...DEFAULT_RISK_CONFIG.classificationRanges, ...(customConfig.classificationRanges || {}) }
  };

  const triggeredRules = [];
  const riskReasons = [];
  let riskScore = 0;

  const dataCompleteness = features.dataCompleteness || { status: 'SUFFICIENT' };
  const totalClasses = features.overallAttendance?.totalClasses || 0;

  // Reliable classification requires sufficient history.
  // Missing data or insufficient attendance records (< 3 sessions) must not produce a misleading LOW risk classification.
  const hasInsufficientData = dataCompleteness.status === 'INSUFFICIENT' ||
    totalClasses < 3 ||
    (totalClasses < 5 && features.academicPerformance?.averageMarks === null);

  if (hasInsufficientData) {
    return {
      riskScore: null,
      riskLevel: 'INSUFFICIENT_DATA',
      triggeredRules: [],
      riskReasons: ['Insufficient academic and attendance data for reliable risk evaluation (minimum 3 sessions required)'],
      recommendation: 'Ensure student attendance and assessment records are recorded and verified.',
      predictionMethod: 'RULE_BASED',
      ruleVersion: config.version,
      evaluationTimestamp: new Date(),
      dataStatus: dataCompleteness.status,
      attendanceRecovery: features.attendanceRecovery,
      explanatoryIndicators: {
        attendanceShortage: false,
        academicShortage: false,
        isAcademicDeclining: false
      }
    };
  }

  // --- RULE 1: Overall attendance shortage (< 75%) ---
  const overallPercentage = features.overallAttendance?.percentage;
  const overallShortage = overallPercentage !== null && overallPercentage < config.thresholds.overallAttendance;
  triggeredRules.push({
    ruleId: 'RULE_OVERALL_ATTENDANCE',
    description: `Overall attendance below ${config.thresholds.overallAttendance}%`,
    condition: `overallAttendance < ${config.thresholds.overallAttendance}%`,
    points: config.weights.overallAttendanceShortage,
    triggered: overallShortage
  });
  if (overallShortage) {
    riskScore += config.weights.overallAttendanceShortage;
    riskReasons.push(`Overall attendance shortage: current attendance is ${overallPercentage}%, below the required ${config.thresholds.overallAttendance}%`);
  }

  // --- RULE 2: Subject-wise attendance shortage (any subject < 75%) ---
  const subjectShortage = features.subjectsBelowThresholdCount > 0;
  triggeredRules.push({
    ruleId: 'RULE_SUBJECT_ATTENDANCE',
    description: `One or more subjects below ${config.thresholds.subjectAttendance}% attendance threshold`,
    condition: `any(subjectAttendance < ${config.thresholds.subjectAttendance}%)`,
    points: config.weights.subjectWiseShortage,
    triggered: subjectShortage
  });
  if (subjectShortage) {
    riskScore += config.weights.subjectWiseShortage;
    const lowest = features.lowestSubjectAttendance !== null ? `${features.lowestSubjectAttendance}%` : 'unknown';
    riskReasons.push(`Subject-wise attendance shortage: ${features.subjectsBelowThresholdCount} subject(s) below ${config.thresholds.subjectAttendance}% (lowest: ${lowest})`);
  }

  // --- RULE 3: Consecutive absences (current streak >= 3) ---
  const currentStreak = features.consecutiveAbsences?.currentStreak || 0;
  const consecutiveAbsenceTriggered = currentStreak >= config.thresholds.consecutiveAbsences;
  triggeredRules.push({
    ruleId: 'RULE_CONSECUTIVE_ABSENCES',
    description: `Current absence streak of ${config.thresholds.consecutiveAbsences} or more consecutive classes`,
    condition: `currentStreak >= ${config.thresholds.consecutiveAbsences}`,
    points: config.weights.consecutiveAbsences,
    triggered: consecutiveAbsenceTriggered
  });
  if (consecutiveAbsenceTriggered) {
    riskScore += config.weights.consecutiveAbsences;
    riskReasons.push(`Consecutive absence alert: student is absent for the last ${currentStreak} consecutive classes`);
  }

  // --- RULE 4: Attendance decline (>= 10 percentage points) ---
  const declinePoints = features.attendanceTrend?.declinePercentagePoints || 0;
  const declineTriggered = features.attendanceTrend?.trend === 'DECLINING' && declinePoints >= config.thresholds.attendanceDecline;
  triggeredRules.push({
    ruleId: 'RULE_ATTENDANCE_DECLINE',
    description: `Attendance decline of at least ${config.thresholds.attendanceDecline} percentage points over the last 14 days`,
    condition: `attendanceDecline >= ${config.thresholds.attendanceDecline}%`,
    points: config.weights.attendanceDecline,
    triggered: declineTriggered
  });
  if (declineTriggered) {
    riskScore += config.weights.attendanceDecline;
    riskReasons.push(`Significant attendance drop: attendance declined by ${declinePoints} percentage points compared to the previous 14-day window`);
  }

  // --- RULE 5: Low academic performance (average marks < 40%) ---
  const avgMarks = features.academicPerformance?.averageMarks;
  const lowAcademicMarks = avgMarks !== null && avgMarks < config.thresholds.lowAcademicMarks;
  triggeredRules.push({
    ruleId: 'RULE_LOW_ACADEMIC_PERFORMANCE',
    description: `Average assessment score below passing benchmark of ${config.thresholds.lowAcademicMarks}%`,
    condition: `averageMarks < ${config.thresholds.lowAcademicMarks}%`,
    points: config.weights.lowAcademicPerformance,
    triggered: lowAcademicMarks
  });
  if (lowAcademicMarks) {
    riskScore += config.weights.lowAcademicPerformance;
    riskReasons.push(`Low academic marks: average assessment score is ${avgMarks}%, below the ${config.thresholds.lowAcademicMarks}% passing benchmark`);
  }

  // Additional Explanatory Indicator (does not alter defined point score):
  const isAcademicDeclining = Boolean(features.academicPerformance?.isDeclining);
  if (isAcademicDeclining) {
    const declinePts = features.academicPerformance?.academicDeclinePoints || 0;
    riskReasons.push(`Academic performance trajectory warning: marks have dropped by ${declinePts} points across recent assessments`);
  }

  // Cap riskScore at 100
  riskScore = Math.min(100, Math.max(0, riskScore));

  // Determine Risk Level
  let riskLevel;
  if (riskScore >= config.classificationRanges.mediumMax + 1) {
    riskLevel = 'HIGH';
  } else if (riskScore >= config.classificationRanges.lowMax + 1) {
    riskLevel = 'MEDIUM';
  } else {
    riskLevel = 'LOW';
  }

  // If there's an overall or subject attendance shortage, guarantee it is made clear in the recommendation
  let recommendation;
  if (riskLevel === 'HIGH') {
    recommendation = 'Urgent faculty advisor intervention and immediate attendance recovery contract recommended.';
  } else if (riskLevel === 'MEDIUM') {
    recommendation = 'Faculty review and scheduled attendance recovery planning recommended to prevent escalation.';
  } else {
    recommendation = overallShortage || subjectShortage
      ? 'Monitor upcoming attendance sessions to restore required attendance threshold.'
      : 'Maintain consistent attendance and active academic engagement.';
  }

  return {
    riskScore,
    riskLevel,
    triggeredRules,
    riskReasons: riskReasons.length > 0 ? riskReasons : ['Attendance and academic metrics currently within satisfactory parameters'],
    recommendation,
    attendanceRecovery: features.attendanceRecovery,
    dataCompleteness: features.dataCompleteness,
    predictionMethod: 'RULE_BASED',
    ruleVersion: config.version,
    evaluationTimestamp: new Date(),
    explanatoryIndicators: {
      attendanceShortage: overallShortage || subjectShortage,
      academicShortage: lowAcademicMarks,
      isAcademicDeclining
    }
  };
};
