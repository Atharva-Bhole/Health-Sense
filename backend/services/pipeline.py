from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from backend.services.aggregation_service import AggregationService
from backend.services.analytics_service import AnalyticsService
from backend.services.anomaly_warning_service import AnomalyWarningService
from backend.services.model_service import ModelService
from backend.services.mongo_repository import ReadingRepository


class DataPipeline:
    def __init__(
        self,
        repository: ReadingRepository,
        analytics: AnalyticsService,
        aggregation: AggregationService,
        model_service: ModelService,
        user_id: str,
        anomaly_warning_service: AnomalyWarningService | None = None,
        anomaly_warning_seconds: float = 35.0,
    ) -> None:
        self.repository = repository
        self.analytics = analytics
        self.aggregation = aggregation
        self.model_service = model_service
        self.user_id = user_id
        self.anomaly_warning_service = anomaly_warning_service
        self.anomaly_warning_seconds = max(1.0, float(anomaly_warning_seconds))
        self._ingest_count = 0
        self._anomaly_started_at: datetime | None = None
        self._anomaly_warning_sent = False

    def record(self, reading: dict[str, Any]) -> None:
        self.repository.record(self.user_id, reading)
        self._ingest_count += 1

        prediction = self.model_service.predict(self.user_id, reading)
        self._handle_anomaly_warning(reading, prediction)

        if self._ingest_count % 40 == 0:
            recent = self.repository.list_readings(self.user_id, limit=1500, prefer_mongo=True)
            self.model_service.schedule_train(self.user_id, recent)

    def _handle_anomaly_warning(self, reading: dict[str, Any], prediction: dict[str, Any] | None) -> None:
        if self.anomaly_warning_service is None or prediction is None:
            return

        is_anomaly = bool(prediction.get("anomaly", False))

        if not is_anomaly:
            self._anomaly_started_at = None
            self._anomaly_warning_sent = False
            return

        now = datetime.now(timezone.utc)
        if self._anomaly_started_at is None:
            self._anomaly_started_at = now
            self._anomaly_warning_sent = False
            return

        elapsed = (now - self._anomaly_started_at).total_seconds()
        if elapsed < self.anomaly_warning_seconds or self._anomaly_warning_sent:
            return

        try:
            self.anomaly_warning_service.send_warning(
                user_id=self.user_id,
                duration_seconds=elapsed,
                latest_reading=reading,
                prediction=prediction,
            )
            self._anomaly_warning_sent = True
        except Exception:
            return

    def dashboard(self) -> dict[str, Any]:
        readings = self.repository.list_readings(self.user_id, limit=2000, prefer_mongo=True)
        latest = self.repository.latest(self.user_id)
        analytics = self.analytics.summarize(self.user_id, readings)
        aggregation = self.aggregation.summarize(readings, days=7)

        current_status = self.model_service.status(self.user_id)
        if len(readings) >= 20 and not bool(current_status.get("trained", False)):
            self.model_service.schedule_train(self.user_id, readings)

        model_status = self.model_service.status(self.user_id)
        prediction = self.model_service.predict(self.user_id, latest)
        return {
            "user_id": self.user_id,
            "analytics": analytics,
            "aggregation": aggregation,
            "model": model_status,
            "prediction": prediction,
            "latest": latest,
            "sample_count": len(readings),
        }
