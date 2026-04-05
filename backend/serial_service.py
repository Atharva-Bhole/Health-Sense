from __future__ import annotations

import random
import threading
import time
from collections import deque
from datetime import datetime, timezone
from typing import Any, Callable

try:
    import serial
    from serial.tools import list_ports
except Exception:
    serial = None
    list_ports = None


Reading = dict[str, Any]


class SerialStreamService:
    def __init__(self, history_size: int = 400, reading_sink: Callable[[Reading], None] | None = None) -> None:
        self._history: deque[Reading] = deque(maxlen=history_size)
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._serial = None
        self._mode: str = "idle"
        self._connected = False
        self._port: str | None = None
        self._baud_rate = 2_000_000
        self._version = 0
        self._mock_phase = 0.0
        self._reading_sink = reading_sink

    def set_reading_sink(self, reading_sink: Callable[[Reading], None] | None) -> None:
        self._reading_sink = reading_sink

    def connect(self, port: str, baud_rate: int) -> None:
        if serial is None:
            raise RuntimeError("pyserial is required for real device connections")

        self.stop()
        serial_port = serial.Serial(port=port, baudrate=baud_rate, timeout=1)
        self._serial = serial_port
        self._mode = "serial"
        self._connected = True
        self._port = port
        self._baud_rate = baud_rate
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._serial_loop, daemon=True)
        self._thread.start()

    def start_mock(self) -> None:
        self.stop()
        self._mode = "mock"
        self._connected = True
        self._port = None
        self._baud_rate = 0
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._mock_loop, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()

        if self._serial is not None:
            try:
                self._serial.close()
            finally:
                self._serial = None

        if self._thread is not None and self._thread.is_alive():
            self._thread.join(timeout=1)

        self._thread = None
        self._connected = False
        self._mode = "idle"

    def available_ports(self) -> list[dict[str, str]]:
        if list_ports is None:
            return []

        ports: list[dict[str, str]] = []
        for port in list_ports.comports():
            ports.append(
                {
                    "device": port.device,
                    "description": port.description,
                    "hwid": port.hwid,
                }
            )
        return ports

    def latest_reading(self) -> Reading | None:
        with self._lock:
            if not self._history:
                return None
            return dict(self._history[-1])

    def push_reading(self, reading: Reading) -> None:
        self._store(dict(reading))

    def history(self, limit: int = 120) -> list[Reading]:
        with self._lock:
            if limit <= 0:
                return []
            return [dict(item) for item in list(self._history)[-limit:]]

    def snapshot(self) -> dict[str, Any]:
        latest = self.latest_reading()
        return {
            "connected": self._connected,
            "mode": self._mode,
            "port": self._port,
            "baud_rate": self._baud_rate,
            "version": self._version,
            "latest": latest,
            "history_size": len(self._history),
            "available_ports": self.available_ports(),
        }

    def _store(self, reading: Reading) -> None:
        with self._lock:
            self._history.append(reading)
            self._version += 1

        if self._reading_sink is not None:
            try:
                self._reading_sink(dict(reading))
            except Exception:
                pass

    def _serial_loop(self) -> None:
        assert self._serial is not None

        while not self._stop_event.is_set():
            try:
                raw = self._serial.readline()
            except Exception:
                break

            if not raw:
                continue

            try:
                decoded = raw.decode("utf-8", errors="ignore").strip()
            except Exception:
                continue

            reading = self._parse_csv_line(decoded, source="serial")
            if reading is not None:
                self._store(reading)

        self._connected = False
        self._mode = "idle"

    def _mock_loop(self) -> None:
        while not self._stop_event.is_set():
            self._mock_phase += 0.25
            timestamp_ms = int(time.time() * 1000)
            ecg = int(820 + 120 * random.random() + 100 * (1 if int(self._mock_phase) % 6 else 2))
            leads_off = False
            ir = int(50_000 + 6_000 * random.random())
            red = int(48_000 + 5_500 * random.random())
            bpm = round(74 + 4 * random.random(), 1)
            temperature = round(36.5 + 0.3 * random.random(), 2)

            self._store(
                {
                    "timestamp_ms": timestamp_ms,
                    "ecg_raw": ecg,
                    "leads_off": leads_off,
                    "ir": ir,
                    "red": red,
                    "bpm": bpm,
                    "temperature_c": temperature,
                    "source": "mock",
                    "received_at": datetime.now(timezone.utc).isoformat(),
                }
            )
            time.sleep(0.25)

        self._connected = False
        self._mode = "idle"

    def _parse_csv_line(self, line: str, source: str) -> Reading | None:
        parts = [item.strip() for item in line.split(",")]
        if len(parts) < 7:
            return None

        try:
            timestamp_ms = int(float(parts[0]))
            ecg_raw = int(float(parts[1]))
            leads_off = parts[2].lower() in {"1", "true", "high", "yes"}
            ir = int(float(parts[3]))
            red = int(float(parts[4]))
            bpm = float(parts[5])
            temperature = float(parts[6])
        except ValueError:
            return None

        return {
            "timestamp_ms": timestamp_ms,
            "ecg_raw": ecg_raw,
            "leads_off": leads_off,
            "ir": ir,
            "red": red,
            "bpm": round(bpm, 1),
            "temperature_c": round(temperature, 2),
            "source": source,
            "received_at": datetime.now(timezone.utc).isoformat(),
        }
