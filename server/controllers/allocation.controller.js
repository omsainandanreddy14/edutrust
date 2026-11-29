import mongoose from 'mongoose';
import { Department } from '../models/Department.js';
import { Program } from '../models/Program.js';
import { AcademicYear } from '../models/AcademicYear.js';
import { Semester } from '../models/Semester.js';
import { Section } from '../models/Section.js';
import { Subject } from '../models/Subject.js';
import { User } from '../models/User.js';
import { FacultyAssignment } from '../models/FacultyAssignment.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { Institution } from '../models/Institution.js';
import { resolveCurrentAcademicYear } from '../utils/academicTerm.js';
import xlsx from 'xlsx';
import { logAudit } from '../utils/auditLogger.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const validId = (value, label) => {
  if (!mongoose.Types.ObjectId.isValid(value)) throw fail(400, `Invalid ${label}`);
  return value;
};
const pagination = (query) => ({
  page: Math.max(Number.parseInt(query.page, 10) || 1, 1),
  limit: Math.min(Math.max(Number.parseInt(query.limit, 10) || 50, 1), 200)
});
const institutionIdFor = (req) => {
  if (req.user.role === 'SUPER_ADMIN') return req.query.institutionId || req.body?.institutionId;
  return req.user.institutionId;
};
const requireInstitution = (req) => {
  const institutionId = institutionIdFor(req);
  if (!institutionId) throw fail(400, 'Institution scope is required');
  return validId(institutionId, 'institutionId');
};
const owned = async (model, value, institutionId, label, session) => {
  const doc = await model.findOne({ _id: validId(value, label), institutionId }).session(session || null);
  if (!doc) throw fail(400, `${label} does not belong to this institution`);
  return doc;
};

const academicScope = async (body, institutionId, session) => {
  const department = await owned(Department, body.departmentId, institutionId, 'Department', session);
  const program = await owned(Program, body.programId, institutionId, 'Program', session);
  if (program.departmentId.toString() !== department._id.toString()) throw fail(400, 'Program does not belong to department');
  const academicYear = await owned(AcademicYear, body.academicYearId, institutionId, 'Academic year', session);
  const semester = await owned(Semester, body.semesterId, institutionId, 'Semester', session);
  if (semester.programId.toString() !== program._id.toString()) throw fail(400, 'Semester does not belong to program');
  if (semester.academicYearId.toString() !== academicYear._id.toString()) throw fail(400, 'Semester does not belong to academic year');
  const section = body.sectionId
    ? await owned(Section, body.sectionId, institutionId, 'Section', session)
    : null;
  if (section && (section.programId.toString() !== program._id.toString() || section.semesterId.toString() !== semester._id.toString())) {
    throw fail(400, 'Section does not belong to the selected academic scope');
  }
  return { department, program, academicYear, semester, section };
};

const runInTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    try {
      await session.withTransaction(async () => { result = await work(session); });
    } catch (error) {
      const transactionUnsupported = [20, 251].includes(error.code)
        || /transaction numbers are only allowed|does not support transactions/i.test(error.message || '');
      if (!transactionUnsupported) throw error;
      result = await work(null);
    }
    return result;
  } finally {
    await session.endSession();
  }
};

export const buildBalancedDistribution = (students, sections) => {
  const distribution = sections.reduce((result, section) => {
    result[section._id.toString()] = [];
    return result;
  }, {});
  let sectionIndex = 0;
  for (const student of students) {
    let attempts = 0;
    while (attempts < sections.length && distribution[sections[sectionIndex]._id.toString()].length >= sections[sectionIndex].capacity) {
      sectionIndex = (sectionIndex + 1) % sections.length;
      attempts += 1;
    }
    if (attempts === sections.length) break;
    distribution[sections[sectionIndex]._id.toString()].push(student._id.toString());
    sectionIndex = (sectionIndex + 1) % sections.length;
  }
  return distribution;
};

export const listSubjects = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    const query = { institutionId };
    for (const field of ['departmentId', 'programId', 'academicYearId', 'semesterId']) {
      if (req.query[field]) query[field] = validId(req.query[field], field);
    }
    if (req.query.status) query.status = req.query.status;
    if (req.query.search) query.$or = ['name', 'code'].map((field) => ({ [field]: { $regex: req.query.search.trim(), $options: 'i' } }));
    const data = await Subject.find(query)
      .sort({ code: 1 })
      .populate('departmentId', 'name code')
      .populate('programId', 'name code')
      .lean();
    res.json({ success: true, data });
  } catch (error) { next(error); }
};

export const listAssignments = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    const query = { institutionId, status: 'ACTIVE' };
    for (const field of ['departmentId', 'programId', 'academicYearId', 'semesterId', 'sectionId', 'facultyId', 'subjectId']) {
      if (req.query[field]) query[field] = validId(req.query[field], field);
    }
    const assignmentQuery = query.subjectId ? query : { ...query, subjectId: { $ne: null } };
    const { page, limit } = pagination(req.query);
    const [data, total] = await Promise.all([
      FacultyAssignment.find(assignmentQuery).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
      .populate('subjectId', 'name code')
      .populate('facultyId', 'fullName email').lean(),
      FacultyAssignment.countDocuments(assignmentQuery)
    ]);
    res.json({ success: true, data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
};

export const createSubject = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    const scope = await academicScope(req.body, institutionId);
    const subject = await Subject.create({ ...req.body, institutionId, departmentId: scope.department._id, programId: scope.program._id, academicYearId: scope.academicYear._id, semesterId: scope.semester._id });
    await logAudit({ req, institutionId, action: 'CREATE_SUBJECT', entityType: 'SUBJECT', entityId: subject._id });
    res.status(201).json({ success: true, data: subject });
  } catch (error) { next(error); }
};

export const updateSubject = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    const subject = await Subject.findOne({ _id: validId(req.params.id, 'subjectId'), institutionId });
    if (!subject) return res.status(404).json({ success: false, message: 'Subject not found' });
    const { _id, institutionId: ignoredInstitutionId, ...updates } = req.body;
    const nextData = { ...subject.toObject(), ...updates };
    const scope = await academicScope(nextData, institutionId);
    const scopeChanged = ['departmentId', 'programId', 'academicYearId', 'semesterId']
      .some((field) => nextData[field].toString() !== subject[field].toString());
    if (scopeChanged && await FacultyAssignment.exists({ institutionId, subjectId: subject._id })) {
      throw fail(409, 'Subject scope cannot change while faculty assignments reference it');
    }
    Object.assign(subject, updates, { institutionId, departmentId: scope.department._id, programId: scope.program._id, academicYearId: scope.academicYear._id, semesterId: scope.semester._id });
    await subject.save();
    await logAudit({ req, institutionId, action: 'UPDATE_SUBJECT', entityType: 'SUBJECT', entityId: subject._id });
    res.json({ success: true, data: subject });
  } catch (error) { next(error); }
};

export const deleteSubject = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    const subject = await Subject.findOne({ _id: validId(req.params.id, 'subjectId'), institutionId });
    if (!subject) return res.status(404).json({ success: false, message: 'Subject not found' });
    if (await FacultyAssignment.exists({ institutionId, subjectId: subject._id })) {
      throw fail(409, 'Subject cannot be deleted while faculty assignments reference it');
    }
    await subject.deleteOne();
    await logAudit({ req, institutionId, action: 'DELETE_SUBJECT', entityType: 'SUBJECT', entityId: subject._id });
    res.json({ success: true, message: 'Subject deleted successfully' });
  } catch (error) { next(error); }
};

export const listEligibleStudents = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    const scope = await academicScope(req.query, institutionId);
    const enrolled = await StudentEnrollment.find({ institutionId, academicYearId: scope.academicYear._id, semesterId: scope.semester._id, status: 'ACTIVE' }).distinct('studentId');
    const query = { institutionId, role: 'STUDENT', status: 'ACTIVE', departmentId: scope.department._id, _id: { $nin: enrolled } };
    if (req.query.search) {
      const search = req.query.search.trim();
      const matchingEnrollmentStudents = await StudentEnrollment.find({
        institutionId,
        enrollmentNumber: { $regex: search, $options: 'i' }
      }).distinct('studentId');
      query.$or = [
        ...['fullName', 'email', 'registrationNumber'].map((field) => ({ [field]: { $regex: search, $options: 'i' } })),
        { _id: { $in: matchingEnrollmentStudents } }
      ];
    }
    const { page, limit } = pagination(req.query);
    const [students, total] = await Promise.all([
      User.find(query).select('_id fullName email registrationNumber departmentId').sort({ fullName: 1 }).skip((page - 1) * limit).limit(limit).lean(),
      User.countDocuments(query)
    ]);
    const enrolledCount = await StudentEnrollment.countDocuments({ institutionId, sectionId: scope.section._id, status: 'ACTIVE' });
    res.json({ success: true, data: students, capacity: scope.section.capacity, enrolledCount, remainingCapacity: Math.max(scope.section.capacity - enrolledCount, 0), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
};

const studentAllocationDocuments = (students, scope) => students.map((student) => ({
  institutionId: scope.institutionId,
  studentId: student._id,
  departmentId: scope.department._id,
  programId: scope.program._id,
  academicYearId: scope.academicYear._id,
  semesterId: scope.semester._id,
  sectionId: scope.section._id,
  rollNumber: `${scope.program.code}-${scope.academicYear.name}-${student._id.toString().slice(-6)}`,
  enrollmentNumber: `${scope.program.code}-${scope.academicYear.name}-${student._id.toString().slice(-8)}`
}));

const getDistributionScope = async (body, institutionId, session) => {
  const scope = await academicScope(body, institutionId, session);
  const sections = await Section.find({
    institutionId,
    programId: scope.program._id,
    academicYearId: scope.academicYear._id,
    semesterId: scope.semester._id,
    status: 'ACTIVE'
  }).sort({ code: 1 }).session(session || null).lean();
  if (!sections.length) throw fail(400, 'No active sections exist for the selected academic scope');
  return { ...scope, institutionId, sections };
};

const eligibleStudentsForScope = async (scope, session) => {
  const enrolled = await StudentEnrollment.find({
    institutionId: scope.institutionId,
    academicYearId: scope.academicYear._id,
    semesterId: scope.semester._id,
    status: 'ACTIVE'
  }).distinct('studentId').session(session || null);
  return User.find({
    institutionId: scope.institutionId,
    role: 'STUDENT',
    status: 'ACTIVE',
    departmentId: scope.department._id,
    _id: { $nin: enrolled }
  }).select('_id fullName email registrationNumber departmentId').sort({ fullName: 1 }).session(session || null).lean();
};

export const previewStudentDistribution = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    const scope = await getDistributionScope(req.query, institutionId);
    const students = await eligibleStudentsForScope(scope);
    const distribution = buildBalancedDistribution(students, scope.sections);
    res.json({
      success: true,
      data: {
        distribution,
        sections: scope.sections.map((section) => ({ _id: section._id, code: section.code, capacity: section.capacity, count: distribution[section._id.toString()].length })),
        students: students.map((student) => ({ _id: student._id, fullName: student.fullName, email: student.email })),
        totalEligible: students.length,
        totalDistributed: Object.values(distribution).reduce((total, ids) => total + ids.length, 0)
      }
    });
  } catch (error) { next(error); }
};

export const confirmStudentDistribution = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    const allocations = req.body.allocations;
    if (!allocations || typeof allocations !== 'object' || Array.isArray(allocations)) throw fail(400, 'Allocations must be an object keyed by section ID');
    const result = await runInTransaction(async (session) => {
      const scope = await getDistributionScope(req.body, institutionId, session);
      const sectionIds = new Set(scope.sections.map((section) => section._id.toString()));
      const entries = Object.entries(allocations);
      if (entries.some(([sectionId]) => !sectionIds.has(sectionId))) throw fail(400, 'Allocation contains a section outside the selected academic scope');
      const studentIds = entries.flatMap(([, ids]) => Array.isArray(ids) ? ids : []);
      if (new Set(studentIds).size !== studentIds.length) throw fail(409, 'A student cannot be allocated to multiple sections');
      const students = await User.find({
        _id: { $in: studentIds.map((value) => validId(value, 'studentId')) },
        institutionId,
        role: 'STUDENT',
        status: 'ACTIVE',
        departmentId: scope.department._id
      }).session(session).lean();
      if (students.length !== studentIds.length) throw fail(400, 'All allocated students must be active students in this institution and department');
      const eligible = await eligibleStudentsForScope(scope, session);
      const eligibleIds = new Set(eligible.map((student) => student._id.toString()));
      if (studentIds.some((studentId) => !eligibleIds.has(studentId))) throw fail(409, 'One or more students are already allocated for this academic term');
      const documents = [];
      for (const [sectionId, ids] of entries) {
        const section = scope.sections.find((item) => item._id.toString() === sectionId);
        if (ids.length > section.capacity) throw fail(409, `Allocation exceeds capacity for section ${section.code}`);
        documents.push(...studentAllocationDocuments(students.filter((student) => ids.includes(student._id.toString())), { ...scope, section: { _id: section._id } }));
      }
      return StudentEnrollment.insertMany(documents, { session, ordered: true });
    });
    await logAudit({ req, institutionId, action: 'DISTRIBUTE_STUDENTS', entityType: 'STUDENT_ENROLLMENT', metadata: { count: result.length } });
    res.status(201).json({ success: true, data: result, count: result.length });
  } catch (error) { next(error); }
};

export const bulkAllocateStudents = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    const submittedIds = Array.isArray(req.body.studentIds) ? req.body.studentIds : [];
    if (!submittedIds.length) throw fail(400, 'At least one student is required');
    const report = submittedIds.map((studentId, index) => ({ studentId, allocationStatus: 'FAILED', assignedSection: null, failureReason: null, inputIndex: index }));
    const uniqueIds = [];
    const seenIds = new Set();
    for (const item of report) {
      if (!mongoose.Types.ObjectId.isValid(item.studentId)) {
        item.failureReason = 'Invalid student ID';
      } else if (seenIds.has(String(item.studentId))) {
        item.allocationStatus = 'SKIPPED_DUPLICATE';
        item.failureReason = 'Duplicate student submitted';
      } else {
        seenIds.add(String(item.studentId));
        uniqueIds.push(String(item.studentId));
      }
    }

    const applySubjectDetails = async (data, institutionId) => {
      if (!data.subjectId) return data;
      const subject = await Subject.findOne({ _id: validId(data.subjectId, 'Subject'), institutionId })
        .select('name code')
        .lean();
      if (!subject) throw fail(400, 'Subject does not belong to this institution');
      return { ...data, subjectName: subject.name, subjectCode: subject.code };
    };
    const result = await runInTransaction(async (session) => {
      const scope = await academicScope(req.body, institutionId, session);
      const enrolledCount = await StudentEnrollment.countDocuments({ institutionId, sectionId: scope.section._id, status: 'ACTIVE' }).session(session);
      const students = await User.find({ _id: { $in: uniqueIds }, institutionId, role: 'STUDENT', status: 'ACTIVE', departmentId: scope.department._id }).session(session);
      const studentsById = new Map(students.map((student) => [student._id.toString(), student]));
      const existing = await StudentEnrollment.find({ institutionId, studentId: { $in: uniqueIds }, academicYearId: scope.academicYear._id, semesterId: scope.semester._id, status: 'ACTIVE' }).session(session);
      const existingIds = new Set(existing.map((item) => item.studentId.toString()));
      const available = [];
      for (const item of report) {
        const key = String(item.studentId);
        const student = studentsById.get(key);
        if (item.allocationStatus === 'SKIPPED_DUPLICATE') continue;
        if (!student) item.failureReason = 'Student is inactive, unavailable, or outside this institution and department';
        else if (existingIds.has(key)) {
          item.allocationStatus = 'SKIPPED_DUPLICATE';
          item.failureReason = 'Student is already allocated for this academic term';
        } else available.push(student);
      }
      const room = Math.max(scope.section.capacity - enrolledCount, 0);
      const allocatable = available.slice(0, room);
      available.slice(room).forEach((student) => {
        const item = report.find((entry) => String(entry.studentId) === student._id.toString());
        item.failureReason = 'Section capacity exceeded';
      });
      const documents = studentAllocationDocuments(allocatable, { ...scope, institutionId });
      const created = documents.length ? await StudentEnrollment.insertMany(documents, { session, ordered: true }) : [];
      allocatable.forEach((student) => {
        const item = report.find((entry) => String(entry.studentId) === student._id.toString());
        item.allocationStatus = 'ALLOCATED';
        item.registrationNumber = student.registrationNumber || '';
        item.assignedSection = { _id: scope.section._id, code: scope.section.code };
        item.failureReason = null;
      });
      return created;
    });
    await logAudit({ req, institutionId, action: 'BULK_ALLOCATE_STUDENTS', entityType: 'STUDENT_ENROLLMENT', metadata: { count: result.length } });
    const successful = report.filter((item) => item.allocationStatus === 'ALLOCATED').length;
    res.status(201).json({ success: true, data: result, report, summary: { totalSubmitted: report.length, successful, failed: report.filter((item) => item.allocationStatus === 'FAILED').length, skippedDuplicates: report.filter((item) => item.allocationStatus === 'SKIPPED_DUPLICATE').length } });
  } catch (error) { next(error); }
};

export const assignFacultySubjects = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    if (!Array.isArray(req.body.assignments) || !req.body.assignments.length) throw fail(400, 'At least one subject assignment is required');
    const result = await runInTransaction(async (session) => {
      const scope = await academicScope(req.body, institutionId, session);
      const subjectIds = [...new Set(req.body.assignments.map((item) => validId(item.subjectId, 'subjectId')))];
      const facultyIds = [...new Set(req.body.assignments.map((item) => validId(item.facultyId, 'facultyId')))];
      const subjects = await Subject.find({ _id: { $in: subjectIds }, institutionId, departmentId: scope.department._id, programId: scope.program._id, academicYearId: scope.academicYear._id, semesterId: scope.semester._id, status: 'ACTIVE' }).session(session);
      if (subjects.length !== subjectIds.length) throw fail(400, 'All subjects must belong to the selected academic scope');
      const faculty = await User.find({ _id: { $in: facultyIds }, institutionId, role: 'FACULTY', status: 'ACTIVE' }).session(session);
      if (faculty.length !== facultyIds.length) throw fail(400, 'All faculty must be active members of this institution');
      if (faculty.some((person) => person.departmentId && person.departmentId.toString() !== scope.department._id.toString())) throw fail(400, 'Faculty must belong to the selected department');
      const institution = await Institution.findById(institutionId).session(session);
      const policy = institution?.workloadPolicy || {};
      const override = req.body.overrideWorkload === true;
      const existingWorkload = await FacultyAssignment.aggregate([
        { $match: { institutionId: new mongoose.Types.ObjectId(institutionId), facultyId: { $in: facultyIds.map((value) => new mongoose.Types.ObjectId(value)) }, status: 'ACTIVE', subjectId: { $ne: null }, $nor: [{ sectionId: scope.section._id, subjectId: { $in: subjectIds } }] } },
        { $group: { _id: '$facultyId', teachingHours: { $sum: '$teachingHours' }, sections: { $addToSet: '$sectionId' }, subjects: { $addToSet: '$subjectId' } } }
      ]).session(session);
      const incomingByFaculty = new Map();
      req.body.assignments.forEach((item) => {
        const key = String(item.facultyId);
        const current = incomingByFaculty.get(key) || { hours: 0, subjects: new Set(), sections: new Set() };
        current.hours += Number(item.teachingHours) || 0;
        current.subjects.add(String(item.subjectId));
        current.sections.add(String(scope.section._id));
        incomingByFaculty.set(key, current);
      });
      const overLimit = faculty.some((person) => {
        const current = existingWorkload.find((item) => item._id.toString() === person._id.toString()) || { teachingHours: 0, sections: [], subjects: [] };
        const incoming = incomingByFaculty.get(person._id.toString()) || { hours: 0, subjects: new Set(), sections: new Set() };
        const subjectCount = current.subjects.length + incoming.subjects.size;
        const sectionCount = new Set([...(current.sections || []), ...incoming.sections]).size;
        return (policy.maxWeeklyTeachingHours && current.teachingHours + incoming.hours > policy.maxWeeklyTeachingHours)
          || (policy.maxSubjectAssignments && subjectCount > policy.maxSubjectAssignments)
          || (policy.maxAssignedSections && sectionCount > policy.maxAssignedSections);
      });
      if (overLimit && !override) throw fail(409, 'Faculty workload limit would be exceeded; explicitly request an authorized override');
      for (const item of req.body.assignments) {
        const subjectId = validId(item.subjectId, 'subjectId');
        const facultyId = validId(item.facultyId, 'facultyId');
        const subject = subjects.find((entry) => entry._id.toString() === subjectId);
        const existing = await FacultyAssignment.findOne({ institutionId, sectionId: scope.section._id, subjectId, status: 'ACTIVE' }).session(session);
        if (existing && existing.facultyId.toString() === facultyId) {
          existing.teachingHours = Number(item.teachingHours) || 0;
          await existing.save({ session });
          continue;
        }
        if (existing) {
          existing.status = 'INACTIVE';
          await existing.save({ session });
        }
        await FacultyAssignment.create([{
          institutionId, facultyId, departmentId: scope.department._id, programId: scope.program._id,
          academicYearId: scope.academicYear._id, semesterId: scope.semester._id, sectionId: scope.section._id,
          subjectId, subjectName: subject.name, subjectCode: subject.code,
          teachingHours: Number(item.teachingHours) || 0, assignmentType: 'SUBJECT', status: 'ACTIVE'
        }], { session });
      }
      return FacultyAssignment.find({ institutionId, sectionId: scope.section._id, subjectId: { $in: subjectIds }, status: 'ACTIVE' }).populate('subjectId', 'name code').populate('facultyId', 'fullName email').session(session).lean();
    });
    await logAudit({ req, institutionId, action: 'ASSIGN_FACULTY_SUBJECTS', entityType: 'FACULTY_ASSIGNMENT', metadata: { count: result.length } });
    if (req.body.overrideWorkload === true) await logAudit({ req, institutionId, action: 'FACULTY_WORKLOAD_OVERRIDE', entityType: 'FACULTY_ASSIGNMENT', metadata: { count: result.length } });
    res.status(201).json({ success: true, data: result });
  } catch (error) { next(error); }
};

export const getWorkloadPolicy = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    const institution = await Institution.findById(institutionId).select('workloadPolicy').lean();
    res.json({ success: true, data: institution?.workloadPolicy || {} });
  } catch (error) { next(error); }
};

export const updateWorkloadPolicy = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    const policy = {
      maxWeeklyTeachingHours: Math.max(Number(req.body.maxWeeklyTeachingHours) || 0, 0),
      maxAssignedSections: Math.max(Number(req.body.maxAssignedSections) || 0, 0),
      maxSubjectAssignments: Math.max(Number(req.body.maxSubjectAssignments) || 0, 0)
    };
    const institution = await Institution.findByIdAndUpdate(institutionId, { workloadPolicy: policy }, { new: true, runValidators: true }).select('workloadPolicy').lean();
    await logAudit({ req, institutionId, action: 'UPDATE_FACULTY_WORKLOAD_POLICY', entityType: 'INSTITUTION', entityId: institutionId, metadata: policy });
    res.json({ success: true, data: institution.workloadPolicy });
  } catch (error) { next(error); }
};

export const allocationStats = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    const scopeQuery = { institutionId };
    for (const field of ['departmentId', 'programId', 'academicYearId', 'semesterId', 'sectionId']) if (req.query[field]) scopeQuery[field] = validId(req.query[field], field);
    const enrollmentScope = { ...scopeQuery, status: 'ACTIVE' };
    const userScope = { institutionId, ...(scopeQuery.departmentId ? { departmentId: scopeQuery.departmentId } : {}) };
    const subjectScope = { ...scopeQuery, status: 'ACTIVE' };
    delete subjectScope.sectionId;
    delete subjectScope.facultyId;
    delete subjectScope.subjectId;
    const [students, allocatedStudents, faculty, subjects, sections, assignments, occupiedSections, workload] = await Promise.all([
      User.countDocuments({ ...userScope, role: 'STUDENT', status: 'ACTIVE' }),
      StudentEnrollment.distinct('studentId', enrollmentScope),
      User.countDocuments({ institutionId, role: 'FACULTY', status: 'ACTIVE', ...(scopeQuery.departmentId ? { departmentId: scopeQuery.departmentId } : {}) }),
      Subject.countDocuments(subjectScope),
      Section.find({ ...scopeQuery, status: 'ACTIVE' }).select('_id code capacity').lean(),
      FacultyAssignment.find({ ...scopeQuery, subjectId: { $ne: null }, status: 'ACTIVE' }).select('facultyId subjectId sectionId').lean(),
      StudentEnrollment.aggregate([{ $match: enrollmentScope }, { $group: { _id: '$sectionId', enrolled: { $sum: 1 } } }]),
      FacultyAssignment.aggregate([
        { $match: { ...scopeQuery, subjectId: { $ne: null }, status: 'ACTIVE' } },
        { $group: { _id: '$facultyId', teachingHours: { $sum: '$teachingHours' }, assignments: { $sum: 1 } } }
      ])
    ]);
    const assignedSubjectIds = new Set(assignments.map((assignment) => assignment.subjectId.toString()));
    const assignedFacultyIds = new Set(assignments.map((assignment) => assignment.facultyId.toString()));
    const occupancy = sections.map((section) => ({ ...section, enrolled: occupiedSections.find((item) => item._id.toString() === section._id.toString())?.enrolled || 0 }));
    res.json({ success: true, data: { totalStudents: students, allocatedStudents: allocatedStudents.length, unallocatedStudents: Math.max(students - allocatedStudents.length, 0), totalFaculty: faculty, totalSubjects: subjects, totalSections: sections.length, subjectsWithoutFaculty: Math.max(subjects - assignedSubjectIds.size, 0), facultyWithoutAssignments: Math.max(faculty - assignedFacultyIds.size, 0), sectionOccupancy: occupancy, facultyWorkload: workload } });
  } catch (error) { next(error); }
};

export const buildAllocationMatrixPipeline = ({ query, page, limit, search = '', sort = 'student', order = 'asc' }) => {
  const allowedSorts = { student: 'student.fullName', registrationNumber: 'student.registrationNumber', section: 'section.code', subject: 'subject.name', faculty: 'faculty.fullName' };
  const sortField = allowedSorts[sort] || allowedSorts.student;
  const sortDirection = order === 'desc' ? -1 : 1;
  const enrollmentMatch = { institutionId: query.institutionId, status: 'ACTIVE' };
  for (const field of ['departmentId', 'programId', 'academicYearId', 'semesterId', 'sectionId']) if (query[field]) enrollmentMatch[field] = query[field];
  const assignmentMatch = { institutionId: query.institutionId, status: 'ACTIVE', subjectId: { $ne: null } };
  for (const field of ['departmentId', 'programId', 'academicYearId', 'semesterId', 'sectionId', 'facultyId', 'subjectId']) if (query[field]) assignmentMatch[field] = query[field];
  const assignmentScopeMatch = Object.fromEntries(Object.entries(assignmentMatch).filter(([field]) => !['institutionId', 'status', 'subjectId', 'sectionId'].includes(field)));
  const assignmentPipeline = [{ $match: { $expr: { $and: [
    { $eq: ['$sectionId', '$$sectionId'] },
    { $eq: ['$institutionId', query.institutionId] },
    { $eq: ['$status', 'ACTIVE'] },
    { $ne: ['$subjectId', null] }
  ] } } }];
  if (Object.keys(assignmentScopeMatch).length) assignmentPipeline.push({ $match: assignmentScopeMatch });
  if (query.subjectId) assignmentPipeline.push({ $match: { subjectId: query.subjectId } });
  return [
    { $match: enrollmentMatch },
    { $lookup: { from: 'users', localField: 'studentId', foreignField: '_id', as: 'student' } },
    { $unwind: '$student' },
    { $lookup: { from: 'sections', localField: 'sectionId', foreignField: '_id', as: 'section' } },
    { $unwind: '$section' },
    { $lookup: { from: 'facultyassignments', let: { sectionId: '$sectionId' }, pipeline: assignmentPipeline, as: 'assignment' } },
    { $unwind: '$assignment' },
    { $lookup: { from: 'users', localField: 'assignment.facultyId', foreignField: '_id', as: 'faculty' } },
    { $unwind: '$faculty' },
    { $lookup: { from: 'subjects', localField: 'assignment.subjectId', foreignField: '_id', as: 'subject' } },
    { $unwind: '$subject' },
    ...(search ? [{ $match: { $or: [{ 'student.fullName': { $regex: search, $options: 'i' } }, { 'student.email': { $regex: search, $options: 'i' } }, { 'student.registrationNumber': { $regex: search, $options: 'i' } }] } }] : []),
    { $sort: { [sortField]: sortDirection, _id: 1 } },
    { $facet: { rows: [{ $skip: (page - 1) * limit }, { $limit: limit }], total: [{ $count: 'value' }] } }
  ];
};

export const allocationMatrix = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    const query = { institutionId: new mongoose.Types.ObjectId(institutionId), status: 'ACTIVE' };
    const { page, limit } = pagination(req.query);
    for (const field of ['departmentId', 'programId', 'academicYearId', 'semesterId', 'sectionId', 'facultyId', 'subjectId']) if (req.query[field]) query[field] = new mongoose.Types.ObjectId(validId(req.query[field], field));
    const [result] = await StudentEnrollment.aggregate(buildAllocationMatrixPipeline({ query, page, limit, search: String(req.query.search || '').trim(), sort: req.query.sort, order: req.query.order }));
    const rows = (result?.rows || []).map((row) => ({ enrollment: { ...row, studentId: row.student, sectionId: row.section }, assignment: { ...row.assignment, facultyId: row.faculty, subjectId: row.subject } }));
    const total = result?.total?.[0]?.value || 0;
    res.json({ success: true, data: rows, counts: { rows: total }, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
};

export const exportAllocation = async (req, res, next) => {
  try {
    const institutionId = requireInstitution(req);
    const query = { institutionId, status: 'ACTIVE' };
    query.institutionId = new mongoose.Types.ObjectId(institutionId);
    for (const field of ['departmentId', 'programId', 'academicYearId', 'semesterId', 'sectionId', 'facultyId', 'subjectId']) if (req.query[field]) query[field] = new mongoose.Types.ObjectId(validId(req.query[field], field));
    const search = String(req.query.search || '').trim();
    const rows = await StudentEnrollment.aggregate([
      { $match: Object.fromEntries(Object.entries(query).filter(([field]) => !['facultyId', 'subjectId'].includes(field))) },
      { $lookup: { from: 'users', localField: 'studentId', foreignField: '_id', as: 'student' } }, { $unwind: '$student' },
      ...(search ? [{ $match: { $or: [{ 'student.fullName': { $regex: search, $options: 'i' } }, { 'student.email': { $regex: search, $options: 'i' } }, { 'student.registrationNumber': { $regex: search, $options: 'i' } }] } }] : []),
      { $lookup: { from: 'departments', localField: 'departmentId', foreignField: '_id', as: 'department' } }, { $unwind: '$department' },
      { $lookup: { from: 'programs', localField: 'programId', foreignField: '_id', as: 'program' } }, { $unwind: '$program' },
      { $lookup: { from: 'academicyears', localField: 'academicYearId', foreignField: '_id', as: 'academicYear' } }, { $unwind: '$academicYear' },
      { $lookup: { from: 'semesters', localField: 'semesterId', foreignField: '_id', as: 'semester' } }, { $unwind: '$semester' },
      { $lookup: { from: 'sections', localField: 'sectionId', foreignField: '_id', as: 'section' } }, { $unwind: '$section' },
      { $lookup: { from: 'facultyassignments', let: { sectionId: '$sectionId' }, pipeline: [{ $match: { $expr: { $and: [{ $eq: ['$sectionId', '$$sectionId'] }, { $eq: ['$institutionId', query.institutionId] }, { $eq: ['$status', 'ACTIVE'] }, { $ne: ['$subjectId', null] }] } } }, ...(query.facultyId ? [{ $match: { facultyId: query.facultyId } }] : []), ...(query.subjectId ? [{ $match: { subjectId: query.subjectId } }] : [])], as: 'assignment' } }, { $unwind: '$assignment' },
      { $lookup: { from: 'subjects', localField: 'assignment.subjectId', foreignField: '_id', as: 'subject' } }, { $unwind: '$subject' },
      { $lookup: { from: 'users', localField: 'assignment.facultyId', foreignField: '_id', as: 'faculty' } }, { $unwind: '$faculty' },
      { $project: { _id: 0, 'Student name': '$student.fullName', 'Registration number': '$student.registrationNumber', Department: '$department.name', Program: '$program.name', 'Academic year': '$academicYear.name', Semester: '$semester.name', Section: '$section.code', Subject: '$subject.name', Faculty: '$faculty.fullName', 'Enrollment status': '$status' } }
    ]);
    const format = String(req.query.format || 'csv').toLowerCase();
    const worksheet = xlsx.utils.json_to_sheet(rows);
    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(workbook, worksheet, 'Allocations');
    if (format === 'xlsx' || format === 'excel') {
      const buffer = xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' });
      res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment('academic-allocations.xlsx').send(buffer);
      return;
    }
    const csv = xlsx.utils.sheet_to_csv(worksheet);
    res.type('text/csv').attachment('academic-allocations.csv').send(csv);
  } catch (error) { next(error); }
};

export const myAllocation = async (req, res, next) => {
  try {
    const institutionId = req.user.institutionId;
    if (req.user.role === 'FACULTY') {
      const currentYear = await resolveCurrentAcademicYear(institutionId);
      const query = { institutionId, facultyId: req.user.id, status: 'ACTIVE', subjectId: { $ne: null } };
      if (currentYear) {
        query.academicYearId = currentYear._id;
      }
      let assignments = await FacultyAssignment.find(query)
        .populate('subjectId', 'name code type')
        .populate('sectionId', 'name code')
        .lean();

      if (assignments.length === 0) {
        assignments = await FacultyAssignment.find({ institutionId, facultyId: req.user.id, status: 'ACTIVE', subjectId: { $ne: null } })
          .populate('subjectId', 'name code type')
          .populate('sectionId', 'name code')
          .lean();
      }

      const sectionIds = [...new Set(assignments.map(item => item.sectionId?._id?.toString()).filter(Boolean))];
      const enrollmentsQuery = {
        institutionId,
        sectionId: { $in: sectionIds },
        status: 'ACTIVE'
      };
      if (currentYear) {
        enrollmentsQuery.academicYearId = currentYear._id;
      }
      let enrollments = await StudentEnrollment.find(enrollmentsQuery)
        .populate('studentId', 'fullName email')
        .lean();

      if (enrollments.length === 0 && sectionIds.length > 0) {
        enrollments = await StudentEnrollment.find({ institutionId, sectionId: { $in: sectionIds }, status: 'ACTIVE' })
          .populate('studentId', 'fullName email')
          .lean();
      }

      return res.json({ success: true, data: { assignments, enrollments } });
    }

    const currentYear = await resolveCurrentAcademicYear(institutionId);
    let enrollments = await StudentEnrollment.find({ institutionId, studentId: req.user.id, status: 'ACTIVE' })
      .populate('programId', 'name code')
      .populate('academicYearId', 'name isCurrent startDate')
      .populate('semesterId', 'name semesterNumber')
      .populate('sectionId', 'name code')
      .lean();

    enrollments.sort((a, b) => {
      const aCurrent = a.academicYearId?.isCurrent ? 1 : 0;
      const bCurrent = b.academicYearId?.isCurrent ? 1 : 0;
      if (aCurrent !== bCurrent) return bCurrent - aCurrent;
      const dateA = a.academicYearId?.startDate ? new Date(a.academicYearId.startDate).getTime() : 0;
      const dateB = b.academicYearId?.startDate ? new Date(b.academicYearId.startDate).getTime() : 0;
      return dateB - dateA;
    });

    const activeEnrollment = enrollments[0];
    const sectionIds = activeEnrollment ? [activeEnrollment.sectionId?._id] : enrollments.map(item => item.sectionId?._id).filter(Boolean);
    const assignQuery = {
      institutionId,
      sectionId: { $in: sectionIds },
      status: 'ACTIVE',
      subjectId: { $ne: null }
    };
    if (activeEnrollment?.academicYearId?._id) {
      assignQuery.academicYearId = activeEnrollment.academicYearId._id;
    }
    let assignments = await FacultyAssignment.find(assignQuery)
      .populate('subjectId', 'name code type')
      .populate('facultyId', 'fullName email')
      .lean();

    if (assignments.length === 0 && sectionIds.length > 0) {
      assignments = await FacultyAssignment.find({
        institutionId,
        sectionId: { $in: sectionIds },
        status: 'ACTIVE',
        subjectId: { $ne: null }
      })
        .populate('subjectId', 'name code type')
        .populate('facultyId', 'fullName email')
        .lean();
    }

    res.json({ success: true, data: { enrollments, assignments } });
  } catch (error) { next(error); }
};
