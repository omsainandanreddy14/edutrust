/**
 * Personalized Student Recommendation Service
 * Produces actionable, supportive, deterministic recommendations from student risk features and warnings.
 */

export const generateRecommendations = ({
  riskLevel = 'LOW',
  attendance = {},
  academic = {},
  triggeredRules = [],
  warningTypes = []
}) => {
  const recommendations = [];

  // Extract overall attendance percentage safely without assuming 100% fallback
  let overallAtt = null;
  if (typeof attendance.overallPercentage === 'number') {
    overallAtt = attendance.overallPercentage;
  } else if (typeof attendance.overallPercentage?.percentage === 'number') {
    overallAtt = attendance.overallPercentage.percentage;
  } else if (typeof attendance.percentage === 'number') {
    overallAtt = attendance.percentage;
  }

  // Find lowest subject with recorded classes by percentage ascending
  const sortedSubjects = [...(attendance.subjectBreakdown || [])]
    .filter(s => typeof s.percentage === 'number' && (s.totalClasses || 0) > 0)
    .sort((a, b) => a.percentage - b.percentage);
  const lowestSubject = sortedSubjects.find(s => s.percentage < 75);
  const consecutiveAbsences = typeof attendance.consecutiveAbsences === 'number'
    ? attendance.consecutiveAbsences
    : (attendance.consecutiveAbsences?.currentStreak ?? 0);
  const trend = typeof attendance.trend === 'string'
    ? attendance.trend
    : (attendance.trend?.trend || 'STABLE');
  const recovery = attendance.recoveryCalculation || {};

  let avgMarks = null;
  if (typeof academic.normalizedAverage === 'number') {
    avgMarks = academic.normalizedAverage;
  } else if (typeof academic.averageMarks === 'number') {
    avgMarks = academic.averageMarks;
  }

  // 1. Overall attendance shortage recommendation
  const hasOverallShortage = (overallAtt !== null && overallAtt < 75) || warningTypes.includes('OVERALL_ATTENDANCE_SHORTAGE');
  if (hasOverallShortage) {
    if (recovery.isAchievable && recovery.classesRequired > 0) {
      recommendations.push({
        type: 'ATTENDANCE_RECOVERY',
        category: 'ATTENDANCE',
        priority: 'HIGH',
        text: `Attend the next ${recovery.classesRequired} consecutive classes to raise your overall attendance to the required 75%.`
      });
    } else if (overallAtt !== null) {
      recommendations.push({
        type: 'ATTENDANCE_REGULARITY',
        category: 'ATTENDANCE',
        priority: 'HIGH',
        text: `Prioritize attending all remaining classes without absence to improve your ${overallAtt.toFixed(1)}% cumulative attendance.`
      });
    } else {
      recommendations.push({
        type: 'ATTENDANCE_REGULARITY',
        category: 'ATTENDANCE',
        priority: 'HIGH',
        text: 'Prioritize attending all remaining classes without absence to raise your cumulative attendance above the required 75% threshold.'
      });
    }
  }

  // 2. Subject-specific attendance recommendation (prioritize lowest subject)
  if (lowestSubject || (warningTypes.includes('SUBJECT_ATTENDANCE_SHORTAGE') && sortedSubjects.length > 0)) {
    const targetSub = lowestSubject || sortedSubjects[0];
    if (targetSub) {
      const pctStr = typeof targetSub.percentage === 'number' ? `${targetSub.percentage.toFixed(1)}%` : 'N/A';
      recommendations.push({
        type: 'SUBJECT_FOCUS',
        category: 'SUBJECT',
        priority: 'MEDIUM',
        text: `Focus specifically on ${targetSub.subjectName} (${targetSub.subjectCode}), where attendance is lowest at ${pctStr}.`
      });
    }
  }

  // 3. Consecutive absence streak recommendation
  if (consecutiveAbsences >= 3 || warningTypes.includes('CONSECUTIVE_ABSENCES')) {
    recommendations.push({
      type: 'RESUME_ATTENDANCE',
      category: 'ENGAGEMENT',
      priority: 'HIGH',
      text: `You have missed ${consecutiveAbsences} consecutive sessions. Contact your faculty mentor to review lecture materials and resume class participation.`
    });
  }

  // 4. Declining attendance trend recommendation
  if (trend === 'DECLINING' || warningTypes.includes('DECLINING_ATTENDANCE')) {
    recommendations.push({
      type: 'TREND_REVERSAL',
      category: 'ATTENDANCE',
      priority: 'MEDIUM',
      text: `Your attendance declined over the recent 14-day window. Establish a consistent daily schedule to stabilize your attendance pattern.`
    });
  }

  // 5. Academic difficulty recommendation
  if ((avgMarks !== null && avgMarks < 40) || warningTypes.includes('ACADEMIC_DIFFICULTY')) {
    recommendations.push({
      type: 'ACADEMIC_SUPPORT',
      category: 'ACADEMIC',
      priority: 'HIGH',
      text: `Your average assessment mark is ${avgMarks !== null ? avgMarks.toFixed(1) : 0}%. Seek faculty guidance during office hours and attend academic support tutorials.`
    });
  }

  // 6. Declining academic performance recommendation
  if (warningTypes.includes('DECLINING_ACADEMIC_PERFORMANCE')) {
    recommendations.push({
      type: 'REVISION_PRACTICE',
      category: 'ACADEMIC',
      priority: 'MEDIUM',
      text: `Recent assessment marks show a downward trend. Review solutions from past assessments and complete practice problem sets.`
    });
  }

  // 7. High Risk overall advisory
  if (riskLevel === 'HIGH' || warningTypes.includes('HIGH_RISK')) {
    recommendations.push({
      type: 'MENTOR_CONSULTATION',
      category: 'INTERVENTION',
      priority: 'CRITICAL',
      text: `Your overall academic profile requires attention. Schedule an in-person mentoring session with your assigned faculty advisor.`
    });
  }

  // 8. Insufficient data or un-evaluated state handling
  const isNoData =
    (overallAtt === null && avgMarks === null) ||
    riskLevel === 'INSUFFICIENT_DATA' ||
    riskLevel === 'NOT_EVALUATED' ||
    warningTypes.includes('INSUFFICIENT_DATA') ||
    (typeof attendance.totalClasses === 'number' && attendance.totalClasses < 3 && avgMarks === null && riskLevel !== 'HIGH' && riskLevel !== 'MEDIUM');

  if (isNoData) {
    return [{
      type: 'DATA_COLLECTION',
      category: 'INFO',
      priority: 'INFO',
      text: `Additional lecture attendance and assessment records are required before reliable personalized performance indicators can be generated.`
    }];
  }

  // 9. Low risk / positive reinforcement
  if (recommendations.length === 0 && riskLevel === 'LOW') {
    return [{
      type: 'POSITIVE_ENCOURAGEMENT',
      category: 'POSITIVE',
      priority: 'LOW',
      text: `You're on track! Continue maintaining your regular attendance and consistent academic performance.`
    }];
  }

  return recommendations;
};
