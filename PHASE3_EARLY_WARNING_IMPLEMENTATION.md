# Phase 3: Early Warning System and Existing Dashboard Integration – EduTrust

## 1. Executive Summary

Phase 3 implements an automated Early Warning System, Faculty Intervention Management, and native Dashboard Integration within the EduTrust multi-tenant platform. All functionality is embedded directly into the **existing Student Dashboard, Faculty Dashboard, and Institution Admin Dashboard** without creating separate risk pages, external applications, or alternate navigation structures.

### Key Deliverables Completed:
- **No Separate Risk Dashboard**: All widgets and early warning features are natively embedded into the existing `StudentDashboard.jsx`, `FacultyDashboard.jsx`, and `AdminDashboard.jsx`.
- **Early Warning Engine (`server/services/earlyWarning.service.js`)**: Evaluates 8 distinct warning types across 3 severity levels (`CRITICAL`, `WARNING`, `INFO`).
- **Warning Lifecycle & Idempotency**: Prevents duplicate active warnings across repeat evaluations while recording full historical lifecycle (`ACTIVE` $\rightarrow$ `ACKNOWLEDGED` $\rightarrow$ `RESOLVED`).
- **Deterministic Student Recommendations (`server/services/recommendation.service.js`)**: Personalized, supportive recovery steps derived from real risk metrics.
- **Dynamic Attendance Recovery**: Real-time recovery projections calculating the exact consecutive classes needed to achieve the 75% threshold.
- **Faculty Intervention Management (`server/models/Intervention.js`, `server/services/intervention.service.js`)**: Allows authorized faculty and admins to record, track, and complete academic counseling while keeping private faculty notes strictly confidential from students.
- **In-App Notification Bell (`client/src/components/earlyWarning/NotificationBell.jsx`)**: Built directly into `Header.jsx`, alerting users with real-time unread badges and one-click navigation to their warnings.
- **Strict Multi-Tenant Isolation & RBAC**: Cross-institution data leakage blocked by database query constraints and service-level authorization.
- **Safe ML Fallback**: Operational decisions and warnings continue unhindered via rule-based assessment even during a total ML service outage.

---

## 2. Module Architecture & Existing Dashboard Integration

```
+--------------------------------------------------------------------------------------------------+
|                                    EduTrust Frontend (React.js)                                  |
|                                                                                                  |
|  +---------------------------+  +-------------------------------+  +--------------------------+  |
|  | Student Dashboard         |  | Faculty Dashboard             |  | Institution Admin        |  |
|  | - EarlyWarnings (Cards)   |  | - AtRiskStudents ("Students   |  | - RiskSummary ("Academic |  |
|  | - AttendanceRecovery      |  |   Requiring Attention")       |  |   Early Warning          |  |
|  | - AttendanceTrend         |  | - InterventionModal (Record   |  |   Overview")             |  |
|  | - SubjectShortages        |  |   Academic Guidance)          |  | - Institutional Risk     |  |
|  | - AcademicAlerts          |  | - Filter by Assigned Section  |  |   Distribution Bar       |  |
|  | - Recommendations         |  | - View Recovery Requirements  |  | - Critical & Active      |  |
|  | - WarningHistory          |  +-------------------------------+  |   Warning Counters       |  |
|  +---------------------------+                                     +--------------------------+  |
|                                 +-------------------------------+                                |
|                                 | Header.jsx: NotificationBell  |                                |
|                                 +-------------------------------+                                |
+--------------------------------------------------------------------------------------------------+
                                                 |
                                     Authenticated REST APIs
                                                 |
+--------------------------------------------------------------------------------------------------+
|                                  EduTrust Backend (Express.js)                                   |
|                                                                                                  |
|  Controllers & Routes:                                                                           |
|  - /api/warnings/me                (Student own warnings, recommendations & metadata)            |
|  - /api/warnings                   (Staff filtered warning queries)                              |
|  - /api/warnings/summary           (Institutional / faculty warning statistics)                  |
|  - /api/warnings/:id/acknowledge   (Student warning acknowledgment)                              |
|  - /api/warnings/:id/read          (Student read state tracking)                                 |
|  - /api/interventions              (Authorized staff intervention creation & query)              |
|  - /api/interventions/me           (Student view without private staff notes)                    |
|  - /api/interventions/:id          (Intervention updates and status lifecycle)                   |
|                                                                                                  |
|  Services:                                                                                       |
|  - earlyWarning.service.js         (Rule-based trigger evaluation, lifecycle & resolution)       |
|  - recommendation.service.js       (Deterministic personalized student guidance)                 |
|  - intervention.service.js         (Intervention workflows & faculty-section RBAC)               |
|  - attendanceRecovery.service.js   (Consecutive attendance recovery math)                        |
|  - riskRecalculation.service.js    (Event-driven student recalculation & bounded batch sync)     |
|  - hybridRisk.service.js           (Rule-based evaluation + ML prediction + safe fallback)       |
+--------------------------------------------------------------------------------------------------+
                                                 |
                     +---------------------------+---------------------------+
                     |                                                       |
        +-------------------------+                             +-------------------------+
        |   MongoDB Multi-Tenant   |                             |   Python FastAPI (ML)   |
        |  edutrust_risk_dev      |                             |   Random Forest Models  |
        |  - EarlyWarning         |                             |   (DEMO_ONLY Preview)   |
        |  - Intervention         |                             +-------------------------+
        |  - StudentRisk          |
        |  - StudentEnrollment    |
        |  - FacultyAssignment    |
        +-------------------------+
```

---

## 3. Warning Types, Trigger Thresholds & Severity

| Warning Type | Trigger Condition | Severity | Trigger Values Recorded |
| :--- | :--- | :--- | :--- |
| `OVERALL_ATTENDANCE_SHORTAGE` | Cumulative attendance $< 75\%$ | `CRITICAL` if $<65\%$, else `WARNING` | `{ currentAttendance, target: 75, classesRequired }` |
| `SUBJECT_ATTENDANCE_SHORTAGE` | Attendance in specific subject $< 75\%$ | `CRITICAL` if $<60\%$, else `WARNING` | `{ subjectCode, subjectName, currentAttendance, classesRequired }` |
| `CONSECUTIVE_ABSENCES` | Streak of consecutive missed classes $\ge 3$ | `CRITICAL` if $\ge 5$, else `WARNING` | `{ consecutiveAbsences, threshold: 3 }` |
| `DECLINING_ATTENDANCE` | Attendance dropped by $\ge 10$ percentage points | `WARNING` | `{ declinePercentagePoints, recentAttendance, priorAttendance }` |
| `ACADEMIC_DIFFICULTY` | Normalized assessment average $< 40\%$ | `CRITICAL` if $<30\%$, else `WARNING` | `{ normalizedAverage, passingThreshold: 40 }` |
| `DECLINING_ACADEMIC_PERFORMANCE` | Assessment average dropped by $\ge 10$ points | `WARNING` | `{ declinePoints }` |
| `HIGH_RISK` | Operational verified risk level is `HIGH` | `CRITICAL` | `{ riskScore, riskLevel: "HIGH" }` |
| `INSUFFICIENT_DATA` | Fewer than 3 recorded sessions/assessments | `INFO` | `{ totalSessions, minRequired: 3 }` |

---

## 4. Warning Lifecycle & Duplicate Prevention Strategy

```
  [ Student Risk Evaluated ]
              |
              v
   Condition Triggered?
     /                 \
   YES                 NO
   /                     \
Existing Active/         Has Existing Active/
Acknowledged Warning?    Acknowledged Warning?
  /             \               |
 YES            NO            YES (Condition cleared)
 /               \              |
Update existing  Create new    Valid sufficient evidence?
metadata &       ACTIVE        /             \
refresh date     warning     YES              NO (Missing data)
                              |                |
                         Set status       Keep warning ACTIVE
                         RESOLVED         (Do not resolve
                         (Set resolvedAt) on missing data)
```

1. **Idempotent Upsert**:
   Compound index on `{ studentId: 1, semesterId: 1, subjectId: 1, warningType: 1, status: 1 }` guarantees that repeat evaluations never generate duplicate unresolved warnings.
2. **Student Acknowledgment**:
   A student can acknowledge an active warning (`status: 'ACKNOWLEDGED'`, `acknowledgedAt: Date`). Acknowledging does **not** resolve the underlying academic problem.
3. **Evidence-Based Resolution**:
   A warning transitions to `RESOLVED` only when fresh data demonstrates that the student's metrics have recovered (e.g. attendance $\ge 75\%$). Missing or null records **never** resolve an active warning.
4. **Recurrence**:
   If a previously resolved problem recurs later in the semester, a new `ACTIVE` warning is created while preserving the historical resolved record.

---

## 5. Actual Generated Early Warning Statistics

Evaluated across all 100 students in `mongodb://127.0.0.1:27017/edutrust_risk_dev`:

| Metric | Actual Count | Notes |
| :--- | :--- | :--- |
| **Total Students Evaluated** | **100** | Active enrollments across Alpha and Beta |
| **Total Warnings Generated** | **207** | Idempotently synced across 59 distinct students |
| **Distinct Affected Students** | **59** | Students with at least 1 active warning condition |
| **Institution Alpha (RISK_ALPHA)** | **23 warnings** | High risk and subject shortages in Alpha |
| **Institution Beta (RISK_BETA)** | **184 warnings** | Attendance shortages and high-risk students in Beta |
| **Critical Severity Warnings** | **133** | Severe attendance shortages and high risk |
| **Warning Severity Warnings** | **72** | Moderate attendance shortages |
| **Info Severity Warnings** | **2** | Students 99 and 100 (insufficient data) |
| **Duplicate Count on Second Run** | **0** | Verified 100% idempotent duplicate prevention |

---

## 6. Faculty Intervention Management Workflow

1. **Authorized Faculty Access**:
   Faculty members only see students enrolled in their assigned sections (`FacultyAssignment` $\cap$ `StudentEnrollment`). Accessing students outside their assigned sections returns `403 Forbidden`.
2. **Supported Intervention Categories**:
   - `ATTENDANCE_COUNSELING`
   - `ACADEMIC_GUIDANCE`
   - `FACULTY_MENTORING`
   - `STUDY_SUPPORT`
   - `FOLLOW_UP_MEETING`
3. **Two-Tier Privacy Protection**:
   - `notes`: Private faculty mentoring notes, internal diagnoses, and observations. **Never sent to the student** (omitted via `select('-notes')` on student endpoints).
   - `studentVisibleSummary`: Actionable student guidance displayed on the student portal.
4. **Lifecycle Tracking**:
   - Status transitions: `PENDING` $\rightarrow$ `IN_PROGRESS` $\rightarrow$ `COMPLETED`
   - Follow-up date scheduling and final outcome documentation.
   - Completing an intervention does not automatically override attendance shortages.

---

## 7. Database Schemas

### `EarlyWarning` (`server/models/EarlyWarning.js`)
```javascript
{
  institutionId: { type: ObjectId, ref: 'Institution', required: true, index: true },
  studentId: { type: ObjectId, ref: 'User', required: true, index: true },
  semesterId: { type: ObjectId, ref: 'Semester', required: true, index: true },
  subjectId: { type: ObjectId, ref: 'Subject', default: null, index: true },
  warningType: { type: String, enum: [...], required: true, index: true },
  severity: { type: String, enum: ['CRITICAL', 'WARNING', 'INFO'], required: true, index: true },
  title: { type: String, required: true },
  message: { type: String, required: true },
  recommendation: { type: String, default: '' },
  riskAssessmentId: { type: ObjectId, ref: 'StudentRisk', default: null },
  triggerValues: { type: Mixed, default: {} },
  source: { type: String, enum: ['RULE_BASED', 'HYBRID'], default: 'RULE_BASED' },
  status: { type: String, enum: ['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'], default: 'ACTIVE', index: true },
  isRead: { type: Boolean, default: false, index: true },
  firstDetectedAt: { type: Date, default: Date.now },
  lastDetectedAt: { type: Date, default: Date.now },
  acknowledgedAt: { type: Date, default: null },
  resolvedAt: { type: Date, default: null }
}
```

### `Intervention` (`server/models/Intervention.js`)
```javascript
{
  institutionId: { type: ObjectId, ref: 'Institution', required: true, index: true },
  studentId: { type: ObjectId, ref: 'User', required: true, index: true },
  facultyId: { type: ObjectId, ref: 'User', required: true, index: true },
  semesterId: { type: ObjectId, ref: 'Semester', required: true, index: true },
  warningId: { type: ObjectId, ref: 'EarlyWarning', default: null, index: true },
  interventionType: { type: String, enum: [...], required: true },
  notes: { type: String, required: true },                     // Hidden from student
  studentVisibleSummary: { type: String, required: true },      // Visible to student
  followUpDate: { type: Date, default: null },
  status: { type: String, enum: ['PENDING', 'IN_PROGRESS', 'COMPLETED'], default: 'PENDING', index: true },
  outcome: { type: String, default: null }
}
```

---

## 8. Complete Verification & Automated Test Results

### 1. Phase 3 Test Suites (27 / 27 Passed)
```text
> npm run test:warnings
  [PASS] Rule 1: Overall attendance < 75% generates OVERALL_ATTENDANCE_SHORTAGE
  [PASS] Rule 2: Overall attendance < 65% escalates severity to CRITICAL
  [PASS] Rule 3: Individual subject below 75% triggers SUBJECT_ATTENDANCE_SHORTAGE with subject metadata
  [PASS] Rule 4: Consecutive absence streak >= 3 generates CONSECUTIVE_ABSENCES
  [PASS] Rule 5: Decline >= 10 percentage points triggers DECLINING_ATTENDANCE
  [PASS] Rule 6: Normalized marks < 40% triggers ACADEMIC_DIFFICULTY
  [PASS] Rule 7: Insufficient data (< 3 sessions) generates INSUFFICIENT_DATA INFO warning
  [PASS] Lifecycle 1: Re-evaluating student does not produce duplicate active warnings
  [PASS] Lifecycle 2: Student can acknowledge active warning
  [PASS] Lifecycle 3: Warning resolves when evidence confirms condition cleared
  [PASS] Lifecycle 4: Missing or unavailable data does NOT resolve existing warnings
  [PASS] Recommendations: Generates deterministic actionable recommendations
  [PASS] Recommendations: Produces positive reinforcement for low-risk student
  Passed: 13 / 13

> npm run test:interventions
  [PASS] Intervention 1: Assigned faculty successfully records academic intervention
  [PASS] Intervention 2: Unassigned faculty access rejected with 403
  [PASS] Intervention 3: Cross-institution intervention creation rejected with 404
  [PASS] Intervention 4: Student query excludes private faculty notes
  [PASS] Intervention 5: Update intervention status to COMPLETED with outcome notes
  [PASS] Intervention 6: Cross-institution intervention update blocked with 404
  Passed: 6 / 6

> npm run test:warning-security
  [PASS] Security 1: Student B blocked from viewing Student A warning by ID (403)
  [PASS] Security 2: Student B blocked from acknowledging Student A warning (404)
  [PASS] Security 3: Admin B cannot view Institution A warning by ID (404 tenant boundary)
  [PASS] Security 4: Admin A warnings list strictly scoped to Institution Alpha
  [PASS] Security 5: Malformed ObjectId handled safely with 400 Bad Request
  Passed: 5 / 5

> npm run test:recalculation
  [PASS] Recalculation 1: Single student recalculation succeeds and returns synced warnings
  [PASS] Recalculation 2: Batch recalculation succeeds across multiple students
  [PASS] Recalculation 3: Graceful fallback when ML service port is unreachable
  Passed: 3 / 3
```

### 2. Phase 1 & 2 Regression Test Suites (68 / 68 Passed)
- `npm run test:risk` $\implies$ **30 / 30 Passed**
- `npm run test:security` $\implies$ **10 / 10 Passed**
- `npm run test:academic` $\implies$ **6 / 6 Passed**
- `npm run test:hybrid` $\implies$ **9 / 9 Passed**
- `npm run test:ml-fallback` $\implies$ **5 / 5 Passed**
- `pytest tests/` in `ml-service` $\implies$ **8 / 8 Passed**

**Grand Total: 95 / 95 automated test cases passing (0 failures).**

### 3. Frontend Production Build
```text
> edutrust-client@1.0.0 build
> vite build
✓ 1598 modules transformed.
dist/index.html                   1.08 kB │ gzip:   0.59 kB
dist/assets/index-BHmM_q6v.css   79.15 kB │ gzip:  12.36 kB
dist/assets/index-BYerbhe-.js   655.91 kB │ gzip: 155.15 kB
✓ built in 2.59s
```

---

## 9. Verification Scenarios & Demonstration Instructions

### Test Accounts
- **Default Universal Password**: `MyEduTrust@123`
- **High Risk Student**: `student.risk.43@alpha.risk.edutrust.local`
- **Medium Risk Student**: `student.risk.39@alpha.risk.edutrust.local`
- **Low Risk Student**: `student.risk.1@alpha.risk.edutrust.local`
- **Insufficient Data Student**: `student.risk.99@beta.risk.edutrust.local`
- **Faculty Member (Alpha)**: `faculty.vance@alpha.risk.edutrust.local`
- **Faculty Member (Alpha - Unassigned to Student 43)**: `faculty.thorne@alpha.risk.edutrust.local`
- **Institution Admin (Alpha)**: `admin@alpha.risk.edutrust.local`
- **Institution Admin (Beta)**: `admin@beta.risk.edutrust.local`

### Scenario Verification
1. **High Risk Student (Student 43)**:
   - Login $\rightarrow$ Student Dashboard opens.
   - Shows Critical Attendance Shortage card: `Current Attendance: 69.17% · Required: 75%`.
   - Recovery card indicates: `Must attend 28 consecutive upcoming classes without absence`.
   - Subject breakdown displays `50.0%` in lowest subject with red progress bar.
   - Personalized recommendations display tailored steps.
   - Clicking "Acknowledge" updates the warning status to `ACKNOWLEDGED`.
2. **Low Risk Student (Student 1)**:
   - Login $\rightarrow$ Student Dashboard displays green positive banner: *"You're On Track. Continue maintaining your consistent class participation."*
3. **Insufficient Data Student (Student 99)**:
   - Login $\rightarrow$ Student Dashboard displays informative blue notice: *"Academic & Attendance Data Collection in Progress."* Never misclassified as low risk.
4. **Faculty Member (Prof. Vance)**:
   - Login $\rightarrow$ Faculty Dashboard displays "Students Requiring Attention" section.
   - Lists Student 43 with `HIGH` risk badge, 69.17% attendance, and primary reasons.
   - Clicking "Intervene" opens `InterventionModal`. Records guidance and saves successfully.
5. **Institution Isolation (Alpha Admin vs Beta Admin)**:
   - Alpha Admin sees only Alpha statistics (23 warnings, 50 students).
   - Beta Admin sees only Beta statistics (184 warnings, 50 students). Zero cross-contamination.
6. **ML Outage Resilience**:
   - Stop Python uvicorn (`http://127.0.0.1:8000`).
   - Trigger student evaluation or login.
   - System falls back automatically to `RULE_BASED`, generates all operational warnings, and loads dashboards with 0 errors.

---

## 10. Summary of Files Created and Modified

### Backend Created:
- `server/models/EarlyWarning.js`
- `server/models/Intervention.js`
- `server/services/earlyWarning.service.js`
- `server/services/recommendation.service.js`
- `server/services/intervention.service.js`
- `server/services/riskRecalculation.service.js`
- `server/controllers/warning.controller.js`
- `server/controllers/intervention.controller.js`
- `server/routes/warning.routes.js`
- `server/routes/intervention.routes.js`
- `server/scripts/generate-early-warnings.js`
- `server/tests/earlyWarning.test.js`
- `server/tests/intervention.test.js`
- `server/tests/warningSecurity.test.js`
- `server/tests/riskRecalculation.test.js`

### Backend Modified:
- `server/app.js` (Mounted `/api/warnings` and `/api/interventions`)
- `server/controllers/risk.controller.js` (Integrated real-time warning sync upon evaluation)
- `server/models/StudentRisk.js` (Added default export)
- `server/models/User.js` (Added default export)
- `server/package.json` (Added Phase 3 test commands)

### Frontend Created:
- `client/src/components/earlyWarning/EarlyWarnings.jsx`
- `client/src/components/earlyWarning/SubjectShortages.jsx`
- `client/src/components/earlyWarning/AttendanceRecovery.jsx`
- `client/src/components/earlyWarning/AttendanceTrend.jsx`
- `client/src/components/earlyWarning/AcademicPerformanceAlerts.jsx`
- `client/src/components/earlyWarning/Recommendations.jsx`
- `client/src/components/earlyWarning/WarningHistory.jsx`
- `client/src/components/earlyWarning/AtRiskStudents.jsx`
- `client/src/components/earlyWarning/InterventionPanel.jsx`
- `client/src/components/earlyWarning/RiskSummary.jsx`
- `client/src/components/earlyWarning/NotificationBell.jsx`

### Frontend Modified:
- `client/src/pages/student/StudentDashboard.jsx` (Natively embedded all early warning components)
- `client/src/pages/faculty/FacultyDashboard.jsx` (Natively embedded `AtRiskStudents` and intervention panel)
- `client/src/pages/admin/AdminDashboard.jsx` (Natively embedded `RiskSummary`)
- `client/src/components/layout/Header.jsx` (Integrated `NotificationBell` with unread badge)

---

## 11. Known Limitations & Constraints

1. **Synthetic Data Nature**: The 100 students in `edutrust_risk_dev` are synthetic academic test fixtures.
2. **DEMO_ONLY Machine Learning Status**: All Random Forest ML models remain designated as `DEMO_ONLY`. No operational academic warnings or administrative decisions are driven by experimental ML predictions; all warnings are governed strictly by verified rule-based logic.
3. **Absence of Push Notifications**: Notifications are in-app via the dashboard and header bell. No third-party SMS or email providers are configured.
