import mongoose from 'mongoose';

const subjectAttendanceSchema = new mongoose.Schema({
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
  subjectCode: { type: String, required: true, trim: true },
  subjectName: { type: String, required: true, trim: true },
  facultyAssignmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'FacultyAssignment', default: null },
  totalClasses: { type: Number, required: true, min: 0, default: 0 },
  attendedClasses: { type: Number, required: true, min: 0, default: 0 },
  absentClasses: { type: Number, required: true, min: 0, default: 0 },
  percentage: { type: Number, required: true, min: 0, max: 100, default: 0 },
  belowThreshold: { type: Boolean, default: false }
}, { _id: false });

const subjectPerformanceSchema = new mongoose.Schema({
  subjectCode: { type: String, required: true, trim: true },
  subjectName: { type: String, required: true, trim: true },
  averageMarks: { type: Number, min: 0, max: 100, default: null },
  totalAssessments: { type: Number, min: 0, default: 0 }
}, { _id: false });

const weeklyAttendanceSchema = new mongoose.Schema({
  week: { type: Number, required: true },
  dateRange: { type: String, default: '' },
  percentage: { type: Number, min: 0, max: 100, default: null },
  totalClasses: { type: Number, min: 0, required: true },
  attendedClasses: { type: Number, min: 0, default: 0 }
}, { _id: false });

const triggeredRuleSchema = new mongoose.Schema({
  ruleId: { type: String, required: true },
  description: { type: String, required: true },
  condition: { type: String, required: true },
  points: { type: Number, required: true, min: 0 },
  triggered: { type: Boolean, required: true, default: false }
}, { _id: false });

const studentRiskSchema = new mongoose.Schema({
  institutionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institution',
    required: true,
    index: true
  },
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  enrollmentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudentEnrollment',
    required: true,
    index: true
  },
  departmentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Department',
    default: null
  },
  programId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Program',
    default: null
  },
  academicYearId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AcademicYear',
    default: null
  },
  semesterId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Semester',
    default: null
  },
  sectionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Section',
    default: null
  },
  overallAttendance: {
    totalClasses: { type: Number, default: 0, min: 0 },
    attendedClasses: { type: Number, default: 0, min: 0 },
    absentClasses: { type: Number, default: 0, min: 0 },
    excusedClasses: { type: Number, default: 0, min: 0 },
    percentage: { type: Number, default: null, min: 0, max: 100 }
  },
  subjectWiseAttendance: [subjectAttendanceSchema],
  lowestSubjectAttendance: { type: Number, default: null, min: 0, max: 100 },
  subjectsBelowThresholdCount: { type: Number, default: 0, min: 0 },
  consecutiveAbsences: {
    currentStreak: { type: Number, default: 0, min: 0 },
    maxStreak: { type: Number, default: 0, min: 0 },
    hasRepeatedAbsences: { type: Boolean, default: false }
  },
  attendanceTrend: {
    recentPercentage: { type: Number, default: null, min: 0, max: 100 },
    previousPercentage: { type: Number, default: null, min: 0, max: 100 },
    declinePercentagePoints: { type: Number, default: 0 },
    trend: {
      type: String,
      enum: ['IMPROVING', 'STABLE', 'DECLINING', 'INSUFFICIENT_DATA'],
      default: 'INSUFFICIENT_DATA'
    },
    weeklyPercentages: [weeklyAttendanceSchema]
  },
  academicPerformance: {
    averageMarks: { type: Number, default: null, min: 0, max: 100 },
    recentAverageMarks: { type: Number, default: null, min: 0, max: 100 },
    previousAverageMarks: { type: Number, default: null, min: 0, max: 100 },
    academicDeclinePoints: { type: Number, default: 0 },
    isDeclining: { type: Boolean, default: false },
    subjectWise: [subjectPerformanceSchema]
  },
  riskScore: {
    type: Number,
    required: true,
    min: 0,
    max: 100,
    default: 0
  },
  riskLevel: {
    type: String,
    enum: ['LOW', 'MEDIUM', 'HIGH', 'INSUFFICIENT_DATA'],
    required: true,
    index: true
  },
  triggeredRules: [triggeredRuleSchema],
  riskReasons: [{ type: String, trim: true }],
  attendanceRecovery: {
    targetAttendance: { type: Number, default: 75 },
    classesRequired: { type: Number, default: 0 },
    currentAttendance: { type: Number, default: null },
    isAchievable: { type: Boolean, default: true },
    remainingEstimatedClasses: { type: Number, default: null },
    note: { type: String, default: '' }
  },
  recommendation: {
    type: String,
    trim: true,
    default: ''
  },
  dataCompleteness: {
    status: {
      type: String,
      enum: ['SUFFICIENT', 'PARTIAL', 'INSUFFICIENT'],
      default: 'SUFFICIENT'
    },
    attendanceSessionsRecorded: { type: Number, default: 0 },
    assessmentsRecorded: { type: Number, default: 0 },
    indicatorsAvailable: [String],
    indicatorsMissing: [String]
  },
  predictionMethod: {
    type: String,
    enum: ['RULE_BASED', 'HYBRID', 'ML_ONLY'],
    default: 'RULE_BASED'
  },
  finalRiskLevel: {
    type: String,
    enum: ['LOW', 'MEDIUM', 'HIGH', 'INSUFFICIENT_DATA'],
    default: 'LOW'
  },
  ruleBasedRisk: {
    score: { type: Number, default: 0 },
    level: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'INSUFFICIENT_DATA'], default: 'LOW' }
  },
  mlPrediction: {
    attendanceShortageProbability: { type: Number, default: null, min: 0, max: 1 },
    attendanceShortagePrediction: { type: Number, default: null },
    attendanceHorizonDays: { type: Number, default: 14 },
    attendancePredictionStatus: { type: String, default: 'UNAVAILABLE' },
    academicDifficultyProbability: { type: Number, default: null, min: 0, max: 1 },
    academicDifficultyPrediction: { type: Number, default: null },
    academicHorizonDays: { type: Number, default: 30 },
    academicPredictionStatus: { type: String, default: 'UNAVAILABLE' },
    modelVersion: { type: String, default: null },
    featureSchemaVersion: { type: String, default: null },
    modelStatus: { type: String, default: 'UNAVAILABLE' },
    predictionTimestamp: { type: Date, default: null },
    explanations: [String],
    topFeatureContributions: { type: mongoose.Schema.Types.Mixed, default: {} },
    unavailableReasons: [String]
  },
  fallbackReason: {
    type: String,
    default: null
  },
  ruleVersion: {
    type: String,
    default: '1.0.0'
  },
  evaluationTimestamp: {
    type: Date,
    default: Date.now
  },
  evaluatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, { timestamps: true });

// Prevent duplicate current evaluations for same student within same academic scope
studentRiskSchema.index({ institutionId: 1, studentId: 1, semesterId: 1 }, { unique: true });
studentRiskSchema.index({ institutionId: 1, riskLevel: 1 });
studentRiskSchema.index({ institutionId: 1, sectionId: 1, riskLevel: 1 });
studentRiskSchema.index({ institutionId: 1, departmentId: 1, riskLevel: 1 });

export const StudentRisk = mongoose.models.StudentRisk || mongoose.model('StudentRisk', studentRiskSchema);
export default StudentRisk;
