import mongoose from 'mongoose';
import { AttendanceSession } from '../models/AttendanceSession.js';
import { AttendanceRecord } from '../models/AttendanceRecord.js';
import { Assessment } from '../models/Assessment.js';
import { AssessmentResult } from '../models/AssessmentResult.js';
import { Participation } from '../models/Participation.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { FacultyAssignment } from '../models/FacultyAssignment.js';
import { AuditLog } from '../models/AuditLog.js';
import { logAudit } from '../utils/auditLogger.js';
import { captureAcademicRecordRevision } from '../services/academicRecordIntegrity.js';
import { createOrGetAnchor } from '../services/academicRecordAnchoring.js';
import { recalculateBatchStudents, recalculateStudentRiskAndWarnings } from '../services/riskRecalculation.service.js';
import { resolveCurrentAcademicYear } from '../utils/academicTerm.js';

const models = { sessions: AttendanceSession, records: AttendanceRecord, assessments: Assessment, results: AssessmentResult, participation: Participation };
const fail = (status, message) => Object.assign(new Error(message), { status });
const oid = (v, name = 'id') => { if (!mongoose.Types.ObjectId.isValid(v)) throw fail(400, `Invalid ${name}`); return v; };
const paging = req => ({ page: Math.max(1, Number(req.query.page) || 1), limit: Math.min(100, Math.max(1, Number(req.query.limit) || 20)) });
const tenantQuery = req => req.user.role === 'SUPER_ADMIN' ? (req.query.institutionId ? { institutionId: oid(req.query.institutionId, 'institutionId') } : {}) : { institutionId: req.user.institutionId };
const writeRoles = ['SUPER_ADMIN', 'INSTITUTION_ADMIN', 'FACULTY'];
const ATTENDANCE_SESSION_LOCK_TTL_MS = 15000;
const ATTENDANCE_SESSION_LOCK_RENEW_MS = 5000;
const ATTENDANCE_SESSION_LOCK_ATTEMPTS = 80;
const ATTENDANCE_SESSION_LOCK_RETRY_MS = 25;
const anchorRevision = async (revision, req) => {
  try {
    const evidence = await createOrGetAnchor({
      revisionId: revision._id,
      institutionId: revision.institutionId,
      institutionReference: String(revision.institutionId),
      actorUserId: req.user.id
    });
    await logAudit({
      req,
      institutionId: revision.institutionId,
      action: 'ACADEMIC_RECORD_ANCHOR_ATTEMPTED',
      entityType: 'AcademicRecordRevision',
      entityId: revision._id,
      metadata: { status: evidence.status, transactionId: evidence.transactionId || null, revision: revision.revision }
    });
    return evidence;
  } catch (error) {
    console.error('[Blockchain Anchor Error]', error.message);
    return null;
  }
};

async function assignment(id, req) {
  const query = { _id: oid(id, 'facultyAssignmentId'), ...tenantQuery(req), status: 'ACTIVE' };
  if (req.user.role === 'FACULTY') query.facultyId = req.user.id;
  const doc = await FacultyAssignment.findOne(query).lean();
  if (!doc) throw fail(403, 'Faculty assignment is not available to this user');
  return doc;
}
async function acquireAttendanceSessionLock(a) {
  const token = new mongoose.Types.ObjectId().toString();
  for (let attempt = 0; attempt < ATTENDANCE_SESSION_LOCK_ATTEMPTS; attempt += 1) {
    const now = new Date();
    const lock = await FacultyAssignment.findOneAndUpdate(
      {
        _id: a._id,
        institutionId: a.institutionId,
        status: 'ACTIVE',
        $or: [
          { 'attendanceSessionLock.expiresAt': { $exists: false } },
          { 'attendanceSessionLock.expiresAt': { $lte: now } }
        ]
      },
      {
        $set: {
          'attendanceSessionLock.token': token,
          'attendanceSessionLock.expiresAt': new Date(now.getTime() + ATTENDANCE_SESSION_LOCK_TTL_MS)
        }
      },
      { new: true, projection: { _id: 1 } }
    ).lean();
    if (lock) return token;
    await new Promise(resolve => setTimeout(resolve, ATTENDANCE_SESSION_LOCK_RETRY_MS));
  }
  throw fail(409, 'Another attendance session creation is in progress; please retry');
}
async function releaseAttendanceSessionLock(assignmentId, token) {
  await FacultyAssignment.updateOne(
    { _id: assignmentId, 'attendanceSessionLock.token': token },
    { $unset: { attendanceSessionLock: 1 } }
  );
}
async function renewAttendanceSessionLock(assignmentId, token) {
  const result = await FacultyAssignment.updateOne(
    {
      _id: assignmentId,
      'attendanceSessionLock.token': token,
      'attendanceSessionLock.expiresAt': { $gt: new Date() }
    },
    { $set: { 'attendanceSessionLock.expiresAt': new Date(Date.now() + ATTENDANCE_SESSION_LOCK_TTL_MS) } }
  );
  return result.matchedCount === 1;
}
async function ownsAttendanceSessionLock(assignmentId, token) {
  return Boolean(await FacultyAssignment.exists({
    _id: assignmentId,
    'attendanceSessionLock.token': token,
    'attendanceSessionLock.expiresAt': { $gt: new Date() }
  }));
}
async function enrollment(id, req) {
  const query = { _id: oid(id, 'enrollmentId'), ...tenantQuery(req), status: 'ACTIVE' };
  if (req.user.role === 'STUDENT') query.studentId = req.user.id;
  const doc = await StudentEnrollment.findOne(query).lean();
  if (!doc) throw fail(400, 'Enrollment is not available to this user');
  return doc;
}
async function authorizedAssignments(req) {
  const query = { ...tenantQuery(req), status: 'ACTIVE' };
  if (req.user.role === 'FACULTY') query.facultyId = req.user.id;
  if (!req.query?.academicYearId) {
    const currentYear = await resolveCurrentAcademicYear(query.institutionId || req.user.institutionId);
    if (currentYear) {
      query.academicYearId = currentYear._id;
    }
  } else if (mongoose.Types.ObjectId.isValid(req.query.academicYearId)) {
    query.academicYearId = new mongoose.Types.ObjectId(req.query.academicYearId);
  }
  return FacultyAssignment.find(query)
    .populate({ path: 'sectionId', select: 'name code' })
    .lean();
}
function relationMatch(a, e) {
  return ['institutionId', 'programId', 'academicYearId', 'semesterId', 'sectionId']
    .every(k => String(a[k]) === String(e[k]));
}
async function queryFor(req, type) {
  const q = tenantQuery(req);
  const map = { facultyAssignmentId: 'facultyAssignmentId', enrollmentId: 'enrollmentId', sessionId: 'sessionId', assessmentId: 'assessmentId' };
  for (const key of Object.keys(map)) if (req.query[key]) q[key] = oid(req.query[key], key);
  if (req.query.status) q.status = req.query.status;
  if (req.user.role === 'FACULTY') q.facultyAssignmentId = req.query.facultyAssignmentId || undefined;
  if (type === 'participation') {
    const activityTypes = ['CLASS_DISCUSSION', 'PRESENTATION', 'GROUP_WORK', 'LAB_ACTIVITY', 'PROJECT_ACTIVITY', 'OTHER'];
    if (req.query.activityType) {
      if (!activityTypes.includes(req.query.activityType)) throw fail(400, 'Invalid participation activity type');
      q.activityType = req.query.activityType;
    }
    if (req.query.dateFrom || req.query.dateTo) {
      q.date = {};
      if (req.query.dateFrom) {
        q.date.$gte = new Date(req.query.dateFrom);
        if (Number.isNaN(q.date.$gte.getTime())) throw fail(400, 'Invalid participation start date');
      }
      if (req.query.dateTo) {
        q.date.$lte = new Date(`${req.query.dateTo}T23:59:59.999Z`);
        if (Number.isNaN(q.date.$lte.getTime())) throw fail(400, 'Invalid participation end date');
      }
    }
    if (req.query.studentId && req.user.role !== 'STUDENT') {
      const studentEnrollments = await StudentEnrollment.find({ ...tenantQuery(req), studentId: oid(req.query.studentId, 'studentId'), status: 'ACTIVE' }).distinct('_id');
      q.enrollmentId = { $in: studentEnrollments };
    }
    if (req.query.sectionId && req.user.role !== 'STUDENT') {
      const sectionEnrollments = await StudentEnrollment.find({ ...tenantQuery(req), sectionId: oid(req.query.sectionId, 'sectionId'), status: 'ACTIVE' }).distinct('_id');
      q.enrollmentId = { $in: sectionEnrollments };
    }
    if (req.user.role === 'FACULTY') {
      const authorized = await FacultyAssignment.find({ ...tenantQuery(req), facultyId: req.user.id, status: 'ACTIVE' }).distinct('_id');
      q.facultyAssignmentId = { $in: authorized };
    }
  }
  if (req.user.role === 'STUDENT') {
    const enrollments = await StudentEnrollment.find({ institutionId: req.user.institutionId, studentId: req.user.id }).distinct('_id');
    if (type === 'results' || type === 'records' || type === 'participation') q.enrollmentId = { $in: enrollments };
    if (type === 'assessments' || type === 'sessions') {
      const studentContexts = await StudentEnrollment.find({ _id: { $in: enrollments } }).select('institutionId programId academicYearId semesterId sectionId').lean();
      const assignments = await FacultyAssignment.find({
        institutionId: req.user.institutionId,
        status: 'ACTIVE',
        $or: studentContexts.map(({ institutionId, programId, academicYearId, semesterId, sectionId }) => ({ institutionId, programId, academicYearId, semesterId, sectionId }))
      }).distinct('_id');
      q.facultyAssignmentId = { $in: assignments };
      if (type === 'assessments') q.status = 'PUBLISHED';
    }
  }
  if (type === 'results') {
    const assignmentQuery = { ...tenantQuery(req), status: 'ACTIVE' };
    if (req.user.role === 'FACULTY') assignmentQuery.facultyId = req.user.id;
    const assignments = await FacultyAssignment.find(assignmentQuery).distinct('_id');
    const assessmentQuery = { ...tenantQuery(req), facultyAssignmentId: { $in: assignments } };
    if (req.user.role === 'STUDENT') assessmentQuery.status = 'PUBLISHED';
    const assessmentIds = await Assessment.find(assessmentQuery).distinct('_id');
    q.assessmentId = { $in: assessmentIds };
  }
  if (type === 'sessions' && req.user.role === 'FACULTY') {
    if (req.query.facultyAssignmentId) {
      q.facultyAssignmentId = req.query.facultyAssignmentId;
    } else {
      const assignments = await FacultyAssignment.find({
        ...tenantQuery(req),
        facultyId: req.user.id,
        status: 'ACTIVE'
      }).distinct('_id');
      q.facultyAssignmentId = { $in: assignments };
    }
  }
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined));
}
const respond = (res, data, pagination) => res.json({ success: true, data, ...(pagination ? { pagination } : {}) });

async function scopedEnrollmentIds(req) {
  const query = { ...tenantQuery(req), status: 'ACTIVE' };
  if (req.user.role === 'STUDENT') query.studentId = req.user.id;
  if (req.user.role === 'FACULTY') {
    const assignments = await FacultyAssignment.find({
      ...tenantQuery(req),
      facultyId: req.user.id,
      status: 'ACTIVE'
    }).distinct('sectionId');
    query.sectionId = { $in: assignments };
  }
  return StudentEnrollment.find(query).distinct('_id');
}

async function timelineFor(req, enrollmentId) {
  const ids = enrollmentId ? [enrollmentId] : await scopedEnrollmentIds(req);
  if (ids.length === 0) return { enrollment: null, timeline: [] };

  const [attendance, results, participation] = await Promise.all([
    AttendanceRecord.find({ ...tenantQuery(req), enrollmentId: { $in: ids } })
      .populate({ path: 'sessionId', populate: { path: 'facultyAssignmentId', select: 'subjectName subjectCode sectionId', populate: { path: 'sectionId', select: 'name code' } } })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
    AssessmentResult.find({ ...tenantQuery(req), enrollmentId: { $in: ids } })
      .populate({ path: 'assessmentId', match: { status: 'PUBLISHED' }, populate: { path: 'facultyAssignmentId', select: 'subjectName subjectCode sectionId', populate: { path: 'sectionId', select: 'name code' } } })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
    Participation.find({ ...tenantQuery(req), enrollmentId: { $in: ids } })
      .populate({ path: 'facultyAssignmentId', select: 'subjectName subjectCode sectionId', populate: { path: 'sectionId', select: 'name code' } })
      .sort({ date: -1 })
      .limit(100)
      .lean()
  ]);

  const timeline = [
    ...attendance.map((record) => ({
      id: `ATTENDANCE:${record._id}`,
      type: 'ATTENDANCE',
      activityDate: record.sessionId?.date || record.createdAt,
      title: record.sessionId?.topic || record.sessionId?.type || 'Attendance',
      description: record.status || 'RECORDED',
      source: { type: 'AttendanceRecord', id: record._id },
      date: record.sessionId?.date || record.createdAt,
      record: req.user.role === 'STUDENT' ? { ...record, note: undefined } : record
    })),
    ...results
      .filter((record) => record.assessmentId)
      .map((record) => ({
        id: `ASSESSMENT_RESULT:${record._id}`,
        type: 'ASSESSMENT',
        activityDate: record.assessmentId.assessmentDate,
        title: record.assessmentId.title || 'Assessment result',
        description: `${record.marks}/${record.assessmentId.maxMarks} marks`,
        source: { type: 'AssessmentResult', id: record._id, assessmentId: record.assessmentId._id },
        date: record.assessmentId.assessmentDate,
        record: req.user.role === 'STUDENT' ? { ...record, feedback: undefined } : record
      })),
    ...participation.map((record) => ({
      id: `PARTICIPATION:${record._id}`,
      type: 'PARTICIPATION',
      activityDate: record.date,
      title: record.activityType || 'Participation',
      description: record.description,
      source: { type: 'Participation', id: record._id },
      date: record.date,
      record: req.user.role === 'STUDENT' ? { ...record, note: undefined } : record
    }))
  ].sort((a, b) => new Date(b.date) - new Date(a.date));

  const uniqueTimeline = [...new Map(timeline.map((item) => [item.id, item])).values()];
  return {
    enrollment: enrollmentId ? await StudentEnrollment.findById(enrollmentId).lean() : null,
    timeline: uniqueTimeline
  };
}

async function facultyActivity(req) {
  const assignments = await authorizedAssignments(req);
  const assignmentIds = assignments.map((item) => item._id);
  if (assignmentIds.length === 0) return [];
  const [sessions, assessments, participation] = await Promise.all([
    AttendanceSession.find({ ...tenantQuery(req), facultyAssignmentId: { $in: assignmentIds } }).lean(),
    Assessment.find({ ...tenantQuery(req), facultyAssignmentId: { $in: assignmentIds } }).lean(),
    Participation.find({ ...tenantQuery(req), facultyAssignmentId: { $in: assignmentIds } })
      .populate({ path: 'enrollmentId', select: 'studentId sectionId', populate: { path: 'studentId', select: 'fullName email' } })
      .lean()
  ]);
  const sessionIds = sessions.map((item) => item._id);
  const assessmentIds = assessments.map((item) => item._id);
  const [attendance, results] = await Promise.all([
    AttendanceRecord.find({ ...tenantQuery(req), sessionId: { $in: sessionIds } })
      .populate({ path: 'sessionId', populate: { path: 'facultyAssignmentId', select: 'subjectName subjectCode sectionId', populate: { path: 'sectionId', select: 'name code' } } })
      .populate({ path: 'enrollmentId', select: 'studentId sectionId', populate: { path: 'studentId', select: 'fullName email' } })
      .lean(),
    AssessmentResult.find({ ...tenantQuery(req), assessmentId: { $in: assessmentIds } })
      .populate({ path: 'assessmentId', populate: { path: 'facultyAssignmentId', select: 'subjectName subjectCode sectionId', populate: { path: 'sectionId', select: 'name code' } } })
      .populate({ path: 'enrollmentId', select: 'studentId sectionId', populate: { path: 'studentId', select: 'fullName email' } })
      .lean()
  ]);
  const assignmentMap = new Map(assignments.map((item) => [String(item._id), item]));
  const event = (id, type, date, title, description, status, assignment, student, source) => ({
    id: `${type}:${id}`, type, activityDate: date, date, title, description, status,
    subject: assignment?.subjectName || assignment?.subjectCode || 'Academic activity',
    subjectCode: assignment?.subjectCode || '',
    section: assignment?.sectionId || null,
    student: student || null,
    source: { type: source, id }
  });
  const feed = [
    ...attendance.map((record) => event(record._id, 'ATTENDANCE', record.sessionId?.date || record.createdAt, record.sessionId?.type || 'Attendance', record.status, record.status, record.sessionId?.facultyAssignmentId, record.enrollmentId?.studentId, 'AttendanceRecord')),
    ...assessments.map((record) => event(record._id, 'ASSESSMENT', record.assessmentDate || record.createdAt, record.title, `${record.type} · ${record.maxMarks} marks`, record.status, assignmentMap.get(String(record.facultyAssignmentId)), null, 'Assessment')),
    ...results.map((record) => event(record._id, 'ASSESSMENT_RESULT', record.assessmentId?.assessmentDate || record.createdAt, record.assessmentId?.title || 'Assessment result', `${record.marks}/${record.assessmentId?.maxMarks ?? '—'} marks`, record.assessmentId?.status, record.assessmentId?.facultyAssignmentId, record.enrollmentId?.studentId, 'AssessmentResult')),
    ...participation.map((record) => event(record._id, 'PARTICIPATION', record.date, record.activityType, `${record.description}${record.score !== undefined ? ` · ${record.score} points` : ''}`, 'RECORDED', assignmentMap.get(String(record.facultyAssignmentId)), record.enrollmentId?.studentId, 'Participation'))
  ];
  const { search, activityType, dateFrom, dateTo, studentId, subject } = req.query;
  const from = dateFrom ? new Date(dateFrom) : null;
  const to = dateTo ? new Date(`${dateTo}T23:59:59.999Z`) : null;
  const normalizedSearch = String(search || '').trim().toLowerCase();
  return feed.filter((item) => {
    const text = `${item.type} ${item.title} ${item.description} ${item.subject} ${item.subjectCode} ${item.section?.name || ''} ${item.section?.code || ''} ${item.student?.fullName || ''}`.toLowerCase();
    return (!normalizedSearch || text.includes(normalizedSearch))
      && (!activityType || item.type === activityType)
      && (!subject || item.subject === subject || item.subjectCode === subject)
      && (!studentId || String(item.student?._id || '') === String(studentId))
      && (!from || new Date(item.date) >= from)
      && (!to || new Date(item.date) <= to);
  }).sort((a, b) => new Date(b.date) - new Date(a.date));
}

export const list = type => async (req, res, next) => {
  try {
    const { page, limit } = paging(req); const query = await queryFor(req, type);
    let dataQuery = models[type].find(query).sort({ date: -1, assessmentDate: -1, createdAt: -1 }).skip((page - 1) * limit).limit(limit);
    if (type === 'sessions') {
      dataQuery = dataQuery.populate({
        path: 'facultyAssignmentId',
        select: 'subjectName subjectCode sectionId programId academicYearId semesterId',
        populate: [
          { path: 'sectionId', select: 'name code' },
          { path: 'semesterId', select: 'name semesterNumber' }
        ]
      });
    }
    if (type === 'assessments') dataQuery = dataQuery.populate({ path: 'facultyAssignmentId', select: 'subjectName subjectCode sectionId programId academicYearId semesterId' });
    if (type === 'results') dataQuery = dataQuery
      .populate({
        path: 'assessmentId',
        select: 'title type assessmentDate maxMarks passingMarks status facultyAssignmentId publishedBy publishedAt',
        populate: [
          { path: 'facultyAssignmentId', select: 'subjectName subjectCode sectionId' },
          { path: 'publishedBy', select: 'fullName email role' }
        ]
      })
      .populate('createdBy', 'fullName email role')
      .populate('updatedBy', 'fullName email role')
      .populate('submittedBy', 'fullName email role')
      .populate('approvedBy', 'fullName email role')
      .populate('rejectedBy', 'fullName email role')
      .populate('publishedBy', 'fullName email role')
      .populate('correctionHistory.actorUserId', 'fullName email role');
    if (type === 'participation') {
      dataQuery = dataQuery
        .populate({ path: 'enrollmentId', select: 'studentId sectionId rollNumber enrollmentNumber', populate: [{ path: 'studentId', select: 'fullName email' }, { path: 'sectionId', select: 'name code' }] })
        .populate({ path: 'facultyAssignmentId', select: 'subjectName subjectCode sectionId', populate: { path: 'sectionId', select: 'name code' } })
        .populate({ path: 'createdBy', select: 'fullName' });
    }
    let [data, total] = await Promise.all([dataQuery.lean(), models[type].countDocuments(query)]);
    if (type === 'participation' && req.user.role !== 'STUDENT' && data.length > 0) {
      const auditQuery = {
        entityType: 'participation',
        entityId: { $in: data.map(record => record._id) },
        action: 'UPDATE_PARTICIPATION'
      };
      if (req.user.role !== 'SUPER_ADMIN') auditQuery.institutionId = req.user.institutionId;
      const auditLogs = await AuditLog.find(auditQuery).populate('actorUserId', 'fullName email role').sort({ timestamp: 1 }).lean();
      const historyByRecord = auditLogs.reduce((history, log) => {
        const key = String(log.entityId);
        if (!history[key]) history[key] = [];
        history[key].push({
          previous: log.metadata?.previous || {},
          current: log.metadata?.current || {},
          actorUserId: log.actorUserId,
          changedAt: log.timestamp,
          reason: log.metadata?.reason || ''
        });
        return history;
      }, {});
      data = data.map(record => ({ ...record, correctionHistory: historyByRecord[String(record._id)] || [] }));
    }
    if (type === 'results' && req.user.role === 'STUDENT') {
      data = data.map(({ correctionHistory, ...result }) => result);
    }
    respond(res, data, { page, limit, total, totalPages: Math.ceil(total / limit) });
  } catch (e) { next(e); }
};

export const create = type => async (req, res, next) => {
  try {
    if (!writeRoles.includes(req.user.role)) throw fail(403, 'Insufficient role');
    const body = { ...req.body, ...tenantQuery(req) };
    if (type === 'sessions' || type === 'assessments') {
      const a = await assignment(body.facultyAssignmentId, req); Object.assign(body, { institutionId: a.institutionId });
      if (type === 'assessments') {
        const maxMarks = Number(body.maxMarks);
        const passingMarks = Number(body.passingMarks);
        if (!Number.isFinite(maxMarks) || maxMarks <= 0) throw fail(400, 'Maximum marks must be greater than zero');
        if (!Number.isFinite(passingMarks) || passingMarks < 0 || passingMarks > maxMarks) throw fail(400, 'Passing marks must be between zero and maximum marks');
        body.maxMarks = maxMarks;
        body.passingMarks = passingMarks;
      }
    } else if (type === 'records') {
      const session = await AttendanceSession.findOne({ _id: oid(body.sessionId, 'sessionId'), ...tenantQuery(req) }).lean();
      if (!session) throw fail(400, 'Attendance session not found');
      const a = await assignment(session.facultyAssignmentId, req); const e = await enrollment(body.enrollmentId, req);
      if (!relationMatch(a, e)) throw fail(400, 'Enrollment does not belong to the assigned class');
      body.institutionId = a.institutionId;
    } else if (type === 'results') {
      const assessment = await Assessment.findOne({ _id: oid(body.assessmentId, 'assessmentId'), ...tenantQuery(req) }).lean();
      if (!assessment) throw fail(400, 'Assessment not found');
      const a = await assignment(assessment.facultyAssignmentId, req); const e = await enrollment(body.enrollmentId, req);
      if (!relationMatch(a, e)) throw fail(400, 'Enrollment does not belong to the assessed class');
      const marks = Number(body.marks);
      if (!Number.isFinite(marks) || marks < 0 || marks > assessment.maxMarks) throw fail(400, 'Marks must be between zero and the assessment maximum');
      body.marks = marks;
      body.institutionId = a.institutionId;
      body.status = assessment.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT';
      body.createdBy = req.user.id;
      body.updatedBy = req.user.id;
      if (assessment.status === 'PUBLISHED') {
        body.publishedBy = assessment.publishedBy || null;
        body.publishedAt = assessment.publishedAt || null;
      }
    } else {
      const a = await assignment(body.facultyAssignmentId, req); const e = await enrollment(body.enrollmentId, req);
      if (!relationMatch(a, e)) throw fail(400, 'Enrollment does not belong to the assigned class');
      if (type === 'participation') {
        if (!body.description?.trim()) throw fail(400, 'Participation description is required');
        if (!['CLASS_DISCUSSION', 'PRESENTATION', 'GROUP_WORK', 'LAB_ACTIVITY', 'PROJECT_ACTIVITY', 'OTHER'].includes(body.activityType || 'OTHER')) throw fail(400, 'Invalid participation activity type');
        const date = new Date(body.date);
        if (!body.date || Number.isNaN(date.getTime())) throw fail(400, 'A valid participation date is required');
        const score = Number(body.score);
        if (!Number.isFinite(score) || score < 0 || score > 100) throw fail(400, 'Participation points must be between zero and 100');
        body.score = score;
        body.activityType = body.activityType || 'OTHER';
        body.date = date;
        body.createdBy = req.user.id;
        body.updatedBy = null;
      }
      body.institutionId = a.institutionId;
    }
    for (const field of ['createdBy', 'updatedBy', 'submittedBy', 'approvedBy', 'rejectedBy', 'publishedBy', 'createdAt', 'updatedAt', 'publishedAt', 'submittedAt', 'approvedAt', 'rejectedAt', 'correctionHistory', 'integrityRevision']) {
      const allowed = type === 'results'
        ? ['createdBy', 'updatedBy', 'publishedBy', 'publishedAt']
        : type === 'participation'
          ? ['createdBy']
          : [];
      if (!allowed.includes(field)) delete body[field];
    }
    const doc = await models[type].create(body);
    if (type === 'results' || type === 'participation') {
      const evidence = await captureAcademicRecordRevision({
        recordType: type === 'results' ? 'ASSESSMENT_RESULT' : 'PARTICIPATION',
        record: doc,
        actorUserId: req.user.id
      });
      await anchorRevision(evidence, req);
      await models[type].updateOne({ _id: doc._id }, { $set: { integrityRevision: evidence.revision } }, { timestamps: false });
    }
    await logAudit({ req, institutionId: doc.institutionId, action: type === 'results' ? 'ASSESSMENT_RESULT_CREATED' : `CREATE_${type.toUpperCase()}`, entityType: type, entityId: doc._id, metadata: type === 'results' ? { marks: doc.marks, status: doc.status } : {} });
    const responseDoc = type === 'participation'
      ? await Participation.findById(doc._id).populate({ path: 'createdBy', select: 'fullName' }).lean()
      : doc;
    res.status(201).json({ success: true, data: responseDoc });
  } catch (e) { next(e); }
};

// Attendance-specific workflow endpoints. These deliberately validate the complete
// request before writing anything, so a malformed bulk submission cannot partially save.
export const attendanceAssignments = async (req, res, next) => {
  try {
    const assignments = await authorizedAssignments(req);
    const data = await Promise.all(assignments.map(async (a) => ({
      assignment: a,
      enrollments: await StudentEnrollment.find({
        institutionId: a.institutionId,
        programId: a.programId,
        academicYearId: a.academicYearId,
        semesterId: a.semesterId,
        sectionId: a.sectionId,
        status: 'ACTIVE'
      }).populate('studentId', 'fullName email').sort({ rollNumber: 1 }).lean()
    })));
    respond(res, data);
  } catch (e) { next(e); }
};

export const createAttendanceSession = async (req, res, next) => {
  let assignmentDoc;
  let lockToken;
  let lockRenewal;
  try {
    if (!writeRoles.includes(req.user.role)) throw fail(403, 'Insufficient role');
    const { facultyAssignmentId, date, type, topic } = req.body;
    const a = await assignment(facultyAssignmentId, req);
    assignmentDoc = a;
    if (!date || Number.isNaN(new Date(date).getTime())) throw fail(400, 'A valid attendance date is required');
    const parsedDate = new Date(date);
    if (parsedDate.toISOString().slice(0, 10) !== String(date).slice(0, 10)) throw fail(400, 'A valid attendance date is required');
    const allowedTypes = ['REGULAR', 'LECTURE', 'LAB', 'PRACTICAL', 'EXAM', 'OTHER'];
    if (type !== undefined && !allowedTypes.includes(type)) throw fail(400, 'Invalid attendance type');
    const eligibleEnrollmentsCount = await StudentEnrollment.countDocuments({
      institutionId: a.institutionId,
      programId: a.programId,
      academicYearId: a.academicYearId,
      semesterId: a.semesterId,
      sectionId: a.sectionId,
      status: 'ACTIVE'
    });
    if (eligibleEnrollmentsCount === 0) {
      throw fail(400, 'Cannot create attendance session for a section with no eligible enrolled students');
    }
    lockToken = await acquireAttendanceSessionLock(a);
    lockRenewal = setInterval(async () => {
      try {
        const renewed = await renewAttendanceSessionLock(a._id, lockToken);
        if (!renewed) clearInterval(lockRenewal);
      } catch (error) {
        clearInterval(lockRenewal);
        console.error('[Attendance Session Lock Renewal Error]', error);
      }
    }, ATTENDANCE_SESSION_LOCK_RENEW_MS);
    lockRenewal.unref?.();
    if (!await ownsAttendanceSessionLock(a._id, lockToken)) {
      throw fail(409, 'Attendance session creation lock was lost; please retry');
    }
    const duplicate = await AttendanceSession.exists({
      institutionId: a.institutionId,
      facultyAssignmentId: a._id,
      date: parsedDate
    });
    if (duplicate) throw fail(409, 'An attendance session already exists for this assignment and date');
    if (!await ownsAttendanceSessionLock(a._id, lockToken)) {
      throw fail(409, 'Attendance session creation lock was lost; please retry');
    }
    let doc;
    try {
      doc = await AttendanceSession.create({
        institutionId: a.institutionId,
        facultyAssignmentId: a._id,
        date: parsedDate,
        type: type || 'REGULAR',
        topic: topic || ''
      });
    } catch (error) {
      if (error.code === 11000) throw fail(409, 'An attendance session already exists for this assignment and date');
      throw error;
    }
    await logAudit({ req, institutionId: doc.institutionId, action: 'CREATE_ATTENDANCE_SESSION', entityType: 'AttendanceSession', entityId: doc._id });
    res.status(201).json({ success: true, data: doc });
  } catch (e) {
    next(e);
  } finally {
    if (lockRenewal) clearInterval(lockRenewal);
    if (assignmentDoc && lockToken) {
      try {
        await releaseAttendanceSessionLock(assignmentDoc._id, lockToken);
      } catch (error) {
        console.error('[Attendance Session Lock Release Error]', error);
      }
    }
  }
};

export const saveAttendanceRecords = async (req, res, next) => {
  try {
    if (!writeRoles.includes(req.user.role)) throw fail(403, 'Insufficient role');
    const session = await AttendanceSession.findOne({ _id: oid(req.params.id, 'sessionId'), ...tenantQuery(req) }).lean();
    if (!session) throw fail(404, 'Attendance session not found');
    await assignment(session.facultyAssignmentId, req);
    if (session.status === 'CLOSED') throw fail(400, 'Attendance session is closed');
    const records = req.body.records || req.body.attendance || (Array.isArray(req.body) ? req.body : null);
    if (!Array.isArray(records) || records.length === 0) throw fail(400, 'Attendance records are required');
    const seen = new Set();
    const ids = records.map(r => {
      const id = oid(r.enrollmentId, 'enrollmentId').toString();
      if (seen.has(id)) throw fail(400, 'Duplicate enrollment in attendance submission');
      seen.add(id); return id;
    });
    const a = await assignment(session.facultyAssignmentId, req);
    const eligible = await StudentEnrollment.find({
      _id: { $in: ids }, institutionId: a.institutionId, programId: a.programId,
      academicYearId: a.academicYearId, semesterId: a.semesterId, sectionId: a.sectionId, status: 'ACTIVE'
    }).lean();
    if (eligible.length !== ids.length) throw fail(400, 'One or more enrollments are not eligible for this session');
    const validStatuses = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'];
    if (records.some(r => !validStatuses.includes(r.status))) throw fail(400, 'Invalid attendance status');
    const existing = await AttendanceRecord.find({ institutionId: a.institutionId, sessionId: session._id, enrollmentId: { $in: ids } }).select('enrollmentId').lean();
    if (existing.length) throw fail(409, 'Attendance record already exists for one or more enrollments');
    const docs = await AttendanceRecord.insertMany(records.map(r => ({
      institutionId: a.institutionId, sessionId: session._id, enrollmentId: r.enrollmentId,
      status: r.status, note: r.note || ''
    })), { ordered: true });
    for (const doc of docs) {
      const evidence = await captureAcademicRecordRevision({
        recordType: 'ATTENDANCE_RECORD',
        record: doc,
        actorUserId: req.user.id
      });
      void anchorRevision(evidence, req);
      await AttendanceRecord.updateOne({ _id: doc._id }, { $set: { integrityRevision: evidence.revision } }, { timestamps: false });
    }
    await logAudit({ req, institutionId: a.institutionId, action: 'SAVE_ATTENDANCE_RECORDS', entityType: 'AttendanceSession', entityId: session._id, metadata: { count: docs.length } });
    try {
      const studentIds = Array.from(new Set(eligible.map(e => e.studentId?.toString()).filter(Boolean)));
      if (studentIds.length > 0) {
        await recalculateBatchStudents({
          institutionId: a.institutionId,
          studentIds,
          semesterId: a.semesterId
        });
      }
    } catch (recalcErr) {
      console.error('[Recalculation Trigger Error on Attendance Save]:', recalcErr.message);
    }
    res.status(201).json({ success: true, data: docs });
  } catch (e) {
    if (e?.code === 11000) e = fail(409, 'Attendance record already exists');
    next(e);
  }
};

export const attendanceSessionDetails = async (req, res, next) => {
  try {
    const session = await AttendanceSession.findOne({ _id: oid(req.params.id, 'sessionId'), ...tenantQuery(req) }).lean();
    if (!session) throw fail(404, 'Attendance session not found');
    const a = await assignment(session.facultyAssignmentId, req);
    const enrollments = await StudentEnrollment.find({
      institutionId: a.institutionId, programId: a.programId, academicYearId: a.academicYearId,
      semesterId: a.semesterId, sectionId: a.sectionId, status: 'ACTIVE'
    }).populate('studentId', 'fullName email').sort({ rollNumber: 1 }).lean();
    const records = await AttendanceRecord.find({ institutionId: a.institutionId, sessionId: session._id }).lean();
    respond(res, { session, assignment: a, enrollments, records });
  } catch (e) { next(e); }
};

export const studentAttendance = async (req, res, next) => {
  try {
    if (req.user.role !== 'STUDENT') throw fail(403, 'Student attendance endpoint is restricted to students');

    const enrollments = await StudentEnrollment.find({
      institutionId: req.user.institutionId,
      studentId: req.user.id,
      status: 'ACTIVE'
    }).lean();
    if (enrollments.length === 0) {
      return respond(res, {
        summary: { totalEligibleSessions: 0, present: 0, absent: 0, late: 0, excused: 0, percentage: 0 },
        records: []
      });
    }

    const enrollmentIds = enrollments.map((item) => item._id);
    const contexts = enrollments.map((item) => ({
      institutionId: item.institutionId,
      programId: item.programId,
      academicYearId: item.academicYearId,
      semesterId: item.semesterId,
      sectionId: item.sectionId
    }));
    const assignments = await FacultyAssignment.find({
      institutionId: req.user.institutionId,
      status: 'ACTIVE',
      $or: contexts
    }).select('_id subjectName subjectCode sectionId').populate('sectionId', 'name code').lean();
    const assignmentIds = assignments.map((item) => item._id);
    const sessions = await AttendanceSession.find({
      institutionId: req.user.institutionId,
      facultyAssignmentId: { $in: assignmentIds }
    }).sort({ date: -1 }).lean();
    const sessionIds = sessions.map((item) => item._id);
    const records = await AttendanceRecord.find({
      institutionId: req.user.institutionId,
      enrollmentId: { $in: enrollmentIds },
      sessionId: { $in: sessionIds }
    }).populate('sessionId').lean();
    const assignmentById = new Map(assignments.map((item) => [String(item._id), item]));
    const recordRows = records.map((record) => {
      const session = record.sessionId;
      const assignment = assignmentById.get(String(session?.facultyAssignmentId));
      return {
        _id: record._id,
        status: record.status,
        date: session?.date || record.createdAt,
        type: session?.type || 'REGULAR',
        topic: session?.topic || '',
        subjectName: assignment?.subjectName || '',
        subjectCode: assignment?.subjectCode || '',
        sectionId: assignment?.sectionId?._id || assignment?.sectionId || null,
        sectionName: assignment?.sectionId?.name || assignment?.sectionId?.code || ''
      };
    });
    const counts = recordRows.reduce((summary, record) => {
      summary[record.status.toLowerCase()] += 1;
      return summary;
    }, { present: 0, absent: 0, late: 0, excused: 0 });
    const totalEligibleSessions = sessions.length;
    const countedAttendance = counts.present + counts.late;
    respond(res, {
      summary: {
        totalEligibleSessions,
        ...counts,
        percentage: totalEligibleSessions ? Math.round((countedAttendance * 10000) / totalEligibleSessions) / 100 : 0
      },
      records: recordRows
    });
  } catch (e) { next(e); }
};

export const update = type => async (req, res, next) => {
  try {
    if (!writeRoles.includes(req.user.role)) throw fail(403, 'Insufficient role');
    const doc = await models[type].findOne({ _id: oid(req.params.id), ...(await queryFor(req, type)) });
    if (!doc) return res.status(404).json({ success: false, message: 'Record not found' });
    const resultPrevious = type === 'results'
      ? { marks: doc.marks, status: doc.status, grade: doc.grade, feedback: doc.feedback }
      : null;
    const previous = type === 'participation'
      ? { facultyAssignmentId: doc.facultyAssignmentId, enrollmentId: doc.enrollmentId, date: doc.date, activityType: doc.activityType, description: doc.description, score: doc.score, note: doc.note }
      : null;
    if (req.user.role === 'FACULTY') {
      const assignmentId = type === 'sessions' || type === 'assessments'
        ? doc.facultyAssignmentId
        : type === 'records'
          ? (await AttendanceSession.findOne({ _id: doc.sessionId }).select('facultyAssignmentId').lean())?.facultyAssignmentId
          : type === 'results'
            ? (await Assessment.findOne({ _id: doc.assessmentId }).select('facultyAssignmentId').lean())?.facultyAssignmentId
            : doc.facultyAssignmentId;
      await assignment(assignmentId, req);
    }
    if (type === 'results' && ['PUBLISHED', 'CORRECTED'].includes(doc.status) && req.body.marks === undefined) {
      throw fail(403, 'Published results are immutable; use an authorized correction request');
    }
    if (type === 'assessments' && doc.status === 'PUBLISHED') {
      throw fail(403, 'Published assessments are immutable; archive them instead');
    }
    if (type === 'assessments' && doc.status === 'PUBLISHED' && req.body.maxMarks !== undefined) throw fail(400, 'Published assessment cannot change maximum marks');
    if (type === 'assessments') {
      if (req.body.facultyAssignmentId !== undefined) await assignment(req.body.facultyAssignmentId, req);
      const maxMarks = req.body.maxMarks === undefined ? doc.maxMarks : Number(req.body.maxMarks);
      const passingMarks = req.body.passingMarks === undefined ? doc.passingMarks : Number(req.body.passingMarks);
      if (!Number.isFinite(maxMarks) || maxMarks <= 0 || !Number.isFinite(passingMarks) || passingMarks < 0 || passingMarks > maxMarks) {
        throw fail(400, 'Marks configuration is invalid');
      }
      req.body.maxMarks = maxMarks;
      req.body.passingMarks = passingMarks;
    }
    if (type === 'results' && req.body.marks !== undefined) {
      const assessment = await Assessment.findById(doc.assessmentId).select('maxMarks').lean();
      const marks = Number(req.body.marks);
      if (!assessment || !Number.isFinite(marks) || marks < 0 || marks > assessment.maxMarks) throw fail(400, 'Marks must be within the assessment range');
      req.body.marks = marks;
      const reason = String(req.body.correctionReason || '').trim();
      if (!reason) throw fail(400, 'A correction reason is required when changing marks');
      if (['PUBLISHED', 'CORRECTED'].includes(doc.status)) throw fail(403, 'Published results are immutable; use an authorized correction request');
      doc.correctionHistory.push({
        previousMarks: doc.marks,
        newMarks: marks,
        previousStatus: doc.status,
        newStatus: 'CORRECTED',
        actorUserId: req.user.id,
        reason
      });
      req.body.status = 'CORRECTED';
    }
    if (type === 'results' && req.body.enrollmentId !== undefined) {
      const assessment = await Assessment.findById(doc.assessmentId).lean();
      const targetEnrollment = await enrollment(req.body.enrollmentId, req);
      if (!assessment || !relationMatch(await assignment(assessment.facultyAssignmentId, req), targetEnrollment)) {
        throw fail(400, 'Enrollment does not belong to the assessed class');
      }
    }
    if (type === 'participation') {
      const facultyAssignmentId = req.body.facultyAssignmentId || doc.facultyAssignmentId;
      const enrollmentId = req.body.enrollmentId || doc.enrollmentId;
      const a = await assignment(facultyAssignmentId, req);
      const e = await enrollment(enrollmentId, req);
      if (!relationMatch(a, e)) throw fail(400, 'Enrollment does not belong to the assigned class');
      if (req.body.description !== undefined && !req.body.description.trim()) throw fail(400, 'Participation description is required');
      if (req.body.activityType !== undefined && !['CLASS_DISCUSSION', 'PRESENTATION', 'GROUP_WORK', 'LAB_ACTIVITY', 'PROJECT_ACTIVITY', 'OTHER'].includes(req.body.activityType)) throw fail(400, 'Invalid participation activity type');
      if (req.body.date !== undefined && Number.isNaN(new Date(req.body.date).getTime())) throw fail(400, 'A valid participation date is required');
      if (req.body.score !== undefined) {
        const score = Number(req.body.score);
        if (!Number.isFinite(score) || score < 0 || score > 100) throw fail(400, 'Participation points must be between zero and 100');
        req.body.score = score;
      }
    }
    const protectedBody = { ...req.body };
    for (const field of ['institutionId', '_id', 'createdBy', 'createdAt', 'updatedAt', 'submittedBy', 'submittedAt', 'approvedBy', 'approvedAt', 'rejectedBy', 'rejectedAt', 'publishedBy', 'publishedAt', 'correctionHistory', 'correctionReason', 'integrityRevision']) delete protectedBody[field];
    Object.assign(doc, protectedBody);
    if (type === 'results' || type === 'participation') doc.updatedBy = req.user.id;
    await doc.save();
    if (type === 'results' || type === 'participation') {
      const evidence = await captureAcademicRecordRevision({
        recordType: type === 'results' ? 'ASSESSMENT_RESULT' : 'PARTICIPATION',
        record: doc,
        actorUserId: req.user.id
      });
      await anchorRevision(evidence, req);
      await models[type].updateOne({ _id: doc._id }, { $set: { integrityRevision: evidence.revision } }, { timestamps: false });
    }
    await logAudit({
      req,
      institutionId: doc.institutionId,
      action: type === 'results' ? (resultPrevious.marks !== doc.marks ? 'ASSESSMENT_RESULT_CORRECTED' : 'ASSESSMENT_RESULT_UPDATED') : `UPDATE_${type.toUpperCase()}`,
      entityType: type,
      entityId: doc._id,
      metadata: resultPrevious ? {
        previous: resultPrevious,
        current: { marks: doc.marks, status: doc.status, grade: doc.grade, feedback: doc.feedback },
        reason: req.body.correctionReason || ''
      } : previous ? {
        reason: req.body.correctionReason || '',
        previous,
        current: { facultyAssignmentId: doc.facultyAssignmentId, enrollmentId: doc.enrollmentId, date: doc.date, activityType: doc.activityType, description: doc.description, score: doc.score, note: doc.note }
      } : {}
    });
    if (type === 'results' && req.body.marks !== undefined) {
      try {
        const enroll = await StudentEnrollment.findById(doc.enrollmentId).select('studentId semesterId institutionId').lean();
        if (enroll?.studentId) {
          recalculateStudentRiskAndWarnings({
            institutionId: enroll.institutionId,
            studentId: enroll.studentId,
            semesterId: enroll.semesterId
          }).catch(err => console.error('[Auto-Recalculation Error on Result Update]:', err.message));
        }
      } catch (recalcErr) {
        console.error('[Recalculation Trigger Error on Result Update]:', recalcErr.message);
      }
    }
    if (type === 'participation') {
      const responseDoc = await Participation.findById(doc._id).populate({ path: 'createdBy', select: 'fullName' }).lean();
      return respond(res, responseDoc);
    }
    respond(res, doc);
  } catch (e) { next(e); }
};

export const publish = async (req, res, next) => {
  try {
    if (!['SUPER_ADMIN', 'INSTITUTION_ADMIN', 'FACULTY'].includes(req.user.role)) throw fail(403, 'Insufficient role');
    const doc = await Assessment.findOne({ _id: oid(req.params.id), ...tenantQuery(req) });
    if (!doc) return res.status(404).json({ success: false, message: 'Assessment not found' });
    await assignment(doc.facultyAssignmentId, req);
    doc.status = req.body.status === 'ARCHIVED' ? 'ARCHIVED' : 'PUBLISHED'; doc.publishedAt = doc.publishedAt || new Date(); doc.publishedBy = req.user.id;
    await doc.save();
    if (doc.status === 'PUBLISHED') {
      await AssessmentResult.updateMany(
        { institutionId: doc.institutionId, assessmentId: doc._id, status: 'DRAFT' },
        { $set: { status: 'PUBLISHED', publishedBy: req.user.id, publishedAt: doc.publishedAt, updatedBy: req.user.id } }
      );
      const publishedResults = await AssessmentResult.find({ institutionId: doc.institutionId, assessmentId: doc._id, status: 'PUBLISHED' });
      for (const result of publishedResults) {
        const evidence = await captureAcademicRecordRevision({
          recordType: 'ASSESSMENT_RESULT',
          record: result,
          actorUserId: req.user.id
        });
        await anchorRevision(evidence, req);
        await AssessmentResult.updateOne({ _id: result._id }, { $set: { integrityRevision: evidence.revision } }, { timestamps: false });
      }
    }
    await logAudit({ req, institutionId: doc.institutionId, action: `ASSESSMENT_${doc.status}`, entityType: 'ASSESSMENT', entityId: doc._id, metadata: { publishedBy: req.user.id, publishedAt: doc.publishedAt } });
    if (doc.status === 'PUBLISHED') {
      try {
        const enrollments = await AssessmentResult.find({ institutionId: doc.institutionId, assessmentId: doc._id }).distinct('enrollmentId');
        if (enrollments.length > 0) {
          const studentEnrollments = await StudentEnrollment.find({ _id: { $in: enrollments } }).select('studentId semesterId').lean();
          const studentIds = Array.from(new Set(studentEnrollments.map(e => e.studentId?.toString()).filter(Boolean)));
          if (studentIds.length > 0) {
            await recalculateBatchStudents({
              institutionId: doc.institutionId,
              studentIds,
              semesterId: studentEnrollments[0]?.semesterId
            });
          }
        }
      } catch (recalcErr) {
        console.error('[Recalculation Trigger Error on Assessment Publish]:', recalcErr.message);
      }
    }
    respond(res, doc);
  } catch (e) { next(e); }
};

export const attendanceSummary = async (req, res, next) => {
  try {
    const e = await enrollment(req.params.enrollmentId, req);
    const records = await AttendanceRecord.find({ ...tenantQuery(req), enrollmentId: e._id }).lean();
    const total = records.length; const present = records.filter(r => ['PRESENT', 'LATE'].includes(r.status)).length;
    respond(res, { enrollmentId: e._id, total, present, absent: records.filter(r => r.status === 'ABSENT').length, excused: records.filter(r => r.status === 'EXCUSED').length, percentage: total ? Math.round(present * 10000 / total) / 100 : 0 });
  } catch (e) { next(e); }
};

export const academicRecords = async (req, res, next) => {
  try {
    let enrollmentId = req.params.enrollmentId;
    if (enrollmentId) {
      const e = await enrollment(enrollmentId, req);
      respond(res, await timelineFor(req, e._id));
      return;
    }
    respond(res, await timelineFor(req));
  } catch (e) { next(e); }
};

export const dashboard = async (req, res, next) => {
  try {
    if (req.user.role !== 'STUDENT') {
      const recentActivity = await facultyActivity(req);
      const recentCutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
      return respond(res, {
        summary: {
          total: recentActivity.length,
          published: recentActivity.filter((item) => item.type === 'ASSESSMENT' && item.status === 'PUBLISHED' || item.type === 'ASSESSMENT_RESULT' && item.status === 'PUBLISHED').length,
          recent: recentActivity.filter((item) => new Date(item.date).getTime() >= recentCutoff).length
        },
        recentActivity
      });
    }
    let enrollmentId = req.params.enrollmentId;
    if (!enrollmentId && req.user.role === 'STUDENT') {
      const own = await StudentEnrollment.findOne({ institutionId: req.user.institutionId, studentId: req.user.id, status: 'ACTIVE' }).sort({ createdAt: -1 }).lean();
      if (!own) return respond(res, { enrollment: null, attendance: { total: 0, present: 0, percentage: 0 }, assessments: { count: 0, marks: 0 }, participation: { count: 0, average: 0 } });
      enrollmentId = own._id;
    }
    const ids = enrollmentId ? [(await enrollment(enrollmentId, req))._id] : await scopedEnrollmentIds(req);
    if (ids.length === 0) {
      respond(res, { enrollment: null, attendance: { total: 0, present: 0, percentage: 0 }, assessments: { count: 0, marks: 0 }, participation: { count: 0, average: 0 } });
      return;
    }
    const [records, results, participation] = await Promise.all([
      AttendanceRecord.find({ ...tenantQuery(req), enrollmentId: { $in: ids } }).lean(),
      AssessmentResult.find({ ...tenantQuery(req), enrollmentId: { $in: ids } }).populate({ path: 'assessmentId', match: { status: 'PUBLISHED' } }).lean(),
      Participation.find({ ...tenantQuery(req), enrollmentId: { $in: ids } }).lean()
    ]);
    const total = records.length; const present = records.filter(r => ['PRESENT', 'LATE'].includes(r.status)).length;
    const published = results.filter(r => r.assessmentId);
    respond(res, { enrollment: enrollmentId ? await StudentEnrollment.findById(enrollmentId).lean() : null, attendance: { total, present, percentage: total ? Math.round(present * 10000 / total) / 100 : 0 }, assessments: { count: published.length, marks: published.reduce((sum, r) => sum + r.marks, 0) }, participation: { count: participation.length, average: participation.length ? Math.round(participation.reduce((sum, p) => sum + p.score, 0) * 100 / participation.length) / 100 : 0 } });
  } catch (e) { next(e); }
};
