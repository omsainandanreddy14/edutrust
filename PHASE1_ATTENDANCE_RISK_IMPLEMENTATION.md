# EduTrust Phase 1: Attendance Risk Prediction & Academic Early Warning Module

## 1. Phase 1 Objective

Phase 1 establishes a comprehensive, secure, and reproducible rule-based attendance and academic risk analysis backend for the EduTrust multi-institution higher educational platform.

This phase accomplishes:
1. **Realistic Synthetic Academic Data Generation**: Generates 100 students across 2 institutions, 4 departments, 2 semesters, 10 faculty members, 20 section assignments, 480 attendance sessions, 11,780 attendance records, 60 assessments, and 1,470 assessment results with reproducible PRNG profiles (Regular, Moderate-risk, High-risk, Declining, and boundary edge cases).
2. **Attendance & Academic Feature Extraction Service**: Extracts overall attendance, subject-wise attendance, consecutive absence streaks, 14-day rolling trend analysis, normalized academic marks, and data sufficiency indicators.
3. **Attendance Recovery Calculator**: Implements the mathematical recovery formula to calculate the exact number of upcoming consecutive classes a student must attend to restore their attendance to benchmark.
4. **Rule-Based Risk Prediction Engine**: Evaluates extracted features against configurable weighted rules (30-pt overall shortage, 20-pt subject shortage, 20-pt consecutive absences, 15-pt attendance drop, 15-pt academic difficulty) to classify student risk as `LOW`, `MEDIUM`, `HIGH`, or `INSUFFICIENT_DATA`.
5. **Persistent Risk Model & Secure REST APIs**: Provides role-based and multi-tenant isolated APIs for evaluating students, querying paginated risk assessments, viewing dashboard summaries, and allowing students to inspect their personal risk evaluations.

---

## 2. Existing Project Architecture & Integration

EduTrust is built upon:
- **Backend**: Node.js & Express (ES Modules) with Helmet, Cookie-Parser, CORS, and Express-Rate-Limit.
- **Database**: MongoDB with Mongoose ODM.
- **Authentication**: JWT authentication with HTTP-only cookies and Bearer token headers.
- **Multi-Tenant Scoping**: All non-SuperAdmin data operations strictly derive `institutionId` from the authenticated user token (`req.user.institutionId`), never trusting client-supplied parameters.

### Data Flow Diagram

```mermaid
flowchart TD
    subgraph Client["Frontend / API Consumer"]
        StaffReq["Staff Request (Admin / Faculty)"]
        StudentReq["Student Request (/api/risk/me)"]
    end

    subgraph Auth["Middleware Layer"]
        AuthCheck["requireAuth (Token Verification)"]
        RoleCheck["requireRole & Tenant Scoping"]
    end

    subgraph Controller["Risk Controller"]
        EvalHandler["evaluateSingleStudent / evaluateAllStudents"]
        QueryHandler["getStudentsRiskList / getStudentRiskDetails / getRiskDashboard"]
    end

    subgraph Services["Core Risk Engine Services"]
        FeatureExtractor["riskFeature.service.js (Extract Features)"]
        RecoveryCalc["attendanceRecovery.service.js (Formula Recovery)"]
        RiskEngine["riskEngine.service.js (Weighted Rule Engine)"]
    end

    subgraph DB["MongoDB Collections"]
        StudentRecord["AttendanceRecord & Sessions"]
        AssessRecord["AssessmentResult & Assessments"]
        RiskCollection["StudentRisk (Persistent Upsert)"]
    end

    StaffReq --> AuthCheck
    StudentReq --> AuthCheck
    AuthCheck --> RoleCheck
    RoleCheck --> EvalHandler
    RoleCheck --> QueryHandler
    EvalHandler --> FeatureExtractor
    FeatureExtractor --> StudentRecord
    FeatureExtractor --> AssessRecord
    FeatureExtractor --> RecoveryCalc
    FeatureExtractor --> RiskEngine
    RiskEngine --> RiskCollection
    QueryHandler --> RiskCollection
```

---

## 3. Files Created and Modified

### Created Files
- `server/models/StudentRisk.js` — Mongoose schema for persistent risk evaluations with multi-tenant compound indexes.
- `server/services/attendanceRecovery.service.js` — Reusable attendance recovery calculation service with edge-case handling.
- `server/services/riskFeature.service.js` — Feature extraction service computing overall attendance, subject breakdown, streaks, trend analysis, and academic averages.
- `server/services/riskEngine.service.js` — Configurable weighted rule engine with explainability and recommendation generation.
- `server/controllers/risk.controller.js` — REST API controllers with RBAC, tenant isolation, and audit logging.
- `server/routes/risk.routes.js` — Express router mounting all risk endpoints with role middleware.
- `server/seed/seed-risk-data.js` — Deterministic synthetic academic data generator.
- `server/tests/riskPrediction.test.js` — Unit and integration test suite covering 24 test cases.
- `PHASE1_ATTENDANCE_RISK_IMPLEMENTATION.md` — Complete module documentation.

### Modified Files
- `server/app.js` — Registered `/api/risk` routes.
- `server/package.json` — Added npm scripts `seed:risk` and `test:risk`.

---

## 4. Database Schema Details (`StudentRisk`)

```javascript
{
  institutionId: ObjectId (ref: 'Institution', required, indexed),
  studentId: ObjectId (ref: 'User', required, indexed),
  enrollmentId: ObjectId (ref: 'StudentEnrollment', required),
  departmentId: ObjectId (ref: 'Department'),
  programId: ObjectId (ref: 'Program'),
  academicYearId: ObjectId (ref: 'AcademicYear'),
  semesterId: ObjectId (ref: 'Semester'),
  sectionId: ObjectId (ref: 'Section'),
  overallAttendance: {
    totalClasses: Number,
    attendedClasses: Number,
    absentClasses: Number,
    excusedClasses: Number,
    percentage: Number (0-100)
  },
  subjectWiseAttendance: [{
    subjectId: ObjectId,
    subjectCode: String,
    subjectName: String,
    facultyAssignmentId: ObjectId,
    totalClasses: Number,
    attendedClasses: Number,
    absentClasses: Number,
    percentage: Number,
    belowThreshold: Boolean
  }],
  lowestSubjectAttendance: Number,
  subjectsBelowThresholdCount: Number,
  consecutiveAbsences: {
    currentStreak: Number,
    maxStreak: Number,
    hasRepeatedAbsences: Boolean
  },
  attendanceTrend: {
    recentPercentage: Number,
    previousPercentage: Number,
    declinePercentagePoints: Number,
    trend: 'IMPROVING' | 'STABLE' | 'DECLINING' | 'INSUFFICIENT_DATA',
    weeklyPercentages: [{ week: Number, percentage: Number, totalClasses: Number }]
  },
  academicPerformance: {
    averageMarks: Number,
    recentAverageMarks: Number,
    previousAverageMarks: Number,
    academicDeclinePoints: Number,
    isDeclining: Boolean,
    subjectWise: [{ subjectCode: String, subjectName: String, averageMarks: Number, totalAssessments: Number }]
  },
  riskScore: Number (0-100),
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'INSUFFICIENT_DATA',
  triggeredRules: [{
    ruleId: String,
    description: String,
    condition: String,
    points: Number,
    triggered: Boolean
  }],
  riskReasons: [String],
  attendanceRecovery: {
    targetAttendance: Number,
    classesRequired: Number,
    currentAttendance: Number,
    isAchievable: Boolean,
    note: String
  },
  recommendation: String,
  dataCompleteness: {
    status: 'SUFFICIENT' | 'PARTIAL' | 'INSUFFICIENT',
    attendanceSessionsRecorded: Number,
    assessmentsRecorded: Number,
    indicatorsAvailable: [String],
    indicatorsMissing: [String]
  },
  predictionMethod: 'RULE_BASED',
  ruleVersion: String,
  evaluationTimestamp: Date,
  evaluatedBy: ObjectId (ref: 'User')
}
```

### Key Indexes
- `{ institutionId: 1, studentId: 1, semesterId: 1 }` (unique compound index ensuring idempotent upserts).
- `{ institutionId: 1, riskLevel: 1 }` (fast dashboard and risk filtering).
- `{ institutionId: 1, sectionId: 1, riskLevel: 1 }` (faculty section queries).

---

## 5. Synthetic Academic Data Generation

The script `server/seed/seed-risk-data.js` generates a rich academic dataset:
- **Target Database**: Defaults to dedicated `edutrust_risk_dev` (can be directed to any test database via `RISK_MONGODB_URI`).
- **Reproducibility**: Uses a deterministic Mulberry32 PRNG seed so data distributions are identical across runs.
- **Safety**: Rejects execution if `NODE_ENV === 'production'` or if the URI references a live cluster.
- **Student Profiles**:
  - **Regular (40 students)**: 85–100% attendance, consistent performance (60–95% marks).
  - **Moderate-Risk (30 students)**: 70–84% attendance, borderline performance (45–75% marks).
  - **High-Risk (20 students)**: 40–69% attendance, consecutive absence streaks (current streak >= 3), low marks (25–55%).
  - **Declining (10 students)**: ~90% attendance in weeks 1–4 dropping to 30–50% in weeks 5–8, academic drops.
  - **Edge Cases**:
    - Subject-specific shortages (students 37–38).
    - High attendance / low academic marks (students 39–40).
    - Low attendance / high academic marks (students 89–90).
    - Insufficient data (< 2 recorded sessions, students 99–100).

Run the generator:
```powershell
npm run seed:risk
```

---

## 6. Risk Engine Rules & Attendance Recovery

### Rule Scoring Table

| Rule ID | Risk Factor | Trigger Condition | Points |
|---|---|---|:---:|
| `RULE_OVERALL_ATTENDANCE` | Overall attendance shortage | Overall attendance < 75% | 30 |
| `RULE_SUBJECT_ATTENDANCE` | Subject-wise shortage | Any enrolled subject < 75% | 20 |
| `RULE_CONSECUTIVE_ABSENCES` | Consecutive absences | Current absence streak >= 3 | 20 |
| `RULE_ATTENDANCE_DECLINE` | Attendance decline | Decline >= 10 percentage points over 14 days | 15 |
| `RULE_LOW_ACADEMIC_PERFORMANCE` | Low academic performance | Average marks < 40% | 15 |

- **Maximum Score**: 100 points
- **Classification**:
  - `LOW`: 0–29 points
  - `MEDIUM`: 30–59 points
  - `HIGH`: 60–100 points
  - `INSUFFICIENT_DATA`: Missing records or 0 attendance records

### Attendance Recovery Formula

$$\text{Required Classes} = \max\left(0, \left\lceil \frac{\text{target} \times \text{total} - \text{attended}}{1 - \text{target}} \right\rceil\right)$$

*Example*:
- Total classes: 50, Attended: 34 (68%), Target: 75% (0.75)
- $\frac{0.75 \times 50 - 34}{1 - 0.75} = \frac{37.5 - 34}{0.25} = 14$ consecutive upcoming classes required.

---

## 7. REST API Endpoints & RBAC Matrix

| Method | Endpoint | Allowed Roles | Description |
|---|---|---|---|
| `POST` | `/api/risk/evaluate/:studentId` | `SUPER_ADMIN`, `INSTITUTION_ADMIN`, `FACULTY` | Evaluates and saves risk assessment for a student |
| `POST` | `/api/risk/evaluate-all` | `SUPER_ADMIN`, `INSTITUTION_ADMIN`, `FACULTY` | Bounded bulk evaluation within authorized scope |
| `GET` | `/api/risk/students` | `SUPER_ADMIN`, `INSTITUTION_ADMIN`, `FACULTY` | Paginated risk list with filters |
| `GET` | `/api/risk/students/:studentId` | `SUPER_ADMIN`, `INSTITUTION_ADMIN`, `FACULTY`, `STUDENT` | Single student risk details (Student: own profile only) |
| `GET` | `/api/risk/dashboard` | `SUPER_ADMIN`, `INSTITUTION_ADMIN`, `FACULTY` | Aggregated risk metrics and high-risk students |
| `GET` | `/api/risk/me` | `STUDENT` | Authenticated student inspects own risk assessment |

---

## 8. Sample API Request & Response

### Request
```http
GET /api/risk/students/6b097c046338c370509bf1f1
Authorization: Bearer <JWT_TOKEN>
```

### Response
```json
{
  "success": true,
  "data": {
    "studentId": "6b097c046338c370509bf1f1",
    "studentName": "Synthetic Student 75",
    "studentEmail": "student.risk.75@risk_alpha.risk.edutrust.local",
    "registrationNumber": "REG-CSE-075",
    "overallAttendance": 54.17,
    "lowestSubjectAttendance": 45.83,
    "consecutiveAbsences": 3,
    "maxConsecutiveAbsences": 4,
    "attendanceDecline": 12.5,
    "attendanceTrend": "DECLINING",
    "averageMarks": 35.5,
    "riskScore": 100,
    "riskLevel": "HIGH",
    "predictionMethod": "RULE_BASED",
    "ruleVersion": "1.0.0",
    "riskReasons": [
      "Overall attendance shortage: current attendance is 54.17%, below the required 75%",
      "Subject-wise attendance shortage: 4 subject(s) below 75% (lowest: 45.83%)",
      "Consecutive absence alert: student is absent for the last 3 consecutive classes",
      "Significant attendance drop: attendance declined by 12.5 percentage points compared to the previous 14-day window",
      "Low academic marks: average assessment score is 35.5%, below the 40% passing benchmark"
    ],
    "attendanceRecovery": {
      "targetAttendance": 75,
      "classesRequired": 20,
      "currentAttendance": 54.17,
      "isAchievable": true,
      "note": "Must attend 20 consecutive upcoming classes to reach 75% attendance."
    },
    "recommendation": "Urgent faculty advisor intervention and immediate attendance recovery contract recommended.",
    "dataStatus": "SUFFICIENT",
    "evaluationTimestamp": "2026-11-27T12:47:21.000Z"
  }
}
```

---

## 9. Verification & Test Execution Results

The automated test runner (`server/tests/riskPrediction.test.js`) executes 24 unit and integration tests:

```
=======================================================
STARTING PHASE 1 ATTENDANCE RISK PREDICTION TEST SUITE
Connecting to database: mongodb://127.0.0.1:27017/edutrust_risk_dev
=======================================================

--- Part 1: Attendance Recovery Calculator Unit Tests ---
[PASS] Recovery Calc 1: Standard formula gives 14 classes for 34/50 at 75% target
[PASS] Recovery Calc 2: Returns 0 required classes when attendance already satisfies target
[PASS] Recovery Calc 3: Handles 0 total classes safely
[PASS] Recovery Calc 4: 100% target with existing absence is flagged unachievable
[PASS] Recovery Calc 5: Correctly checks achievable boundary against remaining classes (14 > 10)

--- Part 2: Risk Engine & Boundary Conditions Unit Tests ---
[PASS] Risk Engine 1: Regular student evaluates to LOW risk (score 0)
[PASS] Risk Engine 2: Exact boundary 75.0% attendance does NOT trigger shortage points
[PASS] Risk Engine 3: Boundary 74.9% attendance triggers 30 points (MEDIUM risk)
[PASS] Risk Engine 4: Consecutive absences trigger at exact threshold streak >= 3 (0 pts vs 20 pts)
[PASS] Risk Engine 5: Multi-factor student triggers all 5 rules (score 100, HIGH risk)
[PASS] Risk Engine 6: Students with 0 attendance sessions evaluate to INSUFFICIENT_DATA

--- Part 3: Integration Tests (API Endpoints & RBAC) ---
[PASS] Fixture check: Synthetic institutions RISK_ALPHA and RISK_BETA exist in database
[PASS] API 1: Faculty evaluates assigned student (Status 200, Level: LOW)
[PASS] API 2: Duplicate evaluation prevention (re-evaluation upserts without creating duplicates)
[PASS] API 3: Bulk evaluate authorized students (Evaluated: 15)
[PASS] API 4: Get paginated student risk assessments list (Total: 15)
[PASS] API 5: Aggregated risk dashboard statistics (High: 0, Low: 15)
[PASS] API 6: Student retrieves own assessment via /api/risk/me
[PASS] RBAC 1: Unauthenticated request rejected with 401 (Got 401)
[PASS] RBAC 2: Student blocked from evaluating other students (Got 403)
[PASS] RBAC 3: Student blocked from viewing another student's profile (Got 403)
[PASS] RBAC 4: Student blocked from aggregate dashboard (Got 403)
[PASS] RBAC 5: Cross-institution access rejected (Status: 404)
[PASS] Validation 1: Invalid student ID format rejected with 400 (Got 400)

=======================================================
RISK PREDICTION TEST SUMMARY:
Passed: 24
Failed: 0
=======================================================
```

---

## 10. Instructions for Running Locally

1. **Ensure MongoDB is running**:
   ```powershell
   mongod --dbpath <data-directory>
   ```
2. **Seed synthetic academic data into `edutrust_risk_dev`**:
   ```powershell
   cd server
   npm run seed:risk
   ```
3. **Execute the automated risk test suite**:
   ```powershell
   npm run test:risk
   ```
4. **Run existing platform regression tests**:
   ```powershell
   npm run test:security
   npm run test:academic
   ```
5. **Start backend API server**:
   ```powershell
   npm run dev
   ```

---

## 11. Known Limitations & Phase 2 Integration

- **Rule-Based Weighting**: Phase 1 uses heuristic rule weights. While highly interpretable and auditable, non-linear feature interactions (e.g., student illness vs chronic absenteeism) require statistical modeling.
- **Phase 2 ML Integration**: The features extracted by `extractStudentRiskFeatures()` (`overallAttendance`, `subjectWiseAttendance`, `consecutiveAbsences`, `attendanceTrend`, `academicPerformance`) are structured to feed directly into Phase 2's Random Forest classifier via `predictionMethod: 'MACHINE_LEARNING'`.
