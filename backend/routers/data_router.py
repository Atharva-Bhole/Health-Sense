from __future__ import annotations

import asyncio
import json

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

from backend.deps import get_emergency_alert_service, get_pipeline, get_service
from backend.models.schemas import ConnectRequest, DisconnectResponse, EmergencyAlertRequest, EmergencyAlertResponse

DEFAULT_USER_ID = "single-user"

router = APIRouter(prefix="/api", tags=["device"])


@router.get("/health")
def health(request: Request) -> dict:
    pipeline = get_pipeline(request)
    snapshot = pipeline.dashboard()
    return {"status": "ok", "serial": get_service(request).snapshot(), "dashboard": snapshot}


@router.get("/ports")
def ports(request: Request) -> dict:
    return {"ports": get_service(request).available_ports()}


@router.get("/status")
def status(request: Request) -> dict:
    return get_service(request).snapshot()


@router.get("/latest")
def latest(request: Request) -> dict:
    reading = get_service(request).latest_reading()
    if reading is None:
        raise HTTPException(status_code=404, detail="No readings available yet")
    return {"reading": reading}


@router.get("/history")
def history(request: Request, limit: int = 120) -> dict:
    return {"readings": get_service(request).history(limit)}


@router.post("/connect")
def connect(request: Request, payload: ConnectRequest) -> dict:
    try:
        get_service(request).connect(payload.port, payload.baud_rate)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return get_service(request).snapshot()


@router.post("/disconnect", response_model=DisconnectResponse)
def disconnect(request: Request) -> DisconnectResponse:
    get_service(request).stop()
    return DisconnectResponse(connected=False, mode="idle")


@router.post("/mock")
def mock_mode(request: Request) -> dict:
    get_service(request).start_mock()
    return get_service(request).snapshot()


@router.get("/stream")
async def stream(request: Request) -> StreamingResponse:
    serial_service = get_service(request)

    async def event_generator():
        last_version = -1
        while True:
            snapshot = serial_service.snapshot()
            if snapshot["version"] != last_version:
                last_version = snapshot["version"]
                yield f"data: {json.dumps(snapshot, ensure_ascii=True)}\n\n"
            else:
                yield ": keep-alive\n\n"

            await asyncio.sleep(0.25)

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@router.get("/analytics")
def analytics(request: Request, user_id: str = Query(default=DEFAULT_USER_ID, min_length=1)) -> dict:
    pipeline = get_pipeline(request)
    if user_id != pipeline.user_id:
        raise HTTPException(status_code=404, detail="Unknown user")
    return pipeline.dashboard()["analytics"]


@router.get("/analytics/aggregation")
def analytics_aggregation(request: Request, user_id: str = Query(default=DEFAULT_USER_ID, min_length=1)) -> dict:
    pipeline = get_pipeline(request)
    if user_id != pipeline.user_id:
        raise HTTPException(status_code=404, detail="Unknown user")
    return pipeline.dashboard()["aggregation"]


@router.get("/model/status")
def model_status(request: Request, user_id: str = Query(default=DEFAULT_USER_ID, min_length=1)) -> dict:
    pipeline = get_pipeline(request)
    if user_id != pipeline.user_id:
        raise HTTPException(status_code=404, detail="Unknown user")
    return {"user_id": user_id, **pipeline.model_service.status(user_id)}


@router.get("/model/latest")
def model_latest(request: Request, user_id: str = Query(default=DEFAULT_USER_ID, min_length=1)) -> dict:
    pipeline = get_pipeline(request)
    if user_id != pipeline.user_id:
        raise HTTPException(status_code=404, detail="Unknown user")
    prediction = pipeline.model_service.predict(user_id, pipeline.repository.latest(user_id))
    if prediction is None:
        raise HTTPException(status_code=404, detail="No readings available yet")
    return prediction


@router.post("/model/train")
def model_train(request: Request, user_id: str = Query(default=DEFAULT_USER_ID, min_length=1)) -> dict:
    pipeline = get_pipeline(request)
    if user_id != pipeline.user_id:
        raise HTTPException(status_code=404, detail="Unknown user")

    readings = pipeline.repository.list_readings(user_id, limit=2000, prefer_mongo=True)
    return pipeline.model_service.train(user_id, readings)


@router.get("/dashboard")
def dashboard(request: Request, user_id: str = Query(default=DEFAULT_USER_ID, min_length=1)) -> dict:
    pipeline = get_pipeline(request)
    if user_id != pipeline.user_id:
        raise HTTPException(status_code=404, detail="Unknown user")
    return pipeline.dashboard()


@router.post("/emergency/alert", response_model=EmergencyAlertResponse)
def emergency_alert(
    request: Request,
    payload: EmergencyAlertRequest,
    user_id: str = Query(default=DEFAULT_USER_ID, min_length=1),
) -> EmergencyAlertResponse:
    pipeline = get_pipeline(request)
    if user_id != pipeline.user_id:
        raise HTTPException(status_code=404, detail="Unknown user")

    alert_service = get_emergency_alert_service(request)
    latest = get_service(request).latest_reading()
    analytics = pipeline.dashboard().get("analytics")

    try:
        result = alert_service.send_alert(
            user_id=user_id,
            reason=payload.reason,
            latest_reading=latest,
            analytics=analytics,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    return EmergencyAlertResponse(**result)
