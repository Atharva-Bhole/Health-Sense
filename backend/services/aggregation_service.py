from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any


class AggregationService:
    def summarize(self, readings: list[dict[str, Any]], days: int = 7) -> dict[str, Any]:
        daily = self._daily_summary(readings, days=days)
        hourly = self._hourly_summary(readings, hours=24)
        return {
            "window_days": days,
            "daily": daily,
            "hourly": hourly,
            "latest_bucket": daily[-1] if daily else None,
        }

    def _daily_summary(self, readings: list[dict[str, Any]], days: int) -> list[dict[str, Any]]:
        today = datetime.now(timezone.utc).date()
        buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)

        for reading in readings:
            reading_date = self._reading_datetime(reading).date()
            if (today - reading_date).days <= days - 1:
                buckets[reading_date.isoformat()].append(reading)

        series: list[dict[str, Any]] = []
        for offset in range(days - 1, -1, -1):
            day = today - timedelta(days=offset)
            day_key = day.isoformat()
            series.append(self._bucket_stats(day_key, buckets.get(day_key, []), period_label="day"))
        return series

    def _hourly_summary(self, readings: list[dict[str, Any]], hours: int) -> list[dict[str, Any]]:
        cutoff = datetime.now(timezone.utc) - timedelta(hours=hours - 1)
        buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)

        for reading in readings:
            reading_dt = self._reading_datetime(reading)
            if reading_dt >= cutoff:
                hour_key = reading_dt.replace(minute=0, second=0, microsecond=0).isoformat()
                buckets[hour_key].append(reading)

        series: list[dict[str, Any]] = []
        for offset in range(hours - 1, -1, -1):
            hour_dt = (datetime.now(timezone.utc) - timedelta(hours=offset)).replace(minute=0, second=0, microsecond=0)
            hour_key = hour_dt.isoformat()
            series.append(self._bucket_stats(hour_key, buckets.get(hour_key, []), period_label="hour"))
        return series

    def _bucket_stats(self, bucket_key: str, readings: list[dict[str, Any]], period_label: str) -> dict[str, Any]:
        if not readings:
            return {
                "bucket": bucket_key,
                "period": period_label,
                "sample_count": 0,
                "avg_bpm": 0.0,
                "avg_temperature_c": 0.0,
                "leadsoff_rate": 0.0,
                "health_score": 0,
                "status": "no-data",
            }

        bpm_values = [float(item.get("bpm", 0.0)) for item in readings]
        temp_values = [float(item.get("temperature_c", 0.0)) for item in readings]
        leadsoff_count = sum(1 for item in readings if bool(item.get("leads_off")))
        health_score = max(0, min(100, int(100 - min(30, leadsoff_count * 5))))

        return {
            "bucket": bucket_key,
            "period": period_label,
            "sample_count": len(readings),
            "avg_bpm": round(sum(bpm_values) / len(bpm_values), 2),
            "avg_temperature_c": round(sum(temp_values) / len(temp_values), 2),
            "leadsoff_rate": round(leadsoff_count / len(readings), 4),
            "health_score": health_score,
            "status": "stable" if health_score >= 70 else "watch",
        }

    def _reading_datetime(self, reading: dict[str, Any]) -> datetime:
        received_at = reading.get("received_at")
        if isinstance(received_at, str):
            try:
                return datetime.fromisoformat(received_at.replace("Z", "+00:00"))
            except ValueError:
                pass

        timestamp_ms = int(float(reading.get("timestamp_ms", 0)))
        return datetime.fromtimestamp(timestamp_ms / 1000.0, tz=timezone.utc)
