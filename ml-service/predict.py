import datetime
import json
import joblib
import pandas as pd
from typing import Dict, Any, List

from config import (
    ATTENDANCE_MODEL_PATH,
    ACADEMIC_MODEL_PATH,
    MODEL_ARTIFACT_PATHS,
    SELECTED_MODELS_PATH,
    FEATURE_COLUMNS,
    FEATURE_SCHEMA_VERSION,
    MODEL_VERSION,
    MODEL_STATUS,
    ALGORITHMS,
    ALGORITHM_DISPLAY_NAMES,
    ATTENDANCE_HORIZON_DAYS,
    ACADEMIC_HORIZON_DAYS,
)
from schemas import (
    StudentFeatureInput,
    PredictionResult,
    AlgorithmObjectivePrediction,
    ComparePredictionResponse,
)
from explain import (
    generate_individual_explanation,
    get_global_feature_importance,
)


class RiskPredictor:
    def __init__(self):
        self.attendance_pipeline = None
        self.academic_pipeline = None
        self.models: Dict[str, Dict[str, Any]] = {"attendance": {}, "academic": {}}
        self.selected_config: Dict[str, Any] = {}
        self.metadata: Dict[str, Any] = {}
        self.att_global_importances: List[Dict[str, Any]] = []
        self.acad_global_importances: List[Dict[str, Any]] = []
        self.feature_importances: Dict[str, Dict[str, List[Dict[str, Any]]]] = {
            "attendance": {},
            "academic": {},
        }
        self.load_models()

    def load_models(self):
        self.models = {"attendance": {}, "academic": {}}
        self.feature_importances = {"attendance": {}, "academic": {}}

        if SELECTED_MODELS_PATH.exists():
            try:
                with open(SELECTED_MODELS_PATH, "r", encoding="utf-8") as f:
                    self.selected_config = json.load(f)
            except Exception as e:
                print(f"[Predictor Warning] Could not read selected_models.json: {e}")

        for obj_key in ["attendance", "academic"]:
            for algo in ALGORITHMS:
                path = MODEL_ARTIFACT_PATHS[obj_key][algo]
                if path.exists():
                    try:
                        pipe = joblib.load(path)
                        self.models[obj_key][algo] = pipe
                        self.feature_importances[obj_key][algo] = get_global_feature_importance(pipe, top_n=10)
                    except Exception as e:
                        print(f"[Predictor Error] Failed to load {path.name}: {e}")

        # Operational selected candidate pipelines (fallback to legacy paths)
        sel_att = self.selected_config.get("selected", {}).get("attendance", {}).get("algorithm")
        if sel_att and sel_att in self.models["attendance"]:
            self.attendance_pipeline = self.models["attendance"][sel_att]
            self.att_global_importances = self.feature_importances["attendance"][sel_att]
        elif ATTENDANCE_MODEL_PATH.exists():
            try:
                self.attendance_pipeline = joblib.load(ATTENDANCE_MODEL_PATH)
                self.att_global_importances = get_global_feature_importance(self.attendance_pipeline)
            except Exception as e:
                print(f"[Predictor Error] Failed to load attendance model: {e}")

        sel_acad = self.selected_config.get("selected", {}).get("academic", {}).get("algorithm")
        if sel_acad and sel_acad in self.models["academic"]:
            self.academic_pipeline = self.models["academic"][sel_acad]
            self.acad_global_importances = self.feature_importances["academic"][sel_acad]
        elif ACADEMIC_MODEL_PATH.exists():
            try:
                self.academic_pipeline = joblib.load(ACADEMIC_MODEL_PATH)
                self.acad_global_importances = get_global_feature_importance(self.academic_pipeline)
            except Exception as e:
                print(f"[Predictor Error] Failed to load academic model: {e}")

        print(
            f"[Predictor] Loaded {self.loaded_models_count()}/6 comparison models. "
            f"Selected -> Attendance: {sel_att or 'legacy'}, Academic: {sel_acad or 'legacy'}"
        )

    def loaded_models_count(self) -> int:
        return len(self.models["attendance"]) + len(self.models["academic"])

    def _check_sufficiency(self, input_dict: Dict[str, Any]):
        """
        Independent data sufficiency checks for Attendance and Academic predictions.
        """
        att_sufficient = (
            input_dict.get("total_eligible_sessions", 0) >= 3
            and input_dict.get("missing_attendance_indicator", 0) == 0
        )
        acad_sufficient = (
            input_dict.get("completed_assessments_count", 0) >= 1
            and input_dict.get("missing_academic_indicator", 0) == 0
        )
        return att_sufficient, acad_sufficient

    def _build_feature_df(self, input_dict: Dict[str, Any]) -> pd.DataFrame:
        feature_values = {col: [input_dict.get(col, 0.0)] for col in FEATURE_COLUMNS}
        return pd.DataFrame(feature_values)

    def predict_student(self, student_input: StudentFeatureInput) -> PredictionResult:
        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        input_dict = student_input.model_dump()
        df_input = self._build_feature_df(input_dict)

        att_sufficient, acad_sufficient = self._check_sufficiency(input_dict)
        unavailable_reasons = []
        explanations = []
        top_contributions = {}

        # 1. Attendance Shortage Prediction
        att_prob = None
        att_pred = None
        att_status = "AVAILABLE"

        if not att_sufficient:
            att_status = "INSUFFICIENT_DATA"
            unavailable_reasons.append("Attendance history insufficient (minimum 3 eligible sessions required).")
        elif self.attendance_pipeline is not None:
            try:
                probs = self.attendance_pipeline.predict_proba(df_input)[0]
                att_prob = round(float(probs[1]), 4)
                att_pred = 1 if att_prob >= 0.5 else 0

                att_exps = generate_individual_explanation(
                    input_dict, att_prob, self.att_global_importances, target_type="ATTENDANCE"
                )
                explanations.extend(att_exps)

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

        if not acad_sufficient:
            acad_status = "INSUFFICIENT_DATA"
            unavailable_reasons.append("Academic assessment records insufficient (minimum 1 graded assessment required).")
        elif self.academic_pipeline is not None:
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
            unavailable_reasons=unavailable_reasons,
        )

    def predict_batch(self, students: List[StudentFeatureInput]) -> List[PredictionResult]:
        return [self.predict_student(s) for s in students]

    def predict_compare(self, student_input: StudentFeatureInput) -> ComparePredictionResponse:
        """
        Runs all 3 algorithms (Random Forest, Logistic Regression, Decision Tree)
        side-by-side for both Attendance Risk and Academic Risk on identical inputs.
        """
        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        input_dict = student_input.model_dump()
        df_input = self._build_feature_df(input_dict)

        att_sufficient, acad_sufficient = self._check_sufficiency(input_dict)
        unavailable_reasons = []
        if not att_sufficient:
            unavailable_reasons.append("Attendance history insufficient (minimum 3 eligible sessions required).")
        if not acad_sufficient:
            unavailable_reasons.append("Academic assessment records insufficient (minimum 1 graded assessment required).")

        sel_att = self.selected_config.get("selected", {}).get("attendance", {}).get("algorithm")
        sel_acad = self.selected_config.get("selected", {}).get("academic", {}).get("algorithm")

        att_preds: Dict[str, AlgorithmObjectivePrediction] = {}
        acad_preds: Dict[str, AlgorithmObjectivePrediction] = {}

        for obj_key, target_dict, sufficient, sel_algo in [
            ("attendance", att_preds, att_sufficient, sel_att),
            ("academic", acad_preds, acad_sufficient, sel_acad),
        ]:
            for algo in ALGORITHMS:
                pipe = self.models[obj_key].get(algo)
                display = ALGORITHM_DISPLAY_NAMES[algo]
                is_sel = (algo == sel_algo)
                drivers = self.feature_importances[obj_key].get(algo, [])[:5]

                if not sufficient:
                    target_dict[algo] = AlgorithmObjectivePrediction(
                        algorithm=algo,
                        algorithm_display=display,
                        probability=None,
                        prediction=None,
                        risk_label="INSUFFICIENT_DATA",
                        status="INSUFFICIENT_DATA",
                        is_selected_candidate=is_sel,
                        top_drivers=drivers,
                    )
                    continue

                if pipe is None:
                    target_dict[algo] = AlgorithmObjectivePrediction(
                        algorithm=algo,
                        algorithm_display=display,
                        probability=None,
                        prediction=None,
                        risk_label="UNAVAILABLE",
                        status="UNAVAILABLE",
                        is_selected_candidate=is_sel,
                        top_drivers=[],
                    )
                    unavailable_reasons.append(f"{display} ({obj_key}) artifact not loaded.")
                    continue

                probs = pipe.predict_proba(df_input)[0]
                prob = round(float(probs[1]), 4)
                pred = 1 if prob >= 0.5 else 0
                risk_label = (
                    "HIGH_RISK" if prob >= 0.65 else ("ELEVATED_RISK" if pred == 1 else "LOW_RISK")
                )
                target_dict[algo] = AlgorithmObjectivePrediction(
                    algorithm=algo,
                    algorithm_display=display,
                    probability=prob,
                    prediction=pred,
                    risk_label=risk_label,
                    status="AVAILABLE",
                    is_selected_candidate=is_sel,
                    top_drivers=drivers,
                )

        att_sel_pred = att_preds.get(sel_att) if sel_att else None
        ref_prob = (
            att_sel_pred.probability
            if att_sel_pred is not None and att_sel_pred.probability is not None
            else 0.5
        )
        explanations = generate_individual_explanation(input_dict, ref_prob)

        return ComparePredictionResponse(
            model_version=MODEL_VERSION,
            feature_schema_version=FEATURE_SCHEMA_VERSION,
            model_status=MODEL_STATUS,
            prediction_timestamp=now_iso,
            attendance_sufficient=att_sufficient,
            academic_sufficient=acad_sufficient,
            attendance_horizon_days=ATTENDANCE_HORIZON_DAYS,
            academic_horizon_days=ACADEMIC_HORIZON_DAYS,
            attendance_predictions=att_preds,
            academic_predictions=acad_preds,
            explanations=explanations,
            unavailable_reasons=unavailable_reasons,
        )


# Global predictor singleton
predictor = RiskPredictor()
