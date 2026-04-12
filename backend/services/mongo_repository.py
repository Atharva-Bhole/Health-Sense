from __future__ import annotations

import logging
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timezone
from queue import Empty, Queue
from typing import Any

try:
    from pymongo import MongoClient
except Exception:
    MongoClient = None

try:
    from bson import ObjectId
except Exception:
    ObjectId = None


Reading = dict[str, Any]
logger = logging.getLogger(__name__)


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _json_safe(value: Any) -> Any:
    if ObjectId is not None and isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, dict):
        return {str(k): _json_safe(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_json_safe(item) for item in value]
    if isinstance(value, tuple):
        return [_json_safe(item) for item in value]
    return value


class ReadingRepository:
    def __init__(self, mongo_uri: str | None, db_name: str = "smart_health_checkup") -> None:
        self._lock = threading.Lock()
        self._memory: dict[str, deque[Reading]] = defaultdict(lambda: deque(maxlen=5000))
        self._latest: dict[str, Reading] = {}
        self._queue: Queue[Reading] = Queue()
        self._stop_event = threading.Event()
        self._worker = threading.Thread(target=self._worker_loop, daemon=True)
        self._mongo_enabled = False
        self._mongo_failed = False
        self._collection = None

        if mongo_uri and MongoClient is not None:
            try:
                client = MongoClient(mongo_uri, serverSelectionTimeoutMS=1500)
                client.admin.command("ping")
                self._collection = client[db_name]["readings"]
                self._collection.create_index([("user_id", 1), ("received_at", -1)])
                self._mongo_enabled = True
                logger.info("MongoDB connected for readings persistence")
            except Exception:
                self._mongo_enabled = False
                self._mongo_failed = True
                logger.exception("MongoDB connection failed; falling back to in-memory storage")

        self._worker.start()

    def record(self, user_id: str, reading: Reading) -> None:
        document = _json_safe(dict(reading))
        document["user_id"] = user_id
        document["persisted_at"] = _utc_now()

        with self._lock:
            self._memory[user_id].append(document)
            self._latest[user_id] = document

        if self._mongo_enabled and not self._mongo_failed:
            self._queue.put(document)

    def latest(self, user_id: str) -> Reading | None:
        with self._lock:
            latest_document = self._latest.get(user_id)
            return _json_safe(dict(latest_document)) if latest_document is not None else None

    def list_readings(self, user_id: str, limit: int = 1000, prefer_mongo: bool = True) -> list[Reading]:
        if prefer_mongo and self._mongo_enabled and not self._mongo_failed and self._collection is not None:
            try:
                cursor = self._collection.find({"user_id": user_id}).sort("timestamp_ms", -1).limit(limit)
                documents = [_json_safe(dict(item)) for item in cursor]
                documents.reverse()
                if documents:
                    return documents
            except Exception:
                self._mongo_failed = True
                logger.exception("MongoDB read failed; switching to in-memory fallback")

        with self._lock:
            return [_json_safe(dict(item)) for item in list(self._memory[user_id])[-limit:]]

    def stop(self) -> None:
        self._stop_event.set()
        if self._worker.is_alive():
            self._worker.join(timeout=2)

    def _worker_loop(self) -> None:
        batch: list[Reading] = []
        last_flush = time.monotonic()

        while not self._stop_event.is_set() or not self._queue.empty() or batch:
            try:
                item = self._queue.get(timeout=0.5)
                batch.append(item)
            except Empty:
                pass

            should_flush = bool(batch) and (len(batch) >= 50 or time.monotonic() - last_flush >= 1.0 or (self._stop_event.is_set() and not self._queue.qsize()))
            if not should_flush:
                continue

            if self._collection is not None and self._mongo_enabled and not self._mongo_failed:
                try:
                    self._collection.insert_many(batch, ordered=False)
                except Exception:
                    self._mongo_failed = True
                    logger.exception("MongoDB write failed; switching to in-memory fallback")

            batch.clear()
            last_flush = time.monotonic()
