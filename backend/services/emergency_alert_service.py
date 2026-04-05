from __future__ import annotations

import os
import smtplib
from datetime import datetime, timezone
from email.message import EmailMessage
from typing import Any


class EmergencyAlertService:
    def __init__(
        self,
        *,
        sender_email: str | None = None,
        app_password: str | None = None,
        recipient_email: str | None = None,
        smtp_host: str = "smtp.gmail.com",
        smtp_port: int = 465,
    ) -> None:
        self.sender_email = (sender_email or os.getenv("ALERT_GMAIL_EMAIL") or "").strip()
        self.app_password = (app_password or os.getenv("ALERT_GMAIL_APP_PASSWORD") or "").strip()
        self.recipient_email = (recipient_email or os.getenv("ALERT_TO_EMAIL") or "hardcoded.receiver@example.com").strip()
        self.smtp_host = smtp_host
        self.smtp_port = smtp_port

    def _validate(self) -> None:
        if not self.sender_email:
            raise RuntimeError("ALERT_GMAIL_EMAIL is not configured")
        if not self.app_password:
            raise RuntimeError("ALERT_GMAIL_APP_PASSWORD is not configured")
        if not self.recipient_email:
            raise RuntimeError("ALERT_TO_EMAIL is not configured")

    def send_alert(
        self,
        *,
        user_id: str,
        reason: str,
        latest_reading: dict[str, Any] | None,
        analytics: dict[str, Any] | None,
    ) -> dict[str, Any]:
        self._validate()

        now = datetime.now(timezone.utc).isoformat()
        subject = f"Emergency Alert | Smart Health Checkup | {user_id}"

        latest_block = "No latest reading available"
        if latest_reading:
            latest_block = (
                f"BPM: {latest_reading.get('bpm', 'n/a')}\n"
                f"Temperature (C): {latest_reading.get('temperature_c', 'n/a')}\n"
                f"ECG: {latest_reading.get('ecg_raw', 'n/a')}\n"
                f"Leads Off: {latest_reading.get('leads_off', 'n/a')}\n"
                f"Source: {latest_reading.get('source', 'n/a')}\n"
                f"Received At: {latest_reading.get('received_at', 'n/a')}"
            )

        analytics_block = "No analytics available"
        if analytics:
            analytics_block = (
                f"Health Score: {analytics.get('health_score', 'n/a')}\n"
                f"Status: {analytics.get('status', 'n/a')}\n"
                f"Avg BPM: {analytics.get('avg_bpm', 'n/a')}\n"
                f"Avg Temperature (C): {analytics.get('avg_temperature_c', 'n/a')}"
            )

        body = (
            "Emergency alert was triggered from Smart Health Checkup dashboard.\n\n"
            f"User ID: {user_id}\n"
            f"Triggered At (UTC): {now}\n"
            f"Reason: {reason}\n\n"
            "Latest Reading:\n"
            f"{latest_block}\n\n"
            "Analytics Snapshot:\n"
            f"{analytics_block}\n"
        )

        message = EmailMessage()
        message["From"] = self.sender_email
        message["To"] = self.recipient_email
        message["Subject"] = subject
        message.set_content(body)

        try:
            with smtplib.SMTP_SSL(self.smtp_host, self.smtp_port) as smtp:
                smtp.login(self.sender_email, self.app_password)
                smtp.send_message(message)
        except Exception as exc:
            raise RuntimeError(f"Failed to send emergency email: {exc}") from exc

        return {
            "sent": True,
            "recipient": self.recipient_email,
            "sent_at": now,
            "subject": subject,
        }
