from typing import List, Dict, Any
import numpy as np
import pandas as pd
from config import FEATURE_COLUMNS

# Human-readable feature labels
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

def get_global_feature_importance(pipeline, top_n: int = 10) -> List[Dict[str, Any]]:
    """
    Extracts global feature importances (Mean Decrease in Impurity) from Random Forest classifier.
    """
    model = pipeline.named_steps.get("classifier")
    if not model or not hasattr(model, "feature_importances_"):
        return []

    importances = model.feature_importances_
    features = FEATURE_COLUMNS

    ranked = sorted(
        [{"feature": f, "importance": round(float(imp), 4), "description": FEATURE_DESCRIPTIONS.get(f, f)}
         for f, imp in zip(features, importances)],
        key=lambda x: x["importance"],
        reverse=True
    )
    return ranked[:top_n]

def generate_individual_explanation(
    input_data: Dict[str, Any],
    probability: float,
    global_importances: List[Dict[str, Any]],
    target_type: str = "ATTENDANCE"
) -> List[str]:
    """
    Produces concise, human-readable explanations of prediction rationale
    based on the student's actual feature values.
    """
    explanations = []

    # 1. Trajectory & trend
    decline = input_data.get("attendance_decline_pct_points", 0.0)
    if decline >= 10.0:
        explanations.append(f"Recent attendance has dropped significantly (by {decline:.1f} percentage points) compared to the prior window.")
    
    # 2. Cumulative attendance
    overall_att = input_data.get("overall_attendance_pct", 100.0)
    if overall_att < 75.0:
        explanations.append(f"Cumulative attendance ({overall_att:.1f}%) is below the institutional 75% requirement.")
    elif overall_att < 80.0:
        explanations.append(f"Cumulative attendance ({overall_att:.1f}%) is borderline near the 75% threshold.")

    # 3. Subject-wise shortages
    sub_count = input_data.get("subjects_below_threshold_count", 0)
    lowest_sub = input_data.get("lowest_subject_attendance_pct", 100.0)
    if sub_count > 0:
        explanations.append(f"{sub_count} subject(s) currently suffer attendance shortages (lowest subject: {lowest_sub:.1f}%).")

    # 4. Absence streaks
    streak = input_data.get("current_consecutive_absences", 0)
    max_streak = input_data.get("max_consecutive_absences", 0)
    if streak >= 3:
        explanations.append(f"Student is on an active streak of {streak} consecutive class absences.")
    elif max_streak >= 3:
        explanations.append(f"Student has a history of extended absences (maximum streak of {max_streak} consecutive missed classes).")

    # 5. Academic marks
    avg_marks = input_data.get("avg_normalized_marks", 100.0)
    acad_decline = input_data.get("academic_decline_points", 0.0)
    if avg_marks < 40.0:
        explanations.append(f"Average assessment performance ({avg_marks:.1f}%) falls below the 40% academic passing threshold.")
    if acad_decline >= 10.0:
        explanations.append(f"Assessment scores show a downward trajectory (dropped by {acad_decline:.1f} points).")

    # Fallback explanation if few flags triggered
    if not explanations:
        if probability >= 0.5:
            explanations.append("Combined multi-factor indicators suggest moderate likelihood of future attendance shortage.")
        else:
            explanations.append("Historical attendance and academic indicators remain stable with low predicted shortage probability.")

    return explanations
