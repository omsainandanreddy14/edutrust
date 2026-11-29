import mongoose from 'mongoose';
import { AcademicYear } from '../models/AcademicYear.js';
import { Semester } from '../models/Semester.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { Section } from '../models/Section.js';
import { Department } from '../models/Department.js';
import { Program } from '../models/Program.js';

/**
 * Deterministically resolve the current active academic year for an institution.
 * Priority:
 * 1. isCurrent: true, status: 'ACTIVE'
 * 2. status: 'ACTIVE' sorted by startDate descending (latest)
 * 3. Any year sorted by startDate descending
 */
export const resolveCurrentAcademicYear = async (institutionId) => {
  if (!institutionId) return null;
  const instId = typeof institutionId === 'string' ? new mongoose.Types.ObjectId(institutionId) : institutionId;

  let currentYear = await AcademicYear.findOne({
    institutionId: instId,
    isCurrent: true,
    status: 'ACTIVE'
  }).lean();

  if (!currentYear) {
    currentYear = await AcademicYear.findOne({
      institutionId: instId,
      status: 'ACTIVE'
    }).sort({ startDate: -1 }).lean();
  }

  if (!currentYear) {
    currentYear = await AcademicYear.findOne({
      institutionId: instId
    }).sort({ startDate: -1 }).lean();
  }

  return currentYear;
};

/**
 * Deterministically resolve the active enrollment for a student in their current academic term.
 * If multiple active enrollments exist across academic years, the current academic year takes precedence.
 */
export const resolveStudentActiveEnrollment = async (studentId, institutionId) => {
  if (!studentId || !institutionId) return null;
  const sId = typeof studentId === 'string' ? new mongoose.Types.ObjectId(studentId) : studentId;
  const iId = typeof institutionId === 'string' ? new mongoose.Types.ObjectId(institutionId) : institutionId;

  const enrollments = await StudentEnrollment.find({
    studentId: sId,
    institutionId: iId,
    status: 'ACTIVE'
  })
    .populate('academicYearId')
    .populate('semesterId')
    .populate('sectionId')
    .populate('departmentId')
    .populate('programId')
    .lean();

  if (!enrollments || enrollments.length === 0) {
    return null;
  }

  // If only 1 enrollment, return it
  if (enrollments.length === 1) {
    return enrollments[0];
  }

  // Filter/sort by isCurrent and startDate
  const currentEnrollment = enrollments.find(e => e.academicYearId && e.academicYearId.isCurrent === true);
  if (currentEnrollment) {
    return currentEnrollment;
  }

  // Otherwise sort by startDate of academic year descending
  return enrollments.sort((a, b) => {
    const dateA = a.academicYearId?.startDate ? new Date(a.academicYearId.startDate).getTime() : 0;
    const dateB = b.academicYearId?.startDate ? new Date(b.academicYearId.startDate).getTime() : 0;
    return dateB - dateA;
  })[0];
};
