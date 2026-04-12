from __future__ import annotations

import os
import sys
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

if __package__ in {None, ""}:
    project_root = Path(__file__).resolve().parent.parent
    if str(project_root) not in sys.path:
        sys.path.insert(0, str(project_root))

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.models.schemas import ConnectRequest, DashboardSnapshot, DisconnectResponse
from backend.routers.data_router import router as data_router
from backend.routers.testing_router import router as testing_router
from backend.services.aggregation_service import AggregationService
from backend.services.analytics_service import AnalyticsService
from backend.services.anomaly_warning_service import AnomalyWarningService
from backend.services.emergency_alert_service import EmergencyAlertService
from backend.services.model_service import ModelService
from backend.services.mongo_repository import ReadingRepository
from backend.services.pipeline import DataPipeline
from backend.serial_service import SerialStreamService
from backend.services.report_service import router as report_router

logger = logging.getLogger(__name__)
backend_dir = Path(__file__).resolve().parent
load_dotenv(backend_dir / ".env")
DEFAULT_USER_ID = os.getenv("DEFAULT_USER_ID", "single-user")


@asynccontextmanager
async def lifespan(app: FastAPI):
    mongo_uri = os.getenv("MONGODB_URI")
    repository = ReadingRepository(mongo_uri=mongo_uri, db_name=os.getenv("MONGODB_DB", "smart_health_checkup"))
    if mongo_uri:
        logger.info("MONGODB_URI detected; MongoDB persistence path enabled")
    else:
        logger.warning("MONGODB_URI not found; running with in-memory storage only")
    analytics = AnalyticsService()
    aggregation = AggregationService()
    model_service = ModelService()
    emergency_alert_service = EmergencyAlertService()
    anomaly_warning_service = AnomalyWarningService()
    pipeline = DataPipeline(
        repository=repository,
        analytics=analytics,
        aggregation=aggregation,
        model_service=model_service,
        user_id=DEFAULT_USER_ID,
        anomaly_warning_service=anomaly_warning_service,
        anomaly_warning_seconds=float(os.getenv("ANOMALY_WARNING_SECONDS", "35")),
    )
    service = SerialStreamService(history_size=400, reading_sink=pipeline.record)

    app.state.serial_service = service
    app.state.data_pipeline = pipeline
    app.state.reading_repository = repository
    app.state.analytics_service = analytics
    app.state.aggregation_service = aggregation
    app.state.model_service = model_service
    app.state.emergency_alert_service = emergency_alert_service
    app.state.anomaly_warning_service = anomaly_warning_service

    serial_port = os.getenv("SERIAL_PORT")
    baud_rate = int(os.getenv("SERIAL_BAUD_RATE", "2000000"))

    if serial_port:
        try:
            service.connect(serial_port, baud_rate)
        except Exception:
            service.start_mock()
    else:
        service.start_mock()

    yield

    service.stop()
    repository.stop()


app = FastAPI(title="ESP32 Health Stream API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(data_router)
app.include_router(testing_router)
app.include_router(report_router)


