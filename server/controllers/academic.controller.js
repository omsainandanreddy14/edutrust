import mongoose from 'mongoose';
import { Department } from '../models/Department.js';
import { Program } from '../models/Program.js';
import { AcademicYear } from '../models/AcademicYear.js';
import { Semester } from '../models/Semester.js';
import { Section } from '../models/Section.js';
import { FacultyAssignment } from '../models/FacultyAssignment.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { Institution } from '../models/Institution.js';
import { User } from '../models/User.js';
import { Subject } from '../models/Subject.js';
import { logAudit } from '../utils/auditLogger.js';

const resources = {
  departments: { model: Department, label: 'Department', search: ['name', 'code'] },
  programs: { model: Program, label: 'Program', search: ['name', 'code'], refs: ['departmentId'] },
  'academic-years': { model: AcademicYear, label: 'Academic Year', search: ['name'] },
  semesters: { model: Semester, label: 'Semester', search: ['name'], refs: ['programId', 'academicYearId'] },
  sections: { model: Section, label: 'Section', search: ['name', 'code'], refs: ['programId', 'academicYearId', 'semesterId'] },
  'faculty-assignments': { model: FacultyAssignment, label: 'Faculty Assignment', refs: ['facultyId', 'departmentId', 'programId', 'academicYearId', 'semesterId', 'sectionId'] },
  'student-enrollments': { model: StudentEnrollment, label: 'Student Enrollment', refs: ['studentId', 'departmentId', 'programId', 'academicYearId', 'semesterId', 'sectionId'] }
};

const fail = (status, message) => Object.assign(new Error(message), { status });
const id = (value, field) => {
  if (!mongoose.Types.ObjectId.isValid(value)) throw fail(400, `Invalid ${field}`);
  return value;
};
const tenant = (req, body = {}) => req.user.role === 'SUPER_ADMIN' ? (body.institutionId || req.query.institutionId) : req.user.institutionId;

async function owned(model, value, institutionId, name) {
  if (!value) throw fail(400, `${name} is required`);
  id(value, name);
  const doc = await model.findOne({ _id: value, institutionId }).lean();
  if (!doc) throw fail(400, `${name} does not belong to this institution`);
  return doc;
}

async function validateRelationships(type, data, institutionId) {
  if (type === 'programs') await owned(Department, data.departmentId, institutionId, 'Department');
  if (type === 'semesters') {
    const program = await owned(Program, data.programId, institutionId, 'Program');
    const academicYear = await owned(AcademicYear, data.academicYearId, institutionId, 'Academic year');
    if (data.departmentId) {
      await owned(Department, data.departmentId, institutionId, 'Department');
      if (program.departmentId.toString() !== data.departmentId.toString()) {
        throw fail(400, 'Program does not belong to selected department');
      }
    } else if (program.departmentId) {
      data.departmentId = program.departmentId;
    }
    if (program.status !== 'ACTIVE') throw fail(400, 'Selected program is inactive');
    if (academicYear.status !== 'ACTIVE') throw fail(400, 'Selected academic year is inactive');
    if (Number(data.semesterNumber) > program.totalSemesters) throw fail(400, 'Semester number exceeds program total semesters');
    if (!Number.isInteger(Number(data.semesterNumber)) || Number(data.semesterNumber) < 1) throw fail(400, 'Semester number must be a positive whole number');
    if (data.startDate && Number.isNaN(new Date(data.startDate).getTime())) {
      throw fail(400, 'Invalid semester start date');
    }
    if (data.endDate && Number.isNaN(new Date(data.endDate).getTime())) {
      throw fail(400, 'Invalid semester end date');
    }
    if (data.startDate && data.endDate && new Date(data.startDate) >= new Date(data.endDate)) {
      throw fail(400, 'Semester start date must be before end date');
    }
    const duplicate = await Semester.exists({
      institutionId,
      programId: data.programId,
      academicYearId: data.academicYearId,
      semesterNumber: Number(data.semesterNumber),
      ...(data._id ? { _id: { $ne: data._id } } : {})
    });
    if (duplicate) throw fail(409, 'Semester number already exists for this program and academic year');
  }
  if (type === 'sections') {
    const program = await owned(Program, data.programId, institutionId, 'Program');
    await owned(AcademicYear, data.academicYearId, institutionId, 'Academic year');
    const semester = await owned(Semester, data.semesterId, institutionId, 'Semester');
    if (semester.programId.toString() !== program._id.toString()) throw fail(400, 'Semester does not belong to selected program');
  }
  if (type === 'faculty-assignments' || type === 'student-enrollments') {
    const person = await User.findOne({ _id: data[type === 'faculty-assignments' ? 'facultyId' : 'studentId'], institutionId }).select('role status departmentId').lean();
    const expectedRole = type === 'faculty-assignments' ? 'FACULTY' : 'STUDENT';
    if (!person || person.role !== expectedRole || person.status !== 'ACTIVE') throw fail(400, `Selected user must be an active institution ${expectedRole.toLowerCase()}`);
    await owned(Department, data.departmentId, institutionId, 'Department');
    const program = await owned(Program, data.programId, institutionId, 'Program');
    if (program.status !== 'ACTIVE') throw fail(400, 'Selected program is inactive');
    if (program.departmentId.toString() !== data.departmentId.toString()) throw fail(400, 'Program does not belong to selected department');
    const academicYear = await owned(AcademicYear, data.academicYearId, institutionId, 'Academic year');
    if (academicYear.status !== 'ACTIVE') throw fail(400, 'Selected academic year is inactive');
    const semester = await owned(Semester, data.semesterId, institutionId, 'Semester');
    if (semester.programId.toString() !== program._id.toString()) throw fail(400, 'Semester does not belong to selected program');
    const section = await owned(Section, data.sectionId, institutionId, 'Section');
    if (section.semesterId.toString() !== semester._id.toString()
      || section.programId.toString() !== program._id.toString()
      || section.academicYearId.toString() !== academicYear._id.toString()) {
      throw fail(400, 'Section does not belong to the selected academic scope');
    }
    if (person.departmentId && person.departmentId.toString() !== data.departmentId.toString()) throw fail(400, `${expectedRole} does not belong to selected department`);
    if (type === 'faculty-assignments' && data.subjectId) {
      const subject = await owned(Subject, data.subjectId, institutionId, 'Subject');
      if (subject.status !== 'ACTIVE') throw fail(400, 'Selected subject is inactive');
      if (
        subject.departmentId.toString() !== data.departmentId.toString()
        || subject.programId.toString() !== data.programId.toString()
        || subject.academicYearId.toString() !== data.academicYearId.toString()
        || subject.semesterId.toString() !== data.semesterId.toString()
      ) throw fail(400, 'Subject does not belong to the selected academic scope');
    }
    if (type === 'faculty-assignments') {
      const duplicate = await FacultyAssignment.exists({
        institutionId,
        facultyId: data.facultyId,
        sectionId: data.sectionId,
        subjectId: data.subjectId || null,
        status: 'ACTIVE',
        ...(data._id ? { _id: { $ne: data._id } } : {})
      });
      if (duplicate) throw fail(409, 'This faculty assignment already exists');
    }
    if (type === 'student-enrollments') {
      const duplicate = await StudentEnrollment.exists({
        institutionId,
        studentId: data.studentId,
        academicYearId: data.academicYearId,
        semesterId: data.semesterId,
        status: 'ACTIVE',
        ...(data._id ? { _id: { $ne: data._id } } : {})
      });
      if (duplicate) throw fail(409, 'Student is already actively enrolled in this academic term');
    }
  }

}

async function canonicalSubjectFields(data, institutionId) {
  if (!data.subjectId) return data;
  const subject = await Subject.findOne({ _id: data.subjectId, institutionId }).select('name code').lean();
  if (!subject) throw fail(400, 'Subject does not belong to this institution');
  return { ...data, subjectName: subject.name, subjectCode: subject.code };
}

function queryFor(req, type) {
  const query = {};
  if (req.user.role !== 'SUPER_ADMIN') query.institutionId = req.user.institutionId;
  else if (req.query.institutionId) query.institutionId = req.query.institutionId;
  const config = resources[type];
  for (const field of config.refs || []) if (req.query[field]) query[field] = id(req.query[field], field);
  if (req.query.status) query.status = req.query.status;
  if (req.query.search && config.search) query.$or = config.search.map(field => ({ [field]: { $regex: req.query.search.trim(), $options: 'i' } }));
  if (type === 'faculty-assignments' && req.user.role === 'FACULTY') query.facultyId = req.user.id;
  if (type === 'student-enrollments' && req.user.role === 'STUDENT') query.studentId = req.user.id;
  return query;
}

export const listResource = (type) => async (req, res, next) => {
  try {
    const config = resources[type];
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const query = queryFor(req, type);

    // If faculty is listing sections, scope strictly to sections assigned to this faculty member
    if (type === 'sections' && req.user.role === 'FACULTY') {
      const assignedSectionIds = await FacultyAssignment.find({
        institutionId: req.user.institutionId,
        facultyId: req.user.id,
        status: 'ACTIVE'
      }).distinct('sectionId');
      query._id = { $in: assignedSectionIds };
    }
    const populateByType = {
      programs: ['departmentId'],
      semesters: ['programId', 'academicYearId'],
      sections: ['programId', 'academicYearId', 'semesterId'],
      'faculty-assignments': ['facultyId', 'departmentId', 'programId', 'academicYearId', 'semesterId', 'sectionId', 'subjectId'],
      'student-enrollments': ['studentId', 'departmentId', 'programId', 'academicYearId', 'semesterId', 'sectionId']
    };
    let dataQuery = config.model.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit);
    for (const path of populateByType[type] || []) dataQuery = dataQuery.populate(path);
    let [data, total] = await Promise.all([
      dataQuery.lean(),
      config.model.countDocuments(query)
    ]);
    if (type === 'semesters' && data.length > 0) {
      const semesterIds = data.map((s) => s._id);
      const [sectionCounts, studentCounts] = await Promise.all([
        Section.aggregate([
          { $match: { semesterId: { $in: semesterIds } } },
          { $group: { _id: '$semesterId', count: { $sum: 1 } } }
        ]),
        StudentEnrollment.aggregate([
          { $match: { semesterId: { $in: semesterIds }, status: 'ACTIVE' } },
          { $group: { _id: '$semesterId', count: { $sum: 1 } } }
        ])
      ]);
      const secMap = new Map(sectionCounts.map((item) => [item._id.toString(), item.count]));
      const stuMap = new Map(studentCounts.map((item) => [item._id.toString(), item.count]));
      data = data.map((sem) => ({
        ...sem,
        sectionsCount: secMap.get(sem._id.toString()) || 0,
        studentsEnrolled: stuMap.get(sem._id.toString()) || 0
      }));
    }
    if (type === 'sections' && data.length > 0) {
      const sectionIds = data.map((s) => s._id);
      const studentCounts = await StudentEnrollment.aggregate([
        { $match: { sectionId: { $in: sectionIds }, status: 'ACTIVE' } },
        { $group: { _id: '$sectionId', count: { $sum: 1 } } }
      ]);
      const stuMap = new Map(studentCounts.map((item) => [item._id.toString(), item.count]));
      data = data.map((sec) => ({
        ...sec,
        enrolledCount: stuMap.get(sec._id.toString()) || 0,
        availableCapacity: Math.max((sec.capacity || 0) - (stuMap.get(sec._id.toString()) || 0), 0)
      }));
    }
    res.json({ success: true, data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
};

export const getResource = (type) => async (req, res, next) => {
  try {
    const doc = await resources[type].model.findOne({ _id: id(req.params.id, 'id'), ...queryFor(req, type) }).lean();
    if (!doc) return res.status(404).json({ success: false, message: `${resources[type].label} not found` });
    res.json({ success: true, data: doc });
  } catch (error) { next(error); }
};

export const createResource = (type) => async (req, res, next) => {
  try {
    const institutionId = tenant(req, req.body);
    if (!institutionId) throw fail(400, 'Target institution ID is required');
    id(institutionId, 'institutionId');
    if (req.user.role === 'SUPER_ADMIN' && !(await Institution.exists({ _id: institutionId }))) throw fail(400, 'Institution not found');
    const data = { ...req.body, institutionId };
    delete data._id;
    await validateRelationships(type, data, institutionId);
    if (type === 'faculty-assignments') Object.assign(data, await canonicalSubjectFields(data, institutionId));
    if (type === 'student-enrollments') {
      const section = await Section.findOne({ _id: data.sectionId, institutionId }).lean();
      if (!section) throw fail(400, 'Section not found');
      const enrolled = await StudentEnrollment.countDocuments({ institutionId, sectionId: data.sectionId, status: 'ACTIVE' });
      if (enrolled >= section.capacity) throw fail(409, 'Section capacity has been reached');
    }
    const doc = await resources[type].model.create(data);
    await logAudit({ req, institutionId, action: `CREATE_${type.toUpperCase().replaceAll('-', '_')}`, entityType: type.toUpperCase(), entityId: doc._id, metadata: {} });
    res.status(201).json({ success: true, message: `${resources[type].label} created successfully`, data: doc });
  } catch (error) { next(error); }
};

export const updateResource = (type) => async (req, res, next) => {
  try {
    const query = { _id: id(req.params.id, 'id'), ...queryFor(req, type) };
    const current = await resources[type].model.findOne(query);
    if (!current) return res.status(404).json({ success: false, message: `${resources[type].label} not found` });
    const data = { ...req.body, institutionId: current.institutionId.toString() };
    delete data._id;
    const merged = { ...current.toObject(), ...data };
    await validateRelationships(type, merged, data.institutionId);
    if (type === 'faculty-assignments') Object.assign(data, await canonicalSubjectFields(merged, data.institutionId));
    if (type === 'sections' && data.capacity !== undefined) {
      const enrolled = await StudentEnrollment.countDocuments({ institutionId: data.institutionId, sectionId: current._id, status: 'ACTIVE' });
      if (Number(data.capacity) < enrolled) throw fail(409, `Section capacity cannot be lower than its ${enrolled} active enrollments`);
    }
    Object.assign(current, data);
    await current.save();
    await logAudit({ req, institutionId: current.institutionId, action: `UPDATE_${type.toUpperCase().replaceAll('-', '_')}`, entityType: type.toUpperCase(), entityId: current._id });
    res.json({ success: true, message: `${resources[type].label} updated successfully`, data: current });
  } catch (error) { next(error); }
};

export const updateStatus = (type) => async (req, res, next) => {
  try {
    if (!['ACTIVE', 'INACTIVE'].includes(req.body.status)) throw fail(400, 'Status must be ACTIVE or INACTIVE');
    const doc = await resources[type].model.findOneAndUpdate({ _id: id(req.params.id, 'id'), ...queryFor(req, type) }, { status: req.body.status }, { new: true });
    if (!doc) return res.status(404).json({ success: false, message: `${resources[type].label} not found` });
    await logAudit({ req, institutionId: doc.institutionId, action: `${req.body.status === 'ACTIVE' ? 'ACTIVATE' : 'DEACTIVATE'}_${type.toUpperCase().replaceAll('-', '_')}`, entityType: type.toUpperCase(), entityId: doc._id });
    res.json({ success: true, data: doc });
  } catch (error) { next(error); }
};

export const deleteResource = (type) => async (req, res, next) => {
  try {
    const doc = await resources[type].model.findOneAndDelete({ _id: id(req.params.id, 'id'), ...queryFor(req, type) });
    if (!doc) return res.status(404).json({ success: false, message: `${resources[type].label} not found` });
    await logAudit({ req, institutionId: doc.institutionId, action: `DELETE_${type.toUpperCase().replaceAll('-', '_')}`, entityType: type.toUpperCase(), entityId: doc._id });
    res.json({ success: true, message: `${resources[type].label} deleted successfully` });
  } catch (error) { next(error); }
};

export const setCurrentAcademicYear = async (req, res, next) => {
  try {
    const query = { _id: id(req.params.id, 'id'), ...queryFor(req, 'academic-years') };
    const year = await AcademicYear.findOne(query);
    if (!year) return res.status(404).json({ success: false, message: 'Academic year not found' });
    await AcademicYear.updateMany({ institutionId: year.institutionId }, { isCurrent: false });
    year.isCurrent = true;
    await year.save();
    await logAudit({ req, institutionId: year.institutionId, action: 'SET_CURRENT_ACADEMIC_YEAR', entityType: 'ACADEMIC_YEAR', entityId: year._id });
    res.json({ success: true, data: year });
  } catch (error) { next(error); }
};

export const getAcademicStructure = async (req, res, next) => {
  try {
    const institutionId = req.user.role === 'SUPER_ADMIN' ? req.query.institutionId : req.user.institutionId;
    if (!institutionId) return res.json({ success: true, data: { institutions: await Institution.find({}).lean() } });
    const base = { institutionId };
    const [institution, departments, programs, academicYears, semesters, sections] = await Promise.all([
      Institution.findById(institutionId).lean(), Department.find(base).lean(), Program.find(base).lean(), AcademicYear.find(base).lean(), Semester.find(base).lean(), Section.find(base).lean()
    ]);
    const data = { institution, departments, programs, academicYears, semesters, sections };
    if (req.user.role === 'FACULTY') data.assignments = await FacultyAssignment.find({ ...base, facultyId: req.user.id }).lean();
    if (req.user.role === 'STUDENT') data.enrollments = await StudentEnrollment.find({ ...base, studentId: req.user.id }).lean();
    res.json({ success: true, data });
  } catch (error) { next(error); }
};