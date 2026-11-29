import mongoose from 'mongoose';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { Institution } from '../models/Institution.js';
import { Department } from '../models/Department.js';
import { Program } from '../models/Program.js';
import { AcademicYear } from '../models/AcademicYear.js';
import { Semester } from '../models/Semester.js';
import { Section } from '../models/Section.js';
import { Subject } from '../models/Subject.js';
import { FacultyAssignment } from '../models/FacultyAssignment.js';
import { StudentEnrollment } from '../models/StudentEnrollment.js';
import { AttendanceSession } from '../models/AttendanceSession.js';
import { AttendanceRecord } from '../models/AttendanceRecord.js';
import { Assessment } from '../models/Assessment.js';
import { AssessmentResult } from '../models/AssessmentResult.js';
import { validateDatabaseUri } from '../utils/dbSecurity.js';

dotenv.config({ path: '../.env' });
dotenv.config();

// Safety: Disallow running against production
if (process.env.NODE_ENV === 'production') {
  console.error('[Error] Refusing to run synthetic risk data generator in production environment!');
  process.exit(1);
}

// Configurable database target (defaults to dedicated edutrust_risk_dev unless specified)
const targetUri = process.env.RISK_MONGODB_URI ||
  (process.env.USE_APP_DB === 'true' ? process.env.MONGODB_URI : 'mongodb://127.0.0.1:27017/edutrust_risk_dev');

// Enforce parsed URI validation against strict allowlist (Audit Item 16)
validateDatabaseUri(targetUri);

// Deterministic Pseudo-Random Number Generator (Mulberry32)
function createPrng(seed = 0x4d595249) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const prng = createPrng(123456789);

export const runRiskDataSeed = async () => {
  console.log(`\n=======================================================`);
  console.log(`EDUTRUST SYNTHETIC ACADEMIC DATA GENERATOR (PHASE 1)`);
  console.log(`Connecting to: ${targetUri}`);
  console.log(`=======================================================\n`);

  await mongoose.connect(targetUri);
  console.log(`[Database Connected] Database name: ${mongoose.connection.name}`);

  const defaultPassword = process.env.LOCAL_DEV_SEED_PASSWORD || process.env.DEMO_LOGIN_PASSWORD || 'MyEduTrust@123';
  // Note: User.pre('save') automatically hashes passwordHash if modified, so pass plaintext directly to avoid double hashing
  const passwordHash = defaultPassword;

  // Helper for idempotent creation
  const getOrCreate = async (Model, query, data) => {
    let doc = await Model.findOne(query);
    if (!doc) {
      doc = await Model.create(data);
    }
    return doc;
  };

  // 1. Create 2 Institutions
  console.log('[Seed] Setting up 2 test institutions...');
  const instA = await getOrCreate(Institution, { code: 'RISK_ALPHA' }, {
    name: 'EduTrust Risk University Alpha',
    code: 'RISK_ALPHA',
    email: 'contact@alpha.risk.edutrust.local',
    phone: '+1-555-0101',
    address: '100 Innovation Way',
    city: 'Boston',
    state: 'MA',
    country: 'USA',
    status: 'ACTIVE'
  });

  const instB = await getOrCreate(Institution, { code: 'RISK_BETA' }, {
    name: 'EduTrust Risk Institute Beta',
    code: 'RISK_BETA',
    email: 'contact@beta.risk.edutrust.local',
    phone: '+1-555-0102',
    address: '200 Science Park',
    city: 'San Jose',
    state: 'CA',
    country: 'USA',
    status: 'ACTIVE'
  });

  // Clean synthetic attendance sessions, records, assessments, results for RISK_ALPHA and RISK_BETA to ensure exact reproducible fixture state
  await AttendanceRecord.deleteMany({ institutionId: { $in: [instA._id, instB._id] } });
  await AttendanceSession.deleteMany({ institutionId: { $in: [instA._id, instB._id] } });
  await AssessmentResult.deleteMany({ institutionId: { $in: [instA._id, instB._id] } });
  await Assessment.deleteMany({ institutionId: { $in: [instA._id, instB._id] } });

  // Institution Admins
  const adminA = await getOrCreate(User, { email: 'admin@alpha.risk.edutrust.local' }, {
    fullName: 'Alpha Risk Institution Admin',
    email: 'admin@alpha.risk.edutrust.local',
    passwordHash,
    role: 'INSTITUTION_ADMIN',
    institutionId: instA._id,
    status: 'ACTIVE'
  });

  const adminB = await getOrCreate(User, { email: 'admin@beta.risk.edutrust.local' }, {
    fullName: 'Beta Risk Institution Admin',
    email: 'admin@beta.risk.edutrust.local',
    passwordHash,
    role: 'INSTITUTION_ADMIN',
    institutionId: instB._id,
    status: 'ACTIVE'
  });

  // 2. Create 4 Departments (2 per institution)
  console.log('[Seed] Setting up 4 departments...');
  const deptCSE = await getOrCreate(Department, { institutionId: instA._id, code: 'RISK_CSE' }, {
    institutionId: instA._id,
    name: 'Computer Science and Engineering',
    normalizedName: 'computer science and engineering',
    code: 'RISK_CSE',
    status: 'ACTIVE'
  });

  const deptIT = await getOrCreate(Department, { institutionId: instA._id, code: 'RISK_IT' }, {
    institutionId: instA._id,
    name: 'Information Technology',
    normalizedName: 'information technology',
    code: 'RISK_IT',
    status: 'ACTIVE'
  });

  const deptECE = await getOrCreate(Department, { institutionId: instB._id, code: 'RISK_ECE' }, {
    institutionId: instB._id,
    name: 'Electronics and Communication Engineering',
    normalizedName: 'electronics and communication engineering',
    code: 'RISK_ECE',
    status: 'ACTIVE'
  });

  const deptME = await getOrCreate(Department, { institutionId: instB._id, code: 'RISK_ME' }, {
    institutionId: instB._id,
    name: 'Mechanical Engineering',
    normalizedName: 'mechanical engineering',
    code: 'RISK_ME',
    status: 'ACTIVE'
  });

  const allDepts = [
    { inst: instA, dept: deptCSE, prefix: 'CSE', progName: 'B.Tech Computer Science' },
    { inst: instA, dept: deptIT, prefix: 'IT', progName: 'B.Tech Information Technology' },
    { inst: instB, dept: deptECE, prefix: 'ECE', progName: 'B.Tech Electronics & Comm' },
    { inst: instB, dept: deptME, prefix: 'ME', progName: 'B.Tech Mechanical Engineering' }
  ];

  // 3. Academic Structure per department (Academic Year, Program, 2 Semesters, Sections)
  console.log('[Seed] Setting up academic structures (Programs, Academic Years, Semesters, Sections)...');
  const contextList = [];

  for (const item of allDepts) {
    const year = await getOrCreate(AcademicYear, { institutionId: item.inst._id, name: '2026-27' }, {
      institutionId: item.inst._id,
      name: '2026-27',
      startDate: new Date('2026-07-01'),
      endDate: new Date('2027-06-30'),
      isCurrent: true
    });

    const prog = await getOrCreate(Program, { institutionId: item.inst._id, code: `PROG_${item.prefix}` }, {
      institutionId: item.inst._id,
      departmentId: item.dept._id,
      name: item.progName,
      code: `PROG_${item.prefix}`,
      degreeType: 'BTECH',
      durationYears: 4,
      totalSemesters: 8
    });

    // 2 Semesters per program
    const sem1 = await getOrCreate(Semester, { institutionId: item.inst._id, programId: prog._id, semesterNumber: 1 }, {
      institutionId: item.inst._id,
      programId: prog._id,
      academicYearId: year._id,
      semesterNumber: 1,
      name: `${item.prefix} Semester 1`
    });

    const sem2 = await getOrCreate(Semester, { institutionId: item.inst._id, programId: prog._id, semesterNumber: 2 }, {
      institutionId: item.inst._id,
      programId: prog._id,
      academicYearId: year._id,
      semesterNumber: 2,
      name: `${item.prefix} Semester 2`
    });

    const sectionA = await getOrCreate(Section, { institutionId: item.inst._id, semesterId: sem1._id, code: `SEC_${item.prefix}_1A` }, {
      institutionId: item.inst._id,
      programId: prog._id,
      academicYearId: year._id,
      semesterId: sem1._id,
      name: `Section A`,
      code: `SEC_${item.prefix}_1A`,
      capacity: 60
    });

    contextList.push({
      ...item,
      year,
      prog,
      sem1,
      sem2,
      sectionA
    });
  }

  // 4. Create ~10 Faculty Members across institutions
  console.log('[Seed] Setting up 10 faculty members...');
  const facultyMembers = [];
  const facultyNames = [
    { name: 'Dr. Aris Thorne', email: 'faculty.thorne@alpha.risk.edutrust.local', deptIndex: 0 },
    { name: 'Prof. Maya Lin', email: 'faculty.lin@alpha.risk.edutrust.local', deptIndex: 0 },
    { name: 'Dr. Samuel Vance', email: 'faculty.vance@alpha.risk.edutrust.local', deptIndex: 1 },
    { name: 'Dr. Elena Rostova', email: 'faculty.rostova@alpha.risk.edutrust.local', deptIndex: 1 },
    { name: 'Prof. Kenji Sato', email: 'faculty.sato@alpha.risk.edutrust.local', deptIndex: 0 },
    { name: 'Dr. Clara Oswald', email: 'faculty.oswald@beta.risk.edutrust.local', deptIndex: 2 },
    { name: 'Prof. Lucas Meyer', email: 'faculty.meyer@beta.risk.edutrust.local', deptIndex: 2 },
    { name: 'Dr. Fatima Zahra', email: 'faculty.zahra@beta.risk.edutrust.local', deptIndex: 3 },
    { name: 'Prof. Marcus Brody', email: 'faculty.brody@beta.risk.edutrust.local', deptIndex: 3 },
    { name: 'Dr. Rachel Green', email: 'faculty.green@beta.risk.edutrust.local', deptIndex: 2 }
  ];

  for (const fn of facultyNames) {
    const ctx = contextList[fn.deptIndex];
    let user = await User.findOne({ email: fn.email });
    if (!user) {
      user = await User.create({
        fullName: fn.name,
        email: fn.email,
        passwordHash,
        role: 'FACULTY',
        institutionId: ctx.inst._id,
        departmentId: ctx.dept._id,
        status: 'ACTIVE'
      });
    }
    facultyMembers.push({ user, ctx });
  }

  // 5. Create ~5 Subjects & FacultyAssignments per Department Section
  console.log('[Seed] Setting up 5 subjects and assignments per section...');
  const subjectDefinitions = {
    CSE: [
      { code: 'CS101', name: 'Data Structures and Algorithms', credits: 4 },
      { code: 'CS102', name: 'Database Management Systems', credits: 4 },
      { code: 'CS103', name: 'Computer Networks', credits: 3 },
      { code: 'CS104', name: 'Operating Systems', credits: 4 },
      { code: 'CS105', name: 'Web Application Engineering', credits: 3 }
    ],
    IT: [
      { code: 'IT101', name: 'Object Oriented Programming with Java', credits: 4 },
      { code: 'IT102', name: 'Software Engineering & Agile', credits: 3 },
      { code: 'IT103', name: 'Cloud Infrastructure & DevOps', credits: 4 },
      { code: 'IT104', name: 'Network Security Fundamentals', credits: 3 },
      { code: 'IT105', name: 'Mobile App Development', credits: 3 }
    ],
    ECE: [
      { code: 'EC101', name: 'Digital Signal Processing', credits: 4 },
      { code: 'EC102', name: 'Microprocessors and Microcontrollers', credits: 4 },
      { code: 'EC103', name: 'VLSI Circuit Design', credits: 4 },
      { code: 'EC104', name: 'Analog Electronic Circuits', credits: 3 },
      { code: 'EC105', name: 'Wireless Communication Systems', credits: 3 }
    ],
    ME: [
      { code: 'ME101', name: 'Thermodynamics & Heat Transfer', credits: 4 },
      { code: 'ME102', name: 'Fluid Mechanics & Machinery', credits: 4 },
      { code: 'ME103', name: 'Kinematics and Dynamics of Machines', credits: 4 },
      { code: 'ME104', name: 'Computer Aided Design (CAD)', credits: 3 },
      { code: 'ME105', name: 'Manufacturing Processes', credits: 3 }
    ]
  };

  const sectionAssignments = [];

  for (let d = 0; d < contextList.length; d++) {
    const ctx = contextList[d];
    const subDefs = subjectDefinitions[ctx.prefix];
    const deptFaculties = facultyMembers.filter(f => f.ctx.prefix === ctx.prefix);

    for (let sIdx = 0; sIdx < subDefs.length; sIdx++) {
      const sDef = subDefs[sIdx];
      const subject = await getOrCreate(Subject, {
        institutionId: ctx.inst._id,
        programId: ctx.prog._id,
        academicYearId: ctx.year._id,
        semesterId: ctx.sem1._id,
        code: sDef.code
      }, {
        institutionId: ctx.inst._id,
        departmentId: ctx.dept._id,
        programId: ctx.prog._id,
        academicYearId: ctx.year._id,
        semesterId: ctx.sem1._id,
        code: sDef.code,
        name: sDef.name,
        credits: sDef.credits,
        type: 'CORE',
        status: 'ACTIVE'
      });

      const assignedFaculty = deptFaculties[sIdx % deptFaculties.length].user;

      const assignment = await getOrCreate(FacultyAssignment, {
        institutionId: ctx.inst._id,
        sectionId: ctx.sectionA._id,
        subjectId: subject._id
      }, {
        institutionId: ctx.inst._id,
        facultyId: assignedFaculty._id,
        departmentId: ctx.dept._id,
        programId: ctx.prog._id,
        academicYearId: ctx.year._id,
        semesterId: ctx.sem1._id,
        sectionId: ctx.sectionA._id,
        subjectId: subject._id,
        subjectName: subject.name,
        subjectCode: subject.code,
        teachingHours: 4,
        assignmentType: 'SUBJECT',
        status: 'ACTIVE'
      });

      sectionAssignments.push({
        ctx,
        subject,
        assignment,
        faculty: assignedFaculty
      });
    }
  }

  // 6. Create 100 Students with Realistic Profiles
  console.log('[Seed] Setting up 100 students and active enrollments...');
  // Distribution:
  // - 40 Regular students (85-100% attendance) -> indices 0-39
  // - 30 Moderate-risk (70-84% attendance)     -> indices 40-69
  // - 20 High-risk (40-69% attendance)          -> indices 70-89
  // - 10 Declining trend                        -> indices 90-99
  // Edge cases mapped:
  //   Indices 36-37: Regular overall attendance, but subject-specific shortage in 1 subject
  //   Indices 38-39: High attendance (92%) but low academic marks (< 35%)
  //   Indices 88-89: Low attendance (< 60%) but high academic marks (> 80%)
  //   Indices 98-99: Insufficient data (< 2 attendance sessions recorded)

  const studentEnrollments = [];

  for (let i = 0; i < 100; i++) {
    // Distribute across the 4 department sections (25 students each)
    const ctxIndex = Math.floor(i / 25);
    const ctx = contextList[ctxIndex];
    const rollNum = `${ctx.prefix}-${String(i + 1).padStart(3, '0')}`;
    const instDomain = ctx.inst.code.toLowerCase().replace('risk_', '');
    const email = `student.risk.${i + 1}@${instDomain}.risk.edutrust.local`;

    let profileType;
    if (i < 40) profileType = 'REGULAR';
    else if (i < 70) profileType = 'MODERATE';
    else if (i < 90) profileType = 'HIGH';
    else profileType = 'DECLINING';

    let user = await User.findOne({ email });
    if (!user) {
      user = await User.create({
        fullName: `Synthetic Student ${i + 1}`,
        email,
        passwordHash,
        role: 'STUDENT',
        institutionId: ctx.inst._id,
        departmentId: ctx.dept._id,
        registrationNumber: `REG-${rollNum}`,
        status: 'ACTIVE'
      });
    }

    const enrollment = await getOrCreate(StudentEnrollment, {
      institutionId: ctx.inst._id,
      studentId: user._id,
      semesterId: ctx.sem1._id
    }, {
      institutionId: ctx.inst._id,
      studentId: user._id,
      departmentId: ctx.dept._id,
      programId: ctx.prog._id,
      academicYearId: ctx.year._id,
      semesterId: ctx.sem1._id,
      sectionId: ctx.sectionA._id,
      rollNumber: rollNum,
      enrollmentNumber: `ENR-${ctx.inst.code}-${rollNum}`,
      status: 'ACTIVE'
    });

    studentEnrollments.push({
      index: i,
      user,
      enrollment,
      ctx,
      profileType
    });
  }

  // 7. Generate 8 Weeks of Historical Attendance Sessions (approx 24 sessions per assignment)
  console.log('[Seed] Generating 8 weeks of historical attendance sessions and student records...');
  const baseDate = new Date();
  baseDate.setHours(10, 0, 0, 0);

  // We generate 24 class dates spanning the last 8 weeks (3 sessions per week: Mon, Wed, Fri)
  const sessionDates = [];
  for (let w = 7; w >= 0; w--) {
    for (let dayOffset of [4, 2, 0]) {
      const d = new Date(baseDate.getTime() - ((w * 7 + dayOffset) * 24 * 60 * 60 * 1000));
      sessionDates.push(d);
    }
  }

  let totalSessionsCreated = 0;
  let totalRecordsCreated = 0;

  for (const sa of sectionAssignments) {
    const sectionStudents = studentEnrollments.filter(se =>
      String(se.ctx.sectionA._id) === String(sa.assignment.sectionId)
    );

    for (let sIdx = 0; sIdx < sessionDates.length; sIdx++) {
      const sDate = sessionDates[sIdx];
      const isLateInTerm = sIdx >= 14; // second half (weeks 5-8)

      const session = await getOrCreate(AttendanceSession, {
        institutionId: sa.ctx.inst._id,
        facultyAssignmentId: sa.assignment._id,
        date: sDate
      }, {
        institutionId: sa.ctx.inst._id,
        facultyAssignmentId: sa.assignment._id,
        date: sDate,
        type: sIdx % 4 === 3 ? 'LAB' : 'LECTURE',
        topic: `${sa.subject.name} - Lecture ${sIdx + 1}`,
        status: 'CLOSED'
      });
      totalSessionsCreated++;

      // Create attendance records for each student in the section
      for (const se of sectionStudents) {
        // Check if student is an edge case with insufficient records
        // Student 99 (index 98): 0 sessions recorded (newly admitted)
        // Student 100 (index 99): 1 session recorded total
        if (se.index === 98) continue;
        if (se.index === 99 && (sIdx > 0 || sa.subject.code !== 'ME101')) continue;

        let targetPresenceProb;
        if (se.profileType === 'REGULAR') {
          // If edge case of subject shortage for subject index 0
          if ((se.index === 36 || se.index === 37) && sa.subject.code.endsWith('101')) {
            targetPresenceProb = 0.60; // Shortage in this specific subject
          } else {
            targetPresenceProb = 0.92; // 85-100%
          }
        } else if (se.profileType === 'MODERATE') {
          targetPresenceProb = 0.76;   // 70-84%
        } else if (se.profileType === 'HIGH') {
          targetPresenceProb = 0.52;   // 40-69%
        } else {
          // DECLINING: good in weeks 1-4, poor in weeks 5-8
          targetPresenceProb = isLateInTerm ? 0.38 : 0.94;
        }

        // Consecutive absence pattern for high-risk students in recent sessions
        let status;
        if (se.profileType === 'HIGH' && sIdx >= sessionDates.length - 3) {
          status = 'ABSENT'; // Force recent 3-session streak
        } else {
          const rand = prng();
          if (rand < targetPresenceProb) {
            status = prng() < 0.08 ? 'LATE' : 'PRESENT';
          } else {
            status = prng() < 0.05 ? 'EXCUSED' : 'ABSENT';
          }
        }

        const existingRecord = await AttendanceRecord.findOne({
          sessionId: session._id,
          enrollmentId: se.enrollment._id
        });

        if (!existingRecord) {
          await AttendanceRecord.create({
            institutionId: sa.ctx.inst._id,
            sessionId: session._id,
            enrollmentId: se.enrollment._id,
            status,
            note: status === 'EXCUSED' ? 'Medical excuse approved' : ''
          });
          totalRecordsCreated++;
        }
      }
    }
  }

  // 8. Generate 3 Assessments & Results per Subject
  console.log('[Seed] Setting up 3 assessments per subject and student results...');
  const assessmentTemplates = [
    { title: 'Continuous Assessment Quiz 1', type: 'QUIZ', maxMarks: 20, passingMarks: 8, daysAgo: 45 },
    { title: 'Mid-Semester Examination', type: 'MIDTERM', maxMarks: 50, passingMarks: 20, daysAgo: 25 },
    { title: 'Practical Project Assessment', type: 'PROJECT', maxMarks: 30, passingMarks: 12, daysAgo: 7 }
  ];

  let totalAssessmentsCreated = 0;
  let totalResultsCreated = 0;

  for (const sa of sectionAssignments) {
    const sectionStudents = studentEnrollments.filter(se =>
      String(se.ctx.sectionA._id) === String(sa.assignment.sectionId)
    );

    for (let aIdx = 0; aIdx < assessmentTemplates.length; aIdx++) {
      const tmpl = assessmentTemplates[aIdx];
      const aDate = new Date(baseDate.getTime() - (tmpl.daysAgo * 24 * 60 * 60 * 1000));

      const assessment = await getOrCreate(Assessment, {
        institutionId: sa.ctx.inst._id,
        facultyAssignmentId: sa.assignment._id,
        title: `${sa.subject.code} - ${tmpl.title}`
      }, {
        institutionId: sa.ctx.inst._id,
        facultyAssignmentId: sa.assignment._id,
        title: `${sa.subject.code} - ${tmpl.title}`,
        description: `Assessment for ${sa.subject.name}`,
        type: tmpl.type,
        maxMarks: tmpl.maxMarks,
        passingMarks: tmpl.passingMarks,
        assessmentDate: aDate,
        status: 'PUBLISHED',
        publishedAt: aDate,
        publishedBy: sa.faculty._id
      });
      totalAssessmentsCreated++;

      for (const se of sectionStudents) {
        // Insufficient data students have 0 assessments
        if (se.index === 98 || se.index === 99) {
          continue;
        }

        // Academic performance based on profile
        let scorePct;
        if (se.index === 38 || se.index === 39) {
          // Edge case: good attendance, but poor marks
          scorePct = 0.32;
        } else if (se.index === 88 || se.index === 89) {
          // Edge case: poor attendance, but good marks
          scorePct = 0.86;
        } else if (se.profileType === 'REGULAR') {
          scorePct = 0.70 + (prng() * 0.25); // 70-95%
        } else if (se.profileType === 'MODERATE') {
          scorePct = 0.50 + (prng() * 0.25); // 50-75%
        } else if (se.profileType === 'HIGH') {
          scorePct = 0.25 + (prng() * 0.25); // 25-50%
        } else {
          // Declining: starts good (75%), drops in recent assessments (40%)
          scorePct = aIdx === 0 ? 0.78 : (aIdx === 1 ? 0.55 : 0.38);
        }

        const rawMarks = Math.round(tmpl.maxMarks * scorePct);
        const marks = Math.min(tmpl.maxMarks, Math.max(0, rawMarks));
        const grade = marks >= tmpl.maxMarks * 0.85 ? 'A'
          : marks >= tmpl.maxMarks * 0.70 ? 'B'
          : marks >= tmpl.maxMarks * 0.50 ? 'C'
          : marks >= tmpl.passingMarks ? 'D'
          : 'F';

        const existingResult = await AssessmentResult.findOne({
          assessmentId: assessment._id,
          enrollmentId: se.enrollment._id
        });

        if (!existingResult) {
          await AssessmentResult.create({
            institutionId: sa.ctx.inst._id,
            assessmentId: assessment._id,
            enrollmentId: se.enrollment._id,
            marks,
            grade,
            feedback: marks < tmpl.passingMarks ? 'Academic counseling advised' : 'Satisfactory progress',
            status: 'PUBLISHED',
            createdBy: sa.faculty._id,
            publishedBy: sa.faculty._id,
            publishedAt: aDate
          });
          totalResultsCreated++;
        }
      }
    }
  }

  console.log(`\n=======================================================`);
  console.log(`SYNTHETIC RISK SEED COMPLETE!`);
  console.log(`-------------------------------------------------------`);
  console.log(`Institutions:         2 (RISK_ALPHA, RISK_BETA)`);
  console.log(`Departments:          4 (CSE, IT, ECE, ME)`);
  console.log(`Faculty Members:      ${facultyMembers.length}`);
  console.log(`Students Enrolled:    ${studentEnrollments.length}`);
  console.log(`Section Assignments:  ${sectionAssignments.length}`);
  console.log(`Attendance Sessions:  ${totalSessionsCreated}`);
  console.log(`Attendance Records:   ${totalRecordsCreated} records`);
  console.log(`Assessments Created:  ${totalAssessmentsCreated}`);
  console.log(`Assessment Results:   ${totalResultsCreated} results`);
  console.log(`Database Populated:   ${mongoose.connection.name}`);
  console.log(`=======================================================\n`);

  return {
    institutions: [instA, instB],
    departments: allDepts.map(d => d.dept),
    facultyCount: facultyMembers.length,
    studentCount: studentEnrollments.length,
    sessionsCount: totalSessionsCreated,
    recordsCount: totalRecordsCreated
  };
};

// Auto-run if executed as script directly
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('seed-risk-data.js')) {
  runRiskDataSeed()
    .then(async () => {
      await mongoose.disconnect();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[Risk Seed Error]', err);
      await mongoose.disconnect();
      process.exit(1);
    });
}
