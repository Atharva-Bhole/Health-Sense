# Smart Health Checkup

This project now has two parts:

* a Python FastAPI backend that reads the ESP32 serial CSV stream over USB
* a React dashboard that shows the live readings in the browser

The backend is split into clear folders:

* `backend/models/` for request and response schemas
* `backend/services/` for MongoDB, analytics, model training, and the data pipeline
* `backend/routers/` for the API endpoints

## ESP32 serial format

The ESP32 should send one CSV line per sample in this format:

`timestamp_ms,ecg_raw,leads_off,ir,red,bpm,temp_c`

The code you shared already matches that format.

## Backend

Install the Python dependencies from `requirements.txt`, then run:

`python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000`

Useful API endpoints:

* `GET /api/status` returns the current connection state and latest reading
* `GET /api/history?limit=80` returns recent readings
* `GET /api/ports` lists detected serial ports
* `POST /api/connect` connects to a port like `COM3`
* `POST /api/mock` starts demo data if the ESP32 is not connected yet
* `GET /api/stream` is an SSE feed for live updates
* `GET /api/dashboard?user_id=single-user` returns analytics and model status
* `GET /api/analytics?user_id=single-user` returns per-user health analytics
* `GET /api/model/status?user_id=single-user` returns ML model status
* `POST /api/model/train?user_id=single-user` retrains the ML model from stored readings
* `POST /api/emergency/alert?user_id=single-user` sends an emergency alert email via Gmail SMTP

Automated warning emails are also sent when anomaly remains continuously detected for more than 35 seconds (configurable).

## MongoDB

If `MONGODB_URI` is set, every reading is stored in MongoDB in the `readings` collection. The app still works without MongoDB and keeps an in-memory buffer, but analytics and model training work best when MongoDB is available.

Example environment variables:

* `MONGODB_URI=mongodb://localhost:27017`
* `MONGODB_DB=smart_health_checkup`
* `DEFAULT_USER_ID=single-user`
* `ALERT_GMAIL_EMAIL=youraccount@gmail.com`
* `ALERT_GMAIL_APP_PASSWORD=your_gmail_app_password`
* `ALERT_TO_EMAIL=hardcoded.receiver@example.com`
* `WARNING_TO_EMAIL=hardcoded.receiver@example.com`
* `ANOMALY_WARNING_SECONDS=35`

For Gmail SMTP, use a Gmail App Password (not your normal Gmail password).

## Frontend

Run the Vite app with:

`npm install`
`npm run dev`

The frontend uses a local proxy for `/api`, so the Python server should be running on port `8000`.

The dashboard now shows live device status, per-user analytics, and ML model output for the single stored user.

## Simulator Script

Use `scripts/esp32_test_simulator.py` to push dummy ESP32-like readings into the backend while the dashboard is open:

`python scripts/esp32_test_simulator.py --mode hybrid --days 7 --samples-per-day 24 --interval 0.5 --count 120`

Modes:

* `backfill` uploads historical samples only
* `live` streams fresh samples only
* `hybrid` does both backfill and live streaming

The script posts to `/api/testing/ingest` and `/api/testing/bulk`, so the readings are stored in MongoDB and show up in the dashboard stream immediately.

## Windows setup notes

On Windows, the ESP32 usually appears as a `COM` port. Open Device Manager or use the serial port list in the dashboard to find it, then connect with the baud rate set to `2000000`.
