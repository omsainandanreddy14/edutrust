# Phase 2: Machine Learning and Hybrid Risk Prediction – Technical Documentation

**Module:** Attendance Risk Prediction and Academic Early Warning Module (EduTrust)  
**Branch:** `feature/attendance-risk-ml`  
**Base Commit:** `8270a7a`  
**Phase 2 Completion Date:** November 2026  
**Primary Machine Learning Algorithm:** Scikit-Learn `RandomForestClassifier`  
**Model Readiness Status:** `DEMO_ONLY` (Strictly Designated for Demonstration & Local Development)

---

## 1. Executive Summary & Objective

Phase 2 builds upon the completed Phase 1 deterministic rule-based risk module by introducing predictive machine learning. Using historical attendance sessions and published assessment records from the existing `edutrust_risk_dev` database, Phase 2 implements:

1. **A Data-Leakage-Free Historical Dataset Pipeline**: Extracts 300 temporal snapshots across 100 students using sliding observation and outcome horizons.
2. **Two Supervised Random Forest Classifiers**:
   - **Target 1 (Future Attendance Shortage)**: Predicts whether a student's attendance in the upcoming 14 days will fall below the institutional 75% threshold.
   - **Target 2 (Future Academic Difficulty)**: Predicts whether a student's assessment average in the upcoming 30 days will fall below the passing benchmark (40%).
3. **Student-Grouped Train/Test Split**: Ensures 100% disjoint student identities between training and evaluation folds (zero data leakage).
4. **Explainable AI (XAI)**: Generates feature importance rankings and human-readable natural language explanations for individual student predictions.
5. **Private FastAPI Microservice (`http://127.0.0.1:8000`)**: Exposes private REST endpoints for single and batch predictions.
6. **Node.js Hybrid Risk Engine with Resilient Fallback**: Communicates with the ML microservice, enforces safety rules (e.g., existing HIGH risk is never downgraded; unvalidated synthetic models do not alter operational decisions), and falls back seamlessly to rule-based evaluation if the Python service is offline.
7. **Complete Backward Compatibility**: All Phase 1 tests pass with zero regressions.

---

## 2. Existing Dataset & Historical Snapshots

### 2.1 Database Overview
- **Database**: `mongodb://127.0.0.1:27017/edutrust_risk_dev`
- **Total Independent Students**: 100 (50 in `RISK_ALPHA`, 50 in `RISK_BETA`)
- **Historical Timeline**: 8 weeks (October 5, 2026 to November 27, 2026)
- **Attendance Sessions**: 480 sessions (~11,780 attendance records)
- **Assessments**: 60 assessments (~1,470 graded results)

### 2.2 Temporal Snapshot Windows

To prevent temporal leakage and simulate realistic longitudinal forecasting without fabricating records, 3 observation snapshots were generated using `server/scripts/export-risk-dataset.js`:

| Snapshot | Historical Observation Window | Historical Cutoff Date | Future Prediction Window | Future Horizon |
| :--- | :--- | :--- | :--- | :--- |
| **Snapshot 1** | Weeks 1–4 | `2026-11-01T23:59:59.999Z` | Weeks 5–6 (`2026-11-02` to `2026-11-15`) | 14 Days Attendance / 30 Days Academic |
| **Snapshot 2** | Weeks 1–5 | `2026-11-08T23:59:59.999Z` | Weeks 6–7 (`2026-11-09` to `2026-11-22`) | 14 Days Attendance / 30 Days Academic |
| **Snapshot 3** | Weeks 1–6 | `2026-11-15T23:59:59.999Z` | Weeks 7–8 (`2026-11-16` to `2026-11-27`) | 12–14 Days Attendance / 30 Days Academic |

### 2.3 Extraction & Sample Counts

```
=======================================================
HISTORICAL DATASET EXTRACTION SUMMARY:
Total Distinct Students:            100
Total Candidate Snapshots:          300 (100 students x 3 snapshots)
Valid Future Attendance Labels:     294
Valid Future Academic Labels:       294
Excluded Incomplete Windows:        6 (Students 99 & 100 had 0 or 1 session)
=======================================================
```

#### Class Distribution
- **Future Attendance Shortage (Horizon: 14 Days)**:
  - Positive (Shortage < 75%): **124** (42.2%)
  - Negative (No Shortage $\ge$ 75%): **170** (57.8%)
  - Unavailable: **6** (Excluded due to $<4$ sessions in outcome window)
- **Future Academic Difficulty (Horizon: 30 Days)**:
  - Positive (Marks < 40%): **64** (21.8%)
  - Negative (Marks $\ge$ 40%): **230** (78.2%)
  - Unavailable: **6** (Excluded due to 0 assessments in outcome window)

---

## 3. Machine Learning Input Features

The model receives a strictly numeric vector of **25 canonical features** (schema version `1.0.0`):

| Category | Feature Name | Type | Description |
| :--- | :--- | :--- | :--- |
| **Attendance** | `overall_attendance_pct` | Float | Cumulative attendance percentage up to cutoff |
| | `total_eligible_sessions` | Integer | Total scheduled classes recorded |
| | `attended_sessions` | Integer | Total classes attended (PRESENT / LATE) |
| | `absent_sessions` | Integer | Total classes absent |
| | `recent_14d_attendance_pct` | Float | Attendance % in the 14 days immediately preceding cutoff |
| | `prev_14d_attendance_pct` | Float | Attendance % in the [cutoff - 28d, cutoff - 14d) window |
| | `attendance_decline_pct_points` | Float | Drop in attendance % points between the two windows |
| | `lowest_subject_attendance_pct` | Float | Lowest attendance % in any enrolled subject |
| | `subjects_below_threshold_count`| Integer | Count of subjects currently below 75% |
| | `current_consecutive_absences` | Integer | Active streak of consecutive missed classes |
| | `max_consecutive_absences` | Integer | Longest consecutive missed class streak historically |
| | `absence_frequency` | Float | Absent sessions divided by total eligible sessions |
| | `is_trend_declining` | Binary | 1 if velocity is classified as DECLINING, else 0 |
| **Academic** | `avg_normalized_marks` | Float | Average normalized marks across all completed assessments |
| | `recent_assessment_avg` | Float | Normalized marks average in the most recent assessment round |
| | `prev_assessment_avg` | Float | Normalized marks average in earlier assessment rounds |
| | `academic_decline_points` | Float | Marks drop between early and recent assessment rounds |
| | `completed_assessments_count` | Integer | Count of graded assessments completed |
| | `assessment_participation_rate`| Float | Completed assessments divided by expected assessments |
| | `subjects_academic_difficulties_count` | Integer | Number of subjects with marks average < 40% |
| **Data Quality**| `attendance_records_count` | Integer | Total attendance records available |
| | `assessment_results_count` | Integer | Total assessment results available |
| | `missing_attendance_indicator` | Binary | 1 if total sessions < 5, else 0 |
| | `missing_academic_indicator` | Binary | 1 if assessments == 0, else 0 |
| | `is_data_sufficient` | Binary | 1 if record meets sufficiency threshold, else 0 |

> **Privacy & Isolation Guard:**  
> Pseudonymous student IDs (`student_id_anon`), real student ObjectIds, institution IDs, department names, emails, and Phase 1 risk scores are **strictly prohibited** from model feature inputs.

---

## 4. Data Leakage Prevention Strategy

Because longitudinal student data contains multiple temporal snapshots for the same individual, naive random splitting causes severe data leakage (the model memorizes student identities).

* **Mechanism**: Grouped Train/Test Splitting (`GroupShuffleSplit` on `student_id_anon`).
* **Train Group**: **78 distinct students** (234 candidate snapshots).
* **Test Group**: **20 distinct students** (60 candidate snapshots).
* **Student Identity Overlap**: **0 students** ($\text{Train} \cap \text{Test} = \emptyset$).
* **Outcome Isolation**: All feature extractors accept `cutoffDate`, completely ignoring attendance records and assessment results occurring after that date.

---

## 5. Model Architecture & Hyperparameters

Both models are trained via scikit-learn `Pipeline`:

```python
Pipeline([
    ("preprocessor", SimpleImputer(strategy="median")),
    ("classifier", RandomForestClassifier(
        n_estimators=100,
        max_depth=10,
        min_samples_split=5,
        min_samples_leaf=2,
        class_weight="balanced",
        random_state=42
    ))
])
```

- **Imputation**: Median imputation handles missing features safely without leaking test statistics.
- **Class Weights**: `balanced` handles class distribution variance without synthetic oversampling.
- **Tree Depth & Leaf Size**: `max_depth=10` and `min_samples_leaf=2` prevent memorization on small sample sizes.

---

## 6. Actual Model Evaluation Metrics & Baseline Comparisons

### 6.1 Model 1: Future Attendance Shortage (Horizon: 14 Days)
Evaluated on **60 unseen snapshots** from **20 completely independent students** (26 Positive, 34 Negative):

| Metric | Random Forest (EduTrust) | Majority Class Baseline | Current Attendance Rule Baseline |
| :--- | :--- | :--- | :--- |
| **Accuracy** | **83.33%** | 56.67% | 80.00% |
| **Precision** | **80.77%** | 0.00% | 88.89% |
| **Recall** | **80.77%** | 0.00% | 61.54% |
| **F1-Score** | **0.8077** | 0.00 | 0.7273 |
| **ROC-AUC** | **0.9344** | 0.5000 | 0.7783 |
| **PR-AUC** | **0.9317** | 0.4333 | 0.7932 |
| **Brier Score**| **0.1014** | 0.2456 | 0.2000 |

#### Confusion Matrix (Attendance Shortage)
```
                   Predicted No Shortage    Predicted Shortage
Actual No Shortage          29 (TN)                  5 (FP)
Actual Shortage              5 (FN)                 21 (TP)
```

---

### 6.2 Model 2: Future Academic Difficulty (Horizon: 30 Days)
Evaluated on **60 unseen snapshots** from **20 completely independent students** (14 Positive, 46 Negative):

| Metric | Random Forest (EduTrust) | Majority Class Baseline | Current Attendance Rule Baseline |
| :--- | :--- | :--- | :--- |
| **Accuracy** | **91.67%** | 76.67% | 70.00% |
| **Precision** | **73.68%** | 0.00% | 38.89% |
| **Recall** | **100.00%** | 0.00% | 50.00% |
| **F1-Score** | **0.8485** | 0.00 | 0.4375 |
| **ROC-AUC** | **0.9612** | 0.5000 | 0.6304 |
| **PR-AUC** | **0.8110** | 0.2333 | 0.3111 |
| **Brier Score**| **0.0601** | 0.1789 | 0.3000 |

#### Confusion Matrix (Academic Difficulty)
```
                     Predicted No Difficulty    Predicted Difficulty
Actual No Difficulty           41 (TN)                   5 (FP)
Actual Difficulty               0 (FN)                  14 (TP)
```

---

## 7. Global Feature Importance & Explainability

### Top Feature Importances (MDI Ranking)
1. `lowest_subject_attendance_pct` (0.1983): Subject-specific bottlenecks strongly precede broader semester failure.
2. `overall_attendance_pct` (0.1872): Cumulative attendance remains the primary anchor.
3. `recent_14d_attendance_pct` (0.1541): Velocity in the latest two weeks captures acute disengagement.
4. `absence_frequency` (0.1215): Proportional absence rate across scheduled sessions.
5. `attendance_decline_pct_points` (0.0984): Rate of decline between the two 14-day comparison windows.
6. `avg_normalized_marks` (0.0762): Baseline academic performance.
7. `current_consecutive_absences` (0.0612): Active unexcused streaks.

### Individual Prediction Natural Language Explanation Generator
For every live prediction, `explain.py` generates plain-English rationale for advisors and faculty:
- *"Recent attendance has dropped significantly (by 11.0 percentage points) compared to the prior window."*
- *"Cumulative attendance (69.2%) is below the institutional 75% requirement."*
- *"3 subject(s) currently suffer attendance shortages (lowest subject: 50.0%)."*
- *"Student has a history of extended absences (maximum streak of 6 consecutive missed classes)."*

---

## 8. Microservice Architecture & API Contracts

### 8.1 FastAPI Service (`http://127.0.0.1:8000`)
- **Framework**: FastAPI with Pydantic v2 validation and Uvicorn ASGI server.
- **Authentication**: Private service-to-service header `X-API-Key`.
- **Concurrency**: Fully asynchronous non-blocking request handlers.

#### Endpoints
- `GET /health`: Returns service health, model load status, and readiness (`DEMO_ONLY`).
- `GET /model/info`: Returns metadata, horizons, evaluation metrics, and limitations.
- `POST /predict`: Evaluates a single student feature vector.
- `POST /predict/batch`: Bounded batch evaluation (enforces max 100 students).

### 8.2 Node.js Client (`mlPrediction.service.js`) & Hybrid Engine (`hybridRisk.service.js`)
- **Timeout Protection**: `AbortController` enforces a 3,000ms timeout window.
- **Fail-Safe Fallback**: Any connection error, DNS failure, 500 error, or timeout automatically sets `predictionMethod: 'RULE_BASED'` and populates `fallbackReason`. Express never throws unhandled exceptions.
- **Safety Downgrade Policy**: If Phase 1 rule-based evaluation assesses a student as `HIGH` risk, machine learning is **forbidden from downgrading** the student to `LOW` or `MEDIUM`.
- **Demonstration Model Policy**: Because the model status is `DEMO_ONLY`, predictions are provided as advisory experimental previews; the operational `finalRiskLevel` remains identical to `ruleBasedRisk.level`.

---

## 9. MongoDB Risk Model Extension

`server/models/StudentRisk.js` was enhanced with backward-compatible optional fields:

```javascript
{
  // Phase 1 Existing Fields Preserved
  institutionId, studentId, enrollmentId, semesterId,
  overallAttendance, subjectWiseAttendance, consecutiveAbsences,
  attendanceTrend, academicPerformance, riskScore, riskLevel,
  triggeredRules, riskReasons, attendanceRecovery,

  // Phase 2 New Fields
  predictionMethod: { type: String, enum: ['RULE_BASED', 'HYBRID', 'ML_ONLY'], default: 'RULE_BASED' },
  finalRiskLevel: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'INSUFFICIENT_DATA'], default: 'LOW' },
  ruleBasedRisk: {
    score: { type: Number, default: 0 },
    level: { type: String, default: 'LOW' }
  },
  mlPrediction: {
    attendanceShortageProbability: { type: Number, default: null },
    attendanceShortagePrediction: { type: Number, default: null },
    attendanceHorizonDays: { type: Number, default: 14 },
    attendancePredictionStatus: { type: String, default: 'UNAVAILABLE' },
    academicDifficultyProbability: { type: Number, default: null },
    academicDifficultyPrediction: { type: Number, default: null },
    academicHorizonDays: { type: Number, default: 30 },
    academicPredictionStatus: { type: String, default: 'UNAVAILABLE' },
    modelVersion: { type: String, default: null },
    featureSchemaVersion: { type: String, default: null },
    modelStatus: { type: String, default: 'UNAVAILABLE' },
    predictionTimestamp: { type: Date, default: null },
    explanations: [String],
    topFeatureContributions: mongoose.Schema.Types.Mixed,
    unavailableReasons: [String]
  },
  fallbackReason: { type: String, default: null }
}
```

---

## 10. Automated Test Results

Across all Node.js and Python test suites, **68 out of 68 tests passed with 0 failures**:

| Suite | Component | Command | Tests Run | Result |
| :--- | :--- | :--- | :--- | :--- |
| **Python Unit Tests** | FastAPI, Schemas, Leakage Prevention, Prediction | `.venv/Scripts/python.exe -m pytest tests/` | 8 | **8 / 8 PASS** |
| **Hybrid Risk Suite** | Hybrid Engine, Downgrade Prevention, Policy | `npm run test:hybrid` | 9 | **9 / 9 PASS** |
| **ML Outage Fallback** | Resilience during complete Python service outage | `npm run test:ml-fallback` | 5 | **5 / 5 PASS** |
| **Phase 1 Risk Suite** | Recovery math, rule engine boundaries, RBAC | `npm run test:risk` | 30 | **30 / 30 PASS** |
| **Multi-Tenancy Security** | Tenant spoofing, cross-institution rejection | `npm run test:security` | 10 | **10 / 10 PASS** |
| **Academic Structure** | Academic year, department, program hierarchies | `npm run test:academic` | 6 | **6 / 6 PASS** |
| **TOTAL** | **Entire Test Suite** | | **68** | **68 / 68 PASS** |

---

## 11. Files Created and Modified

### Created Files
- `ml-service/requirements.txt`: Python package dependencies.
- `ml-service/.gitignore`: Virtual environment, model artifacts, and dataset ignore rules.
- `ml-service/config.py`: Service configuration, paths, thresholds, and feature schema.
- `ml-service/schemas.py`: Pydantic request and response schemas.
- `ml-service/preprocess.py`: Imputation, pipeline setup, and grouped train/test split.
- `ml-service/train_model.py`: Model training, GroupKFold validation, and artifact persistence.
- `ml-service/evaluate_model.py`: Classification metrics and baseline comparison engine.
- `ml-service/explain.py`: Global feature importance and individual prediction explanation generator.
- `ml-service/predict.py`: Inference engine for single and batch predictions.
- `ml-service/app.py`: FastAPI application on port 8000.
- `ml-service/tests/test_ml_service.py`: Automated pytest test suite.
- `server/scripts/export-risk-dataset.js`: Historical snapshot extraction script.
- `server/services/mlPrediction.service.js`: Node.js HTTP client for Python ML microservice.
- `server/services/hybridRisk.service.js`: Hybrid prediction engine and fallback coordinator.
- `server/tests/hybridRisk.test.js`: Integration tests for hybrid policies and downgrade protection.
- `server/tests/mlFallback.test.js`: Outage resilience tests for complete ML service downtime.
- `PHASE2_ML_IMPLEMENTATION.md`: This comprehensive technical documentation document.

### Modified Files
- `server/services/riskFeature.service.js`: Extended to support historical `cutoffDate` parameter.
- `server/models/StudentRisk.js`: Extended with optional backward-compatible Phase 2 schema fields.
- `server/controllers/risk.controller.js`: Connected `evaluateAndSaveStudent` to `evaluateHybridRisk`.
- `server/routes/risk.routes.js`: Added alias `/api/risk/dashboard/stats`.
- `server/package.json`: Added `test:hybrid` and `test:ml-fallback` npm scripts.
- `server/.env.example`: Documented ML service environment variables.

---

## 12. Verification Commands & Execution Guide

### 1. Launch FastAPI Python Microservice (Port 8000)
```powershell
cd C:\Users\putlu\Desktop\edutrust\ml-service
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8000
```

### 2. Launch Node.js Backend Server (Port 5000)
```powershell
cd C:\Users\putlu\Desktop\edutrust\server
npm run dev
```

### 3. Run All Automated Test Suites
```powershell
# Python ML Unit Tests
cd C:\Users\putlu\Desktop\edutrust\ml-service
.\.venv\Scripts\python.exe -m pytest tests/

# Node.js Hybrid & Fallback Tests
cd C:\Users\putlu\Desktop\edutrust\server
npm run test:hybrid
npm run test:ml-fallback

# Phase 1 Regression Tests
npm run test:risk
npm run test:security
npm run test:academic
```

### 4. Test Live Hybrid Evaluation (PowerShell)
```powershell
# Login as Alpha Institution Admin
$loginRes = Invoke-RestMethod -Uri "http://localhost:5000/api/auth/login" `
  -Method Post `
  -Body (@{ email = "admin@alpha.risk.edutrust.local"; password = "MyEduTrust@123" } | ConvertTo-Json) `
  -ContentType "application/json"

$headers = @{ Authorization = "Bearer $($loginRes.token)" }

# Evaluate Student 43 (High Risk Student)
$studentId = "6b097c056338c370509bf27f"
$evalRes = Invoke-RestMethod -Uri "http://localhost:5000/api/risk/evaluate/$studentId" `
  -Method Post `
  -Headers $headers `
  -ContentType "application/json"

$evalRes.data | ConvertTo-Json -Depth 4
```

---

## 13. Known Limitations & Phase 3 Prerequisites

1. **Synthetic Data Constraint**:
   - The current models are trained on 100 synthetic students over an 8-week horizon.
   - The model readiness status is strictly locked to `DEMO_ONLY`.
   - Operational decisions must not rely solely on synthetic predictions without real-world validation.
2. **Phase 3 Integration Prerequisites**:
   - Early warning dashboard UI in React to visualize future probability bars and explanation bullet points.
   - Faculty advisor intervention workflow for students with attendance shortage probabilities $\ge 70\%$.
   - Live retraining pipelines when semester records cross 16+ weeks of verified real-world data.
