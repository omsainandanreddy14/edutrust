# EduTrust – Multi-Model ML Implementation and Comparative Performance Analysis Report

**Project:** EduTrust Multi-Institution Academic Management & Attendance Early Warning Module  
**Dataset:** `ml-service/datasets/risk_features_dataset.csv` (`300` snapshots, `100` unique students, `36` columns)  
**Model Version:** `2.0.0` · **Feature Schema Version:** `1.0.0` · **Status:** `DEMO_ONLY`  
**Generated Artifacts:**  
- Excel Workbook: [`EduTrust_ML_Model_Comparison.xlsx`](file:///C:/Users/putlu/Desktop/edutrust/EduTrust_ML_Model_Comparison.xlsx) (14 worksheets)  
- Metrics & EDA JSON: [`model_comparison_metrics.json`](file:///C:/Users/putlu/Desktop/edutrust/model_comparison_metrics.json) & [`ml-service/reports/model_comparison_metrics.json`](file:///C:/Users/putlu/Desktop/edutrust/ml-service/reports/model_comparison_metrics.json)  
- Saved Models (6): `random_forest_attendance.joblib`, `logistic_regression_attendance.joblib`, `decision_tree_attendance.joblib`, `random_forest_academic.joblib`, `logistic_regression_academic.joblib`, `decision_tree_academic.joblib`  
- Visualizations: `65` high-resolution PNG graphs in [`ml-service/reports/graphs/`](file:///C:/Users/putlu/Desktop/edutrust/ml-service/reports/graphs/)

---

## 1. Mathematical Formulations of Implemented Algorithms

All three algorithms were trained and evaluated independently on identical feature vectors $x \in \mathbb{R}^{25}$ and identical student-grouped partitions for both prediction tasks ($y \in \{0, 1\}$):

### 1.1 Logistic Regression (Standardized Linear Classifier)
First, median imputation and $z$-score standardization are fit strictly on training folds inside a Scikit-learn `Pipeline`:
$$z_j = \frac{x_j - \mu_{\text{train}, j}}{\sigma_{\text{train}, j}}$$
Given standardized features $z \in \mathbb{R}^{25}$, weight vector $w \in \mathbb{R}^{25}$, and intercept $b \in \mathbb{R}$, the predicted probability of future risk is modeled via the logistic sigmoid:
$$P(y = 1 \mid z) = \sigma(w^\top z + b) = \frac{1}{1 + \exp(-(w^\top z + b))}$$
Parameters $(w, b)$ minimize the regularized weighted binary cross-entropy loss (with L1 or L2 regularization controlled by inverse strength $C$ and class weights $\omega_y$):
$$\mathcal{L}(w, b) = -\frac{1}{N}\sum_{i=1}^{N} \omega_{y_i}\Big[y_i \log p_i + (1 - y_i)\log(1 - p_i)\Big] + \frac{1}{C} R(w)$$
where $R(w) = \|w\|_1$ for L1 (`liblinear`) or $\frac{1}{2}\|w\|_2^2$ for L2 (`liblinear`/`lbfgs`). Each coefficient $w_j$ yields an interpretable Odds Ratio $\text{OR}_j = \exp(w_j)$.

### 1.2 Decision Tree Classifier (CART with Cost-Complexity Pruning)
A recursive binary decision tree partitions feature space $\mathcal{X}$ by choosing feature $j$ and split threshold $t$ minimizing node impurity weighted by child sample counts. Supported impurity functions in grid search are Gini Impurity and Shannon Entropy:
$$G(S) = 1 - \sum_{k \in \{0,1\}} p_k^2, \qquad H(S) = -\sum_{k \in \{0,1\}} p_k \log_2(p_k)$$
To prevent overfitting on small sample sizes, complexity is bounded via `max_depth`, `min_samples_split`, `min_samples_leaf`, and minimal cost-complexity pruning minimizing $R_\alpha(T) = R(T) + \alpha |T|$, where $|T|$ is the number of terminal leaves and $\alpha = \text{ccp\_alpha}$. Leaf probability predictions equal the class-weighted empirical frequency in each terminal node.

### 1.3 Random Forest Classifier (Bagged Ensemble with Random Subspace Splits)
A Random Forest constructs an ensemble of $B$ (`n_estimators`) unpruned or depth-bounded decision trees $\{T_b\}_{b=1}^B$. Each tree $T_b$ is trained on a bootstrap sample $D_b$ of the training set, considering only a random subset of $m \le 25$ features (`max_features` $\in \{\sqrt{p}, 0.5p\}$) at each candidate split to decorrelate individual trees. Predicted risk probability is the average predicted class-1 probability across all $B$ trees:
$$\hat{P}_{\text{RF}}(y = 1 \mid x) = \frac{1}{B} \sum_{b=1}^{B} \hat{P}_{T_b}(y = 1 \mid x)$$
Global feature importance uses Mean Decrease in Impurity (MDI), averaged across all trees.

---

## 2. Exploratory Data Analysis & Preprocessing (`eda.py`, `preprocess.py`)

### 2.1 Dataset Composition & Exclusions
- **Total Snapshot Records:** `300` (`100` unique students $\times$ `3` weekly cutoffs: `SNAP_1` = `2026-10-25`, `SNAP_2` = `2026-11-01`, `SNAP_3` = `2026-11-08`)
- **Total Columns:** `36`
  - **25 Historical Input Features** (`FEATURE_COLUMNS`: 13 attendance telemetry, 7 academic performance, 5 data quality indicators)
  - **5 Excluded Identifiers/Metadata:** `student_id_anon`, `snapshot_id`, `institution_code`, `department_code`, `cutoff_date`
  - **6 Excluded Future Outcome & Leakage Columns:** `future_attendance_shortage`, `future_attendance_sessions_count`, `future_attendance_pct`, `future_academic_difficulty`, `future_academic_results_count`, `future_avg_marks`
- **Duplicate Checks:** `0` exact duplicates; `0` duplicate `(student_id_anon, snapshot_id)` pairs.

### 2.2 Class, Institution & Department Distributions
| Cohort Breakdown | Snapshots | Students | Eligible | Attendance Positives | Academic Positives |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Total Dataset** | 300 | 100 | 294 | 119 (40.48%) | 52 (17.69%) |
| **RISK_ALPHA** | 150 | 50 | 150 | 16 | 6 |
| **RISK_BETA** | 150 | 50 | 144 | 103 | 46 |
| **RISK_CSE** | 75 | 25 | 75 | 0 | 0 |
| **RISK_ECE** | 75 | 25 | 75 | 42 | 10 |
| **RISK_IT** | 75 | 25 | 75 | 16 | 6 |
| **RISK_ME** | 75 | 25 | 69 | 61 | 36 |

- **Missing Target Labels & Incomplete Windows:** `6` rows (`2.0%` — belonging to `STUDENT_001` and `STUDENT_099`) have `NaN` values for `future_attendance_shortage`, `future_attendance_pct`, `future_academic_difficulty`, and `future_avg_marks` due to zero future sessions/assessments. These `6` records are cleanly excluded from both training and test partitions without fabricating negative labels.
- **Eligible Training/Testing Records:** `294` snapshots across `98` independent students for both objectives (Attendance: `119` Positive / `175` Negative; Academic: `52` Positive / `242` Negative).

### 2.3 Programmatically Detected Data Quality Findings
1. **Insufficient History Subject Mismatch (`MEDIUM`):** `3` snapshots (`STUDENT_001`) report `overall_attendance_pct=100.0%` across `2` sessions while recording `subjects_below_threshold_count=4` and `lowest_subject_attendance_pct=0.0` (excluded via `notna()` filter).
2. **Perfectly Collinear Features (`INFO`):** `total_eligible_sessions == attendance_records_count`, `completed_assessments_count == assessment_results_count`, and `missing_attendance_indicator == missing_academic_indicator`.
3. **Zero-Variance Features in Eligible Cohort (`INFO`):** Across all `294` eligible rows, `assessment_participation_rate=1`, `missing_attendance_indicator=0`, `missing_academic_indicator=0`, and `is_data_sufficient=1` are constant.

---

## 3. Training Methodology & Hyperparameter Tuning

- **Student-Grouped Partitioning:** Identical `80:20` `GroupShuffleSplit(random_state=42)` grouped by `student_id_anon`:
  - **Training Set:** `234` snapshots across `78` distinct students (Attendance positives: `94`; Academic positives: `39`)
  - **Untouched Test Set:** `60` snapshots across `20` distinct students (Attendance positives: `25`; Academic positives: `13`)
  - **Student Overlap:** `0` overlapping students verified programmatically.
- **Cross-Validation & Zero Preprocessing Leakage:** `GridSearchCV` optimized `f1` across **5-fold `StratifiedGroupKFold`** on the `234`-sample training set only (`SimpleImputer` and `StandardScaler` fit strictly per training fold). Final test data remained completely untouched during hyperparameter search and model selection.

### Selected Best Hyperparameters (All 6 Models)

| Objective | Algorithm | Best Hyperparameters | Candidates | Best Grid CV F1 |
| :--- | :--- | :--- | :---: | :---: |
| **Attendance Risk** | Random Forest | `n_estimators=50, max_depth=8, min_samples_split=2, min_samples_leaf=4, max_features=0.5, class_weight='balanced'` | 144 | 0.7679 |
| **Attendance Risk** | Logistic Regression | `C=1.0, penalty='l1', solver='liblinear', class_weight='balanced', max_iter=500` | 48 | 0.7418 |
| **Attendance Risk** | Decision Tree | `criterion='gini', max_depth=6, min_samples_split=2, min_samples_leaf=4, ccp_alpha=0.01, class_weight='balanced'` | 576 | 0.7709 |
| **Academic Risk** | Random Forest | `n_estimators=100, max_depth=4, min_samples_split=2, min_samples_leaf=2, max_features='sqrt', class_weight='balanced'` | 144 | 0.8744 |
| **Academic Risk** | Logistic Regression | `C=0.1, penalty='l2', solver='lbfgs', class_weight='balanced', max_iter=500` | 48 | 0.8278 |
| **Academic Risk** | Decision Tree | `criterion='gini', max_depth=3, min_samples_split=2, min_samples_leaf=2, ccp_alpha=0.02, class_weight='balanced'` | 576 | 0.8522 |

---

## 4. Complete Comparative Evaluation Results (Untouched Test Set, N = 60)

### 4.1 Attendance Risk Prediction (`future_attendance_shortage`, 14-Day Horizon)

| Metric | Random Forest | Logistic Regression | Decision Tree *(Selected CV)* |
| :--- | :---: | :---: | :---: |
| **Training Accuracy** | 0.9573 (95.73%) | 0.8248 (82.48%) | 0.8932 (89.32%) |
| **Testing Accuracy** | **0.8500 (85.00%)** | 0.8167 (81.67%) | 0.7833 (78.33%) |
| **Train-Test Accuracy Gap** | 0.1073 | **0.0081** | 0.1099 |
| **Precision (Shortage)** | **0.8077** | 0.7917 | 0.7143 |
| **Recall / Sensitivity** | **0.8400** | 0.7600 | 0.8000 |
| **F1-Score** | **0.8235** | 0.7755 | 0.7547 |
| **Specificity** | **0.8571** | **0.8571** | 0.7714 |
| **Balanced Accuracy** | **0.8486** | 0.8086 | 0.7857 |
| **ROC-AUC** | **0.9406** | 0.8606 | 0.8497 |
| **PR-AUC / Avg Precision** | **0.9281 / 0.9307** | 0.8617 / 0.8672 | 0.8087 / 0.7834 |
| **MCC / Cohen's Kappa** | **0.6936 / 0.6932** | 0.6211 / 0.6207 | 0.5647 / 0.5618 |
| **Brier Score / Log Loss** | **0.1034 / 0.3210** | 0.1390 / 0.4339 | 0.1714 / 2.0907 |
| **Confusion Matrix (TN/FP/FN/TP)** | 30 / 5 / 4 / 21 | 30 / 5 / 6 / 19 | 27 / 8 / 5 / 20 |
| **FPR / FNR** | **0.1429 / 0.1600** | **0.1429** / 0.2400 | 0.2286 / 0.2000 |
| **5-Fold CV F1 (Mean ± Std)** | 0.7679 ± 0.0497 | 0.7418 ± 0.0480 | **0.7709 ± 0.0643** |
| **95% Bootstrap CI (F1)** | [0.6087, 0.9565] | [0.5185, 0.9143] | [0.4847, 0.9167] |
| **Temporal Val Acc / F1 (SNAP_3)** | **0.7755 / 0.7179** | 0.7347 / **0.7400** | 0.7041 / 0.6742 |
| **Fit / Single / Batch Time** | 71.44ms / 3.150ms / 3.400ms | 4.73ms / 1.184ms / 1.400ms | **3.61ms / 1.048ms / 1.095ms** |
| **Artifact Size** | 144.31 KB | **3.52 KB** | 4.27 KB |

### 4.2 Academic Risk Prediction (`future_academic_difficulty`, 30-Day Lookahead)

| Metric | Random Forest *(Selected CV)* | Logistic Regression | Decision Tree |
| :--- | :---: | :---: | :---: |
| **Training Accuracy** | 0.9530 (95.30%) | 0.9359 (93.59%) | 0.9402 (94.02%) |
| **Testing Accuracy** | **0.9333 (93.33%)** | **0.9333 (93.33%)** | **0.9333 (93.33%)** |
| **Train-Test Accuracy Gap** | 0.0197 | **0.0026** | 0.0069 |
| **Precision (Difficulty)** | 0.7647 | 0.7647 | 0.7647 |
| **Recall / Sensitivity** | **1.0000** | **1.0000** | **1.0000** |
| **F1-Score** | **0.8667** | **0.8667** | **0.8667** |
| **Specificity** | 0.9149 | 0.9149 | 0.9149 |
| **Balanced Accuracy** | 0.9574 | 0.9574 | 0.9574 |
| **ROC-AUC** | 0.9394 | 0.9214 | **0.9574** |
| **PR-AUC / Avg Precision** | **0.6886** / 0.7248 | 0.5803 / 0.6109 | 0.6083 / **0.7647** |
| **MCC / Cohen's Kappa** | 0.8364 / 0.8233 | 0.8364 / 0.8233 | 0.8364 / 0.8233 |
| **Brier Score / Log Loss** | **0.0580 / 0.1899** | 0.0813 / 0.3739 | 0.0590 / 0.1952 |
| **Confusion Matrix (TN/FP/FN/TP)** | 43 / 4 / 0 / 13 | 43 / 4 / 0 / 13 | 43 / 4 / 0 / 13 |
| **FPR / FNR** | 0.0851 / **0.0000** | 0.0851 / **0.0000** | 0.0851 / **0.0000** |
| **5-Fold CV F1 (Mean ± Std)** | **0.8744 ± 0.1139** | 0.8278 ± 0.1043 | 0.8522 ± 0.0920 |
| **95% Bootstrap CI (F1)** | [0.5714, 1.0000] | [0.5714, 1.0000] | [0.5714, 1.0000] |
| **Temporal Val Acc / F1 (SNAP_3)** | 0.8776 / 0.7273 | 0.8776 / 0.7273 | 0.8776 / 0.7273 |
| **Fit / Single / Batch Time** | 104.63ms / 4.663ms / 4.402ms | 9.28ms / 1.466ms / 1.764ms | **3.61ms / 1.221ms / 1.159ms** |
| **Artifact Size** | 167.12 KB | 3.49 KB | **3.02 KB** |

---

## 5. Candidate Model Selection & Comparative Analysis

Using our **pre-registered training-only selection rule** (`0.35×CV_F1 + 0.25×CV_PR_AUC + 0.20×CV_Recall + 0.10×CV_Balanced_Acc + 0.10×(1 - CV_Brier)`):

1. **Attendance Risk Selected Candidate: Decision Tree (`CV Composite = 0.8152` vs Random Forest `0.8147`, Logistic Regression `0.7877`)**
   - Strictly under the untouched-test selection protocol, Decision Tree edged out Random Forest in 5-fold CV by `+0.0005` driven by its high CV Recall (`0.8506` vs `0.8007`) and CV F1 (`0.7709` vs `0.7679`).
   - **Important Post-Hoc Test Observation:** On the untouched `N=60` test set, **Random Forest generalized noticeably better** (`Test Acc=0.8500`, `F1=0.8235`, `ROC-AUC=0.9406`, `PR-AUC=0.9281`, `Brier=0.1034`, lower CV std `±0.0497`) than Decision Tree (`Test Acc=0.7833`, `F1=0.7547`, `Brier=0.1714`, `LogLoss=2.0907`). We intentionally keep the CV-selected winner intact without altering selection weights after seeing test metrics, and recommend Random Forest when probability ranking and calibration are prioritized in larger real cohorts.
2. **Academic Risk Selected Candidate: Random Forest (`CV Composite = 0.8844` vs Logistic Regression `0.8561`, Decision Tree `0.8357`)**
   - Random Forest ranked #1 in training CV (`CV F1=0.8744`, `CV Recall=1.0000`, `CV Brier=0.0506`) and achieved the strongest PR-AUC (`0.6886`), lowest Brier score (`0.0580`), and lowest Log Loss (`0.1899`) alongside `100%` Recall (`0` false negatives) on the untouched test set.

### Algorithm Trade-Offs & Limitations
- **Random Forest:** Strongest overall calibration and ranking stability (`PR-AUC`, `Brier`, `Log Loss`), slight overfitting gap (`0.1073`) on attendance due to small `N=234` training size; largest artifact size (`144-167 KB`).
- **Logistic Regression:** Smallest overfitting gaps (`0.0081` attendance, `0.0026` academic), smallest footprint (`~3.5 KB`), sub-2ms batch latency, transparent odds ratios (`prev_14d_attendance_pct` OR=`0.3575`, `recent_assessment_avg` OR=`0.4679`), limited only when attendance interactions are non-linear.
- **Decision Tree:** Instant single-tree rules (`subjects_below_threshold_count`, `recent_assessment_avg`), tiny footprint (`3-4 KB`), fastest inference (`~1.0-1.2ms`), but highest cross-fold variance and coarse step-function probabilities (`Log Loss=2.0907` on attendance).
- **Dataset Limitations:** Synthetic cohort bounded to `8` weeks (`N=300`), only `52` positive academic difficulty examples, zero variance in sufficiency flags across eligible rows; models remain strictly `DEMO_ONLY`.

---

## 6. Verification Evidence & Modified File Paths

### Automated & Live Browser Test Results
- **Python FastAPI & ML Tests (`python -m pytest -v`):** **12/12 PASSED**
- **Node.js Multi-Model ML Integration & Security (`multiModelMlIntegration.test.js`):** **6/6 PASSED**
- **Existing Node.js Suites:**
  - `test:risk`: **30/30 PASSED**
  - `test:hybrid`: **9/9 PASSED**
  - `test:ml-fallback`: **5/5 PASSED**
  - `test:warnings`: **13/13 PASSED**
  - `test:recalculation`: **3/3 PASSED**
  - `multiInstitutionConsistency.test.js`: **19/19 PASSED**
  - `test:interventions`: **6/6 PASSED**
  - `test:warning-security`: **5/5 PASSED**
  - `test:phase3-refinements`: **8/8 PASSED**
  - `test:security`: **10/10 PASSED**
- **Frontend Production Build (`vite build`):** **SUCCEEDED** (`1599` modules in `1.73s`)
- **Live Browser QA (`http://localhost:5173/admin/ml-comparison`):** Verified all 5 tabs (`Overview`, `Attendance Risk`, `Academic Risk`, `Model Comparison`, `Prediction Comparison`), zero 403/404/500 network errors, visual rendering of PNG charts, and live 3-algorithm predictions for both preset profiles and real student `Eva Green`.

### Visualizations & Browser Screenshot References
- Confusion Matrix Grid: [`ml-service/reports/graphs/cm_all_models.png`](file:///C:/Users/putlu/Desktop/edutrust/ml-service/reports/graphs/cm_all_models.png)
- ROC & PR Curves: [`attendance_roc_curves.png`](file:///C:/Users/putlu/Desktop/edutrust/ml-service/reports/graphs/attendance_roc_curves.png), [`academic_pr_curves.png`](file:///C:/Users/putlu/Desktop/edutrust/ml-service/reports/graphs/academic_pr_curves.png)
- Browser Evidence Screenshot: [`final_step_23.png`](file:///C:/Users/putlu/.gemini/antigravity/brain/c256b368-3752-42b4-a137-376039f51398/browser_evidence/68913894-a3d6-472c-8f43-9872c8f84eea/final_step_23.png)

### Created & Modified File Paths
- **ML Service:** `ml-service/config.py`, `ml-service/eda.py`, `ml-service/preprocess.py`, `ml-service/evaluate_model.py`, `ml-service/explain.py`, `ml-service/visualize.py`, `ml-service/export_excel.py`, `ml-service/train_model.py`, `ml-service/schemas.py`, `ml-service/predict.py`, `ml-service/app.py`, `ml-service/requirements.txt`, `ml-service/tests/test_ml_service.py`
- **Node.js Backend:** `server/services/mlPrediction.service.js`, `server/controllers/risk.controller.js`, `server/routes/risk.routes.js`, `server/tests/multiModelMlIntegration.test.js`, `server/package.json`
- **React Frontend:** `client/src/pages/admin/MLComparisonPage.jsx`, `client/src/App.jsx`, `client/src/components/layout/Sidebar.jsx`
- **Deliverables & Docs:** `EduTrust_ML_Model_Comparison.xlsx`, `model_comparison_metrics.json`, `MULTI_MODEL_ML_IMPLEMENTATION_REPORT.md`, `README.md`
