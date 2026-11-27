import pytest
from fastapi.testclient import TestClient
import numpy as np
import pandas as pd

from app import app
from schemas import StudentFeatureInput, BatchPredictionRequest
from config import FEATURE_COLUMNS
from preprocess import load_and_validate_dataset, get_grouped_train_test_split
from explain import generate_individual_explanation

client = TestClient(app)

@pytest.fixture
def sample_feature_dict():
    return {
        "overall_attendance_pct": 68.5,
        "total_eligible_sessions": 40,
        "attended_sessions": 27,
        "absent_sessions": 13,
        "recent_14d_attendance_pct": 60.0,
        "prev_14d_attendance_pct": 75.0,
        "attendance_decline_pct_points": 15.0,
        "lowest_subject_attendance_pct": 50.0,
        "subjects_below_threshold_count": 2,
        "current_consecutive_absences": 3,
        "max_consecutive_absences": 4,
        "absence_frequency": 0.325,
        "is_trend_declining": 1,
        "avg_normalized_marks": 55.0,
        "recent_assessment_avg": 48.0,
        "prev_assessment_avg": 62.0,
        "academic_decline_points": 14.0,
        "completed_assessments_count": 2,
        "assessment_participation_rate": 0.67,
        "subjects_academic_difficulties_count": 1,
        "attendance_records_count": 40,
        "assessment_results_count": 2,
        "missing_attendance_indicator": 0,
        "missing_academic_indicator": 0,
        "is_data_sufficient": 1
    }

def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] in ["healthy", "degraded"]
    assert data["attendance_model_loaded"] is True
    assert data["model_readiness"] == "DEMO_ONLY"

def test_model_info_endpoint():
    res = client.get("/model/info")
    assert res.status_code == 200
    data = res.json()
    assert "model_version" in data
    assert data["model_status"] == "DEMO_ONLY"
    assert data["algorithm"] == "RandomForestClassifier"
    assert data["prediction_horizons"]["attendance_shortage_days"] == 14

def test_single_prediction_valid(sample_feature_dict):
    res = client.post("/predict", json=sample_feature_dict)
    assert res.status_code == 200
    data = res.json()
    assert "attendance_shortage_probability" in data
    prob = data["attendance_shortage_probability"]
    assert 0.0 <= prob <= 1.0
    assert data["attendance_horizon_days"] == 14
    assert data["model_status"] == "DEMO_ONLY"
    assert isinstance(data["explanations"], list)
    assert len(data["explanations"]) > 0

def test_single_prediction_invalid_bounds(sample_feature_dict):
    bad_dict = sample_feature_dict.copy()
    bad_dict["overall_attendance_pct"] = 150.0 # invalid percentage > 100
    res = client.post("/predict", json=bad_dict)
    assert res.status_code == 422 # Unprocessable Entity from Pydantic

def test_batch_prediction_endpoint(sample_feature_dict):
    batch_req = {"students": [sample_feature_dict, sample_feature_dict]}
    res = client.post("/predict/batch", json=batch_req)
    assert res.status_code == 200
    data = res.json()
    assert data["total_processed"] == 2
    assert len(data["predictions"]) == 2

def test_batch_prediction_exceeds_max_limit(sample_feature_dict):
    batch_req = {"students": [sample_feature_dict] * 105} # exceeds 100 limit
    res = client.post("/predict/batch", json=batch_req)
    assert res.status_code == 422 # Pydantic validator rejects >100

def test_data_leakage_prevention():
    df = load_and_validate_dataset()
    X_train, X_test, y_train, y_test = get_grouped_train_test_split(
        df, target_column="future_attendance_shortage", test_size=0.20
    )
    # Check that student groups are strictly disjoint
    train_groups = set(df.loc[X_train.index, "student_id_anon"])
    test_groups = set(df.loc[X_test.index, "student_id_anon"])
    assert len(train_groups.intersection(test_groups)) == 0, "Data leakage! Overlapping student IDs"

def test_explanation_generator(sample_feature_dict):
    explanations = generate_individual_explanation(
        sample_feature_dict, probability=0.85, global_importances=[]
    )
    assert isinstance(explanations, list)
    assert any("Recent attendance has dropped" in e for e in explanations)
    assert any("Cumulative attendance" in e for e in explanations)
