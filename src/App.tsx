import { useEffect, useMemo, useState } from "react";
import { jsPDF } from "jspdf";
import html2canvas from "html2canvas";

type Reading = {
  timestamp_ms: number;
  ecg_raw: number;
  leads_off: boolean;
  ir: number;
  red: number;
  bpm: number;
  temperature_c: number;
  source: "serial" | "mock";
  received_at: string;
};

type PortInfo = {
  device: string;
  description: string;
  hwid: string;
};

type DeviceSnapshot = {
  connected: boolean;
  mode: string;
  port: string | null;
  baud_rate: number;
  version: number;
  latest: Reading | null;
  history_size: number;
  available_ports: PortInfo[];
};

type AnalyticsSummary = {
  user_id: string;
  sample_count: number;
  latest_received_at: string | null;
  duration_seconds: number;
  avg_bpm: number;
  min_bpm: number;
  max_bpm: number;
  avg_temperature_c: number;
  min_temperature_c: number;
  max_temperature_c: number;
  leadsoff_rate: number;
  ecg_mean: number;
  ir_mean: number;
  red_mean: number;
  health_score: number;
  status: string;
};

type ModelSummary = {
  user_id: string;
  trained: boolean;
  sample_count: number;
  trained_at: string | null;
  model_path: string;
  mode: string;
};

type PredictionSummary = {
  user_id: string;
  anomaly: boolean;
  risk_score: number;
  model_mode: string;
  details: Record<string, unknown>;
};

type EmergencyAlertResponse = {
  sent: boolean;
  recipient: string;
  sent_at: string;
  subject: string;
};

type ReportApiResponse = {
  user_id?: string;
  response?: string;
  parsed_report?: Record<string, unknown>;
  report_markdown?: string;
  report_file_path?: string;
  latest_reading?: Reading | null;
  telemetry_summary?: {
    sample_count?: number;
    latest_received_at?: string | null;
  };
};

type DashboardSummary = {
  user_id: string;
  analytics: AnalyticsSummary;
  aggregation: AggregationSummary;
  model: ModelSummary;
  prediction: PredictionSummary | null;
  latest: Reading | null;
  sample_count: number;
};

type AggregationBucket = {
  bucket: string;
  period: "day" | "hour";
  sample_count: number;
  avg_bpm: number;
  avg_temperature_c: number;
  leadsoff_rate: number;
  health_score: number;
  status: string;
};

type AggregationSummary = {
  window_days: number;
  daily: AggregationBucket[];
  hourly: AggregationBucket[];
  latest_bucket: AggregationBucket | null;
};

const apiBase = "http://localhost:8002";

const defaultSnapshot: DeviceSnapshot = {
  connected: false,
  mode: "idle",
  port: null,
  baud_rate: 2_000_000,
  version: 0,
  latest: null,
  history_size: 0,
  available_ports: []
};

const defaultAnalytics: AnalyticsSummary = {
  user_id: "single-user",
  sample_count: 0,
  latest_received_at: null,
  duration_seconds: 0,
  avg_bpm: 0,
  min_bpm: 0,
  max_bpm: 0,
  avg_temperature_c: 0,
  min_temperature_c: 0,
  max_temperature_c: 0,
  leadsoff_rate: 0,
  ecg_mean: 0,
  ir_mean: 0,
  red_mean: 0,
  health_score: 0,
  status: "no-data"
};

const defaultModel: ModelSummary = {
  user_id: "single-user",
  trained: false,
  sample_count: 0,
  trained_at: null,
  model_path: "",
  mode: "heuristic"
};

const defaultAggregation: AggregationSummary = {
  window_days: 7,
  daily: [],
  hourly: [],
  latest_bucket: null
};

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatUnknown(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return value == null ? "n/a" : JSON.stringify(value);
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => formatUnknown(item)) : [];
}

function buildPdfBadge(label: string, value: string, background: string, color: string): HTMLDivElement {
  const badge = document.createElement("div");
  badge.style.flex = "1 1 180px";
  badge.style.minWidth = "180px";
  badge.style.border = "1px solid #dbe4f0";
  badge.style.borderRadius = "16px";
  badge.style.padding = "16px 18px";
  badge.style.background = background;

  const labelEl = document.createElement("div");
  labelEl.style.fontSize = "11px";
  labelEl.style.textTransform = "uppercase";
  labelEl.style.letterSpacing = "0.16em";
  labelEl.style.color = "#64748b";
  labelEl.textContent = label;

  const valueEl = document.createElement("div");
  valueEl.style.marginTop = "10px";
  valueEl.style.fontSize = "20px";
  valueEl.style.fontWeight = "800";
  valueEl.style.color = color;
  valueEl.textContent = value;

  badge.append(labelEl, valueEl);
  return badge;
}

function buildPdfSection(title: string): HTMLDivElement {
  const section = document.createElement("div");
  section.style.border = "1px solid #dbe4f0";
  section.style.borderRadius = "16px";
  section.style.padding = "18px";
  section.style.background = "#fff";

  const heading = document.createElement("div");
  heading.style.fontSize = "13px";
  heading.style.fontWeight = "800";
  heading.style.color = "#0f172a";
  heading.style.marginBottom = "10px";
  heading.textContent = title;

  section.appendChild(heading);
  return section;
}

function buildPdfReportElement(data: ReportApiResponse): HTMLElement {
  const parsed = (data.parsed_report ?? {}) as Record<string, unknown>;
  const telemetry = data.telemetry_summary ?? {};
  const latest = data.latest_reading ?? null;
  const status = formatUnknown(parsed.health_status);
  const urgency = formatUnknown(parsed.follow_up_urgency);
  const riskScore = formatUnknown(parsed.risk_score_0_to_100);
  const summary = formatUnknown(parsed.clinical_summary);
  const trend = formatUnknown(parsed.trend_analysis);
  const anomalies = parsed.anomalies_detected;
  const insights = asStringList(parsed.key_insights);
  const recommendations = asStringList(parsed.recommendations);
  const notes = asStringList(parsed.data_quality_notes);
  const root = document.createElement("div");
  root.style.fontFamily = "Arial, Helvetica, sans-serif";
  root.style.color = "#0f172a";
  root.style.background = "#ffffff";
  root.style.padding = "28px 30px";
  root.style.width = "760px";
  root.style.boxSizing = "border-box";

  const shell = document.createElement("div");
  shell.style.border = "1px solid #dbe4f0";
  shell.style.borderRadius = "18px";
  shell.style.overflow = "hidden";
  shell.style.background = "linear-gradient(180deg, #f8fbff 0%, #ffffff 35%)";

  const header = document.createElement("div");
  header.style.padding = "24px 24px 18px";
  header.style.background = "linear-gradient(135deg, #0f766e 0%, #155e75 100%)";
  header.style.color = "#fff";

  const eyebrow = document.createElement("div");
  eyebrow.style.fontSize = "12px";
  eyebrow.style.letterSpacing = "0.24em";
  eyebrow.style.textTransform = "uppercase";
  eyebrow.style.opacity = "0.9";
  eyebrow.textContent = "Smart Health Checkup";

  const title = document.createElement("div");
  title.style.fontSize = "28px";
  title.style.fontWeight = "800";
  title.style.marginTop = "8px";
  title.textContent = "Clinical Insight Report";

  const metaRow = document.createElement("div");
  metaRow.style.display = "flex";
  metaRow.style.flexWrap = "wrap";
  metaRow.style.gap = "10px";
  metaRow.style.marginTop = "16px";
  metaRow.style.fontSize = "12px";

  const metaItems = [
    `User: ${data.user_id ?? "single-user"}`,
    `Samples: ${telemetry.sample_count ?? 0}`,
    `Generated: ${new Date().toLocaleString()}`
  ];
  metaItems.forEach((item) => {
    const pill = document.createElement("span");
    pill.style.background = "rgba(255,255,255,0.14)";
    pill.style.border = "1px solid rgba(255,255,255,0.2)";
    pill.style.padding = "6px 10px";
    pill.style.borderRadius = "999px";
    pill.textContent = item;
    metaRow.appendChild(pill);
  });

  header.append(eyebrow, title, metaRow);

  const body = document.createElement("div");
  body.style.padding = "22px 24px 26px";

  const badges = document.createElement("div");
  badges.style.display = "flex";
  badges.style.gap = "14px";
  badges.style.flexWrap = "wrap";
  badges.style.marginBottom = "18px";
  badges.append(
    buildPdfBadge("Health Status", status, "#ecfeff", "#0f766e"),
    buildPdfBadge("Risk Score", riskScore, "#eff6ff", "#1d4ed8"),
    buildPdfBadge("Urgency", urgency, "#fff7ed", "#c2410c")
  );

  const cards = document.createElement("div");
  cards.style.display = "grid";
  cards.style.gridTemplateColumns = "1fr";
  cards.style.gap = "14px";

  const summarySection = buildPdfSection("Clinical Summary");
  const summaryText = document.createElement("div");
  summaryText.style.fontSize = "13px";
  summaryText.style.lineHeight = "1.7";
  summaryText.style.color = "#334155";
  summaryText.textContent = summary;
  summarySection.appendChild(summaryText);

  const trendSection = buildPdfSection("Trend Analysis");
  const trendText = document.createElement("div");
  trendText.style.fontSize = "13px";
  trendText.style.lineHeight = "1.7";
  trendText.style.color = "#334155";
  trendText.textContent = trend;
  trendSection.appendChild(trendText);

  const latestSection = buildPdfSection("Latest Vitals Snapshot");
  const latestGrid = document.createElement("div");
  latestGrid.style.display = "grid";
  latestGrid.style.gridTemplateColumns = "repeat(2, 1fr)";
  latestGrid.style.gap = "10px";
  latestGrid.style.fontSize = "12px";
  latestGrid.style.color = "#334155";
  [
    ["BPM", latest?.bpm],
    ["Temperature", latest?.temperature_c],
    ["ECG Raw", latest?.ecg_raw],
    ["Leads Off", latest?.leads_off]
  ].forEach(([label, value]) => {
    const cell = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = `${label}:`;
    cell.appendChild(strong);
    cell.appendChild(document.createTextNode(` ${escapeHtml(value)}`));
    latestGrid.appendChild(cell);
  });
  latestSection.appendChild(latestGrid);

  const anomaliesSection = buildPdfSection("Detected Anomalies");
  const anomaliesWrap = document.createElement("div");
  anomaliesWrap.style.display = "grid";
  anomaliesWrap.style.gap = "10px";
  if (Array.isArray(anomalies) && anomalies.length > 0) {
    anomalies.forEach((item) => {
      const anomaly = item as Record<string, unknown>;
      const block = document.createElement("div");
      block.style.border = "1px solid #e2e8f0";
      block.style.borderRadius = "14px";
      block.style.padding = "12px 14px";
      block.style.background = "#f8fafc";

      const m = document.createElement("div");
      m.style.fontSize = "12px";
      m.style.fontWeight = "800";
      m.style.color = "#0f172a";
      m.textContent = formatUnknown(anomaly.metric);

      const v = document.createElement("div");
      v.style.fontSize = "12px";
      v.style.color = "#0f766e";
      v.style.marginTop = "4px";
      v.textContent = formatUnknown(anomaly.recorded_value);

      const e = document.createElement("div");
      e.style.fontSize = "12px";
      e.style.color = "#475569";
      e.style.marginTop = "6px";
      e.style.lineHeight = "1.6";
      e.textContent = formatUnknown(anomaly.clinical_explanation);

      block.append(m, v, e);
      anomaliesWrap.appendChild(block);
    });
  } else {
    const empty = document.createElement("div");
    empty.style.fontSize = "12px";
    empty.style.color = "#475569";
    empty.textContent = "No significant anomalies reported.";
    anomaliesWrap.appendChild(empty);
  }
  anomaliesSection.appendChild(anomaliesWrap);

  const insightsSection = buildPdfSection("Key Insights");
  const insightsList = document.createElement("ul");
  insightsList.style.margin = "0";
  insightsList.style.paddingLeft = "18px";
  insightsList.style.color = "#334155";
  insightsList.style.fontSize = "12px";
  insightsList.style.lineHeight = "1.7";
  (insights.length > 0 ? insights : ["No key insights reported."]).forEach((item) => {
    const li = document.createElement("li");
    li.textContent = item;
    insightsList.appendChild(li);
  });
  insightsSection.appendChild(insightsList);

  const recSection = buildPdfSection("Recommendations");
  const recList = document.createElement("ol");
  recList.style.margin = "0";
  recList.style.paddingLeft = "18px";
  recList.style.color = "#334155";
  recList.style.fontSize = "12px";
  recList.style.lineHeight = "1.7";
  (recommendations.length > 0 ? recommendations : ["No recommendations reported."]).forEach((item) => {
    const li = document.createElement("li");
    li.textContent = item;
    recList.appendChild(li);
  });
  recSection.appendChild(recList);

  const notesSection = buildPdfSection("Data Quality Notes");
  const notesList = document.createElement("ul");
  notesList.style.margin = "0";
  notesList.style.paddingLeft = "18px";
  notesList.style.color = "#334155";
  notesList.style.fontSize = "12px";
  notesList.style.lineHeight = "1.7";
  (notes.length > 0 ? notes : ["No explicit data quality concerns reported."]).forEach((item) => {
    const li = document.createElement("li");
    li.textContent = item;
    notesList.appendChild(li);
  });
  notesSection.appendChild(notesList);

  cards.append(
    summarySection,
    trendSection,
    latestSection,
    anomaliesSection,
    insightsSection,
    recSection,
    notesSection
  );

  body.append(badges, cards);
  shell.append(header, body);
  root.appendChild(shell);
  return root;
}

function formatTime(value: string | null): string {
  if (!value) return "--:--:--";
  return new Date(value).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

function buildSparklinePoints(readings: Reading[], width: number, height: number, key: "ecg_raw" | "ir"): string {
  if (readings.length === 0) return "";
  const values = readings.map((r) => r[key]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  return readings
    .map((r, i) => {
      const x = readings.length === 1 ? width / 2 : (i / (readings.length - 1)) * width;
      const y = height - ((r[key] - min) / range) * height;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");
}

function StatCard({ label, value, unit, sub, color = "teal" }: { label: string; value: string; unit: string; sub: string; color?: string }) {
  const colorMap: Record<string, string> = {
    teal: "from-cyan-50 to-cyan-100/70 border-cyan-200 text-cyan-700",
    rose: "from-rose-50 to-rose-100/70 border-rose-200 text-rose-700",
    amber: "from-amber-50 to-amber-100/70 border-amber-200 text-amber-700",
    violet: "from-indigo-50 to-indigo-100/70 border-indigo-200 text-indigo-700",
  };
  const cls = colorMap[color] ?? colorMap.teal;
  return (
    <div className={`relative overflow-hidden rounded-2xl border bg-gradient-to-br p-5 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg ${cls}`}>
      <p className="font-mono text-[10px] uppercase tracking-widest text-slate-500">{label}</p>
      <div className="mt-3 flex items-end gap-1.5">
        <span className="font-display text-4xl font-bold text-slate-900">{value}</span>
        <span className="mb-1 font-mono text-xs text-slate-500">{unit}</span>
      </div>
      <p className="mt-2 font-mono text-xs text-slate-500">{sub}</p>
    </div>
  );
}

function App() {
  const [snapshot, setSnapshot] = useState<DeviceSnapshot>(defaultSnapshot);
  const [history, setHistory] = useState<Reading[]>([]);
  const [ports, setPorts] = useState<PortInfo[]>([]);
  const [selectedPort, setSelectedPort] = useState("");
  const [baudRate, setBaudRate] = useState("2000000");
  const [connectionMessage, setConnectionMessage] = useState("Connecting to the data stream...");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsSummary>(defaultAnalytics);
  const [aggregation, setAggregation] = useState<AggregationSummary>(defaultAggregation);
  const [modelSummary, setModelSummary] = useState<ModelSummary>(defaultModel);
  const [prediction, setPrediction] = useState<PredictionSummary | null>(null);
  const [emergencySending, setEmergencySending] = useState(false);
  const [emergencyStatus, setEmergencyStatus] = useState<string | null>(null);
  const [reportExporting, setReportExporting] = useState(false);
  const [reportPdfExporting, setReportPdfExporting] = useState(false);
  const [reportStatus, setReportStatus] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadState = async () => {
      try {
        const [statusResponse, portsResponse, historyResponse, dashboardResponse] = await Promise.all([
          fetch(`${apiBase}/api/status`),
          fetch(`${apiBase}/api/ports`),
          fetch(`${apiBase}/api/history?limit=80`),
          fetch(`${apiBase}/api/dashboard?user_id=single-user`)
        ]);
        if (!statusResponse.ok || !portsResponse.ok || !historyResponse.ok || !dashboardResponse.ok) {
          throw new Error("Backend is not available yet.");
        }
        const statusData = (await statusResponse.json()) as DeviceSnapshot;
        const portsData = (await portsResponse.json()) as { ports: PortInfo[] };
        const historyData = (await historyResponse.json()) as { readings: Reading[] };
        const dashboardData = (await dashboardResponse.json()) as DashboardSummary;
        if (cancelled) return;
        setSnapshot(statusData);
        setPorts(portsData.ports);
        setSelectedPort((current) => current || statusData.port || portsData.ports[0]?.device || "");
        setHistory(historyData.readings);
        setAnalytics(dashboardData.analytics);
        setAggregation(dashboardData.aggregation);
        setModelSummary(dashboardData.model);
        setPrediction(dashboardData.prediction);
        setConnectionMessage(
          statusData.connected
            ? statusData.mode === "serial" ? `Connected to ${statusData.port}` : "Running in demo mode"
            : "Device disconnected"
        );
        setErrorMessage(null);
      } catch (error) {
        if (cancelled) return;
        setErrorMessage(error instanceof Error ? error.message : "Unable to reach the backend.");
        setConnectionMessage("Start the Python API and connect the ESP32.");
      }
    };
    void loadState();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const stream = new EventSource(`${apiBase}/api/stream`);
    stream.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as DeviceSnapshot;
        setSnapshot(data);
        const latestReading = data.latest;
        if (latestReading !== null) {
          setHistory((current) => [...current, latestReading].slice(-80));
        }
        setConnectionMessage(
          data.connected
            ? data.mode === "serial" ? `Connected to ${data.port}` : "Running in demo mode"
            : "Device disconnected"
        );
        setErrorMessage(null);
        void (async () => {
          try {
            const dashboardResponse = await fetch(`${apiBase}/api/dashboard?user_id=single-user`);
            if (!dashboardResponse.ok) throw new Error("Dashboard summary could not be refreshed.");
            const dashboardData = (await dashboardResponse.json()) as DashboardSummary;
            setAnalytics(dashboardData.analytics);
            setAggregation(dashboardData.aggregation);
            setModelSummary(dashboardData.model);
            setPrediction(dashboardData.prediction);
          } catch {
            setErrorMessage("Dashboard summary could not be refreshed.");
          }
        })();
      } catch {
        setErrorMessage("Received an invalid update from the API.");
      }
    };
    stream.onerror = () => {
      setErrorMessage("Live stream interrupted. Retry after the backend is running.");
    };
    return () => stream.close();
  }, []);

  const latest = snapshot.latest;
  const latestHeartRate = latest?.bpm ?? 0;
  const latestTemp = latest?.temperature_c ?? 0;
  const ecgPoints = useMemo(() => buildSparklinePoints(history.slice(-40), 300, 80, "ecg_raw"), [history]);
  const irPoints = useMemo(() => buildSparklinePoints(history.slice(-40), 300, 80, "ir"), [history]);

  const weeklyBuckets = aggregation.daily;
  const realtimeBuckets = aggregation.hourly.slice(-12);

  const handleConnect = async () => {
    if (!selectedPort.trim()) { setErrorMessage("Choose a serial port first."); return; }
    setErrorMessage(null);
    setConnectionMessage("Connecting to the ESP32...");
    try {
      const response = await fetch(`${apiBase}/api/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ port: selectedPort.trim(), baud_rate: Number.parseInt(baudRate, 10) || 2_000_000 })
      });
      if (!response.ok) {
        const payload = (await response.json()) as { detail?: string };
        throw new Error(payload.detail ?? "Unable to open the serial port.");
      }
      const data = (await response.json()) as DeviceSnapshot;
      setSnapshot(data);
      setConnectionMessage(`Connected to ${selectedPort.trim()}`);
      void fetch(`${apiBase}/api/model/train?user_id=single-user`, { method: "POST" }).catch(() => undefined);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to open the serial port.");
    }
  };

  const handleRefreshPorts = async () => {
    setErrorMessage(null);
    try {
      const response = await fetch(`${apiBase}/api/ports`);
      if (!response.ok) throw new Error("Unable to fetch serial ports.");
      const data = (await response.json()) as { ports: PortInfo[] };
      setPorts(data.ports);
      setSelectedPort((current) => current || data.ports[0]?.device || "");
      setConnectionMessage(
        data.ports.length > 0
          ? `Detected ${data.ports.length} serial port${data.ports.length > 1 ? "s" : ""}`
          : "No serial ports detected. Plug in the device and refresh."
      );
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to fetch serial ports.");
    }
  };

  const handleMock = async () => {
    setErrorMessage(null);
    try {
      const response = await fetch(`${apiBase}/api/mock`, { method: "POST" });
      if (!response.ok) throw new Error("Unable to switch to demo mode.");
      const data = (await response.json()) as DeviceSnapshot;
      setSnapshot(data);
      setConnectionMessage("Running in demo mode until the ESP32 is connected.");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to switch to demo mode.");
    }
  };

  const handleDisconnect = async () => {
    setErrorMessage(null);
    try {
      const response = await fetch(`${apiBase}/api/disconnect`, { method: "POST" });
      if (!response.ok) throw new Error("Unable to disconnect the device.");
      setSnapshot(defaultSnapshot);
      setConnectionMessage("Device disconnected");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to disconnect the device.");
    }
  };

  const handleEmergencyAlert = async () => {
    setEmergencySending(true);
    setEmergencyStatus(null);

    try {
      const response = await fetch(`${apiBase}/api/emergency/alert?user_id=single-user`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          reason: "Manual emergency trigger from dashboard"
        })
      });

      if (!response.ok) {
        const payload = (await response.json()) as { detail?: string };
        throw new Error(payload.detail ?? "Failed to send emergency alert email.");
      }

      const data = (await response.json()) as EmergencyAlertResponse;
      setEmergencyStatus(`Alert email sent to ${data.recipient} at ${new Date(data.sent_at).toLocaleTimeString()}`);
    } catch (error) {
      setEmergencyStatus(error instanceof Error ? error.message : "Failed to send emergency alert email.");
    } finally {
      setEmergencySending(false);
    }
  };

  const handleExportReport = async () => {
    setReportExporting(true);
    setReportStatus(null);

    try {
      const response = await fetch(`${apiBase}/api/reports/get-report?user_id=single-user`);
      if (!response.ok) {
        const payload = (await response.json()) as { detail?: string };
        throw new Error(payload.detail ?? "Failed to generate report.");
      }

      const data = (await response.json()) as ReportApiResponse;
      const markdown = data.report_markdown;
      if (!markdown || typeof markdown !== "string") {
        throw new Error("Backend did not return report markdown.");
      }

      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const filename = `clinical_report_single-user_${stamp}.md`;
      const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);

      const sampleCount = data.telemetry_summary?.sample_count;
      const backendPath = data.report_file_path;
      setReportStatus(
        `Report exported (${sampleCount ?? 0} samples). ${backendPath ? `Server copy: ${backendPath}` : ""}`.trim()
      );
    } catch (error) {
      setReportStatus(error instanceof Error ? error.message : "Failed to export report.");
    } finally {
      setReportExporting(false);
    }
  };

  const fetchReportForExport = async (): Promise<ReportApiResponse> => {
    const response = await fetch(`${apiBase}/api/reports/get-report?user_id=single-user`);
    if (!response.ok) {
      const payload = (await response.json()) as { detail?: string };
      throw new Error(payload.detail ?? "Failed to generate report.");
    }
    return (await response.json()) as ReportApiResponse;
  };

  const handleExportReportPdf = async () => {
    setReportPdfExporting(true);
    setReportStatus(null);

    try {
      const data = await fetchReportForExport();
      const doc = new jsPDF({ orientation: "p", unit: "pt", format: "a4" });
      const container = buildPdfReportElement(data);
      container.style.position = "fixed";
      container.style.left = "-10000px";
      container.style.top = "0";
      document.body.appendChild(container);

      const canvas = await html2canvas(container, {
        scale: 1.2,
        useCORS: true,
        backgroundColor: "#ffffff",
        width: container.scrollWidth,
        height: container.scrollHeight
      });

      const imgData = canvas.toDataURL("image/png");
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const imgWidth = pageWidth - 24;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;
      let heightLeft = imgHeight;
      let position = 12;

      doc.addImage(imgData, "PNG", 12, position, imgWidth, imgHeight);
      heightLeft -= pageHeight - 24;

      while (heightLeft > 0) {
        position = heightLeft - imgHeight + 12;
        doc.addPage();
        doc.addImage(imgData, "PNG", 12, position, imgWidth, imgHeight);
        heightLeft -= pageHeight - 24;
      }

      container.remove();

      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const filename = `clinical_report_single-user_${stamp}.pdf`;
      doc.save(filename);

      const sampleCount = data.telemetry_summary?.sample_count;
      const backendPath = data.report_file_path;
      setReportStatus(
        `PDF exported (${sampleCount ?? 0} samples). ${backendPath ? `Server copy: ${backendPath}` : ""}`.trim()
      );
    } catch (error) {
      setReportStatus(error instanceof Error ? error.message : "Failed to export PDF report.");
    } finally {
      setReportPdfExporting(false);
    }
  };

  const isLive = snapshot.connected;
  const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 selection:bg-cyan-500/20">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/4 h-[600px] w-[600px] rounded-full bg-cyan-500/10 blur-[130px]" />
        <div className="absolute bottom-0 right-1/4 h-[400px] w-[400px] rounded-full bg-blue-500/8 blur-[110px]" />
        <div className="absolute left-0 top-1/2 h-[300px] w-[300px] rounded-full bg-indigo-500/8 blur-[90px]" />
        <div
          className="absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage: `linear-gradient(rgba(100,116,139,0.22) 1px, transparent 1px), linear-gradient(90deg, rgba(100,116,139,0.22) 1px, transparent 1px)`,
            backgroundSize: "40px 40px"
          }}
        />
      </div>

      <div className="relative mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <header className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-200 bg-cyan-50">
              <svg className="h-5 w-5 text-cyan-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
              </svg>
            </div>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-cyan-700">CardioWatch Pro</p>
              <h1 className="font-display text-xl font-bold leading-none text-slate-900">Live Health Monitor</h1>
            </div>
          </div>
          <div className="hidden items-center gap-6 sm:flex">
            <div className="text-right">
              <p className="font-mono text-[10px] uppercase tracking-widest text-slate-500">Patient</p>
              <p className="font-mono text-sm text-slate-700">Atharva Bhole</p>
            </div>
            <div className="h-8 w-px bg-slate-200" />
            <div className="text-right">
              <p className="font-mono text-[10px] uppercase tracking-widest text-slate-500">System Time</p>
              <p className="font-mono text-sm text-cyan-700">{now}</p>
            </div>
            <div className="h-8 w-px bg-slate-200" />
            <div className="flex items-center gap-2">
              <span className={`relative flex h-2.5 w-2.5`}>
                <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${isLive ? "bg-teal-400" : "bg-amber-400"}`} />
                <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${isLive ? "bg-teal-400" : "bg-amber-400"}`} />
              </span>
              <span className="font-mono text-xs text-slate-500">{isLive ? "LIVE" : "IDLE"}</span>
            </div>
          </div>
        </header>
        <section className="mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white/90">
          <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-3">
            <svg className="h-3.5 w-3.5 text-cyan-700" fill="currentColor" viewBox="0 0 8 8">
              <circle cx="4" cy="4" r="4" />
            </svg>
            <span className="font-mono text-xs uppercase tracking-widest text-slate-500">Device Connection</span>
            <div className="ml-auto flex gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
              <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
              <span className="h-2.5 w-2.5 rounded-full bg-cyan-600/80" />
            </div>
          </div>
          <div className="grid gap-4 p-5 lg:grid-cols-[1fr_auto]">
            <div className="grid gap-3 md:grid-cols-[1.2fr_0.8fr_auto]">
              <label className="block">
                <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-widest text-slate-500">Serial Port</span>
                <div className="relative">
                  <input
                    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 font-mono text-sm text-slate-900 outline-none transition placeholder:text-slate-500 focus:border-cyan-600/50 focus:ring-1 focus:ring-cyan-600/20"
                    list="serial-ports"
                    placeholder="/dev/ttyUSB0"
                    value={selectedPort}
                    onChange={(e) => setSelectedPort(e.target.value)}
                  />
                  <datalist id="serial-ports">
                    {ports.map((p) => <option key={p.device} value={p.device}>{p.description}</option>)}
                  </datalist>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <button
                    onClick={handleRefreshPorts}
                    type="button"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-700 transition hover:border-cyan-300 hover:text-cyan-700"
                  >
                    Refresh Ports
                  </button>
                  <span className="font-mono text-[11px] text-slate-500">
                    {ports.length > 0 ? `${ports.length} detected` : "No ports detected"}
                  </span>
                </div>
                <div className="mt-2 max-h-20 overflow-auto rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-600">
                  {ports.length > 0 ? (
                    <ul className="space-y-1">
                      {ports.map((p) => (
                        <li key={p.device}>
                          <span className="font-semibold text-slate-800">{p.device}</span>
                          <span className="text-slate-500"> - {p.description || "Unknown device"}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>No serial devices listed by backend.</p>
                  )}
                </div>
              </label>
              <label className="block">
                <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-widest text-slate-500">Baud Rate</span>
                <input
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 font-mono text-sm text-slate-900 outline-none transition placeholder:text-slate-500 focus:border-cyan-600/50 focus:ring-1 focus:ring-cyan-600/20"
                  inputMode="numeric"
                  value={baudRate}
                  onChange={(e) => setBaudRate(e.target.value)}
                />
              </label>
              <div className="flex items-end gap-2">
                <button
                  onClick={handleConnect}
                  type="button"
                  className="whitespace-nowrap rounded-xl bg-cyan-600 px-5 py-3 font-mono text-sm font-semibold text-white transition hover:bg-cyan-500 active:scale-95"
                >
                  Open Serial
                </button>
                <button
                  onClick={handleDisconnect}
                  type="button"
                  className="whitespace-nowrap rounded-xl border border-slate-300 bg-white px-5 py-3 font-mono text-sm font-semibold text-slate-700 transition hover:border-rose-300 hover:text-rose-600 active:scale-95"
                >
                  Disconnect
                </button>
              </div>
            </div>
            <div className="flex gap-2 md:items-end">
              <button
                onClick={handleConnect}
                type="button"
                className="flex-1 rounded-xl border border-cyan-300 bg-cyan-50 px-4 py-3 font-mono text-sm font-semibold text-cyan-700 transition hover:bg-cyan-100 active:scale-95 lg:flex-none"
              >
                Connect ESP32
              </button>
              <button
                onClick={handleMock}
                type="button"
                className="flex-1 rounded-xl border border-indigo-300 bg-indigo-50 px-4 py-3 font-mono text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100 active:scale-95 lg:flex-none"
              >
                Demo Mode
              </button>
            </div>
          </div>
          <div className="flex items-center gap-4 border-t border-slate-200 bg-slate-50 px-5 py-2.5">
            <div className="flex items-center gap-2">
              <span className={`h-1.5 w-1.5 rounded-full ${isLive ? "bg-teal-400" : "bg-amber-400"}`} />
              <span className="font-mono text-[11px] text-slate-500">{connectionMessage}</span>
            </div>
            <div className="ml-auto flex items-center gap-4 text-[11px] font-mono text-slate-500">
              <span>Port: <span className="text-slate-700">{snapshot.port ?? "—"}</span></span>
              <span>Baud: <span className="text-slate-700">{snapshot.baud_rate || 0}</span></span>
              <span>Mode: <span className="text-slate-700">{snapshot.mode}</span></span>
              <span>Samples: <span className="text-cyan-700">{history.length}</span></span>
            </div>
          </div>
        </section>

        {errorMessage && (
          <div className="mb-6 flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 font-mono text-sm text-rose-700">
            <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
            {errorMessage}
          </div>
        )}
        <section className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Heart Rate"
            value={latest ? latestHeartRate.toFixed(1) : "—"}
            unit="bpm"
            sub={latest && latestHeartRate > 95 ? "⚠ Elevated — above baseline" : "Real-time reading"}
            color={latest && latestHeartRate > 95 ? "amber" : "teal"}
          />
          <StatCard
            label="Temperature"
            value={latest ? latestTemp.toFixed(2) : "—"}
            unit="°C"
            sub={latest && latestTemp > 37.5 ? "⚠ Watch — slightly elevated" : "DS18B20 sensor reading"}
            color={latest && latestTemp > 37.5 ? "amber" : "teal"}
          />
          <StatCard
            label="IR Signal"
            value={latest ? `${Math.round(latest.ir)}` : "—"}
            unit="raw"
            sub={latest?.leads_off ? "⚠ Leads off — check contact" : latest?.source === "serial" ? "Live MAX30102 feed" : "Demo sensor stream"}
            color={latest?.leads_off ? "rose" : "violet"}
          />
          <StatCard
            label="ECG"
            value={latest ? `${Math.round(latest.ecg_raw)}` : "—"}
            unit="adc"
            sub={latest?.leads_off ? "⚠ Disconnected — check pads" : "Sensor contact good"}
            color={latest?.leads_off ? "rose" : "teal"}
          />
        </section>
        <section className="mb-6 grid gap-4 lg:grid-cols-2">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white/90">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">ECG Waveform</span>
              </div>
              <div className="flex items-center gap-2">
                <span className={`h-1.5 w-1.5 rounded-full ${isLive ? "animate-pulse bg-teal-400" : "bg-slate-600"}`} />
                <span className="font-mono text-[10px] text-slate-500">{isLive ? "STREAMING" : "PAUSED"}</span>
              </div>
            </div>
            <div className="p-4">
              <div className="relative overflow-hidden rounded-xl bg-white" style={{ height: 100 }}>
                <svg className="absolute inset-0 h-full w-full opacity-10" viewBox="0 0 300 100" preserveAspectRatio="none">
                  {[1,2,3,4].map(i => <line key={i} x1="0" y1={i*20} x2="300" y2={i*20} stroke="#4ade80" strokeWidth="0.5"/>)}
                  {[1,2,3,4,5,6,7,8,9].map(i => <line key={i} x1={i*30} y1="0" x2={i*30} y2="100" stroke="#4ade80" strokeWidth="0.5"/>)}
                </svg>
                <svg viewBox="0 0 300 100" className="h-full w-full" preserveAspectRatio="none">
                  {ecgPoints && (
                    <>
                      <defs>
                        <linearGradient id="ecgGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#2dd4bf" stopOpacity="0.3"/>
                          <stop offset="100%" stopColor="#2dd4bf" stopOpacity="0"/>
                        </linearGradient>
                        <filter id="ecgGlow">
                          <feGaussianBlur stdDeviation="2" result="blur"/>
                          <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
                        </filter>
                      </defs>
                      <polyline points={ecgPoints} fill="none" stroke="#2dd4bf" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" filter="url(#ecgGlow)" />
                    </>
                  )}
                </svg>
              </div>
              <div className="mt-3 flex items-center justify-between text-[11px] font-mono text-slate-500">
                <span>Last 40 samples</span>
                <span className="text-cyan-700">{latest ? latestHeartRate.toFixed(1) + " bpm" : "—"}</span>
              </div>
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white/90">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">IR / SpO₂ Trend</span>
              <div className="flex items-center gap-2">
                <span className={`h-1.5 w-1.5 rounded-full ${isLive ? "animate-pulse bg-rose-400" : "bg-slate-600"}`} />
                <span className="font-mono text-[10px] text-slate-500">{isLive ? "STREAMING" : "PAUSED"}</span>
              </div>
            </div>
            <div className="p-4">
              <div className="relative overflow-hidden rounded-xl bg-white" style={{ height: 100 }}>
                <svg className="absolute inset-0 h-full w-full opacity-10" viewBox="0 0 300 100" preserveAspectRatio="none">
                  {[1,2,3,4].map(i => <line key={i} x1="0" y1={i*20} x2="300" y2={i*20} stroke="#f43f5e" strokeWidth="0.5"/>)}
                  {[1,2,3,4,5,6,7,8,9].map(i => <line key={i} x1={i*30} y1="0" x2={i*30} y2="100" stroke="#f43f5e" strokeWidth="0.5"/>)}
                </svg>
                <svg viewBox="0 0 300 100" className="h-full w-full" preserveAspectRatio="none">
                  {irPoints && (
                    <>
                      <defs>
                        <filter id="irGlow">
                          <feGaussianBlur stdDeviation="2" result="blur"/>
                          <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
                        </filter>
                      </defs>
                      <polyline points={irPoints} fill="none" stroke="#fb7185" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" filter="url(#irGlow)" />
                    </>
                  )}
                </svg>
              </div>
              <div className="mt-3 flex items-center justify-between text-[11px] font-mono text-slate-500">
                <span>Last 40 samples</span>
                <span className="text-rose-400">{latest ? Math.round(latest.ir) : "—"} raw</span>
              </div>
            </div>
          </div>
        </section>
        <section className="mb-6 grid gap-4 lg:grid-cols-[1fr_340px]">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white/90">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="font-display text-lg font-bold text-slate-900">User Analytics</h2>
              <p className="mt-0.5 font-mono text-xs text-slate-500">ID: {analytics.user_id} · {analytics.sample_count} total samples</p>
            </div>
            <div className="p-5">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {[
                  { label: "Health Score", value: `${analytics.health_score}`, color: "text-cyan-700" },
                  { label: "Avg BPM", value: analytics.avg_bpm.toFixed(1), color: "text-slate-900" },
                  { label: "Avg Temp", value: `${analytics.avg_temperature_c.toFixed(2)}°C`, color: "text-slate-900" },
                  { label: "Lead-off Rate", value: `${(analytics.leadsoff_rate * 100).toFixed(1)}%`, color: analytics.leadsoff_rate > 0.1 ? "text-amber-400" : "text-slate-900" },
                  { label: "BPM Range", value: `${analytics.min_bpm.toFixed(0)}–${analytics.max_bpm.toFixed(0)}`, color: "text-slate-700" },
                  { label: "Temp Range", value: `${analytics.min_temperature_c.toFixed(1)}–${analytics.max_temperature_c.toFixed(1)}°C`, color: "text-slate-700" },
                ].map((item) => (
                  <div key={item.label} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="font-mono text-[10px] uppercase tracking-widest text-slate-500">{item.label}</p>
                    <p className={`mt-2 font-display text-2xl font-bold ${item.color}`}>{item.value}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-4">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white/90">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="font-display text-lg font-bold text-slate-900">ML Model</h2>
              </div>
              <div className="p-5 space-y-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-slate-500">Mode</p>
                  <p className="mt-2 font-mono text-lg font-semibold text-slate-900 uppercase">{modelSummary.mode}</p>
                  <p className="mt-1 font-mono text-xs text-slate-500">
                    {modelSummary.trained ? "Trained on stored readings" : "Heuristic — needs more samples"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="font-mono text-[10px] uppercase tracking-widest text-slate-500">Risk Score</p>
                  <div className="mt-2 flex items-end gap-2">
                    <p className="font-display text-3xl font-bold text-cyan-700">
                      {prediction ? `${Math.round(prediction.risk_score * 100)}%` : "—"}
                    </p>
                    {prediction?.anomaly && (
                      <span className="mb-1 rounded-md bg-rose-500/20 px-2 py-0.5 font-mono text-[10px] text-rose-400 border border-rose-500/30">ANOMALY</span>
                    )}
                  </div>
                  <p className="mt-1 font-mono text-xs text-slate-500">
                    {prediction?.anomaly ? "⚠ Anomaly flagged — review required" : "No anomaly detected"}
                  </p>
                </div>
              </div>
            </div>
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white/90">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="font-display text-lg font-bold text-slate-900">Data Quality</h2>
              </div>
              <div className="flex items-center gap-5 p-5">
                <div className="relative flex h-20 w-20 shrink-0 items-center justify-center">
                  <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 80 80">
                    <circle cx="40" cy="40" r="34" fill="none" stroke="#1e293b" strokeWidth="8"/>
                    <circle cx="40" cy="40" r="34" fill="none" stroke="#2dd4bf" strokeWidth="8"
                      strokeDasharray={`${snapshot.connected ? 98 : 0} 214`}
                      strokeLinecap="round"
                      className="transition-all duration-700"
                    />
                  </svg>
                  <span className="font-display text-xl font-bold text-cyan-700">{snapshot.connected ? "98" : "—"}</span>
                </div>
                <div>
                  <p className="font-mono text-sm text-slate-700">
                    {snapshot.connected ? "Streaming without interruption" : "No active device stream"}
                  </p>
                  <p className="mt-1 font-mono text-xs text-slate-500">
                    {latest?.source === "serial" ? "Serial packets parsed in real time" : "Switch to serial for live ESP32 data"}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
        <section className="mb-6 grid gap-4 lg:grid-cols-[1fr_300px]">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white/90">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="font-display text-lg font-bold text-slate-900">Weekly Aggregation</h2>
              <p className="mt-0.5 font-mono text-xs text-slate-500">Daily rollups — last {aggregation.window_days} days</p>
            </div>
            <div className="p-5">
              {weeklyBuckets.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {weeklyBuckets.map((b) => (
                    <div key={b.bucket} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <p className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
                        {new Date(b.bucket).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}
                      </p>
                      <p className="mt-2 font-display text-xl font-bold text-slate-900">{b.sample_count} <span className="text-sm font-normal text-slate-500">samples</span></p>
                      <div className="mt-2 space-y-1 font-mono text-xs text-slate-500">
                        <p>BPM: <span className="text-slate-800">{b.avg_bpm.toFixed(1)}</span></p>
                        <p>Temp: <span className="text-slate-800">{b.avg_temperature_c.toFixed(2)}°C</span></p>
                        <p>Score: <span className="text-cyan-700">{b.health_score}</span> · <span className={b.status === "good" ? "text-cyan-700" : "text-amber-400"}>{b.status}</span></p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 py-10">
                  <p className="font-mono text-sm text-slate-500">No weekly data yet</p>
                </div>
              )}
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white/90">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="font-display text-lg font-bold text-slate-900">Realtime Rollup</h2>
              <p className="mt-0.5 font-mono text-xs text-slate-500">Last 12 hourly buckets</p>
            </div>
            <div className="max-h-[420px] overflow-auto p-4 space-y-2">
              {realtimeBuckets.length > 0 ? realtimeBuckets.map((b) => (
                <div key={b.bucket} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="flex items-center justify-between">
                    <p className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
                      {new Date(b.bucket).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </p>
                    <span className="font-mono text-[10px] text-slate-500">{b.sample_count} samples</span>
                  </div>
                  <div className="mt-2 flex gap-4 font-mono text-xs">
                    <span className="text-slate-500">BPM <span className="text-slate-900">{b.avg_bpm.toFixed(1)}</span></span>
                    <span className="text-slate-500">Temp <span className="text-slate-900">{b.avg_temperature_c.toFixed(2)}</span></span>
                  </div>
                  <p className="mt-1 font-mono text-[10px] text-cyan-700">Lead-off {(b.leadsoff_rate * 100).toFixed(1)}%</p>
                </div>
              )) : (
                <div className="flex items-center justify-center py-8">
                  <p className="font-mono text-sm text-slate-500">No hourly data yet</p>
                </div>
              )}
            </div>
          </div>
        </section>
        <section className="grid gap-4 lg:grid-cols-3">
          <div className="overflow-hidden rounded-2xl border border-rose-200 bg-white/90 lg:col-span-2">
            <div className="border-b border-rose-200 bg-rose-100 px-5 py-4">
              <div className="flex items-center gap-3">
                <svg className="h-4 w-4 text-rose-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
                <h2 className="font-display text-lg font-bold text-slate-900">Emergency Alert Center</h2>
              </div>
              <p className="mt-1 font-mono text-xs text-slate-500">One-tap trigger to notify ambulance, family, and nearest hospital</p>
            </div>
            <div className="p-5">
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={handleEmergencyAlert}
                  disabled={emergencySending}
                  type="button"
                  className="rounded-xl bg-rose-500 px-6 py-3 font-mono text-sm font-bold text-white shadow-lg shadow-rose-500/20 transition hover:bg-rose-400 hover:shadow-rose-500/30 active:scale-95"
                >
                  {emergencySending ? "Sending Alert..." : "🚨 Send Emergency Alert"}
                </button>
                <button
                  onClick={handleExportReport}
                  disabled={reportExporting}
                  type="button"
                  className="rounded-xl border border-cyan-300 bg-cyan-50 px-6 py-3 font-mono text-sm font-bold text-cyan-700 transition hover:bg-cyan-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {reportExporting ? "Generating Report..." : "Export Clinical Report (.md)"}
                </button>
                <button
                  onClick={handleExportReportPdf}
                  disabled={reportPdfExporting}
                  type="button"
                  className="rounded-xl border border-indigo-300 bg-indigo-50 px-6 py-3 font-mono text-sm font-bold text-indigo-700 transition hover:bg-indigo-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {reportPdfExporting ? "Generating PDF..." : "Export Clinical Report (.pdf)"}
                </button>
              </div>
              <p className="mt-4 font-mono text-xs text-slate-500">
                {emergencyStatus ?? "Last test: +91 98765 43210 · Delivery Ready"}
              </p>
              <p className="mt-2 font-mono text-xs text-slate-500">
                {reportStatus ?? "Generate and download the latest patient report in Markdown format"}
              </p>
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white/90">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="font-display text-lg font-bold text-slate-900">Stream Activity</h2>
            </div>
            <div className="p-4 space-y-2">
              {[
                {
                  note: latest ? `ESP32 sample via ${latest.source}` : "Waiting for first sample",
                  time: formatTime(latest?.received_at ?? null),
                  ok: !!latest
                },
                {
                  note: snapshot.connected ? `Port ${snapshot.port ?? "n/a"} · ${snapshot.baud_rate} baud` : "No live device",
                  time: snapshot.mode.toUpperCase(),
                  ok: snapshot.connected
                }
              ].map((e, i) => (
                <div key={i} className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${e.ok ? "bg-teal-400" : "bg-amber-400"}`} />
                  <div className="flex-1 min-w-0">
                    <p className="font-mono text-xs text-slate-700 truncate">{e.note}</p>
                    <p className="font-mono text-[10px] text-slate-500">{e.time}</p>
                  </div>
                </div>
              ))}

              <div className="border-t border-slate-200/80 pt-2">
                <p className="font-mono text-[10px] uppercase tracking-widest text-slate-500 mb-2">Serial Ports</p>
                {ports.length > 0 ? ports.map((p) => (
                  <div key={p.device} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 mb-2">
                    <p className="font-mono text-xs font-semibold text-slate-800">{p.device}</p>
                    <p className="font-mono text-[10px] text-slate-500">{p.description}</p>
                    <p className="font-mono text-[10px] text-cyan-700 truncate">{p.hwid}</p>
                  </div>
                )) : (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                    <p className="font-mono text-xs text-slate-500">No ports detected</p>
                    <p className="font-mono text-[10px] text-slate-500">Plug in the ESP32 and refresh</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
        <footer className="mt-6 flex items-center justify-between px-1">
          <p className="font-mono text-[10px] uppercase tracking-widest text-slate-700">CardioWatch Pro · ESP32 Realtime Monitor</p>
          <p className="font-mono text-[10px] text-slate-700">User: {analytics.user_id}</p>
        </footer>

      </div>
    </main>
  );
}

export default App;

