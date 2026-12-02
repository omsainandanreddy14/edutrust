from pathlib import Path
from typing import Dict, Any, List, Optional
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from openpyxl.chart import BarChart, Reference
from openpyxl.drawing.image import Image as XLImage
from openpyxl.formatting.rule import ColorScaleRule

from config import (
    EXCEL_REPORT_PATH,
    GRAPHS_DIR,
    ALGORITHMS,
    ALGORITHM_DISPLAY_NAMES,
    OBJECTIVES,
)

# Styling palette
HEADER_FILL = PatternFill("solid", fgColor="0F172A")
SUBHEADER_FILL = PatternFill("solid", fgColor="1E293B")
SECTION_FILL = PatternFill("solid", fgColor="E2E8F0")
ALT_ROW_FILL = PatternFill("solid", fgColor="F8FAFC")
BEST_FILL = PatternFill("solid", fgColor="DCFCE7")
WARN_FILL = PatternFill("solid", fgColor="FEF3C7")

HEADER_FONT = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
TITLE_FONT = Font(name="Calibri", size=15, bold=True, color="0F172A")
SUBTITLE_FONT = Font(name="Calibri", size=11, bold=True, color="334155")
BOLD_FONT = Font(name="Calibri", size=10, bold=True, color="0F172A")
BODY_FONT = Font(name="Calibri", size=10, color="1E293B")
BEST_FONT = Font(name="Calibri", size=10, bold=True, color="166534")

THIN_BORDER = Border(
    left=Side(style="thin", color="CBD5E1"),
    right=Side(style="thin", color="CBD5E1"),
    top=Side(style="thin", color="CBD5E1"),
    bottom=Side(style="thin", color="CBD5E1"),
)


def _style_header_row(ws, row_idx: int, col_count: int):
    for col in range(1, col_count + 1):
        cell = ws.cell(row=row_idx, column=col)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = THIN_BORDER
    ws.row_dimensions[row_idx].height = 24


def _style_data_row(ws, row_idx: int, col_count: int, alt: bool = False):
    for col in range(1, col_count + 1):
        cell = ws.cell(row=row_idx, column=col)
        if alt:
            cell.fill = ALT_ROW_FILL
        cell.font = BODY_FONT
        cell.border = THIN_BORDER
        if cell.alignment is None or cell.alignment.horizontal is None:
            cell.alignment = Alignment(vertical="center", wrap_text=True)


def _auto_fit_columns(ws, min_width=12, max_width=46):
    for col in ws.columns:
        col_letter = get_column_letter(col[0].column)
        max_len = 0
        for cell in col:
            val = str(cell.value or "")
            lines = val.split("\n")
            longest = max(len(line) for line in lines) if lines else 0
            if longest > max_len:
                max_len = longest
        ws.column_dimensions[col_letter].width = max(min_width, min(max_width, max_len + 4))


def _write_table(ws, start_row: int, headers: List[str], rows: List[List[Any]], number_formats: Optional[Dict[int, str]] = None, auto_filter: bool = True, freeze_header: bool = True) -> int:
    for c_idx, h in enumerate(headers, start=1):
        ws.cell(row=start_row, column=c_idx, value=h)
    _style_header_row(ws, start_row, len(headers))

    for r_offset, row_vals in enumerate(rows, start=1):
        r_idx = start_row + r_offset
        for c_idx, v in enumerate(row_vals, start=1):
            cell = ws.cell(row=r_idx, column=c_idx, value=v)
            if number_formats and c_idx in number_formats and isinstance(v, (int, float)):
                cell.number_format = number_formats[c_idx]
        _style_data_row(ws, r_idx, len(headers), alt=(r_offset % 2 == 0))

    last_row = start_row + len(rows)
    if auto_filter and rows:
        ws.auto_filter.ref = f"A{start_row}:{get_column_letter(len(headers))}{last_row}"
    if freeze_header:
        ws.freeze_panes = f"A{start_row + 1}"
    return last_row


def _highlight_best_in_columns(ws, start_row: int, end_row: int, algo_cols: List[int], higher_is_better: bool = True):
    """
    Highlights the best numeric cell across algo_cols for a single row, or across rows.
    Here used per-row when metrics are rows and algorithms are columns.
    """
    for r in range(start_row, end_row + 1):
        vals = []
        for c in algo_cols:
            v = ws.cell(row=r, column=c).value
            if isinstance(v, (int, float)):
                vals.append((c, float(v)))
        if not vals:
            continue
        best_val = max(v for _, v in vals) if higher_is_better else min(v for _, v in vals)
        for c, v in vals:
            if abs(v - best_val) < 1e-9:
                cell = ws.cell(row=r, column=c)
                cell.fill = BEST_FILL
                cell.font = BEST_FONT


def generate_excel_workbook(results: Dict[str, Any], output_path: Path = EXCEL_REPORT_PATH) -> Path:
    """
    Creates the 14-worksheet EduTrust_ML_Model_Comparison.xlsx report strictly from
    evaluated metrics, EDA findings, CV results, predictions, and generated graphs.
    """
    wb = openpyxl.Workbook()
    # Remove default sheet
    if wb.active is not None:
        wb.remove(wb.active)

    eda = results["eda"]
    att_obj = results["objectives"]["attendance"]
    acad_obj = results["objectives"]["academic"]

    # =========================================================================
    # 1. Executive Summary
    # =========================================================================
    ws1 = wb.create_sheet("Executive Summary")
    ws1["A1"] = "EduTrust Multi-Model ML Implementation & Comparative Performance Analysis"
    ws1["A1"].font = TITLE_FONT
    ws1["A2"] = f"Model Version: {results['model_version']} | Schema: {results['feature_schema_version']} | Status: {results['model_status']} | Generated: {results['training_timestamp']}"
    ws1["A2"].font = SUBTITLE_FONT

    summary_rows = [
        ["Algorithms Evaluated", "3 (Random Forest, Logistic Regression, Decision Tree)"],
        ["Total Trained Models", "6 (3 algorithms x 2 prediction objectives)"],
        ["Dataset Source", eda["dataset_source"]],
        ["Total Snapshot Records", eda["total_records"]],
        ["Unique Students", eda["unique_students"]],
        ["Total Dataset Columns", eda["total_columns"]],
        ["Historical Input Features", eda["feature_count"]],
        ["Attendance Eligible Samples", f"{eda['eligible_training_records']['attendance_risk']['eligible_records']} ({eda['eligible_training_records']['attendance_risk']['eligible_students']} students)"],
        ["Academic Eligible Samples", f"{eda['eligible_training_records']['academic_risk']['eligible_records']} ({eda['eligible_training_records']['academic_risk']['eligible_students']} students)"],
        ["Train / Test Split Ratio", f"80:20 Student-Grouped ({att_obj['split_summary']['train_samples']} train / {att_obj['split_summary']['test_samples']} test)"],
        ["Cross-Validation Strategy", "5-Fold StratifiedGroupKFold (Training Data Only)"],
        ["Selected Attendance Candidate Model", f"{att_obj['selection']['selected_algorithm_display']} (CV Composite Score: {att_obj['selection']['selected_cv_composite_score']:.4f})"],
        ["Selected Academic Candidate Model", f"{acad_obj['selection']['selected_algorithm_display']} (CV Composite Score: {acad_obj['selection']['selected_cv_composite_score']:.4f})"],
        ["Operational Safety Policy", "DEMO_ONLY — Operational risk decisions remain rule-based; ML provides non-operational comparative intelligence."],
    ]
    _write_table(ws1, 4, ["Study Parameter", "Observed Value"], summary_rows, auto_filter=False, freeze_header=False)

    # Compact headline table on Executive Summary
    ws1["A20"] = "Headline Test Set Performance Summary (Untouched 20% Student-Grouped Test Set)"
    ws1["A20"].font = SUBTITLE_FONT
    head_headers = ["Objective", "Algorithm", "Train Acc", "Test Acc", "Precision", "Recall", "F1-Score", "Balanced Acc", "ROC-AUC", "PR-AUC", "Brier Score", "Selected?"]
    head_rows = []
    for obj_key in ["attendance", "academic"]:
        obj = results["objectives"][obj_key]
        selected_algo = obj["selection"]["selected_algorithm"]
        for algo in ALGORITHMS:
            m = obj["models"][algo]["test_metrics"]
            tr = obj["models"][algo]["training_metrics"]
            head_rows.append([
                OBJECTIVES[obj_key]["display_name"],
                ALGORITHM_DISPLAY_NAMES[algo],
                tr["train_accuracy"],
                m["accuracy"],
                m["precision"],
                m["recall"],
                m["f1_score"],
                m["balanced_accuracy"],
                m["roc_auc"],
                m["pr_auc"],
                m["brier_score"],
                "SELECTED" if algo == selected_algo else "Candidate",
            ])
    _write_table(
        ws1,
        21,
        head_headers,
        head_rows,
        number_formats={3: "0.0000", 4: "0.0000", 5: "0.0000", 6: "0.0000", 7: "0.0000", 8: "0.0000", 9: "0.0000", 10: "0.0000", 11: "0.0000"},
    )
    for r in range(22, 28):
        if ws1.cell(row=r, column=12).value == "SELECTED":
            for c in range(1, 13):
                ws1.cell(row=r, column=c).fill = BEST_FILL
                ws1.cell(row=r, column=c).font = BEST_FONT
    _auto_fit_columns(ws1)

    # =========================================================================
    # 2. Dataset Analysis
    # =========================================================================
    ws2 = wb.create_sheet("Dataset Analysis")
    ws2["A1"] = "Exploratory Data Analysis & Data Quality Audit"
    ws2["A1"].font = TITLE_FONT

    inst_headers = ["Institution Code", "Snapshots", "Unique Students", "Eligible Records", "Attendance Positives", "Academic Positives"]
    inst_rows = [
        [r["institution_code"], r["snapshot_records"], r["unique_students"], r["eligible_records"], r["attendance_shortage_positives"], r["academic_difficulty_positives"]]
        for r in eda["institution_distribution"]
    ]
    r_after = _write_table(ws2, 3, inst_headers, inst_rows, auto_filter=False, freeze_header=False)

    ws2.cell(row=r_after + 2, column=1, value="Historical Feature Summary Distributions (N = 300)").font = SUBTITLE_FONT
    feat_headers = ["Feature", "Count", "Missing", "Mean", "Std Dev", "Min", "25%", "Median", "75%", "Max", "Skewness", "Unique (Eligible)", "Zero Variance (Eligible)"]
    feat_rows = []
    for f_name, stats in eda["feature_distributions"].items():
        feat_rows.append([
            f_name, stats["count"], stats["missing"], stats["mean"], stats["std"],
            stats["min"], stats["q25"], stats["median"], stats["q75"], stats["max"],
            stats["skewness"], stats["unique_values_eligible"], "YES" if stats["zero_variance_in_eligible"] else "NO"
        ])
    r_after2 = _write_table(
        ws2, r_after + 3, feat_headers, feat_rows,
        number_formats={c: "0.0000" for c in range(4, 12)},
        freeze_header=False,
    )

    ws2.cell(row=r_after2 + 2, column=1, value="Detected Data Inconsistencies & Exclusion Rules").font = SUBTITLE_FONT
    inc_headers = ["Issue ID", "Severity", "Affected Records", "Description"]
    inc_rows = [[i["id"], i["severity"], i["affected_records"], i["description"]] for i in eda["data_inconsistencies"]]
    _write_table(ws2, r_after2 + 3, inc_headers, inc_rows, auto_filter=False, freeze_header=False)
    _auto_fit_columns(ws2)

    # =========================================================================
    # 3 & 4. Attendance Model Comparison / Academic Model Comparison
    # =========================================================================
    metric_definitions = [
        ("Training Accuracy", "training_metrics", "train_accuracy", True, "0.0000"),
        ("Testing Accuracy", "test_metrics", "accuracy", True, "0.0000"),
        ("Train-Test Accuracy Gap", "overfitting_diagnostics", "train_test_accuracy_gap", False, "0.0000"),
        ("Precision (Positive Class)", "test_metrics", "precision", True, "0.0000"),
        ("Recall / Sensitivity", "test_metrics", "recall", True, "0.0000"),
        ("F1-Score", "test_metrics", "f1_score", True, "0.0000"),
        ("Specificity", "test_metrics", "specificity", True, "0.0000"),
        ("Balanced Accuracy", "test_metrics", "balanced_accuracy", True, "0.0000"),
        ("ROC-AUC", "test_metrics", "roc_auc", True, "0.0000"),
        ("PR-AUC", "test_metrics", "pr_auc", True, "0.0000"),
        ("Average Precision", "test_metrics", "average_precision", True, "0.0000"),
        ("Matthews Correlation Coeff (MCC)", "test_metrics", "matthews_corrcoef", True, "0.0000"),
        ("Cohen's Kappa", "test_metrics", "cohen_kappa", True, "0.0000"),
        ("Brier Score (Lower Better)", "test_metrics", "brier_score", False, "0.0000"),
        ("Log Loss (Lower Better)", "test_metrics", "log_loss", False, "0.0000"),
        ("False Positive Rate (Lower Better)", "test_metrics", "false_positive_rate", False, "0.0000"),
        ("False Negative Rate (Lower Better)", "test_metrics", "false_negative_rate", False, "0.0000"),
        ("5-Fold CV F1 Mean", "cv_summary", "f1_score_mean", True, "0.0000"),
        ("5-Fold CV F1 Std Dev", "cv_summary", "f1_score_std", False, "0.0000"),
        ("5-Fold CV PR-AUC Mean", "cv_summary", "pr_auc_mean", True, "0.0000"),
        ("5-Fold CV Recall Mean", "cv_summary", "recall_mean", True, "0.0000"),
        ("Final Fit Time (ms)", "timing_ms", "fit_ms", False, "0.00"),
        ("Prediction Time / Student (ms)", "timing_and_size", "prediction_time_per_student_ms", False, "0.0000"),
        ("Batch Prediction Time (ms)", "timing_and_size", "batch_prediction_time_ms", False, "0.0000"),
        ("Model File Size (KB)", "timing_and_size", "model_file_size_kb", False, "0.00"),
    ]

    for sheet_name, obj_key in [("Attendance Model Comparison", "attendance"), ("Academic Model Comparison", "academic")]:
        ws = wb.create_sheet(sheet_name)
        obj = results["objectives"][obj_key]
        ws["A1"] = f"{OBJECTIVES[obj_key]['display_name']} — 3-Algorithm Comparison (Target: {OBJECTIVES[obj_key]['target_column']})"
        ws["A1"].font = TITLE_FONT
        ws["A2"] = f"Train: {obj['split_summary']['train_samples']} snapshots ({obj['split_summary']['train_students']} students) | Test: {obj['split_summary']['test_samples']} snapshots ({obj['split_summary']['test_students']} students)"
        ws["A2"].font = SUBTITLE_FONT

        headers = ["Evaluation Metric", "Random Forest", "Logistic Regression", "Decision Tree", "Preferred Direction", "Best Performer"]
        rows = []
        directions = []
        for label, sec, key, higher_better, num_fmt in metric_definitions:
            row_vals = []
            for algo in ALGORITHMS:
                m_obj = obj["models"][algo]
                if sec == "cv_summary":
                    base_k, stat_k = key.rsplit("_", 1)
                    v = m_obj["cross_validation"]["summary"].get(base_k, {}).get(stat_k)
                elif sec == "timing_ms":
                    v = round(m_obj["timing_and_size"]["final_fit_time_sec"] * 1000.0, 2)
                else:
                    v = m_obj[sec].get(key)
                row_vals.append(v)

            valid = [(ALGORITHM_DISPLAY_NAMES[a], val) for a, val in zip(ALGORITHMS, row_vals) if isinstance(val, (int, float))]
            if valid:
                best_val = max(v for _, v in valid) if higher_better else min(v for _, v in valid)
                winners = [name for name, v in valid if abs(v - best_val) < 1e-9]
                winner_str = ", ".join(winners)
            else:
                winner_str = "N/A"
            rows.append([label] + row_vals + ["Higher is Better" if higher_better else "Lower is Better", winner_str])
            directions.append((higher_better, num_fmt))

        last_r = _write_table(ws, 4, headers, rows, auto_filter=True, freeze_header=True)
        for idx, (higher_better, num_fmt) in enumerate(directions):
            r_num = 5 + idx
            for c in [2, 3, 4]:
                if isinstance(ws.cell(row=r_num, column=c).value, (int, float)):
                    ws.cell(row=r_num, column=c).number_format = num_fmt
            _highlight_best_in_columns(ws, r_num, r_num, [2, 3, 4], higher_is_better=higher_better)

        # Native OpenPyXL BarChart comparing key classification metrics (rows 5..14 -> Acc, Prec, Rec, F1, Spec, BalAcc, ROC-AUC, PR-AUC)
        chart = BarChart()
        chart.type = "col"
        chart.grouping = "clustered"
        chart.title = f"{OBJECTIVES[obj_key]['display_name']} — Core Test Metrics"
        chart.y_axis.title = "Score (0 to 1)"
        chart.y_axis.scaling.min = 0
        chart.y_axis.scaling.max = 1.05
        # Select rows 6..14 (Test Acc, Prec, Recall, F1, Spec, BalAcc, ROC-AUC, PR-AUC) -> skip gap row 7
        data_ref = Reference(ws, min_col=2, min_row=4, max_col=4, max_row=15)
        cats_ref = Reference(ws, min_col=1, min_row=5, max_row=15)
        chart.add_data(data_ref, titles_from_data=True)
        chart.set_categories(cats_ref)
        chart.width = 18
        chart.height = 10
        ws.add_chart(chart, "H4")
        _auto_fit_columns(ws)

    # =========================================================================
    # 5. All Model Metrics
    # =========================================================================
    ws5 = wb.create_sheet("All Model Metrics")
    ws5["A1"] = "Unified Metrics Matrix Across All 6 Trained Classification Models"
    ws5["A1"].font = TITLE_FONT
    all_headers = [
        "Objective", "Algorithm", "Train Acc", "Test Acc", "Acc Gap", "Precision", "Recall", "F1-Score",
        "Specificity", "Balanced Acc", "ROC-AUC", "PR-AUC", "Avg Precision", "MCC", "Cohen Kappa",
        "Brier Score", "Log Loss", "FPR", "FNR", "TP", "TN", "FP", "FN",
        "CV F1 Mean", "CV F1 Std", "Fit Time (ms)", "Predict/Student (ms)", "Batch Predict (ms)", "Size (KB)"
    ]
    all_rows = []
    for obj_key in ["attendance", "academic"]:
        obj = results["objectives"][obj_key]
        for algo in ALGORITHMS:
            m_obj = obj["models"][algo]
            tm = m_obj["test_metrics"]
            trm = m_obj["training_metrics"]
            ov = m_obj["overfitting_diagnostics"]
            cv = m_obj["cross_validation"]["summary"]
            ts = m_obj["timing_and_size"]
            all_rows.append([
                OBJECTIVES[obj_key]["display_name"],
                ALGORITHM_DISPLAY_NAMES[algo],
                trm["train_accuracy"],
                tm["accuracy"],
                ov["train_test_accuracy_gap"],
                tm["precision"],
                tm["recall"],
                tm["f1_score"],
                tm["specificity"],
                tm["balanced_accuracy"],
                tm["roc_auc"],
                tm["pr_auc"],
                tm["average_precision"],
                tm["matthews_corrcoef"],
                tm["cohen_kappa"],
                tm["brier_score"],
                tm["log_loss"],
                tm["false_positive_rate"],
                tm["false_negative_rate"],
                tm["tp"], tm["tn"], tm["fp"], tm["fn"],
                cv["f1_score"]["mean"],
                cv["f1_score"]["std"],
                round(ts["final_fit_time_sec"] * 1000.0, 2),
                ts["prediction_time_per_student_ms"],
                ts["batch_prediction_time_ms"],
                ts["model_file_size_kb"],
            ])
    fmt_map = {c: "0.0000" for c in range(3, 20)}
    fmt_map.update({24: "0.0000", 25: "0.0000", 26: "0.00", 27: "0.0000", 28: "0.0000", 29: "0.00"})
    _write_table(ws5, 3, all_headers, all_rows, number_formats=fmt_map)
    ws5.conditional_formatting.add("H4:H9", ColorScaleRule(start_type="min", start_color="FEE2E2", end_type="max", end_color="DCFCE7"))
    ws5.conditional_formatting.add("K4:K9", ColorScaleRule(start_type="min", start_color="FEE2E2", end_type="max", end_color="DCFCE7"))
    _auto_fit_columns(ws5)

    # =========================================================================
    # 6. Confusion Matrices
    # =========================================================================
    ws6 = wb.create_sheet("Confusion Matrices")
    ws6["A1"] = "Confusion Matrix Counts & Error Rates (Test Set N = 60)"
    ws6["A1"].font = TITLE_FONT
    cm_headers = ["Objective", "Algorithm", "True Negatives (TN)", "False Positives (FP)", "False Negatives (FN)", "True Positives (TP)", "FPR", "FNR", "Specificity", "Sensitivity (Recall)"]
    cm_rows = []
    for obj_key in ["attendance", "academic"]:
        for algo in ALGORITHMS:
            tm = results["objectives"][obj_key]["models"][algo]["test_metrics"]
            cm_rows.append([
                OBJECTIVES[obj_key]["display_name"], ALGORITHM_DISPLAY_NAMES[algo],
                tm["tn"], tm["fp"], tm["fn"], tm["tp"],
                tm["false_positive_rate"], tm["false_negative_rate"], tm["specificity"], tm["recall"]
            ])
    _write_table(ws6, 3, cm_headers, cm_rows, number_formats={7: "0.0000", 8: "0.0000", 9: "0.0000", 10: "0.0000"})
    _auto_fit_columns(ws6)

    # =========================================================================
    # 7. Classification Reports
    # =========================================================================
    ws7 = wb.create_sheet("Classification Reports")
    ws7["A1"] = "Per-Class, Macro-Average & Weighted-Average Classification Reports"
    ws7["A1"].font = TITLE_FONT
    cr_headers = ["Objective", "Algorithm", "Class / Average", "Precision", "Recall", "F1-Score", "Support"]
    cr_rows = []
    for obj_key in ["attendance", "academic"]:
        for algo in ALGORITHMS:
            rep = results["objectives"][obj_key]["models"][algo]["classification_report"]
            for cls_name, vals in rep.items():
                if isinstance(vals, dict):
                    cr_rows.append([
                        OBJECTIVES[obj_key]["display_name"],
                        ALGORITHM_DISPLAY_NAMES[algo],
                        cls_name,
                        vals.get("precision"),
                        vals.get("recall"),
                        vals.get("f1_score"),
                        vals.get("support"),
                    ])
    _write_table(ws7, 3, cr_headers, cr_rows, number_formats={4: "0.0000", 5: "0.0000", 6: "0.0000"})
    _auto_fit_columns(ws7)

    # =========================================================================
    # 8. Cross Validation Results
    # =========================================================================
    ws8 = wb.create_sheet("Cross Validation Results")
    ws8["A1"] = "5-Fold StratifiedGroupKFold Cross-Validation Results (Training Set Only)"
    ws8["A1"].font = TITLE_FONT
    cv_headers = ["Objective", "Algorithm", "Fold / Summary", "Accuracy", "Precision", "Recall", "F1-Score", "Balanced Acc", "ROC-AUC", "PR-AUC", "Brier Score", "Composite Score"]
    cv_rows = []
    for obj_key in ["attendance", "academic"]:
        for algo in ALGORITHMS:
            cv_data = results["objectives"][obj_key]["models"][algo]["cross_validation"]
            for f_item in cv_data["folds"]:
                cv_rows.append([
                    OBJECTIVES[obj_key]["display_name"], ALGORITHM_DISPLAY_NAMES[algo], f"Fold {f_item['fold']}",
                    f_item["accuracy"], f_item["precision"], f_item["recall"], f_item["f1_score"],
                    f_item["balanced_accuracy"], f_item["roc_auc"], f_item["pr_auc"], f_item["brier_score"],
                    f_item.get("composite_selection_score"),
                ])
            s = cv_data["summary"]
            cv_rows.append([
                OBJECTIVES[obj_key]["display_name"], ALGORITHM_DISPLAY_NAMES[algo], "MEAN +/- STD",
                f"{s['accuracy']['mean']:.4f} +/- {s['accuracy']['std']:.4f}",
                f"{s['precision']['mean']:.4f} +/- {s['precision']['std']:.4f}" if s["precision"]["mean"] is not None else "N/A",
                f"{s['recall']['mean']:.4f} +/- {s['recall']['std']:.4f}" if s["recall"]["mean"] is not None else "N/A",
                f"{s['f1_score']['mean']:.4f} +/- {s['f1_score']['std']:.4f}" if s["f1_score"]["mean"] is not None else "N/A",
                f"{s['balanced_accuracy']['mean']:.4f} +/- {s['balanced_accuracy']['std']:.4f}",
                f"{s['roc_auc']['mean']:.4f} +/- {s['roc_auc']['std']:.4f}",
                f"{s['pr_auc']['mean']:.4f} +/- {s['pr_auc']['std']:.4f}",
                f"{s['brier_score']['mean']:.4f} +/- {s['brier_score']['std']:.4f}",
                cv_data["composite_selection_score"],
            ])
    _write_table(ws8, 3, cv_headers, cv_rows, number_formats={c: "0.0000" for c in range(4, 13)})
    _auto_fit_columns(ws8)

    # =========================================================================
    # 9. Hyperparameters
    # =========================================================================
    ws9 = wb.create_sheet("Hyperparameters")
    ws9["A1"] = "GridSearchCV Tuning Search Spaces & Selected Best Hyperparameters"
    ws9["A1"].font = TITLE_FONT
    hp_headers = ["Objective", "Algorithm", "Tuning Method", "CV Scoring Metric", "Candidates Evaluated", "Best CV Score", "Best Hyperparameters"]
    hp_rows = []
    for obj_key in ["attendance", "academic"]:
        for algo in ALGORITHMS:
            hp = results["objectives"][obj_key]["models"][algo]["hyperparameters"]
            best_str = ", ".join(f"{k}={v}" for k, v in hp["best_params"].items())
            hp_rows.append([
                OBJECTIVES[obj_key]["display_name"],
                ALGORITHM_DISPLAY_NAMES[algo],
                hp["tuning_method"],
                hp["cv_scoring"],
                hp["total_candidates_evaluated"],
                hp["best_cv_score"],
                best_str,
            ])
    _write_table(ws9, 3, hp_headers, hp_rows, number_formats={6: "0.0000"})
    _auto_fit_columns(ws9)

    # =========================================================================
    # 10. Feature Importance
    # =========================================================================
    ws10 = wb.create_sheet("Feature Importance")
    ws10["A1"] = "Global Feature Importances & Logistic Regression Standardized Coefficients"
    ws10["A1"].font = TITLE_FONT
    fi_headers = ["Objective", "Algorithm", "Rank", "Feature", "Importance / Norm Abs Coef", "LR Raw Coef", "LR Odds Ratio", "Method / Description"]
    fi_rows = []
    for obj_key in ["attendance", "academic"]:
        for algo in ALGORITHMS:
            m_obj = results["objectives"][obj_key]["models"][algo]
            coef_map = {c["feature"]: c for c in m_obj.get("coefficients", [])}
            for rank_idx, item in enumerate(m_obj["feature_importance"], start=1):
                c_info = coef_map.get(item["feature"], {})
                fi_rows.append([
                    OBJECTIVES[obj_key]["display_name"],
                    ALGORITHM_DISPLAY_NAMES[algo],
                    rank_idx,
                    item["feature"],
                    item["importance"],
                    c_info.get("coefficient"),
                    c_info.get("odds_ratio"),
                    item.get("method", "") + " — " + item.get("description", ""),
                ])
    _write_table(ws10, 3, fi_headers, fi_rows, number_formats={5: "0.0000", 6: "0.0000", 7: "0.0000"})
    _auto_fit_columns(ws10)

    # =========================================================================
    # 11. Training and Prediction Time
    # =========================================================================
    ws11 = wb.create_sheet("Training and Prediction Time")
    ws11["A1"] = "Execution Latency, GridSearch Runtime & Artifact Footprint"
    ws11["A1"].font = TITLE_FONT
    tm_headers = ["Objective", "Algorithm", "GridSearch Time (s)", "Final Fit Time (ms)", "Predict / Student (ms)", "Batch Predict (ms)", "Batch Size", "Artifact Size (Bytes)", "Artifact Size (KB)", "Artifact Filename"]
    tm_rows = []
    for obj_key in ["attendance", "academic"]:
        for algo in ALGORITHMS:
            ts = results["objectives"][obj_key]["models"][algo]["timing_and_size"]
            tm_rows.append([
                OBJECTIVES[obj_key]["display_name"],
                ALGORITHM_DISPLAY_NAMES[algo],
                ts["grid_search_time_sec"],
                round(ts["final_fit_time_sec"] * 1000.0, 4),
                ts["prediction_time_per_student_ms"],
                ts["batch_prediction_time_ms"],
                ts["batch_size"],
                ts["model_file_size_bytes"],
                ts["model_file_size_kb"],
                ts["artifact_filename"],
            ])
    _write_table(ws11, 3, tm_headers, tm_rows, number_formats={3: "0.0000", 4: "0.0000", 5: "0.0000", 6: "0.0000", 9: "0.00"})
    chart_time = BarChart()
    chart_time.type = "col"
    chart_time.title = "Single-Student Prediction Latency (ms)"
    chart_time.y_axis.title = "Latency (ms)"
    chart_time.add_data(Reference(ws11, min_col=5, min_row=3, max_row=9), titles_from_data=True)
    chart_time.set_categories(Reference(ws11, min_col=2, min_row=4, max_row=9))
    chart_time.width = 16
    chart_time.height = 9
    ws11.add_chart(chart_time, "A12")
    _auto_fit_columns(ws11)

    # =========================================================================
    # 12. Model Selection
    # =========================================================================
    ws12 = wb.create_sheet("Model Selection")
    ws12["A1"] = "Pre-Registered Selection Criteria, Candidate Ranking & Justification"
    ws12["A1"].font = TITLE_FONT
    sel_headers = ["Objective", "Algorithm", "CV Composite Score", "CV F1", "CV PR-AUC", "CV Recall", "CV Bal Acc", "CV Brier", "Status", "Selection Rationale"]
    sel_rows = []
    for obj_key in ["attendance", "academic"]:
        sel = results["objectives"][obj_key]["selection"]
        for rank_item in sel["ranking"]:
            sel_rows.append([
                OBJECTIVES[obj_key]["display_name"],
                rank_item["algorithm_display"],
                rank_item["composite_score"],
                rank_item["cv_f1"],
                rank_item["cv_pr_auc"],
                rank_item["cv_recall"],
                rank_item["cv_balanced_accuracy"],
                rank_item["cv_brier_score"],
                "SELECTED" if rank_item["algorithm"] == sel["selected_algorithm"] else "Runner-Up",
                sel["justification"] if rank_item["algorithm"] == sel["selected_algorithm"] else "",
            ])
    r_sel = _write_table(ws12, 3, sel_headers, sel_rows, number_formats={c: "0.0000" for c in range(3, 9)})
    for r in range(4, r_sel + 1):
        if ws12.cell(row=r, column=9).value == "SELECTED":
            for c in range(1, 11):
                ws12.cell(row=r, column=c).fill = BEST_FILL
                ws12.cell(row=r, column=c).font = BEST_FONT

    ws12.cell(row=r_sel + 2, column=1, value="Algorithm Trade-Offs, Overfitting Diagnostics & Dataset Limitations").font = SUBTITLE_FONT
    trade_headers = ["Algorithm", "Advantages", "Disadvantages", "Overfitting / Underfitting Observation"]
    trade_rows = []
    for algo in ALGORITHMS:
        att_gap = results["objectives"]["attendance"]["models"][algo]["overfitting_diagnostics"]
        acad_gap = results["objectives"]["academic"]["models"][algo]["overfitting_diagnostics"]
        notes = results["algorithm_analysis"][algo]
        trade_rows.append([
            ALGORITHM_DISPLAY_NAMES[algo],
            notes["advantages"],
            notes["disadvantages"],
            f"Attendance Acc Gap={att_gap['train_test_accuracy_gap']:.4f} ({att_gap['fit_assessment']}) | Academic Acc Gap={acad_gap['train_test_accuracy_gap']:.4f} ({acad_gap['fit_assessment']})",
        ])
    _write_table(ws12, r_sel + 3, trade_headers, trade_rows, auto_filter=False, freeze_header=False)
    _auto_fit_columns(ws12)

    # =========================================================================
    # 13. Individual Test Predictions
    # =========================================================================
    ws13 = wb.create_sheet("Individual Test Predictions")
    ws13["A1"] = "Individual Untouched Test Set Predictions Across All 3 Algorithms (N = 60 per Objective)"
    ws13["A1"].font = TITLE_FONT
    pred_headers = [
        "Objective", "Student ID", "Snapshot", "Institution", "Department", "Actual Label",
        "RF Prob", "RF Pred", "LR Prob", "LR Pred", "DT Prob", "DT Pred", "Models Agree?"
    ]
    pred_rows = []
    for obj_key in ["attendance", "academic"]:
        for p in results["objectives"][obj_key]["individual_test_predictions"]:
            agree = (p["random_forest_pred"] == p["logistic_regression_pred"] == p["decision_tree_pred"])
            pred_rows.append([
                OBJECTIVES[obj_key]["display_name"],
                p["student_id_anon"],
                p["snapshot_id"],
                p["institution_code"],
                p["department_code"],
                p["actual_label"],
                p["random_forest_prob"],
                p["random_forest_pred"],
                p["logistic_regression_prob"],
                p["logistic_regression_pred"],
                p["decision_tree_prob"],
                p["decision_tree_pred"],
                "YES" if agree else "NO",
            ])
    _write_table(ws13, 3, pred_headers, pred_rows, number_formats={7: "0.0000", 9: "0.0000", 11: "0.0000"})
    _auto_fit_columns(ws13)

    # =========================================================================
    # 14. Graphs and Visualizations
    # =========================================================================
    ws14 = wb.create_sheet("Graphs and Visualizations")
    ws14["A1"] = "Generated Evaluation Graphs & Diagnostic Visualizations"
    ws14["A1"].font = TITLE_FONT

    # Embed key showcase graphs cleanly in 2-column visual layout + full index table
    showcase_files = [
        "dataset_target_distribution.png",
        "dataset_correlation_heatmap.png",
        "attendance_combined_metrics.png",
        "academic_combined_metrics.png",
        "attendance_roc_curves.png",
        "academic_roc_curves.png",
        "attendance_pr_curves.png",
        "academic_pr_curves.png",
        "cm_all_models.png",
        "attendance_calibration_curves.png",
        "academic_calibration_curves.png",
        "rf_feature_importance_attendance.png",
        "lr_coefficients_academic.png",
        "dt_tree_attendance.png",
    ]
    cur_row = 3
    for idx, fname in enumerate(showcase_files):
        fpath = GRAPHS_DIR / fname
        if fpath.exists():
            col_anchor = "A" if idx % 2 == 0 else "J"
            ws14.cell(row=cur_row, column=1 if idx % 2 == 0 else 10, value=fname).font = BOLD_FONT
            img = XLImage(str(fpath))
            img.width = 480
            img.height = 310
            ws14.add_image(img, f"{col_anchor}{cur_row + 1}")
            if idx % 2 == 1:
                cur_row += 19

    if len(showcase_files) % 2 == 1:
        cur_row += 19

    ws14.cell(row=cur_row + 1, column=1, value="Complete Catalog of Generated Graphs (ml-service/reports/graphs/)").font = SUBTITLE_FONT
    g_rows = [[g["category"], g["title"], g["filename"]] for g in results.get("graphs", [])]
    _write_table(ws14, cur_row + 2, ["Category", "Graph Title", "PNG Filename"], g_rows, auto_filter=False, freeze_header=False)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(output_path)
    return output_path
