import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent

DATASETS_DIR = BASE_DIR / "datasets"
MODELS_DIR = BASE_DIR / "models"
REPORTS_DIR = BASE_DIR / "reports"

CSV_DATASET_PATH = DATASETS_DIR / "risk_features_dataset.csv"
JSON_DATASET_PATH = DATASETS_DIR / "risk_features_dataset.json"

ATTENDANCE_MODEL_PATH = MODELS_DIR / "attendance_risk_model.joblib"
ACADEMIC_MODEL_PATH = MODELS_DIR / "academic_risk_model.joblib"
METADATA_PATH = MODELS_DIR / "model_metadata.json"

FEATURE_SCHEMA_VERSION = "1.0.0"
MODEL_VERSION = "1.0.0"
MODEL_STATUS = "DEMO_ONLY"

HOST = os.getenv("ML_SERVICE_HOST", "127.0.0.1")
PORT = int(os.getenv("ML_SERVICE_PORT", "8000"))
API_KEY = os.getenv("ML_SERVICE_API_KEY", "")

# 25 Canonical Input Features (Strictly numeric / boolean)
FEATURE_COLUMNS = [
    # Attendance Features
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
    
    # Academic Features
    "avg_normalized_marks",
    "recent_assessment_avg",
    "prev_assessment_avg",
    "academic_decline_points",
    "completed_assessments_count",
    "assessment_participation_rate",
    "subjects_academic_difficulties_count",
    
    # Data Quality Features
    "attendance_records_count",
    "assessment_results_count",
    "missing_attendance_indicator",
    "missing_academic_indicator",
    "is_data_sufficient"
]

RANDOM_SEED = 42
MAX_BATCH_SIZE = 100
ATTENDANCE_HORIZON_DAYS = 14
ACADEMIC_HORIZON_DAYS = 30
ATTENDANCE_THRESHOLD_PCT = 75.0
ACADEMIC_PASSING_PCT = 40.0
