import json
import time
from typing import Dict, Any, Optional, List, cast
import numpy as np
import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    precision_score,
    recall_score,
    f1_score,
    roc_auc_score,
    average_precision_score,
    precision_recall_curve,
    auc,
    matthews_corrcoef,
    cohen_kappa_score,
    brier_score_loss,
    log_loss,
    confusion_matrix,
    classification_report,
)
from sklearn.dummy import DummyClassifier

from config import REPORTS_DIR, RANDOM_SEED, BOOTSTRAP_ITERATIONS


def _safe_div(num: float, den: float) -> Optional[float]:
    if den == 0:
        return None
    return float(num / den)


def _round_or_none(val: Optional[float], digits: int = 4) -> Optional[float]:
    if val is None or (isinstance(val, float) and (np.isnan(val) or np.isinf(val))):
        return None
    return round(float(val), digits)


def compute_binary_metrics(
    y_true: Any,
    y_pred: Any,
    y_prob: Optional[Any] = None,
) -> Dict[str, Any]:
    """
    Computes exhaustive binary classification metrics with explicit None handling
    for undefined metrics (e.g., division by zero when a class has 0 predictions/support).
    """
    y_true_arr = np.asarray(y_true).astype(int)
    y_pred_arr = np.asarray(y_pred).astype(int)

    cm = confusion_matrix(y_true_arr, y_pred_arr, labels=[0, 1])
    tn, fp, fn, tp = [int(v) for v in cm.ravel()]

    acc = float(accuracy_score(y_true_arr, y_pred_arr))
    prec = _safe_div(tp, tp + fp)
    rec = _safe_div(tp, tp + fn)  # Sensitivity / TPR
    spec = _safe_div(tn, tn + fp)  # Specificity / TNR

    if prec is not None and rec is not None and (prec + rec) > 0:
        f1 = float(2.0 * prec * rec / (prec + rec))
    elif (tp + fp + fn) > 0 and (prec == 0.0 or rec == 0.0):
        f1 = 0.0
    else:
        f1 = None

    fpr = _safe_div(fp, fp + tn)
    fnr = _safe_div(fn, fn + tp)

    if rec is not None and spec is not None:
        bal_acc = float(0.5 * (rec + spec))
    else:
        bal_acc = None

    # MCC and Cohen's Kappa
    if len(np.unique(y_true_arr)) > 1 and len(np.unique(y_pred_arr)) > 1:
        mcc = float(matthews_corrcoef(y_true_arr, y_pred_arr))
        kappa = float(cohen_kappa_score(y_true_arr, y_pred_arr))
    elif len(np.unique(y_true_arr)) > 1:
        # Predicted only one class: MCC is 0.0 only if denominator > 0, else undefined; kappa = 0.0
        mcc = None if (tp + fp) == 0 or (tn + fn) == 0 else float(matthews_corrcoef(y_true_arr, y_pred_arr))
        kappa = float(cohen_kappa_score(y_true_arr, y_pred_arr))
    else:
        mcc = None
        kappa = None

    roc_auc = None
    pr_auc = None
    avg_precision = None
    brier = None
    ll = None

    if y_prob is not None:
        y_prob_arr = np.asarray(y_prob, dtype=float)
        brier = float(brier_score_loss(y_true_arr, y_prob_arr))
        if len(np.unique(y_true_arr)) > 1:
            roc_auc = float(roc_auc_score(y_true_arr, y_prob_arr))
            avg_precision = float(average_precision_score(y_true_arr, y_prob_arr))
            prec_curve, rec_curve, _ = precision_recall_curve(y_true_arr, y_prob_arr)
            # rec_curve is monotonically decreasing from 1 to 0
            order = np.argsort(rec_curve)
            pr_auc = float(auc(rec_curve[order], prec_curve[order]))
            ll = float(log_loss(y_true_arr, np.clip(y_prob_arr, 1e-15, 1 - 1e-15), labels=[0, 1]))
        else:
            ll = float(log_loss(y_true_arr, np.clip(y_prob_arr, 1e-15, 1 - 1e-15), labels=[0, 1]))

    return {
        "accuracy": _round_or_none(acc),
        "precision": _round_or_none(prec),
        "recall": _round_or_none(rec),
        "sensitivity": _round_or_none(rec),
        "f1_score": _round_or_none(f1),
        "specificity": _round_or_none(spec),
        "balanced_accuracy": _round_or_none(bal_acc),
        "roc_auc": _round_or_none(roc_auc),
        "pr_auc": _round_or_none(pr_auc),
        "average_precision": _round_or_none(avg_precision),
        "matthews_corrcoef": _round_or_none(mcc),
        "cohen_kappa": _round_or_none(kappa),
        "brier_score": _round_or_none(brier),
        "log_loss": _round_or_none(ll),
        "false_positive_rate": _round_or_none(fpr),
        "false_negative_rate": _round_or_none(fnr),
        "tp": tp,
        "tn": tn,
        "fp": fp,
        "fn": fn,
    }


def compute_classification_report_dict(
    y_true: Any,
    y_pred: Any,
    negative_label: str = "Class 0 (Negative)",
    positive_label: str = "Class 1 (Positive)",
) -> Dict[str, Any]:
    """
    Generates structured per-class, macro-average, and weighted-average classification report,
    keeping undefined precision/recall/F1 explicit as None.
    """
    y_true_arr = np.asarray(y_true).astype(int)
    y_pred_arr = np.asarray(y_pred).astype(int)
    report = cast(
        Dict[str, Any],
        classification_report(
            y_true_arr,
            y_pred_arr,
            labels=[0, 1],
            target_names=[negative_label, positive_label],
            output_dict=True,
            zero_division=cast(Any, np.nan),
        ),
    )
    cleaned: Dict[str, Any] = {}
    for key, val in report.items():
        if isinstance(val, dict):
            cleaned[key] = {
                "precision": _round_or_none(val.get("precision")),
                "recall": _round_or_none(val.get("recall")),
                "f1_score": _round_or_none(val.get("f1-score")),
                "support": int(val.get("support", 0)),
            }
        else:
            cleaned[key] = _round_or_none(val)
    return cleaned


def compute_student_grouped_bootstrap_ci(
    y_true: Any,
    y_pred: Any,
    y_prob: Any,
    groups: Any,
    n_iterations: int = BOOTSTRAP_ITERATIONS,
    random_state: int = RANDOM_SEED,
) -> Dict[str, Any]:
    """
    Computes 95% confidence intervals using student-grouped cluster bootstrap resampling
    on the held-out test set so within-student correlation across snapshots is respected.
    """
    rng = np.random.default_rng(random_state)
    y_true_arr = np.asarray(y_true).astype(int)
    y_pred_arr = np.asarray(y_pred).astype(int)
    y_prob_arr = np.asarray(y_prob, dtype=float)
    groups_arr = np.asarray(groups)

    unique_students = np.unique(groups_arr)
    student_indices = {s: np.where(groups_arr == s)[0] for s in unique_students}
    n_students = len(unique_students)

    metrics_samples: Dict[str, List[float]] = {
        "accuracy": [],
        "precision": [],
        "recall": [],
        "f1_score": [],
        "specificity": [],
        "balanced_accuracy": [],
        "roc_auc": [],
        "average_precision": [],
        "brier_score": [],
    }

    for _ in range(n_iterations):
        sampled_students = rng.choice(unique_students, size=n_students, replace=True)
        idx = np.concatenate([student_indices[s] for s in sampled_students])
        yt = y_true_arr[idx]
        yp = y_pred_arr[idx]
        ypr = y_prob_arr[idx]

        m = compute_binary_metrics(yt, yp, ypr)
        for k in metrics_samples:
            if m.get(k) is not None:
                metrics_samples[k].append(m[k])

    ci_results = {}
    for k, vals in metrics_samples.items():
        if len(vals) >= 20:
            arr = np.asarray(vals, dtype=float)
            ci_results[k] = {
                "mean": _round_or_none(float(arr.mean())),
                "std": _round_or_none(float(arr.std(ddof=1))),
                "ci_95_lower": _round_or_none(float(np.percentile(arr, 2.5))),
                "ci_95_upper": _round_or_none(float(np.percentile(arr, 97.5))),
                "valid_draws": int(len(vals)),
            }
        else:
            ci_results[k] = {
                "mean": None,
                "std": None,
                "ci_95_lower": None,
                "ci_95_upper": None,
                "valid_draws": int(len(vals)),
            }

    return {
        "method": "Student-Grouped Cluster Bootstrap",
        "iterations": n_iterations,
        "test_student_clusters": int(n_students),
        "metrics": ci_results,
    }


def measure_inference_timing(
    pipeline,
    X_test: pd.DataFrame,
    single_repeats: int = 3,
    batch_repeats: int = 20,
) -> Dict[str, float]:
    """
    Measures consistent single-student prediction time (ms) and batch prediction time (ms)
    using time.perf_counter() on identical hardware and DataFrame inputs.
    """
    # Warm-up call
    _ = pipeline.predict_proba(X_test.iloc[[0]])
    _ = pipeline.predict_proba(X_test)

    # Single-student inference (1 row per call across all rows * repeats)
    rows = [X_test.iloc[[i]] for i in range(len(X_test))]
    total_single_calls = len(rows) * single_repeats
    t0 = time.perf_counter()
    for _ in range(single_repeats):
        for r in rows:
            _ = pipeline.predict_proba(r)
    t1 = time.perf_counter()
    single_ms = ((t1 - t0) * 1000.0) / total_single_calls

    # Batch inference (all rows in X_test per call)
    t2 = time.perf_counter()
    for _ in range(batch_repeats):
        _ = pipeline.predict_proba(X_test)
    t3 = time.perf_counter()
    batch_ms = ((t3 - t2) * 1000.0) / batch_repeats

    return {
        "prediction_time_per_student_ms": round(single_ms, 4),
        "batch_prediction_time_ms": round(batch_ms, 4),
        "batch_size": int(len(X_test)),
    }


def evaluate_classifier(
    pipeline,
    X_test: pd.DataFrame,
    y_test: pd.Series,
    target_name: str
) -> Dict[str, Any]:
    """
    Backward-compatible evaluator used by legacy tests/scripts.
    """
    y_pred = pipeline.predict(X_test)
    y_prob = pipeline.predict_proba(X_test)[:, 1] if hasattr(pipeline, "predict_proba") else y_pred

    metrics = compute_binary_metrics(np.asarray(y_test.values), y_pred, y_prob)

    dummy = DummyClassifier(strategy="most_frequent")
    dummy.fit(X_test, y_test)
    dummy_preds = dummy.predict(X_test)
    dummy_acc = float(accuracy_score(y_test, dummy_preds))
    dummy_f1 = float(f1_score(y_test, dummy_preds, zero_division=cast(Any, 0)))

    baseline2_preds = (X_test["overall_attendance_pct"] < 75.0).astype(int)
    baseline2_acc = float(accuracy_score(y_test, baseline2_preds))
    baseline2_prec = float(precision_score(y_test, baseline2_preds, zero_division=cast(Any, 0)))
    baseline2_rec = float(recall_score(y_test, baseline2_preds, zero_division=cast(Any, 0)))
    baseline2_f1 = float(f1_score(y_test, baseline2_preds, zero_division=cast(Any, 0)))

    evaluation_report = {
        "target": target_name,
        "sample_count": len(y_test),
        "positive_count": int(sum(y_test == 1)),
        "negative_count": int(sum(y_test == 0)),
        "model_metrics": {
            "accuracy": metrics["accuracy"],
            "precision": metrics["precision"] if metrics["precision"] is not None else 0.0,
            "recall": metrics["recall"] if metrics["recall"] is not None else 0.0,
            "f1_score": metrics["f1_score"] if metrics["f1_score"] is not None else 0.0,
            "roc_auc": metrics["roc_auc"],
            "pr_auc": metrics["pr_auc"],
            "average_precision": metrics["average_precision"],
            "brier_score": metrics["brier_score"],
            "specificity": metrics["specificity"],
            "balanced_accuracy": metrics["balanced_accuracy"],
            "matthews_corrcoef": metrics["matthews_corrcoef"],
            "cohen_kappa": metrics["cohen_kappa"],
            "log_loss": metrics["log_loss"],
        },
        "confusion_matrix": {
            "true_negatives": metrics["tn"],
            "false_positives": metrics["fp"],
            "false_negatives": metrics["fn"],
            "true_positives": metrics["tp"],
        },
        "baseline_comparison": {
            "majority_class_baseline": {
                "accuracy": round(dummy_acc, 4),
                "f1_score": round(dummy_f1, 4),
            },
            "current_attendance_threshold_rule": {
                "accuracy": round(baseline2_acc, 4),
                "precision": round(baseline2_prec, 4),
                "recall": round(baseline2_rec, 4),
                "f1_score": round(baseline2_f1, 4),
            },
        },
    }

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report_file = REPORTS_DIR / f"{target_name}_evaluation_report.json"
    with open(report_file, "w", encoding="utf-8") as f:
        json.dump(evaluation_report, f, indent=2)

    return evaluation_report
