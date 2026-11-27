import mongoose from 'mongoose';

const earlyWarningSchema = new mongoose.Schema({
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
  semesterId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Semester',
    required: true,
    index: true
  },
  subjectId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Subject',
    default: null,
    index: true
  },
  warningType: {
    type: String,
    enum: [
      'OVERALL_ATTENDANCE_SHORTAGE',
      'SUBJECT_ATTENDANCE_SHORTAGE',
      'CONSECUTIVE_ABSENCES',
      'DECLINING_ATTENDANCE',
      'ACADEMIC_DIFFICULTY',
      'DECLINING_ACADEMIC_PERFORMANCE',
      'HIGH_RISK',
      'INSUFFICIENT_DATA'
    ],
    required: true,
    index: true
  },
  severity: {
    type: String,
    enum: ['CRITICAL', 'WARNING', 'INFO'],
    required: true,
    index: true
  },
  title: {
    type: String,
    required: true,
    trim: true
  },
  message: {
    type: String,
    required: true,
    trim: true
  },
  recommendation: {
    type: String,
    default: '',
    trim: true
  },
  riskAssessmentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudentRisk',
    default: null
  },
  triggerValues: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  source: {
    type: String,
    enum: ['RULE_BASED', 'HYBRID'],
    default: 'RULE_BASED'
  },
  status: {
    type: String,
    enum: ['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'],
    default: 'ACTIVE',
    index: true
  },
  isRead: {
    type: Boolean,
    default: false,
    index: true
  },
  firstDetectedAt: {
    type: Date,
    default: Date.now
  },
  lastDetectedAt: {
    type: Date,
    default: Date.now
  },
  acknowledgedAt: {
    type: Date,
    default: null
  },
  resolvedAt: {
    type: Date,
    default: null
  }
}, {
  timestamps: true
});

// Compound index for querying unresolved warnings without duplicates
earlyWarningSchema.index({
  studentId: 1,
  semesterId: 1,
  subjectId: 1,
  warningType: 1,
  status: 1
});

// Compound index for institution-scoped warning filtering & aggregates
earlyWarningSchema.index({
  institutionId: 1,
  status: 1,
  severity: 1,
  warningType: 1
});

const EarlyWarning = mongoose.models.EarlyWarning || mongoose.model('EarlyWarning', earlyWarningSchema);

export default EarlyWarning;
