const vitals = [
  {
    label: "Heart Rate",
    value: "86",
    unit: "bpm",
    trend: "+4 from avg",
    status: "Stable",
    statusColor: "text-emerald-300"
  },
  {
    label: "Blood Oxygen",
    value: "97",
    unit: "%",
    trend: "Optimal",
    status: "Normal",
    statusColor: "text-emerald-300"
  },
  {
    label: "Body Temperature",
    value: "36.7",
    unit: "C",
    trend: "Within range",
    status: "Normal",
    statusColor: "text-emerald-300"
  },
  {
    label: "Blood Pressure",
    value: "122/80",
    unit: "mmHg",
    trend: "Slightly elevated",
    status: "Watch",
    statusColor: "text-amber-300"
  }
];

const timeline = [
  { time: "07:00 AM", note: "Morning medication completed", state: "ok" },
  { time: "10:30 AM", note: "Hydration reminder accepted", state: "ok" },
  { time: "01:15 PM", note: "Mild heart rate spike detected", state: "warn" },
  { time: "03:40 PM", note: "Breathing session completed", state: "ok" }
];

const appointments = [
  { title: "Cardio Consultation", date: "Apr 08, 2026", doctor: "Dr. M. Sharma" },
  { title: "Lab Test Review", date: "Apr 12, 2026", doctor: "Dr. R. Joshi" }
];

function App() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="dashboard-bg mx-auto min-h-screen max-w-7xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
        <section className="animate-riseIn rounded-3xl border border-white/10 bg-slate-900/60 p-5 shadow-glow backdrop-blur-xl sm:p-7">
          <header className="mb-6 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="font-body text-sm uppercase tracking-[0.28em] text-accent/90">Smart Health Monitor</p>
              <h1 className="font-display text-3xl font-semibold sm:text-4xl">Live Wellness Dashboard</h1>
              <p className="mt-2 max-w-2xl font-body text-sm text-slate-300 sm:text-base">
                Patient: <span className="text-white">Aarav Kulkarni</span> | Device synced 14 seconds ago
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm sm:flex sm:items-center">
              <button className="rounded-xl border border-accent/40 bg-accent/10 px-4 py-2 font-body font-semibold text-accent transition hover:bg-accent/20">
                Health History
              </button>
              <button className="rounded-xl border border-pulse/40 bg-pulse/10 px-4 py-2 font-body font-semibold text-pulse transition hover:bg-pulse/20">
                Emergency Route
              </button>
            </div>
          </header>

          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {vitals.map((vital, index) => (
              <article
                key={vital.label}
                className="rounded-2xl border border-white/10 bg-slate-950/50 p-4 shadow-lg transition duration-300 hover:-translate-y-1 hover:border-accent/50"
                style={{ animationDelay: `${index * 90}ms` }}
              >
                <p className="font-body text-xs uppercase tracking-[0.18em] text-slate-400">{vital.label}</p>
                <div className="mt-3 flex items-end gap-2">
                  <span className="font-display text-3xl font-semibold text-white">{vital.value}</span>
                  <span className="pb-1 font-body text-sm text-slate-300">{vital.unit}</span>
                </div>
                <p className="mt-2 font-body text-sm text-slate-300">{vital.trend}</p>
                <p className={`mt-2 font-body text-sm font-semibold ${vital.statusColor}`}>{vital.status}</p>
              </article>
            ))}

            <article className="rounded-2xl border border-white/10 bg-slate-950/55 p-4 sm:col-span-2 xl:col-span-1">
              <p className="font-body text-xs uppercase tracking-[0.2em] text-slate-400">ECG Status</p>
              <div className="mt-3 rounded-xl bg-gradient-to-b from-slate-900 to-slate-950 p-3">
                <div className="ecg-lines h-20 w-full" />
              </div>
              <div className="mt-3 flex items-center gap-2">
                <span className="h-2.5 w-2.5 animate-pulseSoft rounded-full bg-accent" />
                <p className="font-body text-sm text-emerald-300">Connected</p>
              </div>
            </article>
          </section>

          <section className="mt-6 grid gap-4 lg:grid-cols-3">
            <article className="rounded-2xl border border-white/10 bg-slate-950/55 p-5 lg:col-span-2">
              <h2 className="font-display text-xl font-semibold">Emergency Alert Center</h2>
              <p className="mt-1 font-body text-sm text-slate-300">One-tap trigger to notify ambulance, family and nearest hospital.</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <button className="rounded-xl bg-rose-500 px-5 py-2.5 font-body font-semibold text-white transition hover:bg-rose-400">
                  Send Emergency Alert
                </button>
                <button className="rounded-xl bg-emerald-500 px-5 py-2.5 font-body font-semibold text-white transition hover:bg-emerald-400">
                  Test SMS
                </button>
                <button className="rounded-xl border border-white/20 bg-white/5 px-5 py-2.5 font-body font-semibold text-slate-200 transition hover:bg-white/10">
                  Call Care Team
                </button>
              </div>
              <p className="mt-4 font-body text-sm text-slate-400">Last test message sent to +91 98765 43210 | Delivery status: Success</p>
            </article>

            <article className="rounded-2xl border border-white/10 bg-slate-950/55 p-5">
              <h2 className="font-display text-xl font-semibold">Daily Score</h2>
              <div className="mt-4 flex items-center gap-4">
                <div className="relative flex h-24 w-24 items-center justify-center rounded-full border-8 border-accent/30 bg-slate-900">
                  <span className="font-display text-2xl font-bold text-accent">84</span>
                </div>
                <div>
                  <p className="font-body text-sm text-slate-300">Good stability today</p>
                  <p className="font-body text-xs text-slate-400">Sleep, hydration and heart data are balanced.</p>
                </div>
              </div>
            </article>
          </section>

          <section className="mt-6 grid gap-4 lg:grid-cols-2">
            <article className="rounded-2xl border border-white/10 bg-slate-950/55 p-5">
              <h2 className="font-display text-xl font-semibold">Today Activity</h2>
              <ul className="mt-4 space-y-3">
                {timeline.map((entry) => (
                  <li key={entry.time} className="flex items-start gap-3 rounded-xl bg-white/[0.03] p-3">
                    <span
                      className={`mt-1 h-2.5 w-2.5 rounded-full ${entry.state === "ok" ? "bg-accent" : "bg-amber-300"}`}
                    />
                    <div>
                      <p className="font-body text-sm text-slate-200">{entry.note}</p>
                      <p className="font-body text-xs text-slate-400">{entry.time}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </article>

            <article className="rounded-2xl border border-white/10 bg-slate-950/55 p-5">
              <h2 className="font-display text-xl font-semibold">Upcoming Appointments</h2>
              <ul className="mt-4 space-y-3">
                {appointments.map((item) => (
                  <li key={item.title} className="rounded-xl bg-white/[0.03] p-3">
                    <p className="font-body text-sm font-semibold text-slate-100">{item.title}</p>
                    <p className="font-body text-xs text-slate-300">{item.date}</p>
                    <p className="font-body text-xs text-accent">{item.doctor}</p>
                  </li>
                ))}
              </ul>
            </article>
          </section>
        </section>
      </div>
    </main>
  );
}

export default App;
