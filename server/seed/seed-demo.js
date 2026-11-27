import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import { User } from '../models/User.js';
import { Institution } from '../models/Institution.js';
import { Department } from '../models/Department.js';
import { Program } from '../models/Program.js';
import { AcademicYear } from '../models/AcademicYear.js';
import { Semester } from '../models/Semester.js';
import { Section } from '../models/Section.js';
import { FacultyAssignment } from '../models/FacultyAssignment.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { AttendanceSession } from '../models/AttendanceSession.js';
import { AttendanceRecord } from '../models/AttendanceRecord.js';
import { Assessment } from '../models/Assessment.js';
import { AssessmentResult } from '../models/AssessmentResult.js';
import { Participation } from '../models/Participation.js';
import { connectDB } from '../config/db.js';

dotenv.config({ path: '../.env' }); dotenv.config();
if (process.env.NODE_ENV === 'production') throw new Error('Demo seed is disabled in production');
if (process.env.ENABLE_DEMO_MODE !== 'true') throw new Error('Set ENABLE_DEMO_MODE=true before demo seeding');
const password = process.env.DEMO_LOGIN_PASSWORD;
if (!password || password.length < 8) throw new Error('DEMO_LOGIN_PASSWORD must be configured and at least 8 characters');
const marker = 'edutrust-demo-v1';
const emails = { SUPER_ADMIN: process.env.DEMO_SUPER_ADMIN_EMAIL || 'demo.superadmin@edutrust.local', INSTITUTION_ADMIN: process.env.DEMO_INSTITUTION_ADMIN_EMAIL || 'demo.admin@edutrust.local', FACULTY: process.env.DEMO_FACULTY_EMAIL || 'demo.faculty@edutrust.local', STUDENT: process.env.DEMO_STUDENT_EMAIL || 'demo.student@edutrust.local' };
const counts = { created: 0, reused: 0, skipped: 0 };
const remember = async (Model, query, data) => {
  const existing = await Model.findOne(query);
  if (existing) {
    if (Model === User && data.passwordHash) {
      existing.passwordHash = data.passwordHash;
      await existing.save();
    }
    counts.reused += 1;
    return existing;
  }
  const created = await Model.create(data);
  counts.created += 1;
  return created;
};
const run = async () => {
  await connectDB(); console.log(`[Demo Seed] Database: ${mongoose.connection.name}`);
  const superAdmin = await remember(User, { email: emails.SUPER_ADMIN }, { fullName: 'EduTrust Demo Super Admin', email: emails.SUPER_ADMIN, passwordHash: password, role: 'SUPER_ADMIN', institutionId: null, status: 'ACTIVE' });
  const institution = await remember(Institution, { code: 'EDUDEMO001' }, { name: 'EduTrust Demo Institution', code: 'EDUDEMO001', email: 'demo-institution@edutrust.local', status: 'ACTIVE' });
  const admin = await remember(User, { email: emails.INSTITUTION_ADMIN }, { fullName: 'EduTrust Demo Institution Admin', email: emails.INSTITUTION_ADMIN, passwordHash: password, role: 'INSTITUTION_ADMIN', institutionId: institution._id, status: 'ACTIVE' });
  const department = await remember(Department, { institutionId: institution._id, code: 'DEMO-CS' }, { institutionId: institution._id, name: 'Demo Computer Science', normalizedName: 'demo computer science', code: 'DEMO-CS', status: 'ACTIVE' });
  const program = await remember(Program, { institutionId: institution._id, code: 'DEMO-BTECH' }, { institutionId: institution._id, departmentId: department._id, name: 'Demo B.Tech Computer Science', code: 'DEMO-BTECH', degreeType: 'BTECH', durationYears: 4, totalSemesters: 8 });
  const year = await remember(AcademicYear, { institutionId: institution._id, name: 'Demo 2026-27' }, { institutionId: institution._id, name: 'Demo 2026-27', startDate: '2026-07-01', endDate: '2027-06-30', isCurrent: true });
  const semester = await remember(Semester, { institutionId: institution._id, programId: program._id, academicYearId: year._id, semesterNumber: 1 }, { institutionId: institution._id, programId: program._id, academicYearId: year._id, semesterNumber: 1, name: 'Demo Semester 1' });
  const section = await remember(Section, { institutionId: institution._id, semesterId: semester._id, code: 'DEMO-A' }, { institutionId: institution._id, programId: program._id, academicYearId: year._id, semesterId: semester._id, name: 'Demo Section A', code: 'DEMO-A', capacity: 40 });
  const faculty = await remember(User, { email: emails.FACULTY }, { fullName: 'EduTrust Demo Faculty', email: emails.FACULTY, passwordHash: password, role: 'FACULTY', institutionId: institution._id, departmentId: department._id, status: 'ACTIVE' });
  const student = await remember(User, { email: emails.STUDENT }, { fullName: 'EduTrust Demo Student', email: emails.STUDENT, passwordHash: password, role: 'STUDENT', institutionId: institution._id, departmentId: department._id, status: 'ACTIVE' });
  const assignment = await remember(FacultyAssignment, { institutionId: institution._id, facultyId: faculty._id, sectionId: section._id, semesterId: semester._id }, { institutionId: institution._id, facultyId: faculty._id, departmentId: department._id, programId: program._id, academicYearId: year._id, semesterId: semester._id, sectionId: section._id, subjectName: 'Demo Academic Foundations', subjectCode: 'DEMO101', status: 'ACTIVE' });
  const enrollment = await remember(StudentEnrollment, { institutionId: institution._id, studentId: student._id, academicYearId: year._id, semesterId: semester._id }, { institutionId: institution._id, studentId: student._id, departmentId: department._id, programId: program._id, academicYearId: year._id, semesterId: semester._id, sectionId: section._id, rollNumber: 'DEMO001', enrollmentNumber: 'EDUDEMO001-001', status: 'ACTIVE' });
  const session = await remember(AttendanceSession, { institutionId: institution._id, facultyAssignmentId: assignment._id, topic: 'Demo attendance' }, { institutionId: institution._id, facultyAssignmentId: assignment._id, date: new Date(), type: 'LECTURE', topic: 'Demo attendance', status: 'CLOSED' });
  await remember(AttendanceRecord, { sessionId: session._id, enrollmentId: enrollment._id }, { institutionId: institution._id, sessionId: session._id, enrollmentId: enrollment._id, status: 'PRESENT' });
  const assessment = await remember(Assessment, { institutionId: institution._id, facultyAssignmentId: assignment._id, title: 'Demo Assessment' }, { institutionId: institution._id, facultyAssignmentId: assignment._id, title: 'Demo Assessment', description: 'Synthetic demo assessment', type: 'QUIZ', maxMarks: 100, passingMarks: 40, assessmentDate: new Date(), status: 'PUBLISHED', publishedAt: new Date(), publishedBy: faculty._id });
  await remember(AssessmentResult, { assessmentId: assessment._id, enrollmentId: enrollment._id }, { institutionId: institution._id, assessmentId: assessment._id, enrollmentId: enrollment._id, marks: 88, grade: 'A', status: 'PUBLISHED', createdBy: faculty._id, publishedBy: faculty._id, publishedAt: new Date() });
  await remember(Participation, { institutionId: institution._id, enrollmentId: enrollment._id, facultyAssignmentId: assignment._id, description: 'Demo participation' }, { institutionId: institution._id, enrollmentId: enrollment._id, facultyAssignmentId: assignment._id, createdBy: faculty._id, date: new Date(), activityType: 'PRESENTATION', description: 'Demo participation', score: 92 });
  console.log(JSON.stringify({ marker, accounts: emails, institution: institution.code, counts })); await mongoose.disconnect();
};
run().catch(async error => { console.error(`[Demo Seed Error] ${error.message}`); await mongoose.disconnect(); process.exitCode = 1; });
