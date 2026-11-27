import datetime
import joblib
import pandas as pd
from typing import Dict, Any, List

from config import (
    ATTENDANCE_MODEL_PATH,
    ACADEMIC_MODEL_PATH,
    METADATA_PATH,
    FEATURE_COLUMNS,
    FEATURE_SCHEMA_VERSION,
    MODEL_VERSION,
    MODEL_STATUS,
    ATTENDANCE_HORIZON_DAYS,
    ACADEMIC_HORIZON_DAYS
)
from schemas import StudentFeatureInput, PredictionResult
from explain import generate_individual_explanation, get_global_feature_importance

class RiskPredictor:
    def __init__(self):
        self.attendance_pipeline = None
        self.academic_pipeline = None
        self.metadata = {}
        self.att_global_importances = []
        self.acad_global_importances = []
        self.load_models()

    def load_models(self):
        if ATTENDANCE_MODEL_PATH.exists():
            try:
                self.attendance_pipeline = joblib.load(ATTENDANCE_MODEL_PATH)
                self.att_global_importances = get_global_feature_importance(self.attendance_pipeline)
                print("[Predictor] Attendance shortage model loaded successfully.")
            except Exception as e:
                print(f"[Predictor Error] Failed to load attendance model: {e}")

        if ACADEMIC_MODEL_PATH.exists():
            try:
                self.academic_pipeline = joblib.load(ACADEMIC_MODEL_PATH)
                self.acad_global_importances = get_global_feature_importance(self.academic_pipeline)
                print("[Predictor] Academic difficulty model loaded successfully.")
            except Exception as e:
                print(f"[Predictor Error] Failed to load academic model: {e}")

    def predict_student(self, student_input: StudentFeatureInput) -> PredictionResult:
        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        input_dict = student_input.model_dump()

        # Build feature DataFrame with exact ordered columns
        feature_values = {col: [input_dict.get(col, 0.0)] for col in FEATURE_COLUMNS}
        df_input = pd.DataFrame(feature_values)

        unavailable_reasons = []
        explanations = []
        top_contributions = {}

        # 1. Attendance Shortage Prediction
        att_prob = None
        att_pred = None
        att_status = "AVAILABLE"

        if self.attendance_pipeline is not None:
            try:
                probs = self.attendance_pipeline.predict_proba(df_input)[0]
                att_prob = round(float(probs[1]), 4)
                att_pred = 1 if att_prob >= 0.5 else 0

                # Generate explanation for attendance
                att_exps = generate_individual_explanation(
                    input_dict, att_prob, self.att_global_importances, target_type="ATTENDANCE"
                )
                explanations.extend(att_exps)

                # Top global importances for client visibility
                for item in self.att_global_importances[:5]:
                    top_contributions[item["feature"]] = item["importance"]
            except Exception as e:
                att_status = "UNAVAILABLE"
                unavailable_reasons.append(f"Attendance model execution failed: {str(e)}")
        else:
            att_status = "UNAVAILABLE"
            unavailable_reasons.append("Attendance shortage model artifact not loaded.")

        # 2. Academic Difficulty Prediction
        acad_prob = None
        acad_pred = None
        acad_status = "AVAILABLE"

        if self.academic_pipeline is not None:
            try:
                probs = self.academic_pipeline.predict_proba(df_input)[0]
                acad_prob = round(float(probs[1]), 4)
                acad_pred = 1 if acad_prob >= 0.5 else 0

                acad_exps = generate_individual_explanation(
                    input_dict, acad_prob, self.acad_global_importances, target_type="ACADEMIC"
                )
                for exp in acad_exps:
                    if exp not in explanations:
                        explanations.append(exp)
            except Exception as e:
                acad_status = "UNAVAILABLE"
                unavailable_reasons.append(f"Academic model execution failed: {str(e)}")
        else:
            acad_status = "UNAVAILABLE"
            unavailable_reasons.append("Academic difficulty model artifact not loaded.")

        return PredictionResult(
            attendance_shortage_probability=att_prob,
            attendance_shortage_prediction=att_pred,
            attendance_horizon_days=ATTENDANCE_HORIZON_DAYS,
            attendance_prediction_status=att_status,
            academic_difficulty_probability=acad_prob,
            academic_difficulty_prediction=acad_pred,
            academic_horizon_days=ACADEMIC_HORIZON_DAYS,
            academic_prediction_status=acad_status,
            model_version=MODEL_VERSION,
            feature_schema_version=FEATURE_SCHEMA_VERSION,
            model_status=MODEL_STATUS,
            prediction_timestamp=now_iso,
            explanations=explanations,
            top_feature_contributions=top_contributions,
            unavailable_reasons=unavailable_reasons
        )

    def predict_batch(self, students: List[StudentFeatureInput]) -> List[PredictionResult]:
        return [self.predict_student(s) for s in students]

# Global predictor singleton
predictor = RiskPredictor()
