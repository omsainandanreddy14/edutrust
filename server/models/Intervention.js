import mongoose from 'mongoose';

const interventionSchema = new mongoose.Schema({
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
  facultyId: {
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
  warningId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EarlyWarning',
    default: null,
    index: true
  },
  interventionType: {
    type: String,
    enum: [
      'ACADEMIC_GUIDANCE',
      'ATTENDANCE_COUNSELING',
      'FACULTY_MENTORING',
      'STUDY_SUPPORT',
      'FOLLOW_UP_MEETING'
    ],
    required: true
  },
  notes: {
    type: String,
    required: true,
    trim: true
  },
  studentVisibleSummary: {
    type: String,
    required: true,
    trim: true
  },
  followUpDate: {
    type: Date,
    default: null
  },
  status: {
    type: String,
    enum: ['PENDING', 'IN_PROGRESS', 'COMPLETED'],
    default: 'PENDING',
    index: true
  },
  outcome: {
    type: String,
    default: null,
    trim: true
  }
}, {
  timestamps: true
});

// Compound indexes for authorization and scoped queries
interventionSchema.index({ institutionId: 1, studentId: 1, status: 1 });
interventionSchema.index({ institutionId: 1, facultyId: 1, status: 1 });

const Intervention = mongoose.models.Intervention || mongoose.model('Intervention', interventionSchema);

export default Intervention;
