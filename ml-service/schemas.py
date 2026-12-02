from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field, field_validator


class StudentFeatureInput(BaseModel):
    # Attendance
    overall_attendance_pct: float = Field(..., ge=0.0, le=100.0)
    total_eligible_sessions: int = Field(..., ge=0)
    attended_sessions: int = Field(..., ge=0)
    absent_sessions: int = Field(..., ge=0)
    recent_14d_attendance_pct: float = Field(0.0, ge=0.0, le=100.0)
    prev_14d_attendance_pct: float = Field(0.0, ge=0.0, le=100.0)
    attendance_decline_pct_points: float = Field(0.0, ge=-100.0, le=100.0)
    lowest_subject_attendance_pct: float = Field(0.0, ge=0.0, le=100.0)
    subjects_below_threshold_count: int = Field(0, ge=0)
    current_consecutive_absences: int = Field(0, ge=0)
    max_consecutive_absences: int = Field(0, ge=0)
    absence_frequency: float = Field(0.0, ge=0.0, le=1.0)
    is_trend_declining: int = Field(0, ge=0, le=1)

    # Academic
    avg_normalized_marks: float = Field(0.0, ge=0.0, le=100.0)
    recent_assessment_avg: float = Field(0.0, ge=0.0, le=100.0)
    prev_assessment_avg: float = Field(0.0, ge=0.0, le=100.0)
    academic_decline_points: float = Field(0.0, ge=-100.0, le=100.0)
    completed_assessments_count: int = Field(0, ge=0)
    assessment_participation_rate: float = Field(0.0, ge=0.0, le=1.0)
    subjects_academic_difficulties_count: int = Field(0, ge=0)

    # Quality
    attendance_records_count: int = Field(0, ge=0)
    assessment_results_count: int = Field(0, ge=0)
    missing_attendance_indicator: int = Field(0, ge=0, le=1)
    missing_academic_indicator: int = Field(0, ge=0, le=1)
    is_data_sufficient: int = Field(1, ge=0, le=1)

    # Optional client identifier (never used as ML input feature)
    student_id_anon: Optional[str] = None


class PredictionResult(BaseModel):
    attendance_shortage_probability: Optional[float] = None
    attendance_shortage_prediction: Optional[int] = None
    attendance_horizon_days: int = 14
    attendance_prediction_status: str = "AVAILABLE"

    academic_difficulty_probability: Optional[float] = None
    academic_difficulty_prediction: Optional[int] = None
    academic_horizon_days: int = 30
    academic_prediction_status: str = "AVAILABLE"

    model_version: str
    feature_schema_version: str
    model_status: str
    prediction_timestamp: str
    explanations: List[str] = []
    top_feature_contributions: Dict[str, float] = {}
    unavailable_reasons: List[str] = []


class AlgorithmObjectivePrediction(BaseModel):
    algorithm: str
    algorithm_display: str
    probability: Optional[float] = None
    prediction: Optional[int] = None
    risk_label: str = "UNAVAILABLE"
    status: str = "AVAILABLE"
    is_selected_candidate: bool = False
    top_drivers: List[Dict[str, Any]] = []


class ComparePredictionResponse(BaseModel):
    model_version: str
    feature_schema_version: str
    model_status: str
    prediction_timestamp: str
    attendance_sufficient: bool
    academic_sufficient: bool
    attendance_horizon_days: int = 14
    academic_horizon_days: int = 30
    attendance_predictions: Dict[str, AlgorithmObjectivePrediction]
    academic_predictions: Dict[str, AlgorithmObjectivePrediction]
    explanations: List[str] = []
    unavailable_reasons: List[str] = []


class BatchPredictionRequest(BaseModel):
    students: List[StudentFeatureInput]

    @field_validator("students")
    def validate_batch_size(cls, v):
        if len(v) == 0:
            raise ValueError("Batch request cannot be empty")
        if len(v) > 100:
            raise ValueError("Batch size exceeds maximum limit of 100 students")
        return v


class BatchPredictionResponse(BaseModel):
    total_processed: int
    predictions: List[PredictionResult]


class ModelInfoResponse(BaseModel):
    model_name: str
    model_version: str
    feature_schema_version: str
    model_status: str
    algorithm: str
    prediction_horizons: Dict[str, int]
    training_samples_count: int
    independent_students_count: int
    evaluation_metrics: Dict[str, Any]
    limitations: List[str]


class HealthResponse(BaseModel):
    status: str
    service_version: str
    attendance_model_loaded: bool
    academic_model_loaded: bool
    loaded_models_count: int = 0
    total_expected_models: int = 6
    model_readiness: str
