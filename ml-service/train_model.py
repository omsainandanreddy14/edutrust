import json
import os
import datetime
import joblib
import pandas as pd
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.pipeline import Pipeline
from sklearn.model_selection import GroupKFold, cross_val_score

from config import (
    ATTENDANCE_MODEL_PATH,
    ACADEMIC_MODEL_PATH,
    METADATA_PATH,
    FEATURE_COLUMNS,
    FEATURE_SCHEMA_VERSION,
    MODEL_VERSION,
    MODEL_STATUS,
    RANDOM_SEED,
    ATTENDANCE_HORIZON_DAYS,
    ACADEMIC_HORIZON_DAYS
)
from preprocess import (
    load_and_validate_dataset,
    create_preprocessing_pipeline,
    get_grouped_train_test_split
)
from evaluate_model import evaluate_classifier
from explain import get_global_feature_importance

def train_and_evaluate_models():
    print("=======================================================")
    print("EDUTRUST MACHINE LEARNING TRAINING PIPELINE (PHASE 2)")
    print("=======================================================")

    df = load_and_validate_dataset()
    total_snapshots = len(df)
    unique_students = df["student_id_anon"].nunique()
    print(f"[Dataset] Loaded {total_snapshots} snapshots across {unique_students} independent students.")

    metadata = {
        "model_name": "EduTrust Student Risk Random Forest Pipeline",
        "model_version": MODEL_VERSION,
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "algorithm": "RandomForestClassifier",
        "model_status": MODEL_STATUS,
        "training_timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "dataset_source": "edutrust_risk_dev (Synthetic Demonstration Dataset)",
        "number_of_independent_students": unique_students,
        "total_historical_snapshots": total_snapshots,
        "models": {},
        "limitations": [
            "Trained on synthetic demonstration data; not validated for real-world academic decisions.",
            "Historical timeline is bounded to 8 weeks; model status strictly designated as DEMO_ONLY.",
            "Operational decisions must prioritize validated rule-based policies."
        ]
    }

    # =========================================================
    # MODEL 1: Future Attendance Shortage Prediction (Horizon: 14 Days)
    # =========================================================
    print("\n-------------------------------------------------------")
    print("TRAINING MODEL 1: FUTURE ATTENDANCE SHORTAGE")
    print("-------------------------------------------------------")

    X_train_att, X_test_att, y_train_att, y_test_att = get_grouped_train_test_split(
        df, target_column="future_attendance_shortage", test_size=0.20, random_state=RANDOM_SEED
    )

    att_pipeline = Pipeline([
        ("preprocessor", create_preprocessing_pipeline()),
        ("classifier", RandomForestClassifier(
            n_estimators=100,
            max_depth=10,
            min_samples_split=5,
            min_samples_leaf=2,
            class_weight="balanced",
            random_state=RANDOM_SEED
        ))
    ])

    # Fit on training fold
    att_pipeline.fit(X_train_att, y_train_att)

    # Evaluate on held-out test fold (never seen during fitting)
    att_eval = evaluate_classifier(att_pipeline, X_test_att, y_test_att, "future_attendance_shortage")

    # Global feature importances
    att_importances = get_global_feature_importance(att_pipeline, top_n=10)

    # Persist model artifact
    ATTENDANCE_MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(att_pipeline, ATTENDANCE_MODEL_PATH)
    print(f"[Saved] Attendance Model -> {ATTENDANCE_MODEL_PATH}")

    metadata["models"]["attendance_risk_model"] = {
        "target": "future_attendance_shortage",
        "horizon_days": ATTENDANCE_HORIZON_DAYS,
        "training_samples": len(X_train_att),
        "test_samples": len(X_test_att),
        "evaluation_metrics": att_eval["model_metrics"],
        "confusion_matrix": att_eval["confusion_matrix"],
        "baseline_comparison": att_eval["baseline_comparison"],
        "top_features": att_importances
    }

    print(f"[Results] Attendance Shortage Test Accuracy: {att_eval['model_metrics']['accuracy'] * 100:.2f}% | F1: {att_eval['model_metrics']['f1_score']:.4f} | ROC-AUC: {att_eval['model_metrics']['roc_auc']}")

    # =========================================================
    # MODEL 2: Future Academic Difficulty Prediction (Horizon: 30 Days)
    # =========================================================
    print("\n-------------------------------------------------------")
    print("TRAINING MODEL 2: FUTURE ACADEMIC DIFFICULTY")
    print("-------------------------------------------------------")

    acad_valid_count = int(df["future_academic_difficulty"].notna().sum())
    print(f"[Data Check] Valid Academic Target Labels Available: {acad_valid_count}")

    if acad_valid_count >= 50:
        X_train_acad, X_test_acad, y_train_acad, y_test_acad = get_grouped_train_test_split(
            df, target_column="future_academic_difficulty", test_size=0.20, random_state=RANDOM_SEED
        )

        acad_pipeline = Pipeline([
            ("preprocessor", create_preprocessing_pipeline()),
            ("classifier", RandomForestClassifier(
                n_estimators=100,
                max_depth=8,
                min_samples_split=5,
                min_samples_leaf=2,
                class_weight="balanced",
                random_state=RANDOM_SEED
            ))
        ])

        acad_pipeline.fit(X_train_acad, y_train_acad)
        acad_eval = evaluate_classifier(acad_pipeline, X_test_acad, y_test_acad, "future_academic_difficulty")
        acad_importances = get_global_feature_importance(acad_pipeline, top_n=10)

        joblib.dump(acad_pipeline, ACADEMIC_MODEL_PATH)
        print(f"[Saved] Academic Model -> {ACADEMIC_MODEL_PATH}")

        metadata["models"]["academic_risk_model"] = {
            "target": "future_academic_difficulty",
            "horizon_days": ACADEMIC_HORIZON_DAYS,
            "training_samples": len(X_train_acad),
            "test_samples": len(X_test_acad),
            "evaluation_metrics": acad_eval["model_metrics"],
            "confusion_matrix": acad_eval["confusion_matrix"],
            "baseline_comparison": acad_eval["baseline_comparison"],
            "top_features": acad_importances
        }

        print(f"[Results] Academic Difficulty Test Accuracy: {acad_eval['model_metrics']['accuracy'] * 100:.2f}% | F1: {acad_eval['model_metrics']['f1_score']:.4f} | ROC-AUC: {acad_eval['model_metrics']['roc_auc']}")
    else:
        print("[Notice] Academic target labels insufficient for dedicated model training. Academic model marked UNAVAILABLE per Section 8 instructions.")
        metadata["models"]["academic_risk_model"] = {
            "status": "UNAVAILABLE",
            "reason": "Insufficient future assessment samples in historical observation window."
        }

    # Save overall metadata
    with open(METADATA_PATH, "w", encoding="utf-8") as f:
        json.dump(metadata, f, indent=2)
    print(f"\n[Saved] Model Metadata -> {METADATA_PATH}")

    print("=======================================================")
    print("TRAINING PIPELINE COMPLETE (STATUS: DEMO_ONLY)")
    print("=======================================================")
    return metadata

if __name__ == "__main__":
    train_and_evaluate_models()
