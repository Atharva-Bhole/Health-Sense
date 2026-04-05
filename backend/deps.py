from __future__ import annotations

from fastapi import Request


def get_service(request: Request):
    service = getattr(request.app.state, "serial_service", None)
    if service is None:
        raise RuntimeError("Serial service is not available")
    return service


def get_pipeline(request: Request):
    pipeline = getattr(request.app.state, "data_pipeline", None)
    if pipeline is None:
        raise RuntimeError("Data pipeline is not available")
    return pipeline


def get_emergency_alert_service(request: Request):
    service = getattr(request.app.state, "emergency_alert_service", None)
    if service is None:
        raise RuntimeError("Emergency alert service is not available")
    return service
