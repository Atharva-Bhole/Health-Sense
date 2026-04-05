from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Request

from backend.deps import get_pipeline, get_service
from backend.models.schemas import BulkSyntheticReadings, SyntheticReading

router = APIRouter(prefix="/api/testing", tags=["testing"])


@router.post("/ingest")
def ingest(request: Request, payload: SyntheticReading) -> dict:
    pipeline = get_pipeline(request)
    service = get_service(request)

    reading = payload.model_dump()
    if reading.get("received_at") is None:
        reading["received_at"] = datetime.now(timezone.utc).isoformat()

    pipeline.record(reading)
    service.push_reading(reading)
    return {"status": "ok", "reading": reading}


@router.post("/bulk")
def bulk_ingest(request: Request, payload: BulkSyntheticReadings) -> dict:
    pipeline = get_pipeline(request)
    service = get_service(request)

    stored = []
    for reading_model in payload.readings:
        reading = reading_model.model_dump()
        if reading.get("received_at") is None:
            reading["received_at"] = datetime.now(timezone.utc).isoformat()
        pipeline.record(reading)
        service.push_reading(reading)
        stored.append(reading)

    return {"status": "ok", "count": len(stored), "readings": stored}
