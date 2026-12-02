# EduTrust — Modules 1 and 2

EduTrust is a provenance-aware student academic record and early-warning web platform designed for Higher Educational Institutions (HEIs). **Module 1** establishes the core multi-institution architecture, tenant data isolation rules, role-based access control (RBAC), database schemas, audit logging, administrative dashboards, and developer test suites required for all future EduTrust modules. **Module 2** adds institution-scoped academic structure management on top of those existing services.

Module 2 depends on Module 1 and reuses its authentication, `User`, `Institution`, `Department`, JWT/RBAC middleware, tenant isolation, audit logging, dashboard layout, and Axios client. No second authentication, user, institution, or frontend application is created.

## Academic allocation workflow

Institution administrators can manage the complete academic allocation flow from
`/admin/allocation`:

1. Select a department, program, academic year, semester, and section.
2. Create and maintain scoped subjects.
3. Bulk-allocate eligible students to a section, with duplicate and capacity checks.
4. Assign active institution faculty to subjects for that section.
5. Review the student-section-subject-faculty allocation matrix.

The backend exposes these operations under `/api/allocation`. Subject assignments
reuse `FacultyAssignment`, which keeps attendance, assessment, academic activity,
and integrity authorization aligned with the same section and faculty relationship.
All allocation endpoints derive the institution scope from the authenticated user
for institution users and validate every referenced academic entity before writing.

---

## Architecture Principle

```
                        SUPER ADMIN
                             |
                   GLOBAL PLATFORM ACCESS
                             |
        +--------------------+--------------------+
        |                    |                    |
   Institution A        Institution B        Institution C
        |                    |                    |
     Admin A              Admin B              Admin C
        |                    |                    |
   +----+----+          +----+----+          +----+----+
   |         |          |         |          |         |
Faculty   Students   Faculty   Students   Faculty   Students
```

### Critical Multi-Tenant Isolation Rule
- **Institution A Admin** can ONLY access Institution A data.
- **Institution B Admin** can ONLY access Institution B data.
- **Faculty** & **Students** are strictly scoped to their assigned institution.
- **Super Admin** has global platform-level access across all institutions.
- **Server-Side Enforcement**: The backend server **never trusts** `institutionId` supplied in frontend request bodies for non-Super Admin users. It automatically assigns `institutionId = req.user.institutionId`.

---

## Technology Stack

### Frontend
- **Framework**: React.js v18 (built with Vite)
- **Styling**: Tailwind CSS v3 (Custom Dark Glassmorphic Design System)
- **Routing**: React Router DOM v6 (Protected & Role-Based Routes)
- **Icons**: Lucide React
- **HTTP Client**: Axios with Interceptors
- **State Management**: React Context API (`AuthContext`)

### Backend
- **Runtime**: Node.js
- **Web Framework**: Express.js
- **Database**: MongoDB with Mongoose ODM
- **Authentication**: JWT (JSON Web Tokens) with HTTP-only Cookies
- **Password Security**: `bcryptjs` (salt rounds = 10)
- **Security Middlewares**: Helmet, CORS, Express Rate Limit, Cookie Parser

---

## Project Directory Structure

```
edutrust/
├── client/                     # Vite + React Frontend Application
│   ├── src/
│   │   ├── components/         # Common UI components & Layouts
│   │   ├── context/            # AuthContext provider
│   │   ├── pages/              # Role-specific dashboard & management pages
│   │   ├── routes/             # ProtectedRoute & RoleBasedRoute
│   │   ├── services/           # Axios API client
│   │   ├── App.jsx             # Main Router configuration
│   │   └── main.jsx
│   ├── package.json
│   └── vite.config.js
│
├── server/                     # Node.js Express REST API Backend
│   ├── config/                 # Database connection (MongoDB)
│   ├── controllers/            # Auth, SuperAdmin, InstAdmin, Dept, User, Audit controllers
│   ├── middleware/             # requireAuth, requireRole, requireInstitutionAccess, errorHandler
│   ├── models/                 # Mongoose schemas (User, Institution, Department, AuditLog)
│   ├── routes/                 # Express API routers
│   ├── seed/                   # Seed script for initial test data
│   ├── tests/                  # Multi-tenancy security test runner
│   ├── utils/                  # JWT token helpers & AuditLogger
│   ├── app.js                  # Express middleware configuration
│   └── server.js               # Express entrypoint
│
├── .env.example                # Sample environment file
├── EduTrust_Module1.postman_collection.json # Exported Postman API collection
└── README.md
```

---

## Installation & Environment Setup

### Prerequisites
- Node.js (v18+ recommended)
- MongoDB Server running locally (`mongodb://127.0.0.1:27017`) or MongoDB Atlas connection string.

### 1. Environment Variables Configuration
Copy `.env.example` to `.env` inside `server/` (or root):

```ini
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/edutrust_module1
JWT_SECRET=<long-random-secret>
JWT_EXPIRES_IN=1d
CLIENT_URL=http://localhost:5173
COOKIE_SECRET=<long-random-cookie-secret>

# Required by `npm run seed`; use unique values and keep them out of source control.
SEED_SUPER_ADMIN_PASSWORD=<unique-password>
SEED_INSTITUTION_ADMIN_PASSWORD=<unique-password>
SEED_FACULTY_PASSWORD=<unique-password>
SEED_STUDENT_PASSWORD=<unique-password>
```

---

### Module 4 integrity test database safety

`npm run test:module4` requires an explicit `MONGODB_URI` with a dedicated
disposable database name. It rejects the application database
`edutrust_module1`, known development/production names, and database names
configured through related MongoDB environment variables before opening a
MongoDB connection. The test never uses the shared `config/db.js` fallback.

Run the configuration guard without MongoDB:

```powershell
cd C:\Users\gudel\OneDrive\Desktop\edutrust\server
npm run test:module4-config
```

Run the integrity test only against a disposable database:

```powershell
cd C:\Users\gudel\OneDrive\Desktop\edutrust\server
$env:MONGODB_URI = 'mongodb://127.0.0.1:27017/edutrust_module4_disposable'
$env:BLOCKCHAIN_ADAPTER = 'unavailable'
npm run test:module4
Remove-Item Env:MONGODB_URI
Remove-Item Env:BLOCKCHAIN_ADAPTER
```

Do not use the populated development database for this test. The test creates
temporary fixtures and cleans them up; dispose of the dedicated database
separately after validation.

---

### 2. Backend Installation & Running

```bash
# Navigate to server directory
cd server

# Install dependencies
npm install

# Run database seed script (Populates Super Admin + 3 Institutions)
npm run seed

# Start development server
npm run dev
```

The backend server will run on `http://localhost:5000`.

---

### 3. Frontend Installation & Running

Open a new terminal window:

```bash
# Navigate to client directory
cd client

# Install dependencies
npm install

# Start Vite dev server
npm run dev
```

The web UI will open at `http://localhost:5173`.

---

## Seed Data & Demo Accounts

For temporary local development, set `LOCAL_DEV_SEED_PASSWORD` once in the
ignored local `.env` file. When `NODE_ENV=development`, that value is used for
all seeded roles if the role-specific `SEED_*_PASSWORD` variables are absent.
This convenience fallback is ignored in every other environment. For safer
role-specific credentials, set all four `SEED_*_PASSWORD` variables instead.
The seed command clears the configured collections before recreating the seed
dataset; never run it against data that must be preserved.

The seed script creates the following pre-configured test users:

| Role | Institution | Email | Password |
| :--- | :--- | :--- | :--- |
| **SUPER_ADMIN** | Global Platform (`null`) | `superadmin@edutrust.edu` | Value of `SEED_SUPER_ADMIN_PASSWORD` |
| **INSTITUTION_ADMIN** | ABC University (`ABC001`) | `admin@abc.edu` | Value of `SEED_INSTITUTION_ADMIN_PASSWORD` |
| **INSTITUTION_ADMIN** | XYZ Institute of Tech (`XYZ002`) | `admin@xyz.edu` | Value of `SEED_INSTITUTION_ADMIN_PASSWORD` |
| **INSTITUTION_ADMIN** | PQR Global College (`PQR003`) | `admin@pqr.edu` | Value of `SEED_INSTITUTION_ADMIN_PASSWORD` |
| **FACULTY** | ABC University (CSE) | `alan@abc.edu` | Value of `SEED_FACULTY_PASSWORD` |
| **STUDENT** | ABC University (CSE) | `alice@abc.edu` | Value of `SEED_STUDENT_PASSWORD` |

Passwords are supplied through the local environment and are never printed by
the seed script.

---

## Automated Multi-Tenancy Security Tests

Module 1 includes an automated test script (`server/tests/multiTenancy.test.js`) that programmatically verifies all 10 required multi-tenant security rules:

```bash
cd server
npm run test:security
```

### Verified Multi-Tenancy Rules:
1. **TEST 1**: Admin A (`INST001`) attempting Super Admin endpoint -> `403 Forbidden`
2. **TEST 2**: Admin A (`INST001`) retrieving Student from `INST002` -> `403 Forbidden` / `404 Not Found`
3. **TEST 3**: Faculty A (`INST001`) attempting to access Faculty B from `INST002` -> `403 Forbidden`

## Module 3 — Student Academic Activity & Records

Module 3 extends the existing tenant-aware API with attendance, assessments, assessment
results, participation, academic timelines, and activity summaries. It reuses the existing
authentication, role middleware, academic structure, enrollment, faculty assignment, Axios
client, audit logger, and dark UI.

### Backend models and API

- `AttendanceSession` and `AttendanceRecord` prevent duplicate student/session entries.
- `Assessment` supports draft, published, and archived states; `AssessmentResult` validates
  marks against the assessment maximum.
- `Participation` stores attributed events without converting them into grades.
- `AssessmentResult` records authenticated creator/updater attribution for new results,
  publication metadata, and correction history with required correction reasons. The
  existing assessment publication flow remains the visibility gate; independent approval
  is not enabled.
- Module 3 endpoints are available under `/api/module3` (and compatible `/api` aliases):
  sessions, attendance records, assessments, results, participation, attendance summaries,
  academic timelines, and dashboards.
- Non-Super Admin tenant scope is always derived from the authenticated user. Faculty writes
  require an active `FacultyAssignment`; student reads are limited to the student's own
  enrollment and published assessments/results. Writes are audit logged.

Attendance percentage counts `PRESENT` and `LATE` records over recorded sessions; `EXCUSED`
records are reported separately and do not count as present. A zero-session summary returns
`0` rather than dividing by zero.

### Frontend routes

Role-scoped activity views are available at:

- Admin: `/admin/academic-activity`, `/admin/attendance`, `/admin/assessments`,
  `/admin/participation`, `/admin/academic-records`
- Faculty: `/faculty/academic-activity`, `/faculty/attendance`, `/faculty/assessments`,
  `/faculty/assessment-results`, `/faculty/participation`, `/faculty/academic-records`
- Student: `/student/academic-activity`, `/student/attendance`, `/student/assessments`,
  `/student/results`, `/student/participation`, `/student/academic-records`

These screens provide loading, empty, error, refresh, search, pagination metadata, and
role-aware navigation states. Blockchain anchoring, offline synchronization, conflict
resolution, and Random Forest prediction remain future modules.

## Module 4 — Academic Record Integrity Phase 1

Module 4 stores immutable, revision-aware SHA-256 evidence for server-created or
server-corrected assessment results, participation records, and attendance records.
Verification is available at:

```text
GET /api/module4/integrity/:recordType/:recordId/verify
```

Supported `recordType` values are `assessmentResult`, `participation`, and
`attendanceRecord`. Students can verify only their own published results and their own
academic activity. Faculty access is limited to active assignments, and administrators
remain institution-scoped. A Super Admin must provide the institution scope explicitly.

The hashed envelope uses canonicalization version `academic-record-canonical-v1`.
Included fields are the schema and canonicalization versions, record type and stable
record ID, institution ID, enrollment/student internal references, academic context
IDs, subject labels, protected published academic values, revision number, creation and
revision timestamps, and available authenticated provenance references. For results,
the protected values include assessment identifiers/title/type/date/mark limits,
marks, grade, feedback, and status. For participation, they include activity date,
type, description, and score. For attendance, they include session/date/type/topic
and attendance status.

Excluded fields include passwords, tokens, IP addresses, confidential participation
notes, personal names/emails, arbitrary frontend fields, and untrusted actor IDs or
timestamps. Object keys are sorted recursively; dates are UTC ISO strings with
millisecond precision; finite numbers are normalized with `-0` represented as `0`;
strings and booleans are preserved; missing values are represented as `null`.

Verification returns `HASH_COMPUTED`, `HASH_MISMATCH`,
`HISTORICAL_REVISION_UNAVAILABLE` for legacy records without stored evidence, or
`VERIFICATION_ERROR`. This phase does not provide blockchain anchoring, QR codes, or
blockchain verification claims.

### Module 4 Phase 2 — Permissioned blockchain anchoring

Phase 2 defines a Fabric Gateway adapter for anchoring only the Phase 1 revision
hash and an opaque revision reference. No student names, marks, attendance details,
participation notes, credentials, or full envelopes are sent to the blockchain.
The expected chaincode contract exposes `AnchorRecord(payload)` and
`GetAnchor(anchorKey)`.

The backend uses the adapter only when `BLOCKCHAIN_ADAPTER=fabric` and all
server-side Fabric certificate, key, TLS, peer, channel, and chaincode settings
are present. The current checkout has no Fabric development network or deployed
chaincode, so its default behavior is honest `UNAVAILABLE` evidence; MongoDB
anchor metadata is never treated as blockchain proof.

Endpoints:

```text
POST /api/module4/integrity/:recordType/:recordId/anchor
POST /api/module4/integrity/:recordType/:recordId/anchor/retry
GET  /api/module4/integrity/:recordType/:recordId/verify
GET  /api/module4/integrity/network-status
```

Anchors are idempotent per record revision, use bounded manual retries through
the administrator retry endpoint, and store pending, confirmed, failed, and
unavailable transaction evidence in `AcademicRecordAnchor`. Confirmed anchors
are immutable; a correction creates a new Phase 1 revision and therefore a new
anchor key. `network-status` and retry operations are administrator-only.
Students can view blockchain status through the existing academic activity
verification control but cannot submit or retry anchors.

The adapter unit tests use isolated fake adapter objects and do not prove a real
blockchain transaction. A real Fabric test requires a running permissioned
network, deployed chaincode, and credentials configured only in the server
environment; no such network was available during this implementation.

#### Reproducible local Fabric network

The repository includes a real-network setup under `scripts/fabric` and chaincode
under `fabric/chaincode/anchor-contract`. The setup uses the official Hyperledger
Fabric `test-network` at tag `v2.5.7`, creates `mychannel` with the CA identities,
and deploys the `edutrust-anchor` Node chaincode. The chaincode implements exactly
the Gateway adapter calls:

```text
AnchorRecord(payload)
GetAnchor(anchorKey)
```

`AnchorRecord` stores only the adapter payload plus the trusted chaincode
transaction ID. Re-submitting the same `anchorKey` and identical payload is
idempotent; reusing the key with a different hash or revision fails. The
contract deliberately does not generate wall-clock timestamps during endorsement,
because nondeterministic timestamps would prevent valid Fabric endorsement.

On Windows, prerequisites are:

1. Docker Desktop using Linux containers, with the Docker daemon running.
2. Git for Windows (Git Bash) or WSL 2.
3. Node.js 18 or newer for the chaincode package and EduTrust server.
4. Internet access once to clone `fabric-samples` and pull Fabric images.

The current machine was checked during this implementation: `docker`, `peer`,
`orderer`, and `fabric-ca-client` were not available, so a real network could
not be started here.

Run from PowerShell after installing Docker Desktop and Git/WSL:

```powershell
.\scripts\fabric\setup-test-network.ps1
```

The script clones `fabric-samples` into ignored `.local/fabric-samples`,
starts the CA-backed two-organization test network, creates the channel, deploys
the chaincode, and writes generated certificate/key paths to the ignored
`server/.env.fabric.local`. Review that file and merge its values into the local
`server/.env`; never commit it. To stop the network:

```powershell
.\scripts\fabric\setup-test-network.ps1 -Down
```

Then start EduTrust from `server` with `BLOCKCHAIN_ADAPTER=fabric` and the
generated values. Submit a real anchor by using the existing authorized
`POST /api/module4/integrity/:recordType/:recordId/anchor` endpoint. The response
will remain `PENDING` until the adapter reconciles the Fabric transaction. Verify
the record again after reconciliation; `ANCHOR_CONFIRMED` includes the retrieved
Fabric payload separately from the local record hash result. Independently inspect
the same key with Fabric CLI from the `fabric-samples/test-network` shell using
`peer chaincode query -C mychannel -n edutrust-anchor -c '{"Args":["GetAnchor","<anchorKey>"]}'`.

This setup does not create a fake network, silently use MongoDB as a chain, or
claim a confirmed anchor when Docker/Fabric is unavailable.

Run the existing regression suites after starting MongoDB:

```bash
cd server
npm run test:security
npm run test:academic
```
4. **TEST 4**: Student A attempting to access Student B's profile -> `403 Forbidden`
5. **TEST 5**: Frontend sending `institutionId = INST002` in POST body -> Backend overrides to `INST001`
6. **TEST 6**: Inactive user login attempt -> `403 Forbidden`
7. **TEST 7**: Invalid JWT request -> `401 Unauthorized`
8. **TEST 8**: Duplicate email registration -> `409 Conflict`
9. **TEST 9**: Admin A creating faculty using a department from `INST002` -> `403 Forbidden`
10. **TEST 10**: Query parameter tenant spoofing ignored by backend filters -> Only `INST001` data returned

---

## Postman API Testing

An exported Postman Collection is available in the project root: `EduTrust_Module1.postman_collection.json`.
Import this file into Postman to test authentication, institution management, department CRUD, user management, and audit logs.

---

## Module 2: Institution & Academic Structure

### Academic hierarchy

```text
Institution
     Department
          Program
               Academic Year
                    Semester
                         Section
                              Faculty Assignments
                              Student Enrollments
```

Module 2 adds `Program`, `AcademicYear`, `Semester`, `Section`, `FacultyAssignment`, and `StudentEnrollment`. The existing `Department` model is extended and reused. Every model stores `institutionId`; relationship validation verifies that referenced records belong to the same institution and that the hierarchy matches.

Student placement is stored in `StudentEnrollment`, preserving academic history instead of putting a single placement on `User`. Active duplicate enrollments for the same structure are rejected, while historical year and semester placements remain valid. Compound indexes cover tenant/code, academic hierarchy, assignments, and enrollment lookups.

### API endpoints

All endpoints use the existing `/api` base, HTTP-only JWT authentication, and the existing Express response and error handling conventions:

| Resource | Endpoints |
| :--- | :--- |
| Departments | `/api/departments` and `/api/departments/:id` |
| Programs | `/api/programs` and `/api/programs/:id` |
| Academic years | `/api/academic-years` and `/api/academic-years/:id` |
| Semesters | `/api/semesters` and `/api/semesters/:id` |
| Sections | `/api/sections` and `/api/sections/:id` |
| Faculty assignments | `/api/faculty-assignments` and `/api/faculty-assignments/:id` |
| Student enrollments | `/api/student-enrollments` and `/api/student-enrollments/:id` |
| Aggregated structure | `GET /api/academic-structure` |

Collection endpoints support `page`, `limit`, `search`, `status`, and resource-specific relationship filters. Responses include pagination metadata. Academic years additionally support `PATCH /:id/current`; setting one current year clears the previous current year for that institution.

### Roles and tenant security

- `SUPER_ADMIN` can inspect all institutions and create structures for an explicitly selected institution.
- `INSTITUTION_ADMIN` can manage only their own institution's structure, assignments, and enrollments.
- `FACULTY` can read relevant structure and assignments but cannot mutate academic structure.
- `STUDENT` can read only their own enrollment and relevant structure.

For every non-super-admin request, the backend derives `institutionId` from `req.user` and ignores body or query tenant overrides. Reads, updates, deletes, and all foreign-key relationships are tenant-scoped server-side. Invalid relationships return `400`, authorization failures return `403`, missing resources return `404`, and duplicate keys return `409`.

### Frontend pages

The existing React application includes admin routes for `/admin/academic-structure`, `/admin/departments`, `/admin/programs`, `/admin/academic-years`, `/admin/semesters`, `/admin/sections`, `/admin/faculty-assignments`, and `/admin/student-enrollments`. Faculty views are under `/faculty/academic-structure`, `/faculty/my-assignments`, and `/faculty/my-sections`; student views are under `/student/academic-structure` and `/student/my-enrollment`; super-admin inspection is under `/super-admin/academic-structure`.

These pages reuse the existing dark glassmorphic layout, protected and role-based routes, cards, tables, loading/empty/error states, modals, toast notifications, pagination, and centralized `academicStructureService.js`. Forms use dependent department, program, academic-year, semester, and section selections where relevant.

### Seed data and tests

The seed preserves Module 1 accounts and creates two departments per institution, realistic programs, academic years `2025-26` and `2026-27` with `2026-27` current, valid semesters and sections, faculty assignments, and historical/current student enrollments. All generated relationships remain institution-local.

Run the checks from the repository root:

```bash
cd server
npm run test:security
npm run test:academic
```

`test:security` covers the original Module 1 tenant and access rules. `test:academic` covers foreign-resource isolation, cross-tenant relationship rejection, institution spoofing, faculty write denial, current-year uniqueness, and invalid hierarchy relationships. Module 2 does not implement attendance, assessments, provenance hashing, evidence, synchronization, conflict resolution, prediction, or analytics; those remain future modules.

Known limitations: the focused academic test runner covers the highest-risk tenant and relationship cases, while broader CRUD and UI behavior is exercised through the application and can be expanded as later modules add consumers. Module 3 can reference the stable `institutionId`, `departmentId`, `programId`, `academicYearId`, `semesterId`, `sectionId`, `studentId`, and `facultyId` relationships without changing the Module 2 source of truth.

## Future Module Expansion Roadmap

Module 1 provides the foundation for:
- **Module 2**: Institution & Academic Structure
- **Module 3**: Student Academic Activity & Records
- **Module 4**: Provenance & Record Integrity
- **Module 5**: Evidence & Verification
- **Module 6**: Offline-First Data Capture
- **Module 7**: Synchronization + Duplicate + Conflict Resolution
- **Module 8**: Multi-Model Early-Warning Prediction (`DEMO_ONLY`)
- **Module 9**: Record Verification + Audit Trail
- **Module 10**: Analytics + Research Evaluation

---

## Multi-Model ML Training, Execution & API Documentation (`DEMO_ONLY`)

EduTrust includes a Python FastAPI Machine Learning service (`ml-service/`) evaluating **three algorithms** (**Random Forest**, **Logistic Regression**, and **Decision Tree**) across **two prediction objectives** (**14-day Attendance Shortage** and **30-day lookahead Academic Difficulty**), producing **six trained classification pipelines**.

> **Operational Safety Notice:** Synthetic ML models remain strictly tagged `DEMO_ONLY` and never override deterministic rule-based operational risk statuses or early warnings.

### 1. Training Pipeline & Report Generation

```bash
cd ml-service
.\.venv\Scripts\python.exe train_model.py
```

Running `train_model.py` executes:
- Automated Exploratory Data Analysis (`eda.py`) on `ml-service/datasets/risk_features_dataset.csv`
- Identical 80:20 student-grouped train/test splitting (`GroupShuffleSplit`, `random_state=42`) & 5-fold `StratifiedGroupKFold` CV (`preprocess.py`)
- `GridSearchCV` hyperparameter tuning and pre-test candidate selection (`train_model.py`)
- Untouched test evaluation, student-grouped 95% bootstrap CIs, inference timing, and temporal validation (`evaluate_model.py`)
- Generation of all 6 model `.joblib` artifacts in `ml-service/models/`, JSON schemas/reports in `ml-service/reports/`, 65 high-resolution PNG graphs in `ml-service/reports/graphs/`, and the 14-sheet workbook `EduTrust_ML_Model_Comparison.xlsx` at repository root.

### 2. Running the FastAPI ML Service & Tests

```bash
cd ml-service
.\.venv\Scripts\uvicorn.exe app:app --host 127.0.0.1 --port 8000
.\.venv\Scripts\python.exe -m pytest -v
```

### 3. ML Service & Node.js Backend Endpoints

**Python FastAPI (`http://127.0.0.1:8000`)** *(protected by `X-API-Key` when `ML_SERVICE_API_KEY` is configured)*:
- `GET /health` — Service readiness and loaded model count (`6/6`)
- `GET /model/info` — Selected operational model metadata and horizons
- `GET /models/comparison` — Complete EDA, CV, test metrics, hyperparameters, feature importance, and graph catalog (`model_comparison_metrics.json`)
- `GET /models/selected` — Selected candidate models (`selected_models.json`) and rationale
- `GET /reports/graphs/{filename}` — Streams PNG evaluation charts securely
- `POST /predict` — Single-student prediction using selected candidate models (with independent attendance/academic sufficiency checks)
- `POST /predict/compare` — Side-by-side inference across Random Forest, Logistic Regression, and Decision Tree
- `POST /predict/batch` — Batch inference up to 100 students

**Node.js Backend Proxy Endpoints (`http://127.0.0.1:5000/api/risk/ml/*`)** *(JWT + `SUPER_ADMIN`/`INSTITUTION_ADMIN`/`FACULTY` RBAC + Multi-Tenant Isolated)*:
- `GET /api/risk/ml/comparison` — Fetches multi-model benchmark metrics & EDA (with read-only persisted report fallback if FastAPI is offline)
- `GET /api/risk/ml/selected` — Fetches selected candidate configuration
- `GET /api/risk/ml/graphs/:filename` — Authenticated PNG graph proxy
- `POST /api/risk/ml/compare-predict` — Accepts `{ studentId }` (tenant-scoped student telemetry) or `{ features }` (25-feature demo payload) for live 3-algorithm comparison (`DEMO_ONLY`)
- Frontend UI Route: `/admin/ml-comparison`, `/super-admin/ml-comparison`, `/faculty/ml-comparison`
