/**
 * Attendance Recovery Calculation Service
 * 
 * Calculates the minimum number of consecutive upcoming classes a student must
 * attend to achieve the target attendance threshold.
 * 
 * Formula:
 * Required classes = max(0, ceil((target * total - attended) / (1 - target)))
 * where target is expressed as a decimal in (0, 1).
 */

export const calculateAttendanceRecovery = ({
  totalClasses = 0,
  attendedClasses = 0,
  targetPercentage = 75,
  remainingClasses = null
} = {}) => {
  // Normalize target
  const target = targetPercentage > 1 ? targetPercentage / 100 : targetPercentage;
  const currentAttendance = totalClasses > 0
    ? Math.round((attendedClasses / totalClasses) * 10000) / 100
    : null;

  // Invalid or zero scenarios
  if (totalClasses <= 0) {
    return {
      targetAttendance: targetPercentage > 1 ? targetPercentage : Math.round(targetPercentage * 100),
      classesRequired: 0,
      currentAttendance: null,
      isAchievable: true,
      remainingEstimatedClasses: remainingClasses,
      note: 'No classes have been recorded yet.'
    };
  }

  // Already met or exceeded threshold
  if (currentAttendance !== null && currentAttendance >= (target * 100)) {
    return {
      targetAttendance: targetPercentage > 1 ? targetPercentage : Math.round(targetPercentage * 100),
      classesRequired: 0,
      currentAttendance,
      isAchievable: true,
      remainingEstimatedClasses: remainingClasses,
      note: `Current attendance (${currentAttendance}%) already meets or exceeds target (${target * 100}%).`
    };
  }

  // Edge case: target >= 1 (100%)
  if (target >= 1) {
    const unachievable = attendedClasses < totalClasses;
    return {
      targetAttendance: 100,
      classesRequired: unachievable ? Infinity : 0,
      currentAttendance,
      isAchievable: !unachievable,
      remainingEstimatedClasses: remainingClasses,
      note: unachievable
        ? '100% attendance is mathematically impossible because absences have already been recorded.'
        : 'Currently at 100% attendance.'
    };
  }

  // Standard recovery calculation
  const numerator = (target * totalClasses) - attendedClasses;
  const denominator = 1 - target;
  const rawRequired = Math.ceil(numerator / denominator);
  const classesRequired = Math.max(0, rawRequired);

  const isAchievable = remainingClasses !== null && remainingClasses !== undefined
    ? classesRequired <= remainingClasses
    : true;

  const note = !isAchievable
    ? `Requires ${classesRequired} upcoming consecutive classes, but only ${remainingClasses} classes remain in the term.`
    : `Must attend ${classesRequired} consecutive upcoming classes to reach ${Math.round(target * 100)}% attendance.`;

  return {
    targetAttendance: Math.round(target * 100),
    classesRequired,
    currentAttendance,
    isAchievable,
    remainingEstimatedClasses: remainingClasses,
    note
  };
};
