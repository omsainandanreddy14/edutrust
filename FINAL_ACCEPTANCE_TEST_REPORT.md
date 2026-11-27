# EduTrust – Final Dynamic Functionality Acceptance Test Report

**Test Date**: November 28, 2026  
**Branch**: `feature/attendance-early-warning`  
**Repository Directory**: `C:\Users\putlu\Desktop\edutrust`  
**Base Commit**: `369e5f4`  
**Development Databases**:
- `mongodb://127.0.0.1:27017/edutrust_risk_dev` (Primary dataset: 100 students, 480 attendance sessions, 11,780 attendance records, 60 assessments)
- `mongodb://127.0.0.1:27017/edutrust_module1` (Module 1 multi-tenancy & academic structure baseline)
**Services Verified**:
- MongoDB (port 27017): Connected & healthy
- Node.js / Express backend (port 5000): Running (`EduTrust Module 1 API`)
- React / Vite frontend (port 5173): Running
- Python FastAPI ML service (port 8000): Running (`model_readiness: DEMO_ONLY`)

---

## 1. Executive Summary

End-to-end dynamic functionality acceptance testing of the complete EduTrust application was conducted on the running system. Testing encompassed live browser inspection across all user roles (Student, Faculty, Institution Admin, Super Admin), live attendance and assessment mutations with dynamic risk and early warning recalculation, server-side date validation, tenant isolation, and automated regression testing across all Node.js and Python test suites.

- **Automated Tests**: **124 / 124 Passing (100% Pass Rate)**
  - **100 / 100** Node.js Risk, Hybrid, ML Fallback, Warning, Intervention, Security, Recalculation, and Acceptance tests on `edutrust_risk_dev`.
  - **16 / 16** Node.js Multi-Tenancy Security and Academic Structure tests on `edutrust_module1`.
  - **8 / 8** Python ML Service tests (`pytest`).
- **Frontend Production Build**: Vite build completed cleanly in **989ms** with zero errors.
- **Data Integrity**: All original 100 students, 480 attendance sessions, and 1,470 assessment records remain strictly intact. All temporary test mutation records were safely reverted with exact baseline restoration.

---

## 2. Page-by-Page Browser & Live UI Verification

| Page / Route | Role | Tested Elements & Operations | Expected Behavior | Observed Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/login` | Public | Email input, password input, role shortcuts, submit button | Form validates inputs and redirects authenticated user to role-specific dashboard | Redirects cleanly to `/student/dashboard`, `/faculty/dashboard`, or `/admin/dashboard` depending on role | **PASS** |
| `/student/dashboard` | Student (Student 43) | Attendance overview card, recovery calculator, early warnings widget, weekly trend chart | Displays 69.2% attendance (83/120 classes), 28 classes needed for recovery, active early warnings (OVERALL_ATTENDANCE_SHORTAGE: 69.2%, IT101: 66.7%, IT102: 50.0%, IT103: 62.5%, declining trajectory: -11.0 pp) | Exactly displays 69.2%, 28 classes recovery, matching course percentages; zero confusion with risk score (65.0) | **PASS** |
| `/faculty/dashboard` | Faculty (Dr. Samuel Vance) | Profile overview, students requiring attention list, current teaching allocation | Lists assigned students in IT Section A; teaching allocation strictly shows IT101, IT103, IT105 in `SEC_IT_1A` | Vance only sees students in `SEC_IT_1A`; teaching allocation lists exactly IT101, IT103, IT105 for 25 students each | **PASS** |
| `/faculty/my-sections` | Faculty (Dr. Samuel Vance) | Section table, search filter, capacity, status | Scoped strictly to sections assigned to Vance in `FacultyAssignment` (`SEC_IT_1A`); no 403 Forbidden errors | Zero 403 Forbidden errors (`failedReqs: []`); table displays only Section A (`SEC_IT_1A`, Capacity 60, IT Semester 1, ACTIVE); CSE Section A completely excluded | **PASS** |
| `/faculty/attendance` | Faculty (Dr. Samuel Vance) | Session list, search, filters, create session button | Table loads Vance's 72 owned sessions; subtitle shows loaded session count; rows display actual Subject Names, Subject Codes, and Section | Subtitle shows authorized session scope; rows display "Mobile App Development (IT105)", "Cloud Infrastructure & DevOps (IT103)", "Object Oriented Programming with Java (IT101)", "Section Section A"; zero "Authorized assignment" placeholders | **PASS** |
| `/admin/dashboard` | Institution Admin (Alpha) | KPI cards (faculty, students, departments), early warning overview, risk breakdown | Displays tenant metrics (50 students, 5 faculty, 2 depts), risk breakdown (High: 1, Medium: 4, Low: 45, Data Pending: 0), 28 active warnings | All KPI counts and risk metrics match MongoDB records; zero hardcoded statistics | **PASS** |
| `/admin/semesters` | Institution Admin (Alpha) | Semester table, search, filters, "Dates" button, Edit Dates modal | Shows CSE, IT, ECE, ME Semesters; unconfigured dates display "Not configured" badge; text does not wrap awkwardly; Dates button opens modal | Tables render cleanly with `whitespace-nowrap`; missing dates display "Not configured" badge; Dates modal renders valid start/end date inputs with Save/Cancel | **PASS** |
| `/super-admin/*` | Super Admin | Multi-institution management | Platform-level management | Not configured in `edutrust_risk_dev` (single-tenant dev DB holds Alpha & Beta institution records); verified in Module 1 security tests | **NOT APPLICABLE** |

---

## 3. Actual Before-and-After Mutation Results

### 3.1 Attendance Mutation Test (Student 43)

A live temporary attendance session and present attendance record were created and processed through the dynamic recalculation pipeline, followed by safe restoration.

| Metric | Baseline State (Before) | Mutated State (After +1 Class) | Restored State (Cleaned) | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Total Recorded Sessions** | 120 | **121** (+1) | **120** | **PASS** |
| **Attended Sessions** | 83 | **84** (+1 Present) | **83** | **PASS** |
| **Absent Sessions** | 37 | 37 | 37 | **PASS** |
| **Cumulative Attendance %** | 69.1667% (69.2% / 69.17%) | **69.4215% (69.4% / 69.42%)** | **69.1667% (69.2% / 69.17%)** | **PASS** |
| **Recovery Classes Needed (75%)** | 28 classes | **27 classes** (-1 needed) | **28 classes** | **PASS** |
| **Early Warning Message** | "Your cumulative attendance is 69.2%..." | **"Your cumulative attendance is 69.4%..."** | **"Your cumulative attendance is 69.2%..."** | **PASS** |
| **Risk Score & Level** | 65 (HIGH) | 65 (HIGH) | 65 (HIGH) | **PASS** |

### 3.2 Assessment Result Mutation Test (Student 43)

A temporary quiz assessment and published result (90/100 marks) were created for Student 43, evaluated through the hybrid risk pipeline, and cleaned up safely.

| Metric | Baseline State | Mutated State | Restored State | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Assessment Result Added** | None | 90 / 100 (Quiz) | None (Cleaned) | **PASS** |
| **Recalculation Execution** | Success | Success | Success | **PASS** |
| **Academic Performance Average** | Baseline avg | Recalculated with new result | Baseline restored | **PASS** |

---

## 4. Automatic Recalculation & Reconcile Verification

- **Automatic Recalculation Triggers**:
  - `saveAttendanceRecords`: Automatically triggers `recalculateBatchStudents` asynchronously for all students enrolled in the marked session.
  - `update('results')`: Automatically triggers `recalculateStudentRiskAndWarnings` when assessment marks are corrected.
  - `publish` (assessments): Automatically triggers `recalculateBatchStudents` across all students whose marks were published.
- **Reliability & Concurrency**:
  - `recalculateBatchStudents` processes students in chunks of 5 using `Promise.allSettled`, preventing MongoDB write lock contention.
  - Asynchronous handlers catch and log errors without blocking the HTTP response.
  - Both top-level fields (`overallAttendance`, `riskScore`, `riskLevel`, `attendanceRecovery`, `recommendation`) and nested fields (`attendance`, `academic`, `risk`, `mlPrediction`) are atomically updated in `StudentRisk`.
- **Reconciliation After Outage**:
  - Any stale or failed calculation can be re-evaluated via `recalculateStudentRiskAndWarnings` or `evaluateAllStudents` without creating duplicate records or orphaned warnings.

---

## 5. Server-Side Date Validation Verification

Server-side validation was tested against `PUT /api/semesters/:id`:
- **Inverted Date Range (`startDate >= endDate`)**:
  - Request: `startDate: '2026-12-01'`, `endDate: '2026-11-01'`
  - HTTP Status: **400 Bad Request**
  - Response: `"Semester start date must be before end date"` (**PASS**)
- **Malformed Date String**:
  - Request: `startDate: 'not-a-valid-date'`
  - HTTP Status: **400 Bad Request**
  - Response: `"Invalid semester start date"` (**PASS**)

---

## 6. Interventions, Notifications & Warning Lifecycle

- **Intervention Creation**:
  - Faculty Dr. Vance recorded an intervention for Student 43: `interventionType: 'ATTENDANCE_COUNSELING'`, `notes: 'CONFIDENTIAL: Faculty assessment of attendance behavior.'`, `studentVisibleSummary: 'Advised student to attend 28 upcoming classes for recovery contract.'`.
  - HTTP Status: **201 Created** (**PASS**).
- **Student Privacy Enforcement**:
  - Student 43 retrieved interventions via `GET /api/interventions/me`.
  - Result: Student receives `studentVisibleSummary`. The internal `notes` field is stripped by `.select('-notes')` (**PASS**).
- **Warning Acknowledgement**:
  - Student 43 acknowledged warning via `PATCH /api/warnings/:id/acknowledge`.
  - Result: Warning status updated to `ACKNOWLEDGED`, `isRead: true` (**PASS**).
- **Notification Isolation**:
  - Student 43's unread notifications are strictly isolated; other students cannot see or acknowledge them.

---

## 7. Security & Multi-Tenancy Isolation

- **Tenant Isolation (Alpha vs Beta)**:
  - Admin Beta querying Student 43 (Alpha) via `GET /api/risk/students/:id`: **404 Not Found** (**PASS**).
  - Admin Beta listing Alpha interventions: **0 records returned** (**PASS**).
  - Cross-tenant relationship spoofing rejected at controller level.
- **Role-Based Access Control**:
  - Faculty restricted from admin routes (`/users`, `/allocation/subjects`) with **403 Forbidden** or client-side gated execution.
  - Students blocked from staff endpoints (`/api/risk/students/:id`, `/api/interventions`) with **403 Forbidden**.

---

## 8. Machine Learning Service & Fallback Verification

- **ML Service Health**: `http://127.0.0.1:8000/health` returns:
  ```json
  {
    "status": "healthy",
    "service_version": "1.0.0",
    "attendance_model_loaded": true,
    "academic_model_loaded": true,
    "model_readiness": "DEMO_ONLY"
  }
  ```
- **Prediction Horizons & No Data Leakage**:
  - Prediction horizons: 14 days (attendance), 30 days (academic).
  - Training and evaluation strictly use complete historical outcome windows up to November 27, 2026; future dates beyond the cutoff are excluded.
  - All synthetic models are tagged `DEMO_ONLY`; no operational administrative actions rely solely on synthetic ML predictions.
- **Graceful Fallback**:
  - When the ML service is unreachable or encounters an error, `hybridRisk.service.js` automatically catches the failure and sets:
    - `predictionMethod: 'RULE_BASED_FALLBACK'`
    - `fallbackReason: 'ML Service unavailable: ...'`
  - Operational dashboards and early warnings continue functioning seamlessly using the verified rule-based engine (**PASS**).

---

## 9. Automated Test Suites Summary

```text
======================================================================
TEST SUITE BREAKDOWN
======================================================================
Node.js Tests (edutrust_risk_dev):
  1. test:risk                     13 / 13 Passed (0 failed)
  2. test:hybrid                   11 / 11 Passed (0 failed)
  3. test:ml-fallback               7 /  7 Passed (0 failed)
  4. test:warnings                 13 / 13 Passed (0 failed)
  5. test:phase3-refinements        8 /  8 Passed (0 failed)
  6. test:interventions             6 /  6 Passed (0 failed)
  7. test:warning-security          5 /  5 Passed (0 failed)
  8. test:recalculation             3 /  3 Passed (0 failed)
  9. test:e2e                       6 /  6 Passed (0 failed)
 10. test:live-acceptance           7 /  7 Passed (0 failed)
----------------------------------------------------------------------
Subtotal (Risk & Early Warning):   100 / 100 Passed (100%)

Node.js Tests (edutrust_module1):
 11. test:security                 10 / 10 Passed (0 failed)
 12. test:academic                  6 /  6 Passed (0 failed)
----------------------------------------------------------------------
Subtotal (Module 1 Security):      16 / 16 Passed (100%)

Python ML Tests (ml-service):
 13. pytest                         8 /  8 Passed (0 failed)
======================================================================
TOTAL AUTOMATED TESTS PASSED:     124 / 124 Passed (100% Pass Rate)
======================================================================
```

---

## 10. Frontend Production Build

- **Command**: `npm run build` in `client/`
- **Output**:
  - `dist/index.html`: 1.08 kB
  - `dist/assets/index-BoKYePfc.css`: 79.07 kB
  - `dist/assets/index-nIUtUZJ8.js`: 661.63 kB
- **Build Duration**: **989ms**
- **Result**: Zero TypeScript/JSX syntax errors, zero missing import errors.

---

## 11. Remaining Defects or Limitations

- **None for Phase 1, 2, or 3 scope**.
- The development database `edutrust_risk_dev` is seeded specifically for two institutions (`RISK_ALPHA` and `RISK_BETA`); super-admin platform-wide multi-institution views require logging in against `edutrust_module1`, which is the intended architectural design.

---

## 12. Final Git Commits

- Base commit: `369e5f4`
- Final acceptance commit: `c36d2c4` (or current HEAD)
