from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, Request
import logging
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
import ollama
from backend.prompts import GENERATE_REPORT_PROMPT

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/reports", tags=["reports"])


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    text = (raw_text or "").strip()
    if not text:
        raise ValueError("Empty model output")

    # Handle fenced blocks like ```json ... ```
    if text.startswith("```"):
        text = text.strip("`")
        if text.lower().startswith("json"):
            text = text[4:].strip()

    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass

    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("No JSON object found in model output")

    snippet = text[start : end + 1]
    parsed = json.loads(snippet)
    if not isinstance(parsed, dict):
        raise ValueError("Parsed model output is not a JSON object")
    return parsed


def _safe_list(value: Any) -> list[Any]:
    if isinstance(value, list):
        return value
    return []


def _fallback_structured_report(telemetry: dict[str, Any]) -> dict[str, Any]:
    analytics = telemetry.get("analytics", {}) if isinstance(telemetry.get("analytics"), dict) else {}
    trends = telemetry.get("compact_trends", {}) if isinstance(telemetry.get("compact_trends"), dict) else {}
    latest = telemetry.get("latest_reading", {}) if isinstance(telemetry.get("latest_reading"), dict) else {}

    avg_bpm = float(analytics.get("avg_bpm", 0.0) or 0.0)
    avg_temp = float(analytics.get("avg_temperature_c", 0.0) or 0.0)
    leadsoff_rate = float(analytics.get("leadsoff_rate", 0.0) or 0.0)
    health_score = int(analytics.get("health_score", 0) or 0)
    bpm_delta = float(trends.get("bpm_delta", 0.0) or 0.0)
    temp_delta = float(trends.get("temp_delta", 0.0) or 0.0)

    anomalies: list[dict[str, str]] = []
    if avg_bpm < 50 or avg_bpm > 110:
        anomalies.append(
            {
                "metric": "Average Heart Rate",
                "recorded_value": f"{avg_bpm:.2f} bpm",
                "clinical_explanation": "Average heart rate falls outside typical resting range.",
            }
        )
    if avg_temp < 35.5 or avg_temp > 37.8:
        anomalies.append(
            {
                "metric": "Average Body Temperature",
                "recorded_value": f"{avg_temp:.2f} C",
                "clinical_explanation": "Average temperature is outside common physiological range.",
            }
        )
    if leadsoff_rate > 0.1:
        anomalies.append(
            {
                "metric": "Lead-off Rate",
                "recorded_value": f"{leadsoff_rate * 100:.1f}%",
                "clinical_explanation": "Frequent lead-off events may reduce signal reliability.",
            }
        )

    risk_score = max(0, min(100, 100 - health_score))
    if risk_score >= 70:
        health_status = "Immediate Medical Attention"
        follow_up_urgency = "Immediate"
    elif risk_score >= 50:
        health_status = "Elevated Risk"
        follow_up_urgency = "Within 24 hours"
    elif risk_score >= 25:
        health_status = "Monitor Closely"
        follow_up_urgency = "Within 1 week"
    else:
        health_status = "Normal"
        follow_up_urgency = "Routine"

    trend_dir = "stable"
    if bpm_delta > 3 or temp_delta > 0.2:
        trend_dir = "slightly worsening"
    elif bpm_delta < -3 and temp_delta <= 0.0:
        trend_dir = "improving"

    return {
        "health_status": health_status,
        "risk_score_0_to_100": risk_score,
        "clinical_summary": (
            f"Telemetry summary is based on {telemetry.get('sample_count', 0)} samples. "
            f"Average heart rate is {avg_bpm:.2f} bpm and average temperature is {avg_temp:.2f} C. "
            f"Overall profile is classified as {health_status.lower()}."
        ),
        "trend_analysis": (
            f"Recent trend appears {trend_dir}. BPM delta is {bpm_delta:.2f} and temperature delta is {temp_delta:.2f}. "
            "Interpret trend with caution if lead-off frequency is elevated."
        ),
        "anomalies_detected": anomalies,
        "key_insights": [
            f"Latest BPM: {latest.get('bpm', 'n/a')}",
            f"Latest temperature: {latest.get('temperature_c', 'n/a')} C",
            f"Lead-off rate: {leadsoff_rate * 100:.1f}%",
        ],
        "recommendations": [
            "Continue monitoring over the next 24 hours for trend consistency.",
            "Ensure sensor leads maintain proper skin contact during measurements.",
            "Seek clinician review if symptoms appear or risk category remains elevated.",
        ],
        "follow_up_urgency": follow_up_urgency,
        "data_quality_notes": [
            "Auto-generated fallback report was used because model output was not valid JSON.",
            "Interpretation is based only on available telemetry fields.",
        ],
    }


def _compute_compact_trends(readings: list[dict[str, Any]]) -> dict[str, Any]:
    if not readings:
        return {
            "recent_window_size": 0,
            "previous_window_size": 0,
            "recent_avg_bpm": 0.0,
            "previous_avg_bpm": 0.0,
            "bpm_delta": 0.0,
            "recent_avg_temp_c": 0.0,
            "previous_avg_temp_c": 0.0,
            "temp_delta": 0.0,
        }

    window = min(30, max(10, len(readings) // 4))
    recent = readings[-window:]
    previous = readings[-(2 * window) : -window] if len(readings) >= 2 * window else readings[:-window]

    def _avg(items: list[dict[str, Any]], key: str) -> float:
        if not items:
            return 0.0
        values = [float(item.get(key, 0.0)) for item in items]
        return round(sum(values) / len(values), 3)

    recent_bpm = _avg(recent, "bpm")
    prev_bpm = _avg(previous, "bpm")
    recent_temp = _avg(recent, "temperature_c")
    prev_temp = _avg(previous, "temperature_c")

    return {
        "recent_window_size": len(recent),
        "previous_window_size": len(previous),
        "recent_avg_bpm": recent_bpm,
        "previous_avg_bpm": prev_bpm,
        "bpm_delta": round(recent_bpm - prev_bpm, 3),
        "recent_avg_temp_c": recent_temp,
        "previous_avg_temp_c": prev_temp,
        "temp_delta": round(recent_temp - prev_temp, 3),
    }


def _compact_bucket(bucket: dict[str, Any] | None) -> dict[str, Any] | None:
    if not isinstance(bucket, dict):
        return None
    return {
        "bucket": bucket.get("bucket"),
        "sample_count": bucket.get("sample_count"),
        "avg_bpm": bucket.get("avg_bpm"),
        "avg_temperature_c": bucket.get("avg_temperature_c"),
        "leadsoff_rate": bucket.get("leadsoff_rate"),
        "health_score": bucket.get("health_score"),
        "status": bucket.get("status"),
    }


def _build_llm_payload(full_payload: dict[str, Any]) -> dict[str, Any]:
    analytics = full_payload.get("analytics", {}) if isinstance(full_payload.get("analytics"), dict) else {}
    latest = full_payload.get("latest_reading", {}) if isinstance(full_payload.get("latest_reading"), dict) else {}
    aggregation = full_payload.get("aggregation", {}) if isinstance(full_payload.get("aggregation"), dict) else {}

    daily = aggregation.get("daily", []) if isinstance(aggregation.get("daily"), list) else []
    hourly = aggregation.get("hourly", []) if isinstance(aggregation.get("hourly"), list) else []

    llm_payload: dict[str, Any] = {
        "user_id": full_payload.get("user_id"),
        "sample_count": full_payload.get("sample_count"),
        "latest_reading": {
            "bpm": latest.get("bpm"),
            "temperature_c": latest.get("temperature_c"),
            "ecg_raw": latest.get("ecg_raw"),
            "ir": latest.get("ir"),
            "red": latest.get("red"),
            "leads_off": latest.get("leads_off"),
            "received_at": latest.get("received_at"),
        },
        "analytics": {
            "avg_bpm": analytics.get("avg_bpm"),
            "min_bpm": analytics.get("min_bpm"),
            "max_bpm": analytics.get("max_bpm"),
            "avg_temperature_c": analytics.get("avg_temperature_c"),
            "min_temperature_c": analytics.get("min_temperature_c"),
            "max_temperature_c": analytics.get("max_temperature_c"),
            "leadsoff_rate": analytics.get("leadsoff_rate"),
            "health_score": analytics.get("health_score"),
            "status": analytics.get("status"),
        },
        "compact_trends": full_payload.get("compact_trends", {}),
        "aggregation_summary": {
            "latest_bucket": _compact_bucket(aggregation.get("latest_bucket")),
            "daily_last_3": [_compact_bucket(item) for item in daily[-3:]],
            "hourly_last_6": [_compact_bucket(item) for item in hourly[-6:]],
        },
    }

    # Keep payload under control for small-context models.
    serialized = json.dumps(llm_payload, ensure_ascii=True, separators=(",", ":"))
    if len(serialized) > 1800:
        llm_payload["aggregation_summary"].pop("hourly_last_6", None)
        serialized = json.dumps(llm_payload, ensure_ascii=True, separators=(",", ":"))
    if len(serialized) > 1500:
        llm_payload["aggregation_summary"].pop("daily_last_3", None)

    return llm_payload


def _build_markdown_report(user_id: str, parsed_report: dict[str, Any], telemetry: dict[str, Any]) -> str:
    analytics = telemetry.get("analytics", {}) if isinstance(telemetry.get("analytics"), dict) else {}
    latest = telemetry.get("latest_reading") if isinstance(telemetry.get("latest_reading"), dict) else {}

    anomalies = _safe_list(parsed_report.get("anomalies_detected"))
    insights = _safe_list(parsed_report.get("key_insights"))
    recommendations = _safe_list(parsed_report.get("recommendations"))
    quality_notes = _safe_list(parsed_report.get("data_quality_notes"))

    lines: list[str] = []
    lines.append("# Automated Clinical Insight Report")
    lines.append("")
    lines.append(f"- User ID: {user_id}")
    lines.append(f"- Generated At (UTC): {datetime.now(timezone.utc).isoformat()}")
    lines.append(f"- Sample Count: {telemetry.get('sample_count', 0)}")
    lines.append("")
    lines.append("## Risk Summary")
    lines.append(f"- Health Status: {parsed_report.get('health_status', 'Unknown')}")
    lines.append(f"- Risk Score (0-100): {parsed_report.get('risk_score_0_to_100', 'n/a')}")
    lines.append(f"- Follow-up Urgency: {parsed_report.get('follow_up_urgency', 'n/a')}")
    lines.append("")
    lines.append("## Clinical Summary")
    lines.append(str(parsed_report.get("clinical_summary", "No summary provided")))
    lines.append("")
    lines.append("## Trend Analysis")
    lines.append(str(parsed_report.get("trend_analysis", "No trend analysis provided")))
    lines.append("")
    lines.append("## Latest Vitals Snapshot")
    lines.append(f"- BPM: {latest.get('bpm', 'n/a')}")
    lines.append(f"- Temperature (C): {latest.get('temperature_c', 'n/a')}")
    lines.append(f"- ECG Raw: {latest.get('ecg_raw', 'n/a')}")
    lines.append(f"- IR: {latest.get('ir', 'n/a')}")
    lines.append(f"- RED: {latest.get('red', 'n/a')}")
    lines.append(f"- Leads Off: {latest.get('leads_off', 'n/a')}")
    lines.append("")
    lines.append("## Computed Analytics Snapshot")
    lines.append(f"- Avg BPM: {analytics.get('avg_bpm', 'n/a')}")
    lines.append(f"- Min BPM: {analytics.get('min_bpm', 'n/a')}")
    lines.append(f"- Max BPM: {analytics.get('max_bpm', 'n/a')}")
    lines.append(f"- Avg Temperature (C): {analytics.get('avg_temperature_c', 'n/a')}")
    lines.append(f"- Leads-off Rate: {analytics.get('leadsoff_rate', 'n/a')}")
    lines.append(f"- Health Score: {analytics.get('health_score', 'n/a')}")
    lines.append("")
    lines.append("## Detected Anomalies")
    if anomalies:
        for item in anomalies:
            if isinstance(item, dict):
                lines.append(f"- {item.get('metric', 'Unknown metric')}: {item.get('recorded_value', 'n/a')} - {item.get('clinical_explanation', '')}")
            else:
                lines.append(f"- {item}")
    else:
        lines.append("- No significant anomalies reported")
    lines.append("")
    lines.append("## Key Insights")
    if insights:
        for insight in insights:
            lines.append(f"- {insight}")
    else:
        lines.append("- No key insights reported")
    lines.append("")
    lines.append("## Recommendations")
    if recommendations:
        for recommendation in recommendations:
            lines.append(f"- {recommendation}")
    else:
        lines.append("- No recommendations reported")
    lines.append("")
    lines.append("## Data Quality Notes")
    if quality_notes:
        for note in quality_notes:
            lines.append(f"- {note}")
    else:
        lines.append("- No explicit data quality concerns reported")

    return "\n".join(lines)


def _export_report_file(user_id: str, markdown_content: str) -> str:
    reports_dir = Path(__file__).resolve().parent.parent / "reports"
    reports_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    file_path = reports_dir / f"clinical_report_{user_id}_{stamp}.md"
    file_path.write_text(markdown_content, encoding="utf-8")
    return str(file_path)

@router.get("/get-report")
async def get_daily_report(request: Request, user_id: str = Query(default="single-user", min_length=1)):
    try:
        repository = getattr(request.app.state, "reading_repository", None)
        analytics_service = getattr(request.app.state, "analytics_service", None)
        aggregation_service = getattr(request.app.state, "aggregation_service", None)

        if repository is None or analytics_service is None or aggregation_service is None:
            raise HTTPException(status_code=503, detail="Report dependencies are not available")

        readings = repository.list_readings(user_id, limit=2000, prefer_mongo=True)
        if not readings:
            raise HTTPException(status_code=404, detail="No readings available to generate report")

        analytics = analytics_service.summarize(user_id, readings)
        aggregation = aggregation_service.summarize(readings, days=7)
        compact_trends = _compute_compact_trends(readings)

        payload = {
            "user_id": user_id,
            "sample_count": len(readings),
            "analytics": analytics,
            "aggregation": aggregation,
            "latest_reading": readings[-1] if readings else None,
            "recent_readings_preview": readings[-10:],
            "compact_trends": compact_trends,
        }

        llm_payload = _build_llm_payload(payload)

        formatted_prompt = (
            f"{GENERATE_REPORT_PROMPT}\n\n"
            "Use ONLY the following patient telemetry JSON for your diagnosis. "
            "Return exactly one JSON object as requested in the schema.\n\n"
            f"PATIENT_TELEMETRY_JSON:\n{json.dumps(llm_payload, ensure_ascii=True, separators=(',', ':'))}"
        )

        response = ollama.chat(
            model="gemma4:e2b",
            messages=[{"role": "user", "content": formatted_prompt}],
            format="json",
            options={"temperature": 0},
        )

        raw_response = str(response.get("message", {}).get("content", ""))

        try:
            parsed_report = _extract_json_object(raw_response)
        except Exception:
            logger.warning("Model output was not valid JSON; using deterministic fallback report")
            parsed_report = _fallback_structured_report(payload)
            raw_response = json.dumps(parsed_report, ensure_ascii=True)

        markdown_report = _build_markdown_report(user_id=user_id, parsed_report=parsed_report, telemetry=payload)
        export_path = _export_report_file(user_id=user_id, markdown_content=markdown_report)

        return {
            "user_id": user_id,
            "response": raw_response,
            "parsed_report": parsed_report,
            "report_markdown": markdown_report,
            "report_file_path": export_path,
            "latest_reading": readings[-1],
            "telemetry_summary": {
                "sample_count": len(readings),
                "latest_received_at": (readings[-1] or {}).get("received_at"),
            },
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Error generating report")
        raise HTTPException(status_code=500, detail=str(e))