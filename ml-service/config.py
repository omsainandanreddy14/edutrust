import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
ROOT_DIR = BASE_DIR.parent

DATASETS_DIR = BASE_DIR / "datasets"
MODELS_DIR = BASE_DIR / "models"
REPORTS_DIR = BASE_DIR / "reports"
GRAPHS_DIR = REPORTS_DIR / "graphs"

CSV_DATASET_PATH = DATASETS_DIR / "risk_features_dataset.csv"
JSON_DATASET_PATH = DATASETS_DIR / "risk_features_dataset.json"

# Legacy / Selected Candidate Model Paths (preserved for backward compatibility)
ATTENDANCE_MODEL_PATH = MODELS_DIR / "attendance_risk_model.joblib"
ACADEMIC_MODEL_PATH = MODELS_DIR / "academic_risk_model.joblib"
METADATA_PATH = MODELS_DIR / "model_metadata.json"

# Multi-Model Artifact Paths (3 algorithms x 2 objectives = 6 models)
MODEL_ARTIFACT_PATHS = {
    "attendance": {
        "random_forest": MODELS_DIR / "random_forest_attendance.joblib",
        "logistic_regression": MODELS_DIR / "logistic_regression_attendance.joblib",
        "decision_tree": MODELS_DIR / "decision_tree_attendance.joblib",
    },
    "academic": {
        "random_forest": MODELS_DIR / "random_forest_academic.joblib",
        "logistic_regression": MODELS_DIR / "logistic_regression_academic.joblib",
        "decision_tree": MODELS_DIR / "decision_tree_academic.joblib",
    },
}

FEATURE_SCHEMA_PATH = MODELS_DIR / "feature_schema.json"
TRAINING_CONFIG_PATH = MODELS_DIR / "training_config.json"
SELECTED_MODELS_PATH = MODELS_DIR / "selected_models.json"

COMPARISON_METRICS_PATH = REPORTS_DIR / "model_comparison_metrics.json"
ROOT_COMPARISON_METRICS_PATH = ROOT_DIR / "model_comparison_metrics.json"
EXCEL_REPORT_PATH = ROOT_DIR / "EduTrust_ML_Model_Comparison.xlsx"

FEATURE_SCHEMA_VERSION = "1.0.0"
MODEL_VERSION = "2.0.0"
DATASET_VERSION = "1.0.0"
MODEL_STATUS = "DEMO_ONLY"

HOST = os.getenv("ML_SERVICE_HOST", "127.0.0.1")
PORT = int(os.getenv("ML_SERVICE_PORT", "8000"))
API_KEY = os.getenv("ML_SERVICE_API_KEY", "")

ALGORITHMS = ["random_forest", "logistic_regression", "decision_tree"]
ALGORITHM_DISPLAY_NAMES = {
    "random_forest": "Random Forest",
    "logistic_regression": "Logistic Regression",
    "decision_tree": "Decision Tree",
}

OBJECTIVES = {
    "attendance": {
        "target_column": "future_attendance_shortage",
        "display_name": "Attendance Risk Prediction",
        "horizon_days": 14,
        "positive_label": "Attendance Shortage (<75%)",
        "negative_label": "Sufficient Attendance (>=75%)",
    },
    "academic": {
        "target_column": "future_academic_difficulty",
        "display_name": "Academic Risk Prediction",
        "horizon_days": 30,
        "positive_label": "Academic Difficulty (<40%)",
        "negative_label": "Passing Performance (>=40%)",
    },
}

IDENTIFIER_COLUMNS = [
    "student_id_anon",
    "snapshot_id",
    "institution_code",
    "department_code",
    "cutoff_date",
]

LEAKAGE_AND_TARGET_COLUMNS = [
    "future_attendance_shortage",
    "future_attendance_sessions_count",
    "future_attendance_pct",
    "future_academic_difficulty",
    "future_academic_results_count",
    "future_avg_marks",
]

# 25 Canonical Input Features (Strictly numeric / boolean, historical only)
FEATURE_COLUMNS = [
    # Attendance Features (13)
    "overall_attendance_pct",
    "total_eligible_sessions",
    "attended_sessions",
    "absent_sessions",
    "recent_14d_attendance_pct",
    "prev_14d_attendance_pct",
    "attendance_decline_pct_points",
    "lowest_subject_attendance_pct",
    "subjects_below_threshold_count",
    "current_consecutive_absences",
    "max_consecutive_absences",
    "absence_frequency",
    "is_trend_declining",

    # Academic Features (7)
    "avg_normalized_marks",
    "recent_assessment_avg",
    "prev_assessment_avg",
    "academic_decline_points",
    "completed_assessments_count",
    "assessment_participation_rate",
    "subjects_academic_difficulties_count",

    # Data Quality Features (5)
    "attendance_records_count",
    "assessment_results_count",
    "missing_attendance_indicator",
    "missing_academic_indicator",
    "is_data_sufficient",
]

RANDOM_SEED = 42
TEST_SIZE = 0.20
CV_FOLDS = 5
BOOTSTRAP_ITERATIONS = 1000
MAX_BATCH_SIZE = 100
ATTENDANCE_HORIZON_DAYS = 14
ACADEMIC_HORIZON_DAYS = 30
ATTENDANCE_THRESHOLD_PCT = 75.0
ACADEMIC_PASSING_PCT = 40.0

# Pre-defined Model Selection Policy (applied strictly on CV results before touching test set)
SELECTION_CRITERIA_WEIGHTS = {
    "f1_score": 0.35,
    "pr_auc": 0.25,
    "recall": 0.20,
    "balanced_accuracy": 0.10,
    "calibration_one_minus_brier": 0.10,
}
