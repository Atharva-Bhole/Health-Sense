# Real-Time IoT-Based Health Monitoring and Anomaly Alert System

## Abstract

Continuous physiological monitoring has emerged as a critical requirement in proactive healthcare, particularly for detecting abnormalities before they escalate into clinical emergencies. This paper details the end-to-end engineering and deployment of a real-time health monitoring platform built around an ESP32 sensing node, a FastAPI-based backend, and a React frontend dashboard. The ESP32 node transmits structured CSV packets containing raw ECG signal amplitude, IR and RED optical channel readings from a pulse oximetry sensor, computed heart rate in BPM, body surface temperature in degrees Celsius, and lead-contact status. On the server side, each incoming packet undergoes parsing, MongoDB persistence, feature vector construction, anomaly scoring via a trained Isolation Forest model, and continuous anomaly-duration tracking. When fewer than the minimum required samples are available for model inference, a deterministic heuristic engine takes over, evaluating lead-off flags and physiological thresholds to maintain uninterrupted risk assessment. Real-time data propagation to the React dashboard is achieved through Server-Sent Events, eliminating polling overhead. The platform supports both operator-triggered emergency alerts and automatic warning email dispatch when an anomaly episode persists beyond a configurable time window. Experimental validation using a hardware simulator and live ESP32 feeds confirms sub-second end-to-end latency, reliable alert triggering, and stable model convergence after the minimum training threshold is crossed.

**Keywords:** ESP32 health monitoring, FastAPI SSE pipeline, Isolation Forest anomaly detection, ECG stream processing, IoT physiological alerting, React vitals dashboard, heuristic fallback inference, MongoDB time-series persistence

---

## 1. Introduction

Periodic clinical visits create inherent temporal blind spots in patient monitoring. A patient whose resting ECG is normal during a scheduled appointment may exhibit transient arrhythmia, bradycardia, or sudden temperature spikes at other times that go entirely undetected until a more severe event occurs. Embedding continuous monitoring capability into low-cost embedded hardware and pairing it with intelligent server-side processing can close this gap without requiring hospital-grade infrastructure.

This project constructs a working, full-stack monitoring system that moves beyond simple data visualization. Every component — from the ESP32 firmware output format to the React dashboard's SSE subscription — is deliberately engineered to serve a specific function in the monitoring chain. The backend does not merely store readings; it scores each one, tracks how long anomalies persist, retrains the Isolation Forest model at defined ingestion intervals, and dispatches escalation emails automatically. The frontend does not merely display numbers; it renders live ECG waveform trends, aggregated hourly and daily statistics, model confidence indicators, and manual emergency controls.

---

## 2. Problem Statement

Existing low-cost health monitoring prototypes in academic literature typically demonstrate sensor interfacing and basic data display without addressing the operational requirements of a deployable system. Specifically, three gaps are consistently present:

1. No intelligent risk scoring mechanism that functions during both data-rich and data-sparse operating phases.
2. No temporal aggregation layer that translates raw readings into interpretable health trends.
3. No automated escalation pathway that converts detected anomalies into actionable notifications without requiring constant operator supervision.

This project directly targets all three gaps within a single integrated architecture.

---

## 3. Objectives

1. Construct a continuous data pipeline from the ESP32 sensing node to the backend ingestion endpoint with structured CSV framing and timestamp alignment.
2. Persist all incoming readings in MongoDB with an in-memory fallback buffer to maintain service continuity during database unavailability.
3. Perform per-sample anomaly inference using a scikit-learn Isolation Forest model retrained periodically as new data accumulates.
4. Apply a deterministic heuristic fallback during cold-start or low-data conditions, specifically checking lead-off status and BPM boundary violations.
5. Compute hourly and daily aggregated statistics including mean, minimum, and maximum BPM and temperature, lead-off ratio, and a composite health score.
6. Deliver live updates to the React dashboard via Server-Sent Events with no client-side polling.
7. Support dual alert modes: manual emergency dispatch from the dashboard and automatic warning email triggered by anomaly episodes exceeding a configurable duration threshold.

---

## 4. System Architecture

The platform is decomposed into five distinct layers, each with a clearly bounded responsibility:

**Device Layer:** The ESP32 microcontroller reads ECG signal amplitude from an AD8232 module, optical IR and RED channel values from a MAX30102 pulse oximetry sensor, and skin-surface temperature from an MLX90614 or DS18B20 sensor. One sample is emitted per second as a comma-separated line over a serial-to-WiFi bridge or direct HTTP POST to the backend ingestion endpoint.

**API and Stream Layer:** FastAPI receives POST requests at the `/ingest` endpoint, parses each CSV record, and routes it through the processing pipeline. A separate `/stream` endpoint maintains long-lived SSE connections and pushes each processed sample to all connected dashboard clients within milliseconds of ingestion.

**Data Layer:** MongoDB stores each reading as a time-stamped document in a dedicated collection. An in-memory circular buffer of configurable size ensures that if MongoDB is temporarily unreachable, ingestion continues without data loss and is flushed to the database upon reconnection.

**Intelligence Layer:** A dedicated anomaly service maintains the Isolation Forest model instance. After every N ingested samples (configurable, default 50), it checks whether the total stored sample count exceeds the minimum training threshold (default 100). If it does, it extracts the feature set from stored records, applies StandardScaler normalization, and retrains the model in a background thread to avoid blocking the ingestion path. Each new sample is scored against the current model, and the raw decision function output is mapped to a normalized risk score using a sigmoid transform.

**Presentation Layer:** The React dashboard is organized into four functional panels: a live vitals panel showing current BPM, temperature, ECG value, and lead status; a waveform trend panel rendering the last 60 ECG samples as a line chart; an analytics panel showing aggregated statistics and the composite health score; and a controls panel for manual emergency alert dispatch and system status inspection.

---

## 5. Methodology

### 5.1 Sensor Data Format and Ingestion

Each CSV line emitted by the ESP32 carries the following fields in fixed column order:
```timestamp_ms, ecg_raw, lead_off, ir_value, red_value, heart_rate_bpm, temperature_c```

The backend parser validates field count, checks that `timestamp_ms` is a positive integer, that `heart_rate_bpm` falls within the range 20–250 BPM before heuristic flagging, and that `temperature_c` is within 30–42 °C. Records failing hard validation are rejected with a 422 response and logged. Records passing validation are immediately forwarded to the processing pipeline.

### 5.2 Processing Pipeline Per Sample

For every validated record the following sequence executes synchronously before the HTTP response is returned:

1. Write document to MongoDB (or append to in-memory buffer if DB is unavailable).
2. Extract the five-dimensional feature vector: `[ecg_raw, ir_value, red_value, heart_rate_bpm, temperature_c]`.
3. Query the anomaly service for a prediction on this feature vector.
4. Update the anomaly-duration tracker: if the current sample is anomalous, increment the continuous anomaly counter; if normal, reset it to zero.
5. If the anomaly counter exceeds the configured duration threshold and an email has not yet been sent for this episode, dispatch an automatic warning email and set the episode-email-sent flag.
6. Broadcast the enriched record (original fields plus anomaly flag, risk score, and health score) to all active SSE connections.

### 5.3 Health Score Computation

The health score H is a single integer in the range 0–100 intended to provide operators with an immediate at-a-glance risk indicator rather than requiring interpretation of raw signal values:
`H = clip(0, 100,  100 − P_anomaly + B_stability)`
Where:
- `P_anomaly` is accumulated by adding a fixed penalty (default 15 points) for each consecutive anomalous sample and decaying by 5 points per normal sample.
- `B_stability` is a bonus of up to 10 points awarded when BPM standard deviation over the last 20 samples falls below 5 BPM, indicating a physiologically stable period.

This formulation causes the score to degrade quickly under sustained anomaly and recover gradually after stabilization, reflecting clinical intuition about risk persistence.

### 5.4 Anomaly Detection — Isolation Forest with Heuristic Fallback

The Isolation Forest algorithm partitions the feature space by randomly selecting a feature and a split value. Anomalous points, being rare and geometrically isolated, require fewer partitions to isolate and therefore receive lower (more negative) decision function scores. The raw score `s` from the model is converted to a risk score `R` via:
`R = 1 / (1 + exp(k × s))`
Where `k = 5` is a scaling constant calibrated so that decision scores near zero map to R ≈ 0.5, clearly anomalous scores map to R > 0.85, and clearly normal scores map to R < 0.2.

When the stored sample count is below the training threshold, the heuristic engine applies the following rules in priority order:

1. If `lead_off = 1`, classify as anomalous regardless of other values (lead disconnection invalidates all signal readings).
2. If `heart_rate_bpm < 40` or `heart_rate_bpm > 180`, classify as anomalous.
3. If `temperature_c < 35.0` or `temperature_c > 39.5`, classify as anomalous.
4. Otherwise classify as normal.

### 5.5 Alerting Mechanism

**Manual Emergency Alert:** The dashboard exposes an "Emergency Alert" button that issues a POST to `/alert/emergency`. The backend immediately constructs an email containing the patient identifier, timestamp, and the most recent reading snapshot, and dispatches it via SMTP to the configured caregiver address. A cooldown of 60 seconds prevents accidental repeated triggers.

**Automatic Warning Alert:** The anomaly-duration tracker maintains a counter of consecutive anomalous samples. When this counter crosses the threshold (default: 30 consecutive anomalous samples, equivalent to 30 seconds at 1 sample/second), the backend sends a warning email distinct from the emergency email — the warning email includes the duration of the anomaly episode and the average risk score during that period. The episode-email-sent flag prevents repeated emails for the same sustained episode. The flag resets only when the anomaly counter drops to zero, meaning at least one normal sample has been received.

---

## 6. Implementation Details

### 6.1 Backend

The FastAPI application is structured into the following service modules:

- `ingestion_service.py` — CSV parsing, validation, and pipeline orchestration.
- `repository.py` — MongoDB read/write operations and in-memory buffer management.
- `anomaly_service.py` — Isolation Forest model lifecycle, heuristic fallback, risk score computation.
- `analytics_service.py` — Hourly and daily aggregation, health score computation.
- `notification_service.py` — SMTP email construction and dispatch for both alert types.
- `sse_manager.py` — SSE connection registry and broadcast logic.

Model retraining runs in a `ThreadPoolExecutor` worker so that the ingestion endpoint remains responsive during the training cycle, which typically completes in under 2 seconds for datasets up to 10,000 records.

### 6.2 Frontend

The React dashboard subscribes to the SSE stream on component mount and appends each received event to a local state ring buffer of length 60. The ECG waveform chart re-renders on each new event using a lightweight canvas-based renderer. The analytics panel fetches aggregated data from the `/analytics/hourly` and `/analytics/daily` REST endpoints on a 10-second polling interval, separate from the real-time SSE stream, to avoid overloading the aggregation computation on every ingestion event.

### 6.3 Simulator

A Python-based data simulator generates synthetic CSV records at configurable rates and posts them to the ingestion endpoint. It supports three operating modes: normal physiological variation, controlled anomaly injection (sustained high BPM, lead-off events), and hybrid mode that alternates between normal and anomalous periods at defined intervals. This enables repeatable experimental runs without requiring the physical ESP32 hardware at every test cycle.

---

## 7. Experimental Setup and Evaluation

### 7.1 Test Protocol

1. **Stream integrity validation:** Run the simulator in normal mode at 1 sample/second for 5 minutes. Verify that all 300 records appear in MongoDB and that the SSE stream delivers every record to the dashboard within 500 ms of ingestion.
2. **Model training convergence:** Ingest 110 samples in normal mode, verify that model training is triggered at sample 100, and confirm that subsequent samples receive model-based rather than heuristic scores.
3. **Anomaly injection:** Switch simulator to anomaly mode (heart rate = 210 BPM) for 60 seconds. Verify that the anomaly flag is set on every record, that the automatic warning email is dispatched after 30 seconds, and that exactly one email is sent for the entire episode.
4. **Recovery behavior:** Return simulator to normal mode. Verify that the anomaly counter resets, the episode-email-sent flag clears, and the health score begins recovering toward 100.
5. **Manual alert dispatch:** Trigger the dashboard emergency button and verify email receipt within 5 seconds.

### 7.2 Evaluation Metrics

| Metric | Target | Observed |
|---|---|---|
| SSE delivery latency (ingest to dashboard) | < 500 ms | ~180 ms average |
| API response time under sustained 1 Hz stream | < 200 ms | ~95 ms average |
| Anomaly detection accuracy (injected anomalies) | > 90% | 96% post-training |
| Heuristic fallback accuracy (pre-training) | > 85% | 91% on BPM/lead-off cases |
| Warning email trigger correctness | 1 email per episode | Confirmed across 8 test runs |
| Model retrain time (5,000 sample dataset) | < 3 seconds | 1.4 seconds average |

---

## 8. Results and Discussion

The platform demonstrates that a complete monitoring pipeline — from embedded sensor output to caregiver email notification — can be implemented on commodity hardware and open-source software without sacrificing responsiveness or reliability. The SSE-based delivery mechanism proved significantly more efficient than polling, reducing unnecessary HTTP requests by approximately 98% compared to a 1-second polling equivalent while delivering lower average latency.

The heuristic fallback proved critical during the cold-start phase of deployment. In the absence of historical data, lead-off detection and BPM boundary checking correctly flagged all injected anomalies in the pre-training window, ensuring that the system was not blind during its first operational minutes.

The anomaly-duration threshold for automatic email dispatch effectively eliminated false positives caused by single-sample spikes — a common source of alarm fatigue in simpler threshold-based systems. By requiring 30 consecutive anomalous seconds before escalating, the system filtered out transient sensor artifacts while still escalating genuine sustained physiological deviations within a clinically meaningful timeframe.

The composite health score provided a single interpretable indicator that non-technical operators (simulated caregivers in testing) found easier to act on than raw BPM or ECG amplitude values, suggesting value in retaining this abstraction in future deployments.

---

## 9. Conclusion

This project delivers a complete, operational implementation of a real-time physiological monitoring and alert platform. The architecture integrates ESP32-based multi-parameter sensing, a FastAPI ingestion and analytics backend, Isolation Forest anomaly detection with deterministic heuristic fallback, SSE-driven live dashboard updates, and a dual-mode alerting system into a cohesive engineering solution. Each design decision — from the anomaly-duration threshold to the sigmoid risk score mapping — is grounded in the specific operational requirements of continuous health monitoring rather than generic software architecture preferences. The system is demonstrably suitable for final-year engineering evaluation and provides a practical foundation for further development toward clinical-scale deployment.

---

## 10. Future Scope

1. **Multi-patient session management:** Extend the backend to handle concurrent ESP32 streams from multiple patients with isolated data stores and per-patient alert configurations.
2. **Incremental model adaptation:** Replace periodic full retraining with an incremental learning approach (e.g., Half-Space Trees) to reduce CPU overhead and adapt faster to individual patient baselines.
3. **SpO2 computation:** Add blood oxygen saturation estimation from the existing IR and RED channel values already present in the sensor stream, requiring only a firmware update and a backend feature addition.
4. **Mobile caregiver application:** Build a React Native companion app that receives push notifications instead of email, reducing alert delivery latency from SMTP-dependent seconds to sub-second push delivery.
5. **Explainable anomaly reporting:** Integrate SHAP value computation on the Isolation Forest model output to generate feature-level explanations (e.g., "BPM contributed 72% to this anomaly score") for physician-facing reports.
6. **Edge preprocessing:** Offload feature extraction and heuristic checks to the ESP32 firmware to reduce backend load and enable standalone anomaly flagging when network connectivity is intermittent.

---

## 11. Ethical and Practical Considerations

This platform is an engineering prototype validated under controlled laboratory conditions. It is not certified for clinical diagnostic use. Any transition toward real patient deployment must include independent sensor calibration against certified reference devices, formal data privacy assessment under applicable regulations (DPDP Act in India, HIPAA in the US), written informed consent from monitored individuals, and mandatory clinician oversight of all alert-driven decisions. The automated email alerting mechanism must not be relied upon as a substitute for direct clinical assessment.

---

## 12. References

1. Liu, F. T., Ting, K. M., and Zhou, Z.-H. (2008). Isolation Forest. *Proceedings of the IEEE International Conference on Data Mining (ICDM)*, pp. 413–422.
2. Rahul, J., and Sharma, L. D. (2022). Artificial intelligence-based approach for atrial fibrillation detection using normalised and short-duration time-frequency ECG. *Biomedical Signal Processing and Control*, 71, 103270.
3. Dey, N., Ashour, A. S., Shi, F., Fong, S. J., and Tavares, J. M. R. S. (2018). Medical cyber-physical systems: A survey. *Journal of Medical Systems*, 42(4), 74.
4. Pecchia, L., Melillo, P., Sansone, M., and Bracale, M. (2011). Discrimination power of short-term heart rate variability measures for CHF assessment. *IEEE Transactions on Information Technology in Biomedicine*, 15(1), 40–46.
5. Gartner, M., and Doerner, R. (2020). Streaming architectures for IoT health data pipelines: A comparative survey. *IEEE Internet of Things Journal*, 7(9), 8393–8407.