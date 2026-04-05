# Smart Health Checkup - Feature Document

This document captures everything implemented so far in the project.

## 1. End-to-End System

The project now runs as a full stack setup:

- FastAPI backend for device ingestion, storage, analytics, model prediction, and alerts
- React + Vite frontend dashboard for live monitoring and controls
- MongoDB persistence (with in-memory fallback when Mongo is unavailable)

---

## 2. Backend Features

### 2.1 Device Ingestion (ESP32 over USB)

- Reads real-time CSV data coming from ESP32 over serial
- Expected CSV format:
  - timestamp_ms,ecg_raw,leads_off,ir,red,bpm,temp_c
- Serial controls available via API:
  - connect
  - disconnect
  - mock mode (for demo/testing without hardware)
- Port discovery endpoint included

### 2.2 Live Stream

- Server-Sent Events (SSE) endpoint streams live updates to frontend
- Frontend receives latest snapshot without page refresh

### 2.3 Data Storage

- Readings are persisted to MongoDB when MONGODB_URI is configured
- Repository supports queue-based async writes
- App still works if Mongo is not available (in-memory data path)

### 2.4 Analytics

Per-user analytics are computed and exposed through API:

- sample count and duration
- BPM average/min/max
- temperature average/min/max
- lead-off rate
- ECG/IR/RED means
- health score and status

### 2.5 Aggregation

Aggregation service added for trend views:

- daily buckets (week view)
- hourly buckets (real-time trend view)
- latest aggregation bucket summary

### 2.6 ML Model

- Isolation Forest model support for anomaly detection
- Heuristic fallback when data is insufficient or model is unavailable
- Training trigger and status endpoints implemented
- Prediction endpoint available for latest reading
- Background training flow fixed to avoid scheduling deadlocks
- Auto-train kick when enough data exists and model is still untrained

### 2.7 Emergency Email Alert (Manual Trigger)

Manual emergency alert feature is now connected end-to-end:

- Frontend emergency button calls backend endpoint
- Backend sends email through Gmail SMTP using env credentials
- Includes user ID, reason, latest vitals, and analytics snapshot in email body

Required env:

- ALERT_GMAIL_EMAIL
- ALERT_GMAIL_APP_PASSWORD
- ALERT_TO_EMAIL

### 2.8 Automated Warning Email (Continuous Anomaly)

Automated warning service added:

- Detects continuous anomaly streaks from model prediction flow
- Sends warning email when anomaly stays active for more than configured duration
- Default threshold: 35 seconds
- Sends once per anomaly episode (spam-safe)
- Resets when anomaly clears

Required/additional env:

- WARNING_TO_EMAIL (optional fallback to ALERT_TO_EMAIL)
- ANOMALY_WARNING_SECONDS (default 35)

---

## 3. Frontend Features

### 3.1 Live Dashboard

Dashboard now shows live health monitoring data from backend:

- current connection status
- latest heart rate, temperature, ECG, IR values
- waveform cards (ECG and IR trend)
- model mode and risk score
- user analytics cards
- weekly and hourly aggregation sections
- stream activity and available serial ports

### 3.2 Device Controls

From the UI, user can:

- select serial port
- set baud rate
- open serial connection
- disconnect device
- switch to demo/mock mode

### 3.3 Emergency Controls

Emergency panel includes:

- Send Emergency Alert button (now connected to backend email API)
- status text area that shows alert email result or failure reason

### 3.4 Theme Update

UI palette was converted to a cleaner, professional light style while keeping the same component structure.

---

## 4. Testing and Simulation

### 4.1 Testing Ingest APIs

Testing routes were added to ingest synthetic readings:

- single reading ingest
- bulk ingest

These feed persistence + model + dashboard flow for end-to-end testing.

### 4.2 ESP32 Simulator Script

Python simulator script added for realistic data generation:

- backfill mode
- live mode
- hybrid mode

It can populate historical data and then stream live samples so dashboard and MongoDB behavior can be validated quickly.

---

## 5. Project Structure (Refactored)

Backend is now organized for readability and maintenance:

- backend/models
- backend/routers
- backend/services
- backend/deps

This keeps schemas, API routes, and business logic separate.

---

## 6. Main API Coverage

Implemented API includes:

- health/status/latest/history
- ports/connect/disconnect/mock
- live stream (SSE)
- analytics and aggregation
- model status/latest/train
- dashboard summary
- testing ingest routes
- manual emergency alert email route

---

## 7. Environment Variables Summary

Core:

- MONGODB_URI
- MONGODB_DB
- DEFAULT_USER_ID
- SERIAL_PORT (optional)
- SERIAL_BAUD_RATE (optional)

Alerts:

- ALERT_GMAIL_EMAIL
- ALERT_GMAIL_APP_PASSWORD
- ALERT_TO_EMAIL
- WARNING_TO_EMAIL
- ANOMALY_WARNING_SECONDS

---

## 8. Current State

What is already working:

- real-time ingestion and dashboard updates
- MongoDB persistence path
- analytics and aggregation
- model training and prediction flow
- manual emergency email trigger
- automated anomaly-duration warning email

The remaining runtime dependency is correct environment setup for Gmail credentials and backend process startup.
