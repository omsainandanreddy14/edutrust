import json
import os
from fastapi import FastAPI, HTTPException, Security, Depends, status
from fastapi.security import APIKeyHeader
from fastapi.middleware.cors import CORSMiddleware

from config import (
    METADATA_PATH,
    MODEL_STATUS,
    MODEL_VERSION,
    FEATURE_SCHEMA_VERSION,
    ATTENDANCE_MODEL_PATH,
    ACADEMIC_MODEL_PATH,
    API_KEY,
    MAX_BATCH_SIZE
)
from schemas import (
    StudentFeatureInput,
    PredictionResult,
    BatchPredictionRequest,
    BatchPredictionResponse,
    ModelInfoResponse,
    HealthResponse
)
from predict import predictor

app = FastAPI(
    title="EduTrust Academic Risk ML Prediction Service",
    version=MODEL_VERSION,
    description="Machine Learning service for future attendance shortage and academic difficulty prediction."
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)

def verify_api_key(provided_key: str = Security(api_key_header)):
    expected_key = os.getenv("ML_SERVICE_API_KEY", "")
    if expected_key:
        if not provided_key or provided_key != expected_key:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Unauthorized: Invalid or missing ML service API Key"
            )
    return True

@app.get("/health", response_model=HealthResponse)
def health_check():
    att_loaded = predictor.attendance_pipeline is not None
    acad_loaded = predictor.academic_pipeline is not None
    return HealthResponse(
        status="healthy" if (att_loaded and acad_loaded) else "degraded",
        service_version=MODEL_VERSION,
        attendance_model_loaded=att_loaded,
        academic_model_loaded=acad_loaded,
        model_readiness=MODEL_STATUS
    )

@app.get("/model/info", response_model=ModelInfoResponse, dependencies=[Depends(verify_api_key)])
def get_model_info():
    if not METADATA_PATH.exists():
        raise HTTPException(status_code=404, detail="Model metadata not found")

    with open(METADATA_PATH, "r", encoding="utf-8") as f:
        meta = json.load(f)

    att_info = meta.get("models", {}).get("attendance_risk_model", {})

    return ModelInfoResponse(
        model_name=meta.get("model_name", "EduTrust Random Forest Predictor"),
        model_version=meta.get("model_version", MODEL_VERSION),
        feature_schema_version=meta.get("feature_schema_version", FEATURE_SCHEMA_VERSION),
        model_status=meta.get("model_status", MODEL_STATUS),
        algorithm=meta.get("algorithm", "RandomForestClassifier"),
        prediction_horizons={
            "attendance_shortage_days": 14,
            "academic_difficulty_days": 30
        },
        training_samples_count=att_info.get("training_samples", 0),
        independent_students_count=meta.get("number_of_independent_students", 0),
        evaluation_metrics=att_info.get("evaluation_metrics", {}),
        limitations=meta.get("limitations", [])
    )

@app.post("/predict", response_model=PredictionResult, dependencies=[Depends(verify_api_key)])
def predict_single(student: StudentFeatureInput):
    try:
        return predictor.predict_student(student)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Inference failure: {str(e)}")

@app.post("/predict/batch", response_model=BatchPredictionResponse, dependencies=[Depends(verify_api_key)])
def predict_batch_endpoint(request: BatchPredictionRequest):
    if len(request.students) > MAX_BATCH_SIZE:
        raise HTTPException(
            status_code=400,
            detail=f"Batch size {len(request.students)} exceeds maximum allowed limit of {MAX_BATCH_SIZE}"
        )
    try:
        results = predictor.predict_batch(request.students)
        return BatchPredictionResponse(
            total_processed=len(results),
            predictions=results
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Batch inference failure: {str(e)}")

if __name__ == "__main__":
    import uvicorn
    from config import HOST, PORT
    uvicorn.run("app:app", host=HOST, port=PORT, reload=False)
