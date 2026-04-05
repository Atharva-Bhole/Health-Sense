from __future__ import annotations

import math
import threading
from dataclasses import dataclass
from typing import Any

try:
    import numpy as np
except Exception:
    np = None

try:
    from sklearn.ensemble import IsolationForest
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import StandardScaler
except Exception:
    IsolationForest = None
    Pipeline = None
    StandardScaler = None


@dataclass
class ModelStatus:
    trained: bool
    sample_count: int
    trained_at: str | None
    model_reference: str
    mode: str


class ModelService:
    def __init__(self) -> None:
        self._models: dict[str, Any] = {}
        self._status: dict[str, ModelStatus] = {}
        self._locks: dict[str, threading.Lock] = {}

    def status(self, user_id: str) -> dict[str, Any]:
        model_status = self._status.get(user_id)
        if model_status is None:
            return {
                "user_id": user_id,
                "trained": False,
                "sample_count": 0,
                "trained_at": None,
                "model_reference": "in-memory",
                "mode": "heuristic",
            }

        return {
            "user_id": user_id,
            "trained": model_status.trained,
            "sample_count": model_status.sample_count,
            "trained_at": model_status.trained_at,
            "model_reference": model_status.model_reference,
            "mode": model_status.mode,
        }

    def train(self, user_id: str, readings: list[dict[str, Any]]) -> dict[str, Any]:
        if len(readings) < 20:
            status = ModelStatus(False, len(readings), None, "in-memory", "insufficient-data")
            self._status[user_id] = status
            return self.status(user_id)

        lock = self._locks.setdefault(user_id, threading.Lock())
        with lock:
            model = self._fit_model(readings)
            if model is None:
                status = ModelStatus(False, len(readings), None, "in-memory", "heuristic")
                self._status[user_id] = status
                return self.status(user_id)

            self._models[user_id] = model
            trained_at = self._utc_now()
            self._status[user_id] = ModelStatus(True, len(readings), trained_at, "in-memory", "isolation-forest")
            return self.status(user_id)

    def load(self, user_id: str) -> None:
        return

    def predict(self, user_id: str, reading: dict[str, Any] | None) -> dict[str, Any] | None:
        if reading is None:
            return None

        model = self._models.get(user_id)
        features = self._feature_vector(reading)

        if model is not None and IsolationForest is not None:
            try:
                values = self._as_matrix([features])
                anomaly_flag = int(model.predict(values)[0])
                score = float(model.decision_function(values)[0])
                return {
                    "user_id": user_id,
                    "anomaly": anomaly_flag == -1,
                    "risk_score": round(self._risk_from_score(score), 3),
                    "model_mode": "isolation-forest",
                    "details": {"decision_score": round(score, 4)},
                }
            except Exception:
                pass

        return {
            "user_id": user_id,
            "anomaly": self._heuristic_anomaly(reading),
            "risk_score": round(self._heuristic_risk(reading), 3),
            "model_mode": "heuristic",
            "details": {},
        }

    def schedule_train(self, user_id: str, readings: list[dict[str, Any]]) -> None:
        if len(readings) < 20:
            return

        lock = self._locks.setdefault(user_id, threading.Lock())
        if lock.locked():
            return

        threading.Thread(target=self.train, args=(user_id, readings), daemon=True).start()

    def _fit_model(self, readings: list[dict[str, Any]]) -> Any | None:
        if IsolationForest is None or Pipeline is None or StandardScaler is None or np is None:
            return None

        matrix = self._as_matrix([self._feature_vector(item) for item in readings])
        pipeline = Pipeline(
            [
                ("scaler", StandardScaler()),
                ("model", IsolationForest(n_estimators=120, contamination=0.08, random_state=42)),
            ]
        )
        pipeline.fit(matrix)
        return pipeline

    def _feature_vector(self, reading: dict[str, Any]) -> list[float]:
        ecg = float(reading.get("ecg_raw", 0.0))
        ir = float(reading.get("ir", 0.0))
        red = float(reading.get("red", 0.0))
        bpm = float(reading.get("bpm", 0.0))
        temperature = float(reading.get("temperature_c", 0.0))
        leads_off = 1.0 if bool(reading.get("leads_off")) else 0.0
        ir_safe = ir if abs(ir) > 1e-6 else 1.0
        red_safe = red if abs(red) > 1e-6 else 1.0
        return [ecg, ir, red, bpm, temperature, leads_off, ecg / ir_safe, red / ir_safe, bpm * temperature / red_safe]

    def _as_matrix(self, rows: list[list[float]]) -> Any:
        if np is None:
            return rows
        return np.asarray(rows, dtype=float)

    def _risk_from_score(self, score: float) -> float:
        normalized = 1.0 / (1.0 + math.exp(score * 4.0))
        return min(1.0, max(0.0, normalized))

    def _heuristic_anomaly(self, reading: dict[str, Any]) -> bool:
        return bool(reading.get("leads_off")) or float(reading.get("bpm", 0.0)) < 40 or float(reading.get("bpm", 0.0)) > 140

    def _heuristic_risk(self, reading: dict[str, Any]) -> float:
        bpm = float(reading.get("bpm", 0.0))
        temperature = float(reading.get("temperature_c", 0.0))
        leads_off = bool(reading.get("leads_off"))
        penalty = 0.0
        if leads_off:
            penalty += 0.45
        if bpm < 50 or bpm > 110:
            penalty += 0.25
        if temperature < 35.5 or temperature > 37.8:
            penalty += 0.2
        return min(1.0, penalty)

    def _utc_now(self) -> str:
        from datetime import datetime, timezone

        return datetime.now(timezone.utc).isoformat()
