import datetime
import json
import shutil
import time
import warnings
from typing import Dict, Any, Tuple, cast
import joblib
import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.tree import DecisionTreeClassifier
from sklearn.pipeline import Pipeline
from sklearn.model_selection import GridSearchCV, StratifiedGroupKFold

from config import (
    ATTENDANCE_MODEL_PATH,
    ACADEMIC_MODEL_PATH,
    METADATA_PATH,
    MODEL_ARTIFACT_PATHS,
    FEATURE_SCHEMA_PATH,
    TRAINING_CONFIG_PATH,
    SELECTED_MODELS_PATH,
    COMPARISON_METRICS_PATH,
    ROOT_COMPARISON_METRICS_PATH,
    EXCEL_REPORT_PATH,
    FEATURE_COLUMNS,
    FEATURE_SCHEMA_VERSION,
    MODEL_VERSION,
    DATASET_VERSION,
    MODEL_STATUS,
    RANDOM_SEED,
    TEST_SIZE,
    CV_FOLDS,
    ALGORITHMS,
    ALGORITHM_DISPLAY_NAMES,
    OBJECTIVES,
    SELECTION_CRITERIA_WEIGHTS,
    ATTENDANCE_HORIZON_DAYS,
    ACADEMIC_HORIZON_DAYS,
)
from preprocess import (
    load_and_validate_dataset,
    create_preprocessing_pipeline,
    create_lr_preprocessing_pipeline,
    get_grouped_split_details,
    get_temporal_split,
)
from eda import perform_eda
from evaluate_model import (
    compute_binary_metrics,
    compute_classification_report_dict,
    compute_student_grouped_bootstrap_ci,
    measure_inference_timing,
    evaluate_classifier,
)
from explain import get_global_feature_importance, get_logistic_coefficients, FEATURE_DESCRIPTIONS
from visualize import (
    generate_dataset_graphs,
    generate_objective_comparison_graphs,
    generate_combined_confusion_matrix_grid,
)
from export_excel import generate_excel_workbook


def _build_model_spec(algo: str) -> Tuple[Pipeline, Any, Dict[str, Any]]:
    """
    Returns (base_pipeline, param_grid, grid_description) for each algorithm.
    """
    if algo == "random_forest":
        pipe = Pipeline([
            ("preprocessor", create_preprocessing_pipeline()),
            ("classifier", RandomForestClassifier(random_state=RANDOM_SEED)),
        ])
        grid = {
            "classifier__n_estimators": [50, 100, 150],
            "classifier__max_depth": [4, 6, 8],
            "classifier__min_samples_split": [2, 5],
            "classifier__min_samples_leaf": [2, 4],
            "classifier__max_features": ["sqrt", 0.5],
            "classifier__class_weight": ["balanced", None],
        }
        return pipe, grid, {"search_space": grid}

    if algo == "logistic_regression":
        pipe = Pipeline([
            ("preprocessor", create_lr_preprocessing_pipeline()),
            ("classifier", LogisticRegression(random_state=RANDOM_SEED)),
        ])
        grid = [
            {
                "classifier__solver": ["liblinear"],
                "classifier__penalty": ["l1", "l2"],
                "classifier__C": [0.01, 0.1, 1.0, 10.0],
                "classifier__class_weight": ["balanced", None],
                "classifier__max_iter": [500, 1000],
            },
            {
                "classifier__solver": ["lbfgs"],
                "classifier__penalty": ["l2"],
                "classifier__C": [0.01, 0.1, 1.0, 10.0],
                "classifier__class_weight": ["balanced", None],
                "classifier__max_iter": [500, 1000],
            },
        ]
        return pipe, grid, {"search_space": grid}

    if algo == "decision_tree":
        pipe = Pipeline([
            ("preprocessor", create_preprocessing_pipeline()),
            ("classifier", DecisionTreeClassifier(random_state=RANDOM_SEED)),
        ])
        grid = {
            "classifier__criterion": ["gini", "entropy"],
            "classifier__max_depth": [3, 4, 5, 6],
            "classifier__min_samples_split": [2, 5, 10],
            "classifier__min_samples_leaf": [2, 4, 6],
            "classifier__class_weight": ["balanced", None],
            "classifier__ccp_alpha": [0.0, 0.005, 0.01, 0.02],
        }
        return pipe, grid, {"search_space": grid}

    raise ValueError(f"Unsupported algorithm: {algo}")


def _compute_composite_selection_score(metrics: Dict[str, Any]) -> float:
    w = SELECTION_CRITERIA_WEIGHTS
    f1 = metrics.get("f1_score") or 0.0
    pr_auc = metrics.get("pr_auc") or 0.0
    recall = metrics.get("recall") or 0.0
    bal_acc = metrics.get("balanced_accuracy") or 0.0
    brier = metrics.get("brier_score")
    cal = (1.0 - brier) if brier is not None else 0.0
    score = (
        w["f1_score"] * f1
        + w["pr_auc"] * pr_auc
        + w["recall"] * recall
        + w["balanced_accuracy"] * bal_acc
        + w["calibration_one_minus_brier"] * cal
    )
    return round(float(score), 4)


def _evaluate_grouped_cv(
    estimator: Pipeline,
    X_train: pd.DataFrame,
    y_train: pd.Series,
    groups_train: pd.Series,
    n_splits: int = CV_FOLDS,
) -> Dict[str, Any]:
    """
    Runs 5-fold StratifiedGroupKFold exclusively on training data, fitting preprocessing
    and classifier cleanly within each fold to compute unbiased CV mean & std metrics.
    """
    sgkf = StratifiedGroupKFold(n_splits=n_splits)
    folds = []
    metric_keys = [
        "accuracy", "precision", "recall", "f1_score", "specificity",
        "balanced_accuracy", "roc_auc", "pr_auc", "average_precision",
        "matthews_corrcoef", "cohen_kappa", "brier_score", "log_loss",
        "false_positive_rate", "false_negative_rate",
    ]

    for fold_idx, (tr_idx, va_idx) in enumerate(sgkf.split(X_train, y_train, groups_train), start=1):
        X_f_tr, y_f_tr = X_train.iloc[tr_idx], y_train.iloc[tr_idx]
        X_f_va, y_f_va = X_train.iloc[va_idx], y_train.iloc[va_idx]

        fold_est = cast(Pipeline, clone(estimator))
        fold_est.fit(X_f_tr, y_f_tr)

        y_va_pred = np.asarray(fold_est.predict(X_f_va)).astype(int)
        y_va_prob = np.asarray(fold_est.predict_proba(X_f_va))[:, 1]
        m = compute_binary_metrics(np.asarray(y_f_va), y_va_pred, y_va_prob)
        m["fold"] = fold_idx
        m["val_samples"] = int(len(y_f_va))
        m["val_positives"] = int((y_f_va == 1).sum())
        m["composite_selection_score"] = _compute_composite_selection_score(m)
        folds.append(m)

    summary = {}
    for k in metric_keys:
        vals = [f[k] for f in folds if f.get(k) is not None]
        if vals:
            arr = np.asarray(vals, dtype=float)
            summary[k] = {
                "mean": round(float(arr.mean()), 4),
                "std": round(float(arr.std(ddof=1)) if len(arr) > 1 else 0.0, 4),
            }
        else:
            summary[k] = {"mean": None, "std": None}

    comp_vals = [f["composite_selection_score"] for f in folds]
    composite_mean = round(float(np.mean(comp_vals)), 4)

    return {
        "cv_method": f"{n_splits}-Fold StratifiedGroupKFold",
        "n_splits": n_splits,
        "folds": folds,
        "summary": summary,
        "composite_selection_score": composite_mean,
    }


def _assess_overfitting(train_acc: float, test_acc: float, cv_acc_mean: float) -> Dict[str, Any]:
    gap = round(float(train_acc - test_acc), 4)
    cv_gap = round(float(train_acc - (cv_acc_mean or test_acc)), 4)
    if gap > 0.12:
        assessment = "Moderate-to-High Overfitting Risk"
    elif gap > 0.06:
        assessment = "Mild Overfitting"
    elif train_acc < 0.70 and test_acc < 0.70:
        assessment = "Potential Underfitting"
    else:
        assessment = "Well-Balanced Generalization"
    return {
        "train_test_accuracy_gap": gap,
        "train_cv_accuracy_gap": cv_gap,
        "fit_assessment": assessment,
    }


def _clean_json_params(params: Dict[str, Any]) -> Dict[str, Any]:
    cleaned = {}
    for k, v in params.items():
        short_k = k.replace("classifier__", "")
        if isinstance(v, (np.integer,)):
            cleaned[short_k] = int(v)
        elif isinstance(v, (np.floating,)):
            cleaned[short_k] = float(v)
        else:
            cleaned[short_k] = v
    return cleaned


def train_and_evaluate_all_models() -> Dict[str, Any]:
    print("=================================================================")
    print("EDUTRUST MULTI-MODEL ML PIPELINE & COMPARATIVE STUDY (3 ALGOS)")
    print("=================================================================")

    df = load_and_validate_dataset()
    eda_report = perform_eda(df)
    print(f"[EDA] Records: {eda_report['total_records']} | Students: {eda_report['unique_students']} | Columns: {eda_report['total_columns']} | Features: {eda_report['feature_count']}")

    # Generate EDA graphs
    all_graphs = generate_dataset_graphs(df, eda_report)

    training_ts = datetime.datetime.now(datetime.timezone.utc).isoformat()
    results: Dict[str, Any] = {
        "study_title": "EduTrust Multi-Model Attendance Risk & Academic Difficulty Comparative Study",
        "model_version": MODEL_VERSION,
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "dataset_version": DATASET_VERSION,
        "model_status": MODEL_STATUS,
        "training_timestamp": training_ts,
        "random_seed": RANDOM_SEED,
        "algorithms": ALGORITHMS,
        "algorithm_display_names": ALGORITHM_DISPLAY_NAMES,
        "selection_policy": {
            "weights": SELECTION_CRITERIA_WEIGHTS,
            "principle": (
                "Model selection is performed strictly using 5-Fold StratifiedGroupKFold cross-validation "
                "scores on the 80% training partition BEFORE evaluating the untouched 20% student-grouped test set. "
                "Selection prioritizes F1-score (0.35), PR-AUC (0.25), Recall/Sensitivity (0.20) to avoid missing "
                "at-risk students, Balanced Accuracy (0.10), and probability calibration via 1-Brier (0.10)."
            ),
        },
        "eda": eda_report,
        "objectives": {},
        "algorithm_analysis": {
            "random_forest": {
                "advantages": "Captures non-linear feature interactions, robust to skewed features/outliers, strong probability ranking (ROC-AUC/PR-AUC), provides MDI & TreeSHAP explainability.",
                "disadvantages": "Larger serialized model size, slower single-student inference than linear/single-tree models, less directly interpretable than a single tree or logistic coefficients.",
            },
            "logistic_regression": {
                "advantages": "Smallest model artifact, sub-millisecond inference latency, well-calibrated probabilities, transparent directional log-odds coefficients (odds ratios).",
                "disadvantages": "Assumes linear relationship in log-odds space unless features are engineered; sensitive to feature scaling (requires StandardScaler) and multicollinearity.",
            },
            "decision_tree": {
                "advantages": "Fully transparent human-auditable IF-THEN decision rules, fast inference, naturally handles non-linear threshold rules like <75% attendance or <40% marks.",
                "disadvantages": "Higher variance on small datasets, prone to overfitting without depth/leaf/ccp_alpha pruning, coarse step-function probability estimates (higher log-loss/Brier).",
            },
        },
        "limitations": [
            "Trained on synthetic demonstration data (edutrust_risk_dev: 300 snapshots across 100 students); status remains strictly DEMO_ONLY.",
            "Historical observation window is bounded to 8 weeks with 3 weekly snapshots; future academic target covers a 14-day post-cutoff window within the 30-day lookahead design.",
            "Temporal validation (SNAP_1+SNAP_2 -> SNAP_3) evaluates intra-cohort time shift on the same student cohort rather than unseen incoming students.",
            "Operational academic risk classifications and early warnings continue to use validated deterministic institutional rules with graceful ML fallback.",
        ],
        "graphs": all_graphs,
    }

    selected_models_config = {
        "model_version": MODEL_VERSION,
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "model_status": MODEL_STATUS,
        "training_timestamp": training_ts,
        "selected": {},
    }

    for obj_key, obj_meta in OBJECTIVES.items():
        target_col = obj_meta["target_column"]
        print(f"\n-----------------------------------------------------------------")
        print(f"OBJECTIVE: {obj_meta['display_name']} ({target_col})")
        print(f"-----------------------------------------------------------------")

        split_data = get_grouped_split_details(df, target_column=target_col, test_size=TEST_SIZE, random_state=RANDOM_SEED)
        X_train = split_data["X_train"]
        X_test = split_data["X_test"]
        y_train = split_data["y_train"]
        y_test = split_data["y_test"]
        groups_train = split_data["groups_train"]
        groups_test = split_data["groups_test"]
        meta_test = split_data["meta_test"]

        temporal_data = get_temporal_split(df, target_column=target_col)

        obj_results: Dict[str, Any] = {
            "target_column": target_col,
            "display_name": obj_meta["display_name"],
            "horizon_days": obj_meta["horizon_days"],
            "split_summary": {
                "eligible_samples": split_data["eligible_count"],
                "excluded_missing_target": split_data["excluded_missing_target_count"],
                "train_samples": int(len(X_train)),
                "test_samples": int(len(X_test)),
                "train_students": split_data["train_students_count"],
                "test_students": split_data["test_students_count"],
                "train_positive_count": int((y_train == 1).sum()),
                "train_negative_count": int((y_train == 0).sum()),
                "test_positive_count": int((y_test == 1).sum()),
                "test_negative_count": int((y_test == 0).sum()),
                "student_overlap_count": 0,
            },
            "models": {},
            "individual_test_predictions": [],
            "selection": {},
        }

        fitted_pipelines: Dict[str, Pipeline] = {}

        # Step A: Hyperparameter Tuning & 5-Fold Grouped CV on TRAINING DATA ONLY
        for algo in ALGORITHMS:
            base_pipe, param_grid, grid_meta = _build_model_spec(algo)
            cv_splitter = StratifiedGroupKFold(n_splits=CV_FOLDS)

            t_gs_start = time.perf_counter()
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                gs = GridSearchCV(
                    estimator=base_pipe,
                    param_grid=param_grid,
                    scoring="f1",
                    cv=cv_splitter,
                    refit=False,
                    n_jobs=-1,
                )
                gs.fit(X_train, y_train, groups=groups_train)
            grid_search_time_sec = round(time.perf_counter() - t_gs_start, 4)

            best_pipeline = cast(Pipeline, clone(base_pipe)).set_params(**gs.best_params_)

            # Step B: 5-Fold Grouped CV evaluation (training set only) for model selection
            cv_results = _evaluate_grouped_cv(best_pipeline, X_train, y_train, groups_train, n_splits=CV_FOLDS)

            # Step C: Fit tuned model on full 80% training set and measure exact fit time
            t_fit_start = time.perf_counter()
            best_pipeline.fit(X_train, y_train)
            final_fit_time_sec = round(time.perf_counter() - t_fit_start, 6)

            # Save model artifact
            artifact_path = MODEL_ARTIFACT_PATHS[obj_key][algo]
            artifact_path.parent.mkdir(parents=True, exist_ok=True)
            joblib.dump(best_pipeline, artifact_path)
            size_bytes = int(artifact_path.stat().st_size)
            size_kb = round(size_bytes / 1024.0, 2)

            fitted_pipelines[algo] = best_pipeline

            obj_results["models"][algo] = {
                "algorithm": algo,
                "algorithm_display": ALGORITHM_DISPLAY_NAMES[algo],
                "hyperparameters": {
                    "tuning_method": "GridSearchCV (5-Fold StratifiedGroupKFold, Train Only)",
                    "cv_scoring": "f1",
                    "total_candidates_evaluated": len(gs.cv_results_["params"]),
                    "best_cv_score": round(float(gs.best_score_), 4),
                    "best_params": _clean_json_params(gs.best_params_),
                    "search_space": grid_meta["search_space"],
                },
                "cross_validation": cv_results,
                "timing_and_size": {
                    "grid_search_time_sec": grid_search_time_sec,
                    "final_fit_time_sec": final_fit_time_sec,
                    "model_file_size_bytes": size_bytes,
                    "model_file_size_kb": size_kb,
                    "artifact_filename": artifact_path.name,
                },
            }

            print(
                f"  [CV Tune] {ALGORITHM_DISPLAY_NAMES[algo]:20s} | "
                f"CV F1={cv_results['summary']['f1_score']['mean']:.4f}±{cv_results['summary']['f1_score']['std']:.4f} | "
                f"CV PR-AUC={cv_results['summary']['pr_auc']['mean']:.4f} | "
                f"Composite={cv_results['composite_selection_score']:.4f}"
            )

        # Step D: Select Best Candidate Model STRICTLY from Training CV Composite Score (before test evaluation!)
        ranking = []
        for algo in ALGORITHMS:
            cv_sum = obj_results["models"][algo]["cross_validation"]["summary"]
            comp = obj_results["models"][algo]["cross_validation"]["composite_selection_score"]
            ranking.append({
                "algorithm": algo,
                "algorithm_display": ALGORITHM_DISPLAY_NAMES[algo],
                "composite_score": comp,
                "cv_f1": cv_sum["f1_score"]["mean"],
                "cv_pr_auc": cv_sum["pr_auc"]["mean"],
                "cv_recall": cv_sum["recall"]["mean"],
                "cv_balanced_accuracy": cv_sum["balanced_accuracy"]["mean"],
                "cv_brier_score": cv_sum["brier_score"]["mean"],
            })
        ranking.sort(key=lambda x: x["composite_score"], reverse=True)
        winner = ranking[0]
        selected_algo = winner["algorithm"]

        # Persist selected model to legacy operational paths for backward compatibility
        legacy_path = ATTENDANCE_MODEL_PATH if obj_key == "attendance" else ACADEMIC_MODEL_PATH
        shutil.copy2(MODEL_ARTIFACT_PATHS[obj_key][selected_algo], legacy_path)

        # Step E: Final Untouched Test Set Evaluation (run once after selection is locked!)
        test_preds_by_algo: Dict[str, np.ndarray] = {}
        test_probs_by_algo: Dict[str, np.ndarray] = {}

        for algo in ALGORITHMS:
            pipe = fitted_pipelines[algo]

            # Train accuracy (for overfitting diagnostic)
            y_train_pred = np.asarray(pipe.predict(X_train)).astype(int)
            y_train_prob = np.asarray(pipe.predict_proba(X_train))[:, 1]
            train_metrics_full = compute_binary_metrics(np.asarray(y_train), y_train_pred, y_train_prob)

            # Test metrics
            y_test_pred = np.asarray(pipe.predict(X_test)).astype(int)
            y_test_prob = np.asarray(pipe.predict_proba(X_test))[:, 1]
            test_preds_by_algo[algo] = y_test_pred
            test_probs_by_algo[algo] = y_test_prob

            test_metrics = compute_binary_metrics(np.asarray(y_test), y_test_pred, y_test_prob)
            class_report = compute_classification_report_dict(
                np.asarray(y_test),
                y_test_pred,
                negative_label=obj_meta["negative_label"],
                positive_label=obj_meta["positive_label"],
            )
            bootstrap_ci = compute_student_grouped_bootstrap_ci(
                y_test, y_test_pred, y_test_prob, groups_test
            )
            inf_timing = measure_inference_timing(pipe, X_test)

            # Temporal validation check (fit fresh clone on SNAP_1+SNAP_2, evaluate on SNAP_3)
            temp_pipe = cast(Pipeline, clone(pipe))
            temp_pipe.fit(temporal_data["X_train"], temporal_data["y_train"])
            temp_pred = np.asarray(temp_pipe.predict(temporal_data["X_test"])).astype(int)
            temp_prob = np.asarray(temp_pipe.predict_proba(temporal_data["X_test"]))[:, 1]
            temp_metrics = compute_binary_metrics(np.asarray(temporal_data["y_test"]), temp_pred, temp_prob)

            # Feature importances & LR coefficients
            feat_imp = get_global_feature_importance(pipe, top_n=len(FEATURE_COLUMNS))
            lr_coefs = get_logistic_coefficients(pipe) if algo == "logistic_regression" else []

            cv_acc_mean = obj_results["models"][algo]["cross_validation"]["summary"]["accuracy"]["mean"]
            overfit_diag = _assess_overfitting(train_metrics_full["accuracy"], test_metrics["accuracy"], cv_acc_mean)

            obj_results["models"][algo]["training_metrics"] = {
                "train_accuracy": train_metrics_full["accuracy"],
                "train_f1": train_metrics_full["f1_score"],
                "train_roc_auc": train_metrics_full["roc_auc"],
            }
            obj_results["models"][algo]["test_metrics"] = test_metrics
            obj_results["models"][algo]["classification_report"] = class_report
            obj_results["models"][algo]["bootstrap_ci_95"] = bootstrap_ci
            obj_results["models"][algo]["timing_and_size"].update(inf_timing)
            obj_results["models"][algo]["overfitting_diagnostics"] = overfit_diag
            obj_results["models"][algo]["temporal_validation"] = {
                "train_snapshots": temporal_data["train_snapshots"],
                "test_snapshots": temporal_data["test_snapshots"],
                "train_samples": temporal_data["train_samples"],
                "test_samples": temporal_data["test_samples"],
                "metrics": temp_metrics,
            }
            obj_results["models"][algo]["feature_importance"] = feat_imp
            if lr_coefs:
                obj_results["models"][algo]["coefficients"] = lr_coefs

            print(
                f"  [Test Eval] {ALGORITHM_DISPLAY_NAMES[algo]:20s} | "
                f"TrainAcc={train_metrics_full['accuracy']:.4f} | TestAcc={test_metrics['accuracy']:.4f} | "
                f"Prec={test_metrics['precision']:.4f} | Rec={test_metrics['recall']:.4f} | "
                f"F1={test_metrics['f1_score']:.4f} | ROC-AUC={test_metrics['roc_auc']:.4f} | "
                f"PR-AUC={test_metrics['pr_auc']:.4f} | Brier={test_metrics['brier_score']:.4f}"
            )

        # Populate legacy evaluation report for selected candidate model
        evaluate_classifier(fitted_pipelines[selected_algo], X_test, y_test, target_col)

        # Selection rationale using CV winner + confirming test characteristics
        runner_up = ranking[1]
        sel_tm = obj_results["models"][selected_algo]["test_metrics"]
        justification = (
            f"{ALGORITHM_DISPLAY_NAMES[selected_algo]} achieved the highest 5-fold StratifiedGroupKFold "
            f"CV composite score ({winner['composite_score']:.4f} vs runner-up {runner_up['algorithm_display']} "
            f"{runner_up['composite_score']:.4f}), balancing CV F1 ({winner['cv_f1']:.4f}), "
            f"PR-AUC ({winner['cv_pr_auc']:.4f}), and Recall ({winner['cv_recall']:.4f}). "
            f"On the untouched test set, it delivers Recall={sel_tm['recall']:.4f}, "
            f"F1={sel_tm['f1_score']:.4f}, PR-AUC={sel_tm['pr_auc']:.4f}, FNR={sel_tm['false_negative_rate']:.4f}, "
            f"and Brier Score={sel_tm['brier_score']:.4f}."
        )
        obj_results["selection"] = {
            "selected_algorithm": selected_algo,
            "selected_algorithm_display": ALGORITHM_DISPLAY_NAMES[selected_algo],
            "selected_cv_composite_score": winner["composite_score"],
            "selected_artifact": MODEL_ARTIFACT_PATHS[obj_key][selected_algo].name,
            "ranking": ranking,
            "justification": justification,
        }
        selected_models_config["selected"][obj_key] = {
            "algorithm": selected_algo,
            "algorithm_display": ALGORITHM_DISPLAY_NAMES[selected_algo],
            "artifact_path": str(MODEL_ARTIFACT_PATHS[obj_key][selected_algo].name),
            "cv_composite_score": winner["composite_score"],
            "justification": justification,
        }

        # Individual test predictions table
        for i in range(len(X_test)):
            m_row = meta_test.iloc[i]
            obj_results["individual_test_predictions"].append({
                "student_id_anon": str(m_row["student_id_anon"]),
                "snapshot_id": str(m_row["snapshot_id"]),
                "institution_code": str(m_row["institution_code"]),
                "department_code": str(m_row["department_code"]),
                "actual_label": int(y_test.iloc[i]),
                "random_forest_prob": round(float(test_probs_by_algo["random_forest"][i]), 4),
                "random_forest_pred": int(test_preds_by_algo["random_forest"][i]),
                "logistic_regression_prob": round(float(test_probs_by_algo["logistic_regression"][i]), 4),
                "logistic_regression_pred": int(test_preds_by_algo["logistic_regression"][i]),
                "decision_tree_prob": round(float(test_probs_by_algo["decision_tree"][i]), 4),
                "decision_tree_pred": int(test_preds_by_algo["decision_tree"][i]),
            })

        results["objectives"][obj_key] = obj_results

        # Generate all objective-specific comparison & individual model graphs
        obj_graphs = generate_objective_comparison_graphs(obj_key, obj_results, split_data, fitted_pipelines)
        all_graphs.extend(obj_graphs)

    # Combined 2x3 confusion matrix grid
    all_graphs.append(generate_combined_confusion_matrix_grid(results))
    results["graphs"] = all_graphs

    # Persist artifacts: JSONs and Excel
    MODELS_DIR_PATH = METADATA_PATH.parent
    MODELS_DIR_PATH.mkdir(parents=True, exist_ok=True)

    # 1. feature_schema.json
    feature_schema = {
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "feature_count": len(FEATURE_COLUMNS),
        "features": [
            {"name": col, "description": FEATURE_DESCRIPTIONS.get(col, col), "dtype": "float/int"}
            for col in FEATURE_COLUMNS
        ],
    }
    with open(FEATURE_SCHEMA_PATH, "w", encoding="utf-8") as f:
        json.dump(feature_schema, f, indent=2)

    # 2. training_config.json
    training_config = {
        "model_version": MODEL_VERSION,
        "dataset_version": DATASET_VERSION,
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "random_seed": RANDOM_SEED,
        "test_size": TEST_SIZE,
        "cv_strategy": f"{CV_FOLDS}-Fold StratifiedGroupKFold",
        "group_column": "student_id_anon",
        "selection_weights": SELECTION_CRITERIA_WEIGHTS,
        "training_timestamp": training_ts,
    }
    with open(TRAINING_CONFIG_PATH, "w", encoding="utf-8") as f:
        json.dump(training_config, f, indent=2)

    # 3. selected_models.json
    with open(SELECTED_MODELS_PATH, "w", encoding="utf-8") as f:
        json.dump(selected_models_config, f, indent=2)

    # 4. model_comparison_metrics.json (reports dir & repo root)
    COMPARISON_METRICS_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(COMPARISON_METRICS_PATH, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2)
    with open(ROOT_COMPARISON_METRICS_PATH, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2)

    # 5. Backward-compatible model_metadata.json (reflecting selected candidate models)
    att_sel = results["objectives"]["attendance"]["selection"]["selected_algorithm"]
    acad_sel = results["objectives"]["academic"]["selection"]["selected_algorithm"]
    att_sel_model = results["objectives"]["attendance"]["models"][att_sel]
    acad_sel_model = results["objectives"]["academic"]["models"][acad_sel]

    legacy_metadata = {
        "model_name": "EduTrust Multi-Model Student Risk Pipeline (Selected Candidate Deployment)",
        "model_version": MODEL_VERSION,
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "dataset_version": DATASET_VERSION,
        "algorithm": ALGORITHM_DISPLAY_NAMES[att_sel] if att_sel == acad_sel else f"Attendance: {ALGORITHM_DISPLAY_NAMES[att_sel]} / Academic: {ALGORITHM_DISPLAY_NAMES[acad_sel]}",
        "selected_algorithms": {
            "attendance": att_sel,
            "academic": acad_sel,
        },
        "model_status": MODEL_STATUS,
        "training_timestamp": training_ts,
        "dataset_source": "edutrust_risk_dev (Synthetic Demonstration Dataset)",
        "number_of_independent_students": eda_report["unique_students"],
        "total_historical_snapshots": eda_report["total_records"],
        "models": {
            "attendance_risk_model": {
                "algorithm": ALGORITHM_DISPLAY_NAMES[att_sel],
                "target": "future_attendance_shortage",
                "horizon_days": ATTENDANCE_HORIZON_DAYS,
                "training_samples": results["objectives"]["attendance"]["split_summary"]["train_samples"],
                "test_samples": results["objectives"]["attendance"]["split_summary"]["test_samples"],
                "evaluation_metrics": att_sel_model["test_metrics"],
                "confusion_matrix": {
                    "true_negatives": att_sel_model["test_metrics"]["tn"],
                    "false_positives": att_sel_model["test_metrics"]["fp"],
                    "false_negatives": att_sel_model["test_metrics"]["fn"],
                    "true_positives": att_sel_model["test_metrics"]["tp"],
                },
                "top_features": att_sel_model["feature_importance"][:10],
            },
            "academic_risk_model": {
                "algorithm": ALGORITHM_DISPLAY_NAMES[acad_sel],
                "target": "future_academic_difficulty",
                "horizon_days": ACADEMIC_HORIZON_DAYS,
                "training_samples": results["objectives"]["academic"]["split_summary"]["train_samples"],
                "test_samples": results["objectives"]["academic"]["split_summary"]["test_samples"],
                "evaluation_metrics": acad_sel_model["test_metrics"],
                "confusion_matrix": {
                    "true_negatives": acad_sel_model["test_metrics"]["tn"],
                    "false_positives": acad_sel_model["test_metrics"]["fp"],
                    "false_negatives": acad_sel_model["test_metrics"]["fn"],
                    "true_positives": acad_sel_model["test_metrics"]["tp"],
                },
                "top_features": acad_sel_model["feature_importance"][:10],
            },
        },
        "limitations": results["limitations"],
    }
    with open(METADATA_PATH, "w", encoding="utf-8") as f:
        json.dump(legacy_metadata, f, indent=2)

    # 6. Excel Workbook
    excel_path = generate_excel_workbook(results, EXCEL_REPORT_PATH)
    print(f"\n[Saved] Excel Report      -> {excel_path}")
    print(f"[Saved] Comparison JSON   -> {COMPARISON_METRICS_PATH}")
    print(f"[Saved] Graphs Generated  -> {len(all_graphs)} PNG files in {EXCEL_REPORT_PATH.parent / 'ml-service' / 'reports' / 'graphs'}")
    print("=================================================================")
    print("MULTI-MODEL TRAINING & EVALUATION COMPLETE (STATUS: DEMO_ONLY)")
    print("=================================================================")
    return results


if __name__ == "__main__":
    train_and_evaluate_all_models()
