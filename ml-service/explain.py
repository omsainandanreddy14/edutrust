from typing import List, Dict, Any, Optional
import numpy as np
import pandas as pd
import shap
from config import FEATURE_COLUMNS

FEATURE_DESCRIPTIONS = {
    "overall_attendance_pct": "Cumulative attendance percentage across all recorded sessions",
    "recent_14d_attendance_pct": "Attendance percentage over the most recent 14-day window",
    "prev_14d_attendance_pct": "Attendance percentage over the preceding 14-day comparison window",
    "attendance_decline_pct_points": "Downward drop in attendance between historical comparison periods",
    "lowest_subject_attendance_pct": "Lowest recorded attendance percentage in any individual subject",
    "subjects_below_threshold_count": "Number of academic subjects currently falling below the 75% attendance threshold",
    "current_consecutive_absences": "Number of consecutive classes missed immediately prior to evaluation",
    "max_consecutive_absences": "Longest consecutive absence streak recorded historically",
    "absence_frequency": "Ratio of missed classes to total eligible scheduled classes",
    "is_trend_declining": "Whether attendance velocity indicates an active downward trajectory",
    "avg_normalized_marks": "Average normalized marks across all completed assessments",
    "recent_assessment_avg": "Average marks in the most recent assessment round",
    "prev_assessment_avg": "Average marks in earlier assessment rounds",
    "academic_decline_points": "Decline in assessment performance between testing periods",
    "completed_assessments_count": "Total count of graded assessment submissions",
    "assessment_participation_rate": "Ratio of completed assessments to expected assessments",
    "subjects_academic_difficulties_count": "Number of subjects with assessment averages below passing mark (40%)",
    "is_data_sufficient": "Data availability indicator for reliable evaluation"
}

class ShapExplainabilityEngine:
    def __init__(self, pipeline):
        self.pipeline = pipeline
        self.classifier = pipeline.named_steps.get("classifier") if pipeline else None
        self.preprocessor = pipeline.named_steps.get("preprocessor") if pipeline else None
        self.tree_explainer = None
        if self.classifier is not None:
            try:
                self.tree_explainer = shap.TreeExplainer(self.classifier)
            except Exception as e:
                print(f"[SHAP Warning] Could not initialize TreeExplainer: {e}")

    def compute_local_shap(self, input_df: pd.DataFrame) -> Dict[str, float]:
        """
        Computes exact local TreeSHAP marginal contributions for each input feature
        towards the positive prediction probability.
        """
        if self.tree_explainer is None or self.preprocessor is None:
            return {}

        try:
            imputed = self.preprocessor.transform(input_df)
            shap_values = self.tree_explainer.shap_values(imputed)
            
            # Binary classification: index 1 represents contribution to positive class
            if isinstance(shap_values, list) and len(shap_values) == 2:
                pos_shap = shap_values[1][0]
            elif isinstance(shap_values, np.ndarray) and len(shap_values.shape) == 3:
                pos_shap = shap_values[0, :, 1]
            elif isinstance(shap_values, np.ndarray) and len(shap_values.shape) == 2:
                pos_shap = shap_values[0]
            else:
                pos_shap = np.array(shap_values).flatten()

            contributions = {
                col: round(float(val), 4)
                for col, val in zip(FEATURE_COLUMNS, pos_shap)
            }
            # Return sorted by absolute contribution magnitude
            return dict(sorted(contributions.items(), key=lambda x: abs(x[1]), reverse=True))
        except Exception as e:
            print(f"[SHAP Error] Local computation failed: {e}")
            return {}

def get_global_feature_importance(pipeline, top_n: int = 10) -> List[Dict[str, Any]]:
    """
    Extracts global feature importances from tree-based models (MDI) or
    normalized absolute standardized coefficients from Logistic Regression.
    """
    model = pipeline.named_steps.get("classifier") if pipeline else None
    if not model:
        return []

    if hasattr(model, "feature_importances_"):
        importances = model.feature_importances_
        method = "Mean Decrease in Impurity"
    elif hasattr(model, "coef_"):
        abs_coefs = np.abs(model.coef_[0])
        total = float(abs_coefs.sum())
        importances = abs_coefs / total if total > 0 else abs_coefs
        method = "Normalized Absolute Coefficient"
    else:
        return []

    features = FEATURE_COLUMNS
    ranked = sorted(
        [
            {
                "feature": f,
                "importance": round(float(imp), 4),
                "description": FEATURE_DESCRIPTIONS.get(f, f),
                "method": method,
            }
            for f, imp in zip(features, importances)
        ],
        key=lambda x: x["importance"],
        reverse=True,
    )
    return ranked[:top_n] if top_n else ranked


def get_logistic_coefficients(pipeline) -> List[Dict[str, Any]]:
    """
    Extracts standardized coefficients, absolute magnitude, and odds ratios for Logistic Regression.
    """
    model = pipeline.named_steps.get("classifier") if pipeline else None
    if not model or not hasattr(model, "coef_"):
        return []

    coefs = model.coef_[0]
    intercept = float(model.intercept_[0]) if hasattr(model, "intercept_") else 0.0
    items = []
    for f, c in zip(FEATURE_COLUMNS, coefs):
        c_float = float(c)
        items.append({
            "feature": f,
            "coefficient": round(c_float, 4),
            "abs_coefficient": round(abs(c_float), 4),
            "odds_ratio": round(float(np.exp(np.clip(c_float, -20, 20))), 4),
            "direction": "Increases Risk" if c_float > 0 else ("Decreases Risk" if c_float < 0 else "Neutral"),
            "intercept": round(intercept, 4),
            "description": FEATURE_DESCRIPTIONS.get(f, f),
        })
    items.sort(key=lambda x: x["abs_coefficient"], reverse=True)
    return items

def generate_descriptive_observations(
    input_data: Dict[str, Any],
    probability: float
) -> List[str]:
    """
    Generates human-readable contextual observations describing student feature state.
    Strictly distinct from model-specific TreeSHAP feature contributions.
    """
    observations = []

    decline = input_data.get("attendance_decline_pct_points", 0.0)
    if decline >= 10.0:
        observations.append(f"Recent attendance has dropped significantly (by {decline:.1f} percentage points) compared to the prior window.")

    overall_att = input_data.get("overall_attendance_pct", 100.0)
    if overall_att < 75.0:
        observations.append(f"Cumulative attendance ({overall_att:.1f}%) is below the institutional 75% requirement.")
    elif overall_att < 80.0:
        observations.append(f"Cumulative attendance ({overall_att:.1f}%) is borderline near the 75% threshold.")

    sub_count = input_data.get("subjects_below_threshold_count", 0)
    lowest_sub = input_data.get("lowest_subject_attendance_pct", 100.0)
    if sub_count > 0:
        observations.append(f"{sub_count} subject(s) currently suffer attendance shortages (lowest subject: {lowest_sub:.1f}%).")

    streak = input_data.get("current_consecutive_absences", 0)
    max_streak = input_data.get("max_consecutive_absences", 0)
    if streak >= 3:
        observations.append(f"Student is on an active streak of {streak} consecutive class absences.")
    elif max_streak >= 3:
        observations.append(f"Student has a history of extended absences (maximum streak of {max_streak} consecutive missed classes).")

    avg_marks = input_data.get("avg_normalized_marks", 100.0)
    acad_decline = input_data.get("academic_decline_points", 0.0)
    if avg_marks < 40.0:
        observations.append(f"Average assessment performance ({avg_marks:.1f}%) falls below the 40% academic passing threshold.")
    if acad_decline >= 10.0:
        observations.append(f"Assessment scores show a downward trajectory (dropped by {acad_decline:.1f} points).")

    if not observations:
        if probability >= 0.5:
            observations.append("Combined multi-factor indicators suggest moderate likelihood of future attendance shortage.")
        else:
            observations.append("Historical attendance and academic indicators remain stable with low predicted shortage probability.")

    return observations

def generate_individual_explanation(
    input_data: Dict[str, Any],
    probability: float,
    global_importances: Optional[List[Dict[str, Any]]] = None,
    target_type: str = "ATTENDANCE"
) -> List[str]:
    """
    Backward-compatible alias for generate_descriptive_observations.
    """
    return generate_descriptive_observations(input_data, probability)

