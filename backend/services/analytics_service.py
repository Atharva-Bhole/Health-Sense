from __future__ import annotations

from typing import Any


class AnalyticsService:
    def summarize(self, user_id: str, readings: list[dict[str, Any]]) -> dict[str, Any]:
        if not readings:
            return {
                "user_id": user_id,
                "sample_count": 0,
                "latest_received_at": None,
                "duration_seconds": 0.0,
                "avg_bpm": 0.0,
                "min_bpm": 0.0,
                "max_bpm": 0.0,
                "avg_temperature_c": 0.0,
                "min_temperature_c": 0.0,
                "max_temperature_c": 0.0,
                "leadsoff_rate": 0.0,
                "ecg_mean": 0.0,
                "ir_mean": 0.0,
                "red_mean": 0.0,
                "health_score": 0,
                "status": "no-data",
            }

        bpm_values = [float(item.get("bpm", 0.0)) for item in readings]
        temp_values = [float(item.get("temperature_c", 0.0)) for item in readings]
        ecg_values = [float(item.get("ecg_raw", 0.0)) for item in readings]
        ir_values = [float(item.get("ir", 0.0)) for item in readings]
        red_values = [float(item.get("red", 0.0)) for item in readings]
        leadsoff_count = sum(1 for item in readings if bool(item.get("leads_off")))

        timestamps = [int(float(item.get("timestamp_ms", 0))) for item in readings]
        duration_seconds = max(0.0, (max(timestamps) - min(timestamps)) / 1000.0) if len(timestamps) > 1 else 0.0
        anomaly_penalty = min(30, leadsoff_count * 4)
        bpm_span = max(bpm_values) - min(bpm_values) if bpm_values else 0.0
        temp_span = max(temp_values) - min(temp_values) if temp_values else 0.0
        stability_bonus = max(0, 20 - int(bpm_span * 2) - int(temp_span * 12))
        health_score = max(0, min(100, int(100 - anomaly_penalty + stability_bonus)))

        latest_entry = readings[-1]

        return {
            "user_id": user_id,
            "sample_count": len(readings),
            "latest_received_at": latest_entry.get("received_at"),
            "duration_seconds": round(duration_seconds, 2),
            "avg_bpm": round(sum(bpm_values) / len(bpm_values), 2),
            "min_bpm": round(min(bpm_values), 2),
            "max_bpm": round(max(bpm_values), 2),
            "avg_temperature_c": round(sum(temp_values) / len(temp_values), 2),
            "min_temperature_c": round(min(temp_values), 2),
            "max_temperature_c": round(max(temp_values), 2),
            "leadsoff_rate": round(leadsoff_count / len(readings), 4),
            "ecg_mean": round(sum(ecg_values) / len(ecg_values), 2),
            "ir_mean": round(sum(ir_values) / len(ir_values), 2),
            "red_mean": round(sum(red_values) / len(red_values), 2),
            "health_score": health_score,
            "status": "stable" if health_score >= 70 else "watch",
        }
