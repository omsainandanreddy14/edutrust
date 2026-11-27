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

The automated test runner (`server/tests/riskPrediction.test.js`) executes 30 unit and integration tests covering recovery calculations, boundary conditions, MongoDB risk classifications, and multi-tenant RBAC:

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
[PASS] API 4: Get paginated student risk assessments list (Total: 25)
[PASS] API 5: Aggregated risk dashboard statistics (High: 0, Low: 25)
[PASS] API 6: Student retrieves own assessment via /api/risk/me
[PASS] RBAC 1: Unauthenticated request rejected with 401 (Got 401)
[PASS] RBAC 2: Student blocked from evaluating other students (Got 403)
[PASS] RBAC 3: Student blocked from viewing another student's profile (Got 403)
[PASS] RBAC 4: Student blocked from aggregate dashboard (Got 403)
[PASS] RBAC 5: Cross-institution access rejected (Status: 404)
[PASS] Validation 1: Invalid student ID format rejected with 400 (Got 400)
[PASS] API 7: High-risk student from MongoDB evaluated as HIGH risk (Score: 65, Level: HIGH)
[PASS] API 8: Student with unrecorded sessions evaluates to INSUFFICIENT_DATA, preventing misleading LOW (Level: INSUFFICIENT_DATA)
[PASS] RBAC 6: Faculty blocked from student outside their assigned section within same institution (Got 403)
[PASS] RBAC 7: Faculty blocked from foreign institution student (Got 404)
[PASS] API 9: Admin institution evaluation produces diverse risk levels (High: 1, Med: 4, Low: 45)
[PASS] Idempotency: Record counts verified before re-run (Institutions: 2, Students: 100, Enrollments: 100)

=======================================================
RISK PREDICTION TEST SUMMARY:
Passed: 30 / 30
Failed: 0 / 30
=======================================================
```

---

## 10. Audit & Comprehensive Verification Report

### 10.1 Actual Risk Distribution Across All 100 Synthetic Students
When evaluated across the entire synthetic dataset in `edutrust_risk_dev`, the 100 students produce the following actual distribution:

```json
{
  "LOW": 57,
  "MEDIUM": 15,
  "HIGH": 26,
  "INSUFFICIENT_DATA": 2
}
```

- **LOW (57 students)**: Regular cohort (students 1–38, 40) plus moderate students whose individual metric deficits did not cross the 30-point threshold.
- **MEDIUM (15 students)**: Students with single major risk factors, such as:
  - Low academic marks (< 40%) combined with recent attendance drops (e.g., Student 39: Score 30).
  - Moderate overall attendance (70–74%) triggering the 30-point shortage rule.
- **HIGH (26 students)**: Students with compounding risk factors (scores $\ge 60$):
  - Overall shortage (30 pts) + Subject shortages (20 pts) + Attendance drops (15 pts) = 65 pts (e.g., Student 43).
  - Consecutive absence streaks ($\ge 3$) + Low marks + Shortages = up to 100 pts.
- **INSUFFICIENT_DATA (2 students)**: Students 99 and 100. Student 99 has 0 attendance sessions recorded, and Student 100 has only 1 recorded session and 0 assessments. Both are correctly categorized as `INSUFFICIENT_DATA`, preventing misleading `LOW` risk ratings.

### 10.2 Investigation of Initial 15-Student Test Finding
In the initial test run, `POST /api/risk/evaluate-all` was executed with `limit: 15` by `faculty.thorne@alpha.risk.edutrust.local` (Faculty Alpha).
- **Finding**: All 15 students evaluated returned `LOW` risk.
- **Root Cause**: `Faculty Alpha` teaches Section A of Computer Science (`RISK_CSE`). In `seed-risk-data.js`, students 1 to 25 are assigned to CSE Section A. Students 1 to 40 were generated as the `REGULAR` attendance cohort with 85–100% attendance. Therefore, the first 15 students in Faculty Alpha's section legitimately had high attendance and were correctly classified as `LOW` risk.
- **Resolution**: Enhanced test suite (Case 24, 25, 28) evaluates students across departments (IT, ECE, ME) and verified that actual MongoDB records produce `MEDIUM`, `HIGH`, and `INSUFFICIENT_DATA` classifications.

### 10.3 Manual Calculation Verification
To verify engine accuracy against actual MongoDB documents:

#### Example: Synthetic Student 43 (`student.risk.43@risk_alpha...`)
- **Total Recorded Classes**: 120 (24 sessions $\times$ 5 subjects)
- **Attended Classes**: 83 (`PRESENT` or `LATE`)
- **Overall Attendance**: $\frac{83}{120} \times 100 = 69.17\%$
- **Recovery Calculation**:
  $$\text{Classes Required} = \left\lceil \frac{0.75 \times 120 - 83}{1 - 0.75} \right\rceil = \left\lceil \frac{90 - 83}{0.25} \right\rceil = 28$$
  *Database result*: `classesRequired: 28` (Matches manual formula exactly).
- **Rule Scoring**:
  - `RULE_OVERALL_ATTENDANCE` ($69.17\% < 75\%$): +30 pts
  - `RULE_SUBJECT_ATTENDANCE` (3 subjects $< 75\%$, lowest 50%): +20 pts
  - `RULE_ATTENDANCE_DECLINE` (10.96 pt drop over 14 days): +15 pts
  - **Total Score**: $30 + 20 + 15 = 65$ points $\implies \mathbf{HIGH}$ Risk.
  *Database result*: `riskScore: 65, riskLevel: 'HIGH'` (Matches manual scoring exactly).

### 10.4 14-Day Rolling Trend Analysis Alignment
- `riskFeature.service.js` anchors `now` to the latest session date in the student's records:
  - `recentWindowStart = now - 14 days`
  - `previousWindowStart = now - 28 days`
- `seed-risk-data.js` spaces 24 sessions evenly across 8 weeks (3 sessions per week).
- Each 14-day window contains exactly 6 sessions (well above the $\ge 2$ session threshold `MIN_SESSIONS_FOR_TREND`).
- In declining students (students 91–97), attendance drops in weeks 5–8 resulted in measured 14-day drops between $15.71\%$ and $44.29\%$, reliably triggering `RULE_ATTENDANCE_DECLINE`.

### 10.5 RBAC and Faculty Isolation Verification
1. **Unauthorized Section within Same Institution**: Faculty Alpha (CSE) attempting to evaluate Student 43 (IT) returns `403 Forbidden` (`Faculty is not assigned to teach this student's section`).
2. **Cross-Institution Access**: Faculty Alpha (Institution Alpha) attempting to access Student 51 (Institution Beta) returns `404 Not Found` (`Student not found in your authorized institution`).
3. **Student Profile Scoping**: Student 1 accessing Student 2's profile returns `403 Forbidden` (`Unauthorized access: Students can only view their own risk profile`).
4. **Student Evaluation Block**: Student attempting `POST /api/risk/evaluate/:id` returns `403 Forbidden` (`Students are not authorized to trigger risk evaluations`).

---

## 11. Safe Local Development Login Credentials

All synthetic accounts share the local development password defined in `LOCAL_DEV_SEED_PASSWORD` in `.env` (default: `MyEduTrust@123`).

| Role | Name | Email | Institution Scope | Assigned Department |
|---|---|---|---|---|
| **Inst Admin** | Alpha Admin | `admin@alpha.risk.edutrust.local` | `RISK_ALPHA` | All Alpha Depts |
| **Inst Admin** | Beta Admin | `admin@beta.risk.edutrust.local` | `RISK_BETA` | All Beta Depts |
| **Faculty** | Dr. Aris Thorne | `faculty.thorne@alpha.risk.edutrust.local` | `RISK_ALPHA` | CSE (Section A) |
| **Faculty** | Dr. Samuel Vance | `faculty.vance@alpha.risk.edutrust.local` | `RISK_ALPHA` | IT (Section A) |
| **Faculty** | Dr. Clara Oswald | `faculty.oswald@beta.risk.edutrust.local` | `RISK_BETA` | ECE (Section A) |
| **Faculty** | Dr. Fatima Zahra | `faculty.zahra@beta.risk.edutrust.local` | `RISK_BETA` | ME (Section A) |
| **Student** | Student 1 (Regular) | `student.risk.1@risk_alpha.risk.edutrust.local` | `RISK_ALPHA` | CSE |
| **Student** | Student 43 (High Risk) | `student.risk.43@risk_alpha.risk.edutrust.local` | `RISK_ALPHA` | IT |
| **Student** | Student 99 (Insufficient) | `student.risk.99@risk_beta.risk.edutrust.local` | `RISK_BETA` | ME |

---

## 12. Manual API Testing Guide (PowerShell & Postman)

### 12.1 PowerShell Manual Testing Script

```powershell
# Set Base URL
$BaseUrl = "http://localhost:5000/api"

# 1. Login as Faculty Alpha to get Token
$LoginBody = @{
    email = "faculty.thorne@alpha.risk.edutrust.local"
    password = "MyEduTrust@123"
} | ConvertTo-Json

$LoginRes = Invoke-RestMethod -Uri "$BaseUrl/auth/login" -Method Post -Body $LoginBody -ContentType "application/json"
$Token = $LoginRes.token
$Headers = @{ Authorization = "Bearer $Token" }
Write-Host "Faculty Token Acquired!"

# 2. Evaluate All Students in Faculty's Assigned Section
$BulkRes = Invoke-RestMethod -Uri "$BaseUrl/risk/evaluate-all" -Method Post -Headers $Headers -Body '{"limit": 25}' -ContentType "application/json"
Write-Host "Bulk Evaluation Count: $($BulkRes.evaluatedCount)"

# 3. Retrieve Risk Dashboard
$DashRes = Invoke-RestMethod -Uri "$BaseUrl/risk/dashboard" -Method Get -Headers $Headers
Write-Host "Dashboard Summary:" ($DashRes.data.summary | ConvertTo-Json)

# 4. List Student Risk Profiles
$ListRes = Invoke-RestMethod -Uri "$BaseUrl/risk/students?page=1&limit=5" -Method Get -Headers $Headers
Write-Host "Retrieved $($ListRes.data.Count) Student Risk Records"

# 5. Login as Student 1
$StudentLogin = @{
    email = "student.risk.1@risk_alpha.risk.edutrust.local"
    password = "MyEduTrust@123"
} | ConvertTo-Json
$StudentRes = Invoke-RestMethod -Uri "$BaseUrl/auth/login" -Method Post -Body $StudentLogin -ContentType "application/json"
$StudentToken = @{ Authorization = "Bearer $($StudentRes.token)" }

# 6. Student Retrieves Own Risk Profile
$MyRisk = Invoke-RestMethod -Uri "$BaseUrl/risk/me" -Method Get -Headers $StudentToken
Write-Host "Student Personal Assessment:" ($MyRisk.data.riskLevel)
```

### 12.2 Postman Collection Specifications

#### 1. POST `/api/risk/evaluate/:studentId`
- **Method**: `POST`
- **URL**: `{{baseUrl}}/api/risk/evaluate/{{studentId}}`
- **Headers**:
  - `Authorization`: `Bearer {{faculty_or_admin_token}}`
- **Expected Status**: `200 OK`

#### 2. POST `/api/risk/evaluate-all`
- **Method**: `POST`
- **URL**: `{{baseUrl}}/api/risk/evaluate-all`
- **Headers**:
  - `Authorization`: `Bearer {{admin_token}}`
  - `Content-Type`: `application/json`
- **Body (raw JSON)**:
  ```json
  {
    "limit": 50
  }
  ```
- **Expected Status**: `200 OK`

#### 3. GET `/api/risk/students`
- **Method**: `GET`
- **URL**: `{{baseUrl}}/api/risk/students?riskLevel=HIGH&page=1&limit=20`
- **Headers**:
  - `Authorization`: `Bearer {{staff_token}}`
- **Expected Status**: `200 OK`

#### 4. GET `/api/risk/dashboard`
- **Method**: `GET`
- **URL**: `{{baseUrl}}/api/risk/dashboard`
- **Headers**:
  - `Authorization`: `Bearer {{staff_token}}`
- **Expected Status**: `200 OK`

#### 5. GET `/api/risk/me`
- **Method**: `GET`
- **URL**: `{{baseUrl}}/api/risk/me`
- **Headers**:
  - `Authorization`: `Bearer {{student_token}}`
- **Expected Status**: `200 OK`

---

## 13. Instructions for Running Phase 1 Locally

1. **Verify MongoDB is Running**:
   ```powershell
   mongod --dbpath <data-directory>
   ```
2. **Seed the Dedicated Synthetic Risk Database**:
   ```powershell
   cd server
   npm run seed:risk
   ```
3. **Execute the Automated Risk Test Runner**:
   ```powershell
   npm run test:risk
   ```
4. **Execute Security & Academic Regression Tests**:
   ```powershell
   npm run test:security
   npm run test:academic
   ```
5. **Start the Development Server**:
   ```powershell
   npm run dev
   ```

---

## 14. Known Limitations & Remaining Blockers

- **Manual Trigger for Bulk Evaluations**: Phase 1 provides API-driven on-demand and bulk evaluation endpoints. It does not yet include a background cron daemon (scheduled for Phase 3).
- **Rule-Based Linearity**: Phase 1 implements a transparent, auditable weighted rule engine. Non-linear multi-variable patterns (e.g., student-specific health trends vs. chronic disengagement) are designed to be modeled in Phase 2 using Random Forest classifiers.
- **Phase 2 Prerequisites**: All features required for ML training (`overallAttendance`, `lowestSubjectAttendance`, `consecutiveAbsences`, `attendanceDecline`, `averageMarks`) are standardized and persistently stored in `StudentRisk` ready for dataset extraction.

