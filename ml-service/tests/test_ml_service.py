import pytest
from fastapi.testclient import TestClient

from app import app
from config import (
    FEATURE_COLUMNS,
    MODEL_ARTIFACT_PATHS,
    ALGORITHMS,
    COMPARISON_METRICS_PATH,
    EXCEL_REPORT_PATH,
)
from preprocess import load_and_validate_dataset, get_grouped_train_test_split
from explain import generate_individual_explanation
from eda import perform_eda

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
        "is_data_sufficient": 1,
    }


def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "healthy"
    assert data["attendance_model_loaded"] is True
    assert data["academic_model_loaded"] is True
    assert data["loaded_models_count"] == 6
    assert data["total_expected_models"] == 6
    assert data["model_readiness"] == "DEMO_ONLY"


def test_all_six_model_artifacts_exist():
    for obj_key in ["attendance", "academic"]:
        for algo in ALGORITHMS:
            path = MODEL_ARTIFACT_PATHS[obj_key][algo]
            assert path.exists(), f"Missing trained model artifact: {path}"
    assert COMPARISON_METRICS_PATH.exists()
    assert EXCEL_REPORT_PATH.exists()


def test_model_info_endpoint():
    res = client.get("/model/info")
    assert res.status_code == 200
    data = res.json()
    assert "model_version" in data
    assert data["model_status"] == "DEMO_ONLY"
    assert isinstance(data["algorithm"], str) and len(data["algorithm"]) > 0
    assert data["prediction_horizons"]["attendance_shortage_days"] == 14
    assert data["prediction_horizons"]["academic_difficulty_days"] == 30


def test_models_comparison_and_selected_endpoints():
    res_comp = client.get("/models/comparison")
    assert res_comp.status_code == 200
    comp = res_comp.json()
    assert comp["model_status"] == "DEMO_ONLY"
    assert comp["eda"]["total_records"] == 300
    assert comp["eda"]["unique_students"] == 100
    for obj_key in ["attendance", "academic"]:
        obj = comp["objectives"][obj_key]
        assert obj["split_summary"]["student_overlap_count"] == 0
        for algo in ALGORITHMS:
            assert algo in obj["models"]
            tm = obj["models"][algo]["test_metrics"]
            assert 0.0 <= tm["accuracy"] <= 1.0
            assert 0.0 <= tm["brier_score"] <= 1.0

    res_sel = client.get("/models/selected")
    assert res_sel.status_code == 200
    sel = res_sel.json()
    assert "attendance" in sel["selected"]
    assert "academic" in sel["selected"]


def test_graph_endpoint():
    res = client.get("/reports/graphs/dataset_target_distribution.png")
    assert res.status_code == 200
    assert res.headers["content-type"] == "image/png"

    bad = client.get("/reports/graphs/nonexistent_invalid.png")
    assert bad.status_code == 404


def test_single_prediction_valid(sample_feature_dict):
    res = client.post("/predict", json=sample_feature_dict)
    assert res.status_code == 200
    data = res.json()
    assert "attendance_shortage_probability" in data
    prob = data["attendance_shortage_probability"]
    assert 0.0 <= prob <= 1.0
    assert data["attendance_horizon_days"] == 14
    assert data["academic_horizon_days"] == 30
    assert data["model_status"] == "DEMO_ONLY"
    assert isinstance(data["explanations"], list)
    assert len(data["explanations"]) > 0


def test_compare_prediction_valid_and_insufficient(sample_feature_dict):
    # Sufficient case
    res = client.post("/predict/compare", json=sample_feature_dict)
    assert res.status_code == 200
    data = res.json()
    assert data["attendance_sufficient"] is True
    assert data["academic_sufficient"] is True
    for algo in ALGORITHMS:
        att_p = data["attendance_predictions"][algo]
        acad_p = data["academic_predictions"][algo]
        assert att_p["status"] == "AVAILABLE"
        assert 0.0 <= att_p["probability"] <= 1.0
        assert acad_p["status"] == "AVAILABLE"
        assert 0.0 <= acad_p["probability"] <= 1.0

    # Independent sufficiency check: sufficient attendance, zero assessments
    att_only = sample_feature_dict.copy()
    att_only["completed_assessments_count"] = 0
    att_only["assessment_results_count"] = 0
    att_only["missing_academic_indicator"] = 1
    res_ind = client.post("/predict/compare", json=att_only)
    assert res_ind.status_code == 200
    ind = res_ind.json()
    assert ind["attendance_sufficient"] is True
    assert ind["academic_sufficient"] is False
    for algo in ALGORITHMS:
        assert ind["attendance_predictions"][algo]["status"] == "AVAILABLE"
        assert ind["academic_predictions"][algo]["status"] == "INSUFFICIENT_DATA"
        assert ind["academic_predictions"][algo]["probability"] is None


def test_single_prediction_invalid_bounds(sample_feature_dict):
    bad_dict = sample_feature_dict.copy()
    bad_dict["overall_attendance_pct"] = 150.0
    res = client.post("/predict", json=bad_dict)
    assert res.status_code == 422


def test_batch_prediction_endpoint(sample_feature_dict):
    batch_req = {"students": [sample_feature_dict, sample_feature_dict]}
    res = client.post("/predict/batch", json=batch_req)
    assert res.status_code == 200
    data = res.json()
    assert data["total_processed"] == 2
    assert len(data["predictions"]) == 2


def test_batch_prediction_exceeds_max_limit(sample_feature_dict):
    batch_req = {"students": [sample_feature_dict] * 105}
    res = client.post("/predict/batch", json=batch_req)
    assert res.status_code == 422


def test_data_leakage_prevention_and_identical_partitions():
    df = load_and_validate_dataset()
    eda = perform_eda(df)
    assert eda["total_records"] == 300
    assert eda["eligible_training_records"]["attendance_risk"]["eligible_records"] == 294

    X_train_att, X_test_att, y_train_att, y_test_att = get_grouped_train_test_split(
        df, target_column="future_attendance_shortage", test_size=0.20
    )
    X_train_acad, X_test_acad, y_train_acad, y_test_acad = get_grouped_train_test_split(
        df, target_column="future_academic_difficulty", test_size=0.20
    )

    train_groups_att = set(df.loc[X_train_att.index, "student_id_anon"])
    test_groups_att = set(df.loc[X_test_att.index, "student_id_anon"])
    assert len(train_groups_att.intersection(test_groups_att)) == 0
    assert list(X_train_att.index) == list(X_train_acad.index)
    assert list(X_test_att.index) == list(X_test_acad.index)
    assert list(X_train_att.columns) == FEATURE_COLUMNS


def test_explanation_generator(sample_feature_dict):
    explanations = generate_individual_explanation(
        sample_feature_dict, probability=0.85, global_importances=[]
    )
    assert isinstance(explanations, list)
    assert any("Recent attendance has dropped" in e for e in explanations)
    assert any("Cumulative attendance" in e for e in explanations)
