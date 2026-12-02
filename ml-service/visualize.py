from pathlib import Path
from typing import Dict, Any, List, Optional, cast
import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import seaborn as sns
from sklearn.metrics import roc_curve, precision_recall_curve, auc
from sklearn.calibration import calibration_curve
from sklearn.model_selection import StratifiedGroupKFold, learning_curve
from sklearn.tree import plot_tree
from sklearn.base import clone

from config import (
    GRAPHS_DIR,
    FEATURE_COLUMNS,
    ALGORITHMS,
    ALGORITHM_DISPLAY_NAMES,
    OBJECTIVES,
    RANDOM_SEED,
)

# Consistent publication palette
ALGO_COLORS = {
    "random_forest": "#2563eb",       # Royal Blue
    "logistic_regression": "#10b981", # Emerald
    "decision_tree": "#f59e0b",       # Amber
}

plt.rcParams.update({
    "figure.facecolor": "#ffffff",
    "axes.facecolor": "#f8fafc",
    "axes.edgecolor": "#cbd5e1",
    "axes.grid": True,
    "grid.color": "#e2e8f0",
    "grid.linestyle": "--",
    "grid.alpha": 0.7,
    "font.size": 10,
    "axes.titlesize": 12,
    "axes.titleweight": "bold",
    "axes.labelsize": 10,
})


def _save_fig(fig, path: Path) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=200, bbox_inches="tight", facecolor="#ffffff")
    plt.close(fig)
    return path.name


def _annotate_bars(ax, fmt="{:.3f}", is_pct=False):
    for p in ax.patches:
        h = p.get_height()
        if np.isnan(h):
            continue
        label = f"{h*100:.1f}%" if is_pct else fmt.format(h)
        ax.annotate(
            label,
            (p.get_x() + p.get_width() / 2.0, h),
            ha="center",
            va="bottom",
            fontsize=8.5,
            fontweight="bold",
            color="#1e293b",
            xytext=(0, 3),
            textcoords="offset points",
        )


def generate_dataset_graphs(df: pd.DataFrame, eda_report: Dict[str, Any]) -> List[Dict[str, str]]:
    """
    Generates all 6 Exploratory Data Analysis (EDA) visualizations.
    """
    graphs: List[Dict[str, str]] = []
    GRAPHS_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Target class distribution
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.5))
    for ax, (obj_key, col, title) in zip(
        axes,
        [
            ("attendance", "future_attendance_shortage", "Attendance Shortage Target (14-Day)"),
            ("academic", "future_academic_difficulty", "Academic Difficulty Target (30-Day Window)"),
        ],
    ):
        vc = df[col].fillna(-1).astype(int).value_counts()
        labels = ["Negative (0)", "Positive (1)", "Missing (NaN)"]
        vals = [int(vc.get(0, 0) or 0), int(vc.get(1, 0) or 0), int(vc.get(-1, 0) or 0)]
        colors = ["#10b981", "#ef4444", "#94a3b8"]
        bars = ax.bar(labels, vals, color=colors, edgecolor="#1e293b", linewidth=0.6)
        ax.set_title(title)
        ax.set_ylabel("Snapshot Count")
        ax.set_ylim(0, max(vals) * 1.18)
        for bar, v in zip(bars, vals):
            pct = (v / len(df)) * 100
            ax.annotate(f"{v}\n({pct:.1f}%)", (bar.get_x() + bar.get_width() / 2, v),
                        ha="center", va="bottom", fontsize=9, fontweight="bold", xytext=(0, 3), textcoords="offset points")
    fig.suptitle("EduTrust Dataset Target Class Distribution (N = 300 Snapshots)", fontweight="bold", y=1.02)
    fname = _save_fig(fig, GRAPHS_DIR / "dataset_target_distribution.png")
    graphs.append({"filename": fname, "category": "dataset", "title": "Target Class Distribution"})

    # 2. Missing values analysis
    mv = df.isna().sum()
    mv_cols = mv[mv > 0]
    fig, ax = plt.subplots(figsize=(9, 4.2))
    if len(mv_cols) > 0:
        bars = ax.barh(mv_cols.index.tolist(), mv_cols.values.tolist(), color="#f97316", edgecolor="#1e293b", linewidth=0.6)
        ax.set_title("Missing Values Analysis Across Dataset Columns (300 Records)")
        ax.set_xlabel("Missing Value Count (Out of 300)")
        ax.set_xlim(0, max(mv_cols.values) * 1.35)
        for bar, v in zip(bars, mv_cols.values):
            ax.annotate(f"{int(v)} ({v/len(df)*100:.1f}%) — Excluded from Training",
                        (v, bar.get_y() + bar.get_height() / 2),
                        va="center", ha="left", fontsize=9, fontweight="bold", xytext=(5, 0), textcoords="offset points")
    else:
        ax.text(0.5, 0.5, "No Missing Values Found", ha="center", va="center", fontsize=12)
        ax.set_title("Missing Values Analysis")
    fname = _save_fig(fig, GRAPHS_DIR / "dataset_missing_values.png")
    graphs.append({"filename": fname, "category": "dataset", "title": "Missing Values Analysis"})

    # 3. Feature correlation heatmap (non-constant features + both targets on eligible records)
    elig = cast(pd.DataFrame, df.loc[df["future_attendance_shortage"].notna()].copy())
    zero_var = eda_report.get("zero_variance_eligible_features", [])
    corr_cols = [c for c in FEATURE_COLUMNS if c not in zero_var] + [
        "future_attendance_shortage",
        "future_academic_difficulty",
    ]
    corr_mat = cast(pd.DataFrame, elig.loc[:, corr_cols]).corr()
    fig, ax = plt.subplots(figsize=(14, 11))
    sns.heatmap(
        corr_mat,
        annot=True,
        fmt=".2f",
        cmap="RdBu_r",
        center=0,
        vmin=-1,
        vmax=1,
        annot_kws={"size": 7},
        linewidths=0.4,
        ax=ax,
    )
    ax.set_title("Historical Feature & Target Pearson Correlation Heatmap (N = 294 Eligible Snapshots)", pad=12)
    plt.xticks(rotation=45, ha="right", fontsize=8)
    plt.yticks(fontsize=8)
    fname = _save_fig(fig, GRAPHS_DIR / "dataset_correlation_heatmap.png")
    graphs.append({"filename": fname, "category": "dataset", "title": "Feature Correlation Heatmap"})

    # 4. Attendance distribution
    fig, axes = plt.subplots(1, 2, figsize=(11.5, 4.5))
    sns.histplot(x=cast(pd.Series, elig["overall_attendance_pct"]), bins=15, kde=True, color="#2563eb", ax=axes[0])
    axes[0].axvline(75.0, color="#ef4444", linestyle="--", linewidth=1.8, label="75% Threshold")
    axes[0].set_title("Overall Attendance Distribution (Eligible Records)")
    axes[0].set_xlabel("Overall Attendance (%)")
    axes[0].set_ylabel("Snapshot Frequency")
    axes[0].legend()

    sns.boxplot(
        data=cast(pd.DataFrame, elig),
        x="future_attendance_shortage",
        y="overall_attendance_pct",
        hue="future_attendance_shortage",
        palette={0: "#10b981", 1: "#ef4444"},
        legend=False,
        ax=axes[1],
    )
    axes[1].axhline(75.0, color="#64748b", linestyle="--", linewidth=1.2)
    axes[1].set_xticks([0, 1])
    axes[1].set_xticklabels(["No Shortage (0)", "Shortage (1)"])
    axes[1].set_title("Historical Attendance by Future Shortage Outcome")
    axes[1].set_xlabel("Future Attendance Shortage")
    axes[1].set_ylabel("Overall Attendance (%)")
    fname = _save_fig(fig, GRAPHS_DIR / "dataset_attendance_distribution.png")
    graphs.append({"filename": fname, "category": "dataset", "title": "Attendance Distribution"})

    # 5. Academic marks distribution
    fig, axes = plt.subplots(1, 2, figsize=(11.5, 4.5))
    sns.histplot(x=cast(pd.Series, elig["avg_normalized_marks"]), bins=15, kde=True, color="#8b5cf6", ax=axes[0])
    axes[0].axvline(40.0, color="#ef4444", linestyle="--", linewidth=1.8, label="40% Passing Benchmark")
    axes[0].set_title("Normalized Academic Marks Distribution (Eligible Records)")
    axes[0].set_xlabel("Average Normalized Marks (%)")
    axes[0].set_ylabel("Snapshot Frequency")
    axes[0].legend()

    sns.boxplot(
        data=cast(pd.DataFrame, elig),
        x="future_academic_difficulty",
        y="avg_normalized_marks",
        hue="future_academic_difficulty",
        palette={0: "#10b981", 1: "#ef4444"},
        legend=False,
        ax=axes[1],
    )
    axes[1].axhline(40.0, color="#64748b", linestyle="--", linewidth=1.2)
    axes[1].set_xticks([0, 1])
    axes[1].set_xticklabels(["Passing (0)", "Difficulty (1)"])
    axes[1].set_title("Historical Marks by Future Academic Outcome")
    axes[1].set_xlabel("Future Academic Difficulty")
    axes[1].set_ylabel("Average Normalized Marks (%)")
    fname = _save_fig(fig, GRAPHS_DIR / "dataset_academic_distribution.png")
    graphs.append({"filename": fname, "category": "dataset", "title": "Academic Marks Distribution"})

    # 6. Consecutive absence distribution
    fig, axes = plt.subplots(1, 2, figsize=(11.5, 4.5))
    sns.countplot(
        data=cast(pd.DataFrame, elig),
        x="current_consecutive_absences",
        hue="future_attendance_shortage",
        palette={0: "#10b981", 1: "#ef4444"},
        ax=axes[0],
    )
    axes[0].set_title("Current Consecutive Absences vs Attendance Shortage")
    axes[0].set_xlabel("Current Consecutive Absences")
    axes[0].set_ylabel("Snapshot Count")
    axes[0].legend(title="Shortage", labels=["No (0)", "Yes (1)"])

    sns.countplot(
        data=cast(pd.DataFrame, elig),
        x="max_consecutive_absences",
        hue="future_attendance_shortage",
        palette={0: "#10b981", 1: "#ef4444"},
        ax=axes[1],
    )
    axes[1].set_title("Max Consecutive Absences vs Attendance Shortage")
    axes[1].set_xlabel("Max Consecutive Absences")
    axes[1].set_ylabel("Snapshot Count")
    axes[1].legend(title="Shortage", labels=["No (0)", "Yes (1)"])
    fname = _save_fig(fig, GRAPHS_DIR / "dataset_consecutive_absences.png")
    graphs.append({"filename": fname, "category": "dataset", "title": "Consecutive Absence Distribution"})

    return graphs


def _single_metric_bar(
    obj_key: str,
    obj_title: str,
    models_data: Dict[str, Any],
    metric_key: str,
    metric_title: str,
    ylabel: str,
    filename: str,
    source_section: str = "test_metrics",
    is_pct: bool = False,
    fmt: str = "{:.4f}",
    ylim_max: Optional[float] = None,
) -> Dict[str, str]:
    labels = [ALGORITHM_DISPLAY_NAMES[a] for a in ALGORITHMS]
    vals = []
    for a in ALGORITHMS:
        v = models_data[a][source_section].get(metric_key)
        vals.append(float(v) if v is not None else np.nan)
    colors = [ALGO_COLORS[a] for a in ALGORITHMS]

    fig, ax = plt.subplots(figsize=(7.2, 4.3))
    ax.bar(labels, vals, color=colors, width=0.52, edgecolor="#1e293b", linewidth=0.7)
    ax.set_title(f"{obj_title}: {metric_title}")
    ax.set_ylabel(ylabel)
    valid_vals = [v for v in vals if not np.isnan(v)]
    if ylim_max is not None:
        ax.set_ylim(0, ylim_max)
    elif valid_vals:
        ax.set_ylim(0, max(valid_vals) * 1.22 if max(valid_vals) > 0 else 1.0)
    _annotate_bars(ax, fmt=fmt, is_pct=is_pct)
    fname = _save_fig(fig, GRAPHS_DIR / filename)
    return {"filename": fname, "category": f"{obj_key}_comparison", "title": f"{obj_title} — {metric_title}"}


def generate_objective_comparison_graphs(
    obj_key: str,
    obj_results: Dict[str, Any],
    split_data: Dict[str, Any],
    pipelines: Dict[str, Any],
) -> List[Dict[str, str]]:
    """
    Generates all 18 comparison graphs + individual ROC/PR/CM/Calibration/Learning/Feature graphs
    for a single objective ('attendance' or 'academic').
    """
    graphs: List[Dict[str, str]] = []
    obj_title = OBJECTIVES[obj_key]["display_name"]
    models_data = obj_results["models"]

    # 1..9 individual metric comparison charts
    metric_specs = [
        ("train_accuracy", "Training Accuracy Comparison", "Accuracy", f"{obj_key}_train_accuracy_comparison.png", "training_metrics", True, "{:.1f}%", 1.15),
        ("accuracy", "Testing Accuracy Comparison", "Accuracy", f"{obj_key}_test_accuracy_comparison.png", "test_metrics", True, "{:.1f}%", 1.15),
        ("precision", "Precision Comparison", "Precision", f"{obj_key}_precision_comparison.png", "test_metrics", True, "{:.1f}%", 1.15),
        ("recall", "Recall (Sensitivity) Comparison", "Recall", f"{obj_key}_recall_comparison.png", "test_metrics", True, "{:.1f}%", 1.15),
        ("f1_score", "F1-Score Comparison", "F1-Score", f"{obj_key}_f1_comparison.png", "test_metrics", False, "{:.4f}", 1.15),
        ("specificity", "Specificity Comparison", "Specificity", f"{obj_key}_specificity_comparison.png", "test_metrics", True, "{:.1f}%", 1.15),
        ("balanced_accuracy", "Balanced Accuracy Comparison", "Balanced Accuracy", f"{obj_key}_balanced_accuracy_comparison.png", "test_metrics", True, "{:.1f}%", 1.15),
        ("roc_auc", "ROC-AUC Comparison", "ROC-AUC", f"{obj_key}_roc_auc_comparison.png", "test_metrics", False, "{:.4f}", 1.15),
        ("pr_auc", "PR-AUC Comparison", "PR-AUC", f"{obj_key}_pr_auc_comparison.png", "test_metrics", False, "{:.4f}", 1.15),
        ("brier_score", "Brier Score Comparison (Lower is Better)", "Brier Score", f"{obj_key}_brier_score_comparison.png", "test_metrics", False, "{:.4f}", None),
        ("log_loss", "Log Loss Comparison (Lower is Better)", "Log Loss", f"{obj_key}_log_loss_comparison.png", "test_metrics", False, "{:.4f}", None),
    ]
    for m_key, m_title, ylab, fname, sec, is_pct, fmt, ylim in metric_specs:
        graphs.append(_single_metric_bar(obj_key, obj_title, models_data, m_key, m_title, ylab, fname, sec, is_pct, fmt, ylim))

    # 10. Combined classification metrics
    metrics_list = ["accuracy", "precision", "recall", "f1_score", "specificity", "balanced_accuracy", "roc_auc", "pr_auc"]
    metric_labels = ["Accuracy", "Precision", "Recall", "F1-Score", "Specificity", "Bal Acc", "ROC-AUC", "PR-AUC"]
    x = np.arange(len(metrics_list))
    width = 0.25
    fig, ax = plt.subplots(figsize=(12.5, 5.2))
    for idx, algo in enumerate(ALGORITHMS):
        vals = [models_data[algo]["test_metrics"].get(m) or 0.0 for m in metrics_list]
        bars = ax.bar(x + (idx - 1) * width, vals, width, label=ALGORITHM_DISPLAY_NAMES[algo], color=ALGO_COLORS[algo], edgecolor="#1e293b", linewidth=0.5)
        for b, v in zip(bars, vals):
            ax.annotate(f"{v:.2f}", (b.get_x() + b.get_width() / 2, v), ha="center", va="bottom", fontsize=7.5, rotation=90, xytext=(0, 2), textcoords="offset points")
    ax.set_xticks(x)
    ax.set_xticklabels(metric_labels, fontweight="bold")
    ax.set_ylim(0, 1.18)
    ax.set_ylabel("Score (0.0 to 1.0)")
    ax.set_title(f"{obj_title}: Combined Classification Metrics Comparison (Test Set)")
    ax.legend(loc="upper right", ncol=3)
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"{obj_key}_combined_metrics.png"), "category": f"{obj_key}_comparison", "title": f"{obj_title} — Combined Classification Metrics"})

    # 11. Training vs Testing accuracy
    x = np.arange(len(ALGORITHMS))
    width = 0.34
    train_accs = [models_data[a]["training_metrics"]["train_accuracy"] for a in ALGORITHMS]
    test_accs = [models_data[a]["test_metrics"]["accuracy"] for a in ALGORITHMS]
    fig, ax = plt.subplots(figsize=(8.2, 4.6))
    b1 = ax.bar(x - width / 2, train_accs, width, label="Train Accuracy", color="#3b82f6", edgecolor="#1e293b", linewidth=0.6)
    b2 = ax.bar(x + width / 2, test_accs, width, label="Test Accuracy", color="#10b981", edgecolor="#1e293b", linewidth=0.6)
    for b, v in zip(list(b1) + list(b2), train_accs + test_accs):
        ax.annotate(f"{v*100:.1f}%", (b.get_x() + b.get_width() / 2, v), ha="center", va="bottom", fontsize=9, fontweight="bold", xytext=(0, 3), textcoords="offset points")
    ax.set_xticks(x)
    ax.set_xticklabels([ALGORITHM_DISPLAY_NAMES[a] for a in ALGORITHMS], fontweight="bold")
    ax.set_ylim(0, 1.16)
    ax.set_ylabel("Accuracy")
    ax.set_title(f"{obj_title}: Training vs Testing Accuracy (Overfitting Check)")
    ax.legend()
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"{obj_key}_train_vs_test_accuracy.png"), "category": f"{obj_key}_comparison", "title": f"{obj_title} — Train vs Test Accuracy"})

    # 12. Cross-validation scores (Mean ± Std across 5-fold StratifiedGroupKFold)
    cv_metrics = ["f1_score", "pr_auc", "recall", "roc_auc", "accuracy"]
    cv_labels = ["CV F1-Score", "CV PR-AUC", "CV Recall", "CV ROC-AUC", "CV Accuracy"]
    x = np.arange(len(cv_metrics))
    width = 0.25
    fig, ax = plt.subplots(figsize=(11, 5.0))
    for idx, algo in enumerate(ALGORITHMS):
        summary = models_data[algo]["cross_validation"]["summary"]
        means = [summary[m]["mean"] or 0.0 for m in cv_metrics]
        stds = [summary[m]["std"] or 0.0 for m in cv_metrics]
        bars = ax.bar(x + (idx - 1) * width, means, width, yerr=stds, capsize=3, label=ALGORITHM_DISPLAY_NAMES[algo], color=ALGO_COLORS[algo], edgecolor="#1e293b", linewidth=0.5, alpha=0.92)
        for b, v in zip(bars, means):
            ax.annotate(f"{v:.2f}", (b.get_x() + b.get_width() / 2, v), ha="center", va="bottom", fontsize=7.5, xytext=(0, 14), textcoords="offset points")
    ax.set_xticks(x)
    ax.set_xticklabels(cv_labels, fontweight="bold")
    ax.set_ylim(0, 1.22)
    ax.set_ylabel("5-Fold StratifiedGroupKFold Score (Mean ± Std)")
    ax.set_title(f"{obj_title}: 5-Fold Grouped Cross-Validation Scores (Training Set Only)")
    ax.legend(loc="upper right", ncol=3)
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"{obj_key}_cv_scores.png"), "category": f"{obj_key}_comparison", "title": f"{obj_title} — Cross-Validation Scores"})

    # 13. Training time comparison
    fig, ax = plt.subplots(figsize=(7.5, 4.3))
    labels = [ALGORITHM_DISPLAY_NAMES[a] for a in ALGORITHMS]
    fit_times = [models_data[a]["timing_and_size"]["final_fit_time_sec"] * 1000.0 for a in ALGORITHMS]
    tune_times = [models_data[a]["timing_and_size"]["grid_search_time_sec"] for a in ALGORITHMS]
    bars = ax.bar(labels, fit_times, color=[ALGO_COLORS[a] for a in ALGORITHMS], width=0.5, edgecolor="#1e293b", linewidth=0.7)
    ax.set_title(f"{obj_title}: Final Model Training Time Comparison (ms)")
    ax.set_ylabel("Final Pipeline Fit Time (ms)")
    ax.set_ylim(0, max(fit_times) * 1.28)
    for b, v, gt in zip(bars, fit_times, tune_times):
        ax.annotate(f"{v:.2f} ms\n(GridSearch: {gt:.2f}s)", (b.get_x() + b.get_width() / 2, v), ha="center", va="bottom", fontsize=8.5, fontweight="bold", xytext=(0, 3), textcoords="offset points")
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"{obj_key}_training_time_comparison.png"), "category": f"{obj_key}_comparison", "title": f"{obj_title} — Training Time Comparison"})

    # 14. Prediction time comparison (per student & batch)
    x = np.arange(len(ALGORITHMS))
    width = 0.34
    single_ms = [models_data[a]["timing_and_size"]["prediction_time_per_student_ms"] for a in ALGORITHMS]
    batch_ms = [models_data[a]["timing_and_size"]["batch_prediction_time_ms"] for a in ALGORITHMS]
    fig, ax = plt.subplots(figsize=(8.2, 4.6))
    b1 = ax.bar(x - width / 2, single_ms, width, label="Single Student (ms)", color="#0ea5e9", edgecolor="#1e293b", linewidth=0.6)
    b2 = ax.bar(x + width / 2, batch_ms, width, label=f"Batch ({len(split_data['X_test'])} samples, ms)", color="#8b5cf6", edgecolor="#1e293b", linewidth=0.6)
    for b, v in zip(list(b1) + list(b2), single_ms + batch_ms):
        ax.annotate(f"{v:.2f}ms", (b.get_x() + b.get_width() / 2, v), ha="center", va="bottom", fontsize=8.5, fontweight="bold", xytext=(0, 3), textcoords="offset points")
    ax.set_xticks(x)
    ax.set_xticklabels(labels, fontweight="bold")
    ax.set_ylim(0, max(single_ms + batch_ms) * 1.25)
    ax.set_ylabel("Inference Latency (ms)")
    ax.set_title(f"{obj_title}: Inference Latency Comparison (Single vs Batch)")
    ax.legend()
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"{obj_key}_prediction_time_comparison.png"), "category": f"{obj_key}_comparison", "title": f"{obj_title} — Prediction Time Comparison"})

    # 15. Model size comparison
    sizes_kb = [models_data[a]["timing_and_size"]["model_file_size_kb"] for a in ALGORITHMS]
    fig, ax = plt.subplots(figsize=(7.2, 4.3))
    bars = ax.bar(labels, sizes_kb, color=[ALGO_COLORS[a] for a in ALGORITHMS], width=0.5, edgecolor="#1e293b", linewidth=0.7)
    ax.set_title(f"{obj_title}: Serialized Model Artifact Size (KB)")
    ax.set_ylabel("Joblib File Size (KB)")
    ax.set_ylim(0, max(sizes_kb) * 1.25)
    for b, v in zip(bars, sizes_kb):
        ax.annotate(f"{v:.2f} KB", (b.get_x() + b.get_width() / 2, v), ha="center", va="bottom", fontsize=9, fontweight="bold", xytext=(0, 3), textcoords="offset points")
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"{obj_key}_model_size_comparison.png"), "category": f"{obj_key}_comparison", "title": f"{obj_title} — Model Size Comparison"})

    # 16. False Positive and False Negative comparison
    fps = [models_data[a]["test_metrics"]["fp"] for a in ALGORITHMS]
    fns = [models_data[a]["test_metrics"]["fn"] for a in ALGORITHMS]
    x = np.arange(len(ALGORITHMS))
    width = 0.34
    fig, ax = plt.subplots(figsize=(8.2, 4.5))
    b1 = ax.bar(x - width / 2, fps, width, label="False Positives (False Alerts)", color="#f59e0b", edgecolor="#1e293b", linewidth=0.6)
    b2 = ax.bar(x + width / 2, fns, width, label="False Negatives (Missed At-Risk)", color="#ef4444", edgecolor="#1e293b", linewidth=0.6)
    for b, v in zip(list(b1) + list(b2), fps + fns):
        ax.annotate(f"{int(v)}", (b.get_x() + b.get_width() / 2, v), ha="center", va="bottom", fontsize=9.5, fontweight="bold", xytext=(0, 3), textcoords="offset points")
    ax.set_xticks(x)
    ax.set_xticklabels(labels, fontweight="bold")
    ax.set_ylim(0, max(fps + fns + [1]) * 1.28)
    ax.set_ylabel("Error Count (Test Set, N = 60)")
    ax.set_title(f"{obj_title}: False Positive vs False Negative Comparison")
    ax.legend()
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"{obj_key}_fp_fn_comparison.png"), "category": f"{obj_key}_comparison", "title": f"{obj_title} — FP vs FN Comparison"})

    # --- INDIVIDUAL & CURVE VISUALIZATIONS ---
    X_test = split_data["X_test"]
    y_test = split_data["y_test"].values
    X_train = split_data["X_train"]
    y_train = split_data["y_train"].values
    groups_train = split_data["groups_train"].values

    # 17. Confusion Matrix per model (3 separate PNGs per objective = 6 total)
    for algo in ALGORITHMS:
        m = models_data[algo]["test_metrics"]
        cm = np.array([[m["tn"], m["fp"]], [m["fn"], m["tp"]]])
        fig, ax = plt.subplots(figsize=(5.4, 4.4))
        sns.heatmap(
            cm,
            annot=True,
            fmt="d",
            cmap="Blues",
            cbar=False,
            annot_kws={"size": 14, "weight": "bold"},
            xticklabels=["Pred: Low Risk (0)", "Pred: At-Risk (1)"],
            yticklabels=["Actual: Low Risk (0)", "Actual: At-Risk (1)"],
            ax=ax,
        )
        ax.set_title(f"Confusion Matrix: {ALGORITHM_DISPLAY_NAMES[algo]}\n({obj_title}, N={len(y_test)})")
        fname = _save_fig(fig, GRAPHS_DIR / f"cm_{algo}_{obj_key}.png")
        graphs.append({"filename": fname, "category": f"{obj_key}_individual", "title": f"Confusion Matrix — {ALGORITHM_DISPLAY_NAMES[algo]} ({obj_title})"})

    # 18. Combined ROC curves
    fig, ax = plt.subplots(figsize=(7.5, 5.5))
    for algo in ALGORITHMS:
        y_prob = pipelines[algo].predict_proba(X_test)[:, 1]
        fpr, tpr, _ = roc_curve(y_test, y_prob)
        roc_val = auc(fpr, tpr)
        ax.plot(fpr, tpr, lw=2.2, color=ALGO_COLORS[algo], label=f"{ALGORITHM_DISPLAY_NAMES[algo]} (AUC = {roc_val:.4f})")
    ax.plot([0, 1], [0, 1], linestyle="--", color="#64748b", lw=1.3, label="Random Chance (AUC = 0.50)")
    ax.set_xlabel("False Positive Rate (1 - Specificity)")
    ax.set_ylabel("True Positive Rate (Sensitivity / Recall)")
    ax.set_title(f"{obj_title}: Combined ROC Curves (Untouched Test Set, N = {len(y_test)})")
    ax.legend(loc="lower right")
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"{obj_key}_roc_curves.png"), "category": f"{obj_key}_individual", "title": f"{obj_title} — Combined ROC Curves"})

    # 19. Combined Precision-Recall curves
    fig, ax = plt.subplots(figsize=(7.5, 5.5))
    pos_baseline = float(y_test.mean())
    for algo in ALGORITHMS:
        y_prob = pipelines[algo].predict_proba(X_test)[:, 1]
        prec, rec, _ = precision_recall_curve(y_test, y_prob)
        order = np.argsort(rec)
        pr_auc_val = auc(rec[order], prec[order])
        ap_val = models_data[algo]["test_metrics"]["average_precision"]
        ax.plot(rec, prec, lw=2.2, color=ALGO_COLORS[algo], label=f"{ALGORITHM_DISPLAY_NAMES[algo]} (PR-AUC = {pr_auc_val:.4f}, AP = {ap_val:.4f})")
    ax.axhline(pos_baseline, linestyle="--", color="#64748b", lw=1.3, label=f"No-Skill Baseline ({pos_baseline:.2f})")
    ax.set_xlabel("Recall (Sensitivity)")
    ax.set_ylabel("Precision (Positive Predictive Value)")
    ax.set_title(f"{obj_title}: Combined Precision-Recall Curves (Test Set, N = {len(y_test)})")
    ax.legend(loc="lower left")
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"{obj_key}_pr_curves.png"), "category": f"{obj_key}_individual", "title": f"{obj_title} — Combined Precision-Recall Curves"})

    # 20. Combined Calibration Curves
    fig, ax = plt.subplots(figsize=(7.5, 5.5))
    for algo in ALGORITHMS:
        y_prob = pipelines[algo].predict_proba(X_test)[:, 1]
        prob_true, prob_pred = calibration_curve(y_test, y_prob, n_bins=5, strategy="quantile")
        brier = models_data[algo]["test_metrics"]["brier_score"]
        ax.plot(prob_pred, prob_true, marker="o", lw=2.0, color=ALGO_COLORS[algo], label=f"{ALGORITHM_DISPLAY_NAMES[algo]} (Brier = {brier:.4f})")
    ax.plot([0, 1], [0, 1], linestyle="--", color="#64748b", lw=1.3, label="Perfect Calibration")
    ax.set_xlabel("Mean Predicted Probability")
    ax.set_ylabel("Fraction of Positives (Empirical Frequency)")
    ax.set_title(f"{obj_title}: Probability Calibration Curves (5 Quantile Bins)")
    ax.legend(loc="upper left")
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"{obj_key}_calibration_curves.png"), "category": f"{obj_key}_individual", "title": f"{obj_title} — Calibration Curves"})

    # 21. Learning Curves (5-fold StratifiedGroupKFold on training set)
    fig, axes = plt.subplots(1, 3, figsize=(15, 4.5), sharey=True)
    cv_splitter = StratifiedGroupKFold(n_splits=5)
    for ax, algo in zip(axes, ALGORITHMS):
        est = clone(pipelines[algo])
        lc_res = learning_curve(
            est,
            X_train,
            y_train,
            groups=groups_train,
            cv=cv_splitter,
            scoring="f1",
            train_sizes=np.linspace(0.35, 1.0, 5),
            shuffle=True,
            random_state=RANDOM_SEED,
            n_jobs=1,
        )
        train_sizes, train_scores, val_scores = lc_res[0], lc_res[1], lc_res[2]
        tr_mean, tr_std = train_scores.mean(axis=1), train_scores.std(axis=1)
        va_mean, va_std = val_scores.mean(axis=1), val_scores.std(axis=1)
        ax.plot(train_sizes, tr_mean, "o-", color="#2563eb", label="Train F1")
        ax.fill_between(train_sizes, tr_mean - tr_std, tr_mean + tr_std, alpha=0.15, color="#2563eb")
        ax.plot(train_sizes, va_mean, "s-", color="#10b981", label="5-Fold Grouped CV F1")
        ax.fill_between(train_sizes, va_mean - va_std, va_mean + va_std, alpha=0.15, color="#10b981")
        ax.set_title(ALGORITHM_DISPLAY_NAMES[algo])
        ax.set_xlabel("Training Snapshots")
        ax.set_ylim(0, 1.08)
        ax.legend(loc="lower right", fontsize=8)
    axes[0].set_ylabel("F1-Score")
    fig.suptitle(f"{obj_title}: Learning Curves (5-Fold StratifiedGroupKFold)", fontweight="bold", y=1.02)
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"{obj_key}_learning_curves.png"), "category": f"{obj_key}_individual", "title": f"{obj_title} — Learning Curves"})

    # 22. Random Forest Feature Importance
    rf_imp = models_data["random_forest"]["feature_importance"][:12][::-1]
    fig, ax = plt.subplots(figsize=(8.8, 5.2))
    bars = ax.barh([x["feature"] for x in rf_imp], [x["importance"] for x in rf_imp], color="#2563eb", edgecolor="#1e293b", linewidth=0.5)
    ax.set_title(f"{obj_title}: Random Forest Top Feature Importances (MDI)")
    ax.set_xlabel("Mean Decrease in Impurity")
    ax.set_xlim(0, max([x["importance"] for x in rf_imp] + [0.1]) * 1.22)
    for b, item in zip(bars, rf_imp):
        ax.annotate(f"{item['importance']:.4f}", (item["importance"], b.get_y() + b.get_height() / 2), va="center", ha="left", fontsize=8.5, fontweight="bold", xytext=(4, 0), textcoords="offset points")
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"rf_feature_importance_{obj_key}.png"), "category": f"{obj_key}_individual", "title": f"Random Forest Feature Importance ({obj_title})"})

    # 23. Decision Tree Feature Importance
    dt_imp = [x for x in models_data["decision_tree"]["feature_importance"] if x["importance"] > 0][:12][::-1]
    fig, ax = plt.subplots(figsize=(8.8, 4.8))
    if dt_imp:
        bars = ax.barh([x["feature"] for x in dt_imp], [x["importance"] for x in dt_imp], color="#f59e0b", edgecolor="#1e293b", linewidth=0.5)
        ax.set_xlim(0, max([x["importance"] for x in dt_imp]) * 1.22)
        for b, item in zip(bars, dt_imp):
            ax.annotate(f"{item['importance']:.4f}", (item["importance"], b.get_y() + b.get_height() / 2), va="center", ha="left", fontsize=8.5, fontweight="bold", xytext=(4, 0), textcoords="offset points")
    else:
        ax.text(0.5, 0.5, "Single-node root tree", ha="center", va="center")
    ax.set_title(f"{obj_title}: Decision Tree Feature Importances")
    ax.set_xlabel("Gini / Entropy Importance")
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"dt_feature_importance_{obj_key}.png"), "category": f"{obj_key}_individual", "title": f"Decision Tree Feature Importance ({obj_title})"})

    # 24. Decision Tree Visualization
    dt_clf = pipelines["decision_tree"].named_steps["classifier"]
    fig, ax = plt.subplots(figsize=(18, 9))
    plot_tree(
        dt_clf,
        feature_names=FEATURE_COLUMNS,
        class_names=["Low Risk (0)", "At-Risk (1)"],
        filled=True,
        rounded=True,
        fontsize=8,
        proportion=False,
        ax=ax,
    )
    ax.set_title(f"{obj_title}: Tuned Decision Tree Structure (max_depth={dt_clf.get_depth()}, leaves={dt_clf.get_n_leaves()})", fontsize=13, fontweight="bold")
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"dt_tree_{obj_key}.png"), "category": f"{obj_key}_individual", "title": f"Decision Tree Structure ({obj_title})"})

    # 25. Logistic Regression Coefficient Analysis
    lr_coefs = models_data["logistic_regression"]["coefficients"][:14]
    lr_plot = lr_coefs[::-1]
    fig, ax = plt.subplots(figsize=(9.2, 5.4))
    coef_vals = [x["coefficient"] for x in lr_plot]
    bar_colors = ["#ef4444" if c > 0 else "#10b981" for c in coef_vals]
    bars = ax.barh([x["feature"] for x in lr_plot], coef_vals, color=bar_colors, edgecolor="#1e293b", linewidth=0.5)
    ax.axvline(0.0, color="#1e293b", linewidth=1.0)
    ax.set_title(f"{obj_title}: Logistic Regression Standardized Coefficients\n(Positive = Higher Risk, Negative = Protective Factor)")
    ax.set_xlabel("Standardized Log-Odds Coefficient (beta)")
    max_abs = max([abs(c) for c in coef_vals] + [0.1])
    ax.set_xlim(-max_abs * 1.28, max_abs * 1.28)
    for b, item in zip(bars, lr_plot):
        c = item["coefficient"]
        offset = 4 if c >= 0 else -4
        ha = "left" if c >= 0 else "right"
        ax.annotate(f"{c:+.3f} (OR={item['odds_ratio']:.2f})", (c, b.get_y() + b.get_height() / 2), va="center", ha=ha, fontsize=8, fontweight="bold", xytext=(offset, 0), textcoords="offset points")
    graphs.append({"filename": _save_fig(fig, GRAPHS_DIR / f"lr_coefficients_{obj_key}.png"), "category": f"{obj_key}_individual", "title": f"Logistic Regression Coefficients ({obj_title})"})

    return graphs


def generate_combined_confusion_matrix_grid(results: Dict[str, Any]) -> Dict[str, str]:
    """
    Generates a unified 2x3 grid of all 6 confusion matrices for quick side-by-side inspection.
    """
    fig, axes = plt.subplots(2, 3, figsize=(15, 9))
    for row_idx, obj_key in enumerate(["attendance", "academic"]):
        obj_title = OBJECTIVES[obj_key]["display_name"]
        for col_idx, algo in enumerate(ALGORITHMS):
            ax = axes[row_idx, col_idx]
            m = results["objectives"][obj_key]["models"][algo]["test_metrics"]
            cm = np.array([[m["tn"], m["fp"]], [m["fn"], m["tp"]]])
            sns.heatmap(
                cm,
                annot=True,
                fmt="d",
                cmap="Blues" if row_idx == 0 else "Purples",
                cbar=False,
                annot_kws={"size": 13, "weight": "bold"},
                xticklabels=["Pred 0", "Pred 1"],
                yticklabels=["True 0", "True 1"],
                ax=ax,
            )
            ax.set_title(f"{ALGORITHM_DISPLAY_NAMES[algo]}\n({obj_title}, F1={m['f1_score']})", fontsize=10.5)
    fig.suptitle("Confusion Matrices Across All 6 Trained Classification Models (Test Set N = 60)", fontsize=13, fontweight="bold", y=1.01)
    fname = _save_fig(fig, GRAPHS_DIR / "cm_all_models.png")
    return {"filename": fname, "category": "overview", "title": "All 6 Models Confusion Matrix Grid"}
