from __future__ import annotations

import argparse
import json
import math
import random
import time
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib import error, request


@dataclass
class Reading:
    timestamp_ms: int
    ecg_raw: int
    leads_off: bool
    ir: int
    red: int
    bpm: float
    temperature_c: float
    source: str = "test"
    received_at: str | None = None


class ESP32TestSimulator:
    def __init__(self, base_url: str, user_id: str = "single-user") -> None:
        self.base_url = base_url.rstrip("/")
        self.user_id = user_id
        self._phase = 0.0

    def make_reading(self, moment: datetime, day_scale: float = 1.0) -> Reading:
        self._phase += 0.2
        heart_wave = math.sin(self._phase) * 10
        noise = random.uniform(-3.0, 3.0)
        bpm = max(48.0, min(122.0, 76.0 + heart_wave * day_scale + noise))
        temperature = 36.4 + 0.15 * math.sin(self._phase / 5.0) + random.uniform(-0.05, 0.05)
        ecg = int(820 + 130 * math.sin(self._phase * 3.0) + random.uniform(-40, 40))
        ir = int(50_000 + 2_500 * math.sin(self._phase * 2.0) + random.uniform(-600, 600))
        red = int(48_000 + 2_000 * math.cos(self._phase * 1.7) + random.uniform(-500, 500))
        leads_off = random.random() < 0.03

        return Reading(
            timestamp_ms=int(moment.timestamp() * 1000),
            ecg_raw=ecg,
            leads_off=leads_off,
            ir=ir,
            red=red,
            bpm=round(bpm, 1),
            temperature_c=round(temperature, 2),
            source="simulator",
            received_at=moment.astimezone(timezone.utc).isoformat(),
        )

    def bulk_backfill(self, days: int, samples_per_day: int) -> dict[str, Any]:
        payload = {"readings": []}
        now = datetime.now(timezone.utc).replace(microsecond=0)
        total_samples = max(1, days * samples_per_day)
        for index in range(total_samples):
            offset_minutes = int((index / total_samples) * (days * 24 * 60))
            moment = now - timedelta(minutes=offset_minutes)
            payload["readings"].append(asdict(self.make_reading(moment, day_scale=1.0 + (index % 7) * 0.05)))

        return self._post_json("/api/testing/bulk", payload)

    def wait_for_api(self, timeout_seconds: float = 30.0, interval: float = 0.5) -> None:
        deadline = time.monotonic() + max(0.0, timeout_seconds)
        last_error: str | None = None
        while time.monotonic() <= deadline:
            try:
                payload = self._get_json("/api/health")
                if payload.get("status") == "ok":
                    return
            except RuntimeError as exc:
                last_error = str(exc)

            time.sleep(interval)

        raise RuntimeError(
            "Could not reach backend API at "
            f"{self.base_url}. Start the API first with: `npm run api` (or `python -m uvicorn backend.main:app --reload --port 8000`)."
            + (f" Last error: {last_error}" if last_error else "")
        )

    def live_stream(self, interval: float, count: int | None) -> None:
        index = 0
        while count is None or index < count:
            moment = datetime.now(timezone.utc).replace(microsecond=0)
            reading = asdict(self.make_reading(moment))
            response = self._post_json("/api/testing/ingest", reading)
            dashboard = self._get_json("/api/dashboard?user_id=single-user")

            print(
                json.dumps(
                    {
                        "ingest_status": response.get("status"),
                        "sample_count": dashboard.get("sample_count"),
                        "latest_bpm": dashboard.get("analytics", {}).get("avg_bpm"),
                        "health_score": dashboard.get("analytics", {}).get("health_score"),
                        "aggregation_day": dashboard.get("aggregation", {}).get("latest_bucket", {}),
                    },
                    ensure_ascii=True,
                )
            )

            time.sleep(interval)
            index += 1

    def _post_json(self, path: str, payload: dict[str, Any]) -> dict[str, Any]:
        data = json.dumps(payload).encode("utf-8")
        req = request.Request(
            f"{self.base_url}{path}",
            data=data,
            headers={"Content-Type": "application/json"},
            method="POST",
        )

        try:
            with request.urlopen(req, timeout=30) as response:
                return json.loads(response.read().decode("utf-8"))
        except error.HTTPError as exc:
            raise RuntimeError(f"HTTP {exc.code} calling {path}: {exc.read().decode('utf-8', errors='ignore')}") from exc
        except error.URLError as exc:
            raise RuntimeError(
                f"Connection error calling {path} on {self.base_url}: {exc.reason}. "
                "Ensure the backend API is running."
            ) from exc

    def _get_json(self, path: str) -> dict[str, Any]:
        req = request.Request(f"{self.base_url}{path}", method="GET")
        try:
            with request.urlopen(req, timeout=30) as response:
                return json.loads(response.read().decode("utf-8"))
        except error.HTTPError as exc:
            raise RuntimeError(f"HTTP {exc.code} calling {path}: {exc.read().decode('utf-8', errors='ignore')}") from exc
        except error.URLError as exc:
            raise RuntimeError(
                f"Connection error calling {path} on {self.base_url}: {exc.reason}. "
                "Ensure the backend API is running."
            ) from exc


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Simulate ESP32 live readings and push them into the FastAPI backend.")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000", help="FastAPI base URL")
    parser.add_argument("--user-id", default="single-user", help="Single user id to target")
    parser.add_argument("--mode", choices=["live", "backfill", "hybrid"], default="hybrid")
    parser.add_argument("--days", type=int, default=7, help="Number of days to backfill in bulk mode")
    parser.add_argument("--samples-per-day", type=int, default=24, help="Number of samples per day during backfill")
    parser.add_argument("--interval", type=float, default=0.5, help="Seconds between live samples")
    parser.add_argument("--count", type=int, default=120, help="Number of live samples to send")
    parser.add_argument("--wait-seconds", type=float, default=30.0, help="How long to wait for backend API startup")
    parser.add_argument("--skip-wait", action="store_true", help="Do not wait for API readiness before sending samples")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    simulator = ESP32TestSimulator(base_url=args.base_url, user_id=args.user_id)

    if not args.skip_wait:
        simulator.wait_for_api(timeout_seconds=args.wait_seconds)

    if args.mode in {"backfill", "hybrid"}:
        result = simulator.bulk_backfill(days=args.days, samples_per_day=args.samples_per_day)
        print(json.dumps({"bulk_status": result.get("status"), "bulk_count": result.get("count")}, ensure_ascii=True))

    if args.mode in {"live", "hybrid"}:
        simulator.live_stream(interval=args.interval, count=args.count)


if __name__ == "__main__":
    main()
