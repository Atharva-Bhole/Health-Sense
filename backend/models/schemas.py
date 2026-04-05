from __future__ import annotations

from pydantic import BaseModel, Field


class ConnectRequest(BaseModel):
    port: str = Field(..., min_length=1)
    baud_rate: int = Field(default=2_000_000, ge=9600)


class DisconnectResponse(BaseModel):
    connected: bool
    mode: str


class ReadingDocument(BaseModel):
    user_id: str
    timestamp_ms: int
    ecg_raw: int
    leads_off: bool
    ir: int
    red: int
    bpm: float
    temperature_c: float
    source: str
    received_at: str
    persisted_at: str | None = None


class DashboardSnapshot(BaseModel):
    user_id: str
    analytics: dict
    aggregation: dict
    model: dict
    prediction: dict | None
    latest: dict | None
    sample_count: int


class SyntheticReading(BaseModel):
    timestamp_ms: int
    ecg_raw: int
    leads_off: bool
    ir: int
    red: int
    bpm: float
    temperature_c: float
    source: str = "test"
    received_at: str | None = None


class BulkSyntheticReadings(BaseModel):
    readings: list[SyntheticReading]


class EmergencyAlertRequest(BaseModel):
    reason: str = Field(default="Manual emergency trigger from dashboard", min_length=1)


class EmergencyAlertResponse(BaseModel):
    sent: bool
    recipient: str
    sent_at: str
    subject: str
