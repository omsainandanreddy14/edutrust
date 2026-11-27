import json
from typing import Dict, Any, Optional
import numpy as np
import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    precision_score,
    recall_score,
    f1_score,
    roc_auc_score,
    average_precision_score,
    brier_score_loss,
    confusion_matrix
)
from sklearn.dummy import DummyClassifier

from config import REPORTS_DIR

def evaluate_classifier(
    pipeline,
    X_test: pd.DataFrame,
    y_test: pd.Series,
    target_name: str
) -> Dict[str, Any]:
    """
    Evaluates trained pipeline against ground truth on test fold.
    Calculates comprehensive classification metrics, confusion matrix,
    and baseline comparisons.
    """
    y_pred = pipeline.predict(X_test)
    y_prob = pipeline.predict_proba(X_test)[:, 1] if hasattr(pipeline, "predict_proba") else y_pred

    # Basic metrics
    acc = float(accuracy_score(y_test, y_pred))
    prec = float(precision_score(y_test, y_pred, zero_division=0))
    rec = float(recall_score(y_test, y_pred, zero_division=0))
    f1 = float(f1_score(y_test, y_pred, zero_division=0))
    brier = float(brier_score_loss(y_test, y_prob))

    # ROC & PR AUC (only if both classes exist in y_test)
    roc_auc = None
    pr_auc = None
    if len(np.unique(y_test)) > 1:
        roc_auc = float(roc_auc_score(y_test, y_prob))
        pr_auc = float(average_precision_score(y_test, y_prob))

    # Confusion matrix
    cm = confusion_matrix(y_test, y_pred)
    tn, fp, fn, tp = [int(v) for v in cm.ravel()]

    # --- BASELINE COMPARISONS ---
    # Baseline 1: Majority Class
    dummy = DummyClassifier(strategy="most_frequent")
    dummy.fit(X_test, y_test)
    dummy_preds = dummy.predict(X_test)
    dummy_acc = float(accuracy_score(y_test, dummy_preds))
    dummy_f1 = float(f1_score(y_test, dummy_preds, zero_division=0))

    # Baseline 2: Rule-Based Attendance Shortage Indicator (if overall_attendance_pct < 75%)
    baseline2_preds = (X_test["overall_attendance_pct"] < 75.0).astype(int)
    baseline2_acc = float(accuracy_score(y_test, baseline2_preds))
    baseline2_prec = float(precision_score(y_test, baseline2_preds, zero_division=0))
    baseline2_rec = float(recall_score(y_test, baseline2_preds, zero_division=0))
    baseline2_f1 = float(f1_score(y_test, baseline2_preds, zero_division=0))

    evaluation_report = {
        "target": target_name,
        "sample_count": len(y_test),
        "positive_count": int(sum(y_test == 1)),
        "negative_count": int(sum(y_test == 0)),
        "model_metrics": {
            "accuracy": round(acc, 4),
            "precision": round(prec, 4),
            "recall": round(rec, 4),
            "f1_score": round(f1, 4),
            "roc_auc": round(roc_auc, 4) if roc_auc is not None else None,
            "pr_auc": round(pr_auc, 4) if pr_auc is not None else None,
            "brier_score": round(brier, 4)
        },
        "confusion_matrix": {
            "true_negatives": tn,
            "false_positives": fp,
            "false_negatives": fn,
            "true_positives": tp
        },
        "baseline_comparison": {
            "majority_class_baseline": {
                "accuracy": round(dummy_acc, 4),
                "f1_score": round(dummy_f1, 4)
            },
            "current_attendance_threshold_rule": {
                "accuracy": round(baseline2_acc, 4),
                "precision": round(baseline2_prec, 4),
                "recall": round(baseline2_rec, 4),
                "f1_score": round(baseline2_f1, 4)
            }
        }
    }

    # Save to reports directory
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report_file = REPORTS_DIR / f"{target_name}_evaluation_report.json"
    with open(report_file, "w", encoding="utf-8") as f:
        json.dump(evaluation_report, f, indent=2)

    return evaluation_report
