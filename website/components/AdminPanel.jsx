'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { signOut } from "next-auth/react";
import { adminApiClient, superAdminApiClient, publicApi, store, money, fmtDate } from "../lib/admin-api.js";
import { RichText, EventCard } from "./ChatPanel.jsx";

const SLUG    = "leisureville-sigiriya";
const POLL_MS = 30_000;

function timeSince(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  return `${Math.floor(s / 60)}m ago`;
}

function fmtBookedAt(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const mon = d.toLocaleString("en-US", { month: "short" });
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()} ${mon} · ${hh}:${mm}`;
}

const STATUS_LABEL = {
  pending:   "Pending",
  confirmed: "Confirmed",
  cancelled: "Cancelled",
  requested: "Requested",
};
const STATUS_ICON = {
  pending:   "M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10zM12 8v4M12 16h.01",
  confirmed: "M20 6L9 17l-5-5",
  cancelled: "M18 6L6 18M6 6l12 12",
  requested: "M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10zM12 8v4M12 16h.01",
};
function Status({ value }) {
  const path = STATUS_ICON[value];
  return (
    <span className={`status status-${value}`}>
      {path && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>}
      {STATUS_LABEL[value] || value}
    </span>
  );
}

// ── Toast ─────────────────────────────────────────────────────────────────────
function useToast() {
  const [items, setItems] = useState([]);
  const show = useCallback((type, msg) => {
    const id = Date.now() + Math.random();
    setItems(prev => [...prev, { id, type, msg }]);
    setTimeout(() => setItems(prev => prev.filter(x => x.id !== id)), 3800);
  }, []);
  return {
    items,
    success: msg => show("success", msg),
    error:   msg => show("error",   msg),
  };
}
function ToastStack({ items }) {
  if (!items.length) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {items.map(t => (
        <div key={t.id} className={`toast toast-${t.type}`}>
          {t.type === "success"
            ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
            : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
          }
          <span>{t.msg}</span>
        </div>
      ))}
    </div>
  );
}


// ── Count-up animation hook ───────────────────────────────────────────────────
function useCountUp(target, duration = 900) {
  const [val, setVal] = useState(0);
  useEffect(() => {
    if (!target) { setVal(0); return; }
    let start = null;
    const step = (ts) => {
      if (!start) start = ts;
      const p = Math.min((ts - start) / duration, 1);
      const e = 1 - Math.pow(1 - p, 3);
      setVal(Math.round(e * target));
      if (p < 1) requestAnimationFrame(step);
      else setVal(target);
    };
    requestAnimationFrame(step);
  }, [target, duration]);
  return val;
}

// ── Stat cards ────────────────────────────────────────────────────────────────
const ICONS = {
  arrivals:   "M5 12h14M12 5l7 7-7 7",
  departures: "M19 12H5M12 5l-7 7 7 7",
  inhouse:    "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  pending:    "M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10zM12 6v6l4 2",
handoffs:   "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.15 13.09a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.26 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 9.37a16 16 0 0 0 6.72 6.72l1.73-1.73a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z",
};
function StatCard({ iconKey, value, label, action, onClick, urgent, color = "blue", delay = 0, barPct }) {
  const clickable = !!onClick;
  const animated = useCountUp(value);
  return (
    <div
      className={`stat-card stat-${color} stat-card-animated${urgent ? " stat-card-urgent" : ""}${clickable ? " stat-card-clickable" : ""}`}
      style={{ animationDelay: `${delay}ms` }}
      onClick={clickable ? onClick : undefined}
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      onKeyDown={clickable ? e => { if (e.key === "Enter" || e.key === " ") onClick(); } : undefined}
    >
      <div className="stat-card-deco" aria-hidden="true">
        <svg width="92" height="92" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
          <path d={ICONS[iconKey]}/>
        </svg>
      </div>
      <div className="stat-card-icon">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={ICONS[iconKey]}/>
        </svg>
      </div>
      <div className="stat-card-n">{animated}</div>
      <div className="stat-card-l">{label}</div>
      {barPct !== undefined && (
        <div className="stat-occ-bar-wrap">
          <div className="stat-occ-bar" style={{ width: `${barPct}%` }} />
        </div>
      )}
      {action && value > 0 && (
        <div className="stat-card-action">{action} →</div>
      )}
    </div>
  );
}

// ── Occupancy chart ───────────────────────────────────────────────────────────
function occBarColor(pct) {
  if (pct >= 80) return "#EF4444";
  if (pct >= 60) return "#F59E0B";
  if (pct >= 25) return "#D4A843";
  return "#E8DCC8";
}

function Occupancy({ days }) {
  const [hover, setHover] = useState(null);
  const total = days[0]?.total || 1;
  const todayStr = new Date().toISOString().slice(0, 10);
  return (
    <figure className="occ">
      <div className="occ-plot" onMouseLeave={() => setHover(null)}>
        {[75, 50, 25].map(g => (
          <div key={g} className="occ-grid" style={{ bottom: `${g}%` }}>
            <span>{g}%</span>
          </div>
        ))}
        {days.map((d, i) => {
          const pct = (d.occupied / total) * 100;
          const isToday = d.date === todayStr;
          return (
            <button
              key={d.date}
              className={`occ-col${isToday ? " occ-col-today" : ""}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              aria-label={`${fmtDate(d.date)}: ${d.occupied} of ${d.total} occupied (${Math.round(pct)}%)`}
            >
              <span
                className="occ-bar"
                style={{
                  height: `${Math.max(pct, d.occupied ? 4 : 0)}%`,
                  background: occBarColor(pct),
                }}
              />
              <span className="occ-x">{isToday ? "●" : fmtDate(d.date, { day: "numeric" })}</span>
              {hover === i && (
                <span className="occ-tip" role="tooltip">
                  <span>{fmtDate(d.date, { weekday: "short", day: "numeric", month: "short" })}</span>
                  <b>{d.occupied}/{d.total} rooms · {Math.round(pct)}%</b>
                </span>
              )}
            </button>
          );
        })}
      </div>
    </figure>
  );
}

// ── Revenue forecast chart ────────────────────────────────────────────────────
function RevenueForecast({ days, currency }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(...days.map(d => d.revenue), 1);
  const hasAny = days.some(d => d.revenue > 0);
  const totalRevenue = days.reduce((s, d) => s + d.revenue, 0);
  const totalBookings = days.reduce((s, d) => s + (d.bookings || 0), 0);
  const todayStr = new Date().toISOString().slice(0, 10);

  function isWeekend(iso) {
    const dow = new Date(iso + "T00:00:00").getDay();
    return dow === 0 || dow === 6;
  }

  return (
    <figure className="rev-chart">
      <div className="rfc-header">
        <div className="rfc-header-left">
          <span className="rfc-title">14-Day Revenue Forecast</span>
          <span className="rfc-sub">confirmed + pending check-ins</span>
        </div>
        {hasAny && (
          <div className="rfc-summary">
            <div className="rfc-summary-item">
              <span className="rfc-summary-val">{money(totalRevenue, currency)}</span>
              <span className="rfc-summary-label">forecast total</span>
            </div>
            <div className="rfc-summary-divider" />
            <div className="rfc-summary-item">
              <span className="rfc-summary-val">{totalBookings}</span>
              <span className="rfc-summary-label">booking{totalBookings !== 1 ? "s" : ""}</span>
            </div>
          </div>
        )}
      </div>

      {!hasAny ? (
        <div className="rfc-empty">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 3v18h18M7 16l4-4 4 4 4-4"/>
          </svg>
          <div>
            <p className="rfc-empty-title">No upcoming revenue</p>
            <p className="rfc-empty-sub">No confirmed or pending check-ins in the next 14 days.</p>
          </div>
        </div>
      ) : (
        <div className="rev-plot rev-plot-forecast" onMouseLeave={() => setHover(null)}>
          {[75, 50, 25].map(g => (
            <div key={g} className="rev-grid" style={{ bottom: `${g}%` }} aria-hidden="true" />
          ))}
          {days.map((d, i) => {
            const pct = (d.revenue / max) * 100;
            const isToday = d.date === todayStr;
            const weekend = isWeekend(d.date);
            const dayAbbr = fmtDate(d.date, { weekday: "short" }).slice(0, 2);
            const dayNum  = fmtDate(d.date, { day: "numeric" });
            return (
              <button
                key={d.date}
                className={`rev-col${isToday ? " rev-col-today" : ""}${weekend ? " rev-col-weekend" : ""}`}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                aria-label={`${fmtDate(d.date, { weekday: "long", day: "numeric", month: "short" })}: ${money(d.revenue, currency)}`}
              >
                <span className="rev-bar" style={{ height: `${Math.max(pct, d.revenue ? 4 : 0)}%` }} />
                <span className="rev-x">
                  <span className="rev-x-day">{dayAbbr}</span>
                  <span className="rev-x-num">{dayNum}</span>
                </span>
                {hover === i && (
                  <span className="rev-tip" role="tooltip">
                    <span>{fmtDate(d.date, { weekday: "short", day: "numeric", month: "short" })}</span>
                    <b>{d.revenue > 0 ? money(d.revenue, currency) : "No revenue"}</b>
                    {d.bookings > 0 && <small>{d.bookings} booking{d.bookings !== 1 ? "s" : ""}</small>}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </figure>
  );
}

// ── 6-month revenue trend chart ───────────────────────────────────────────────
function RevenueTrend({ months, currency }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(...months.map(m => m.revenue), 1);
  return (
    <figure className="rev-chart">
      <div className="rev-chart-header">
        <strong>6-Month Revenue Trend</strong>
        <span>confirmed bookings by check-in month</span>
      </div>
      <div className="rev-plot rev-plot-6" onMouseLeave={() => setHover(null)}>
        {[75, 50, 25].map(g => (
          <div key={g} className="rev-grid" style={{ bottom: `${g}%` }} aria-hidden="true" />
        ))}
        {months.map((m, i) => {
          const pct = (m.revenue / max) * 100;
          return (
            <button
              key={m.month_full}
              className={`rev-col${m.is_current ? " rev-col-current" : ""}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              aria-label={`${m.month_full}: ${money(m.revenue, currency)}`}
            >
              <span className="rev-bar" style={{ height: `${Math.max(pct, m.revenue ? 4 : 0)}%` }} />
              <span className="rev-x">{m.month}</span>
              {hover === i && m.revenue > 0 && (
                <span className="rev-tip" role="tooltip">
                  <span>{m.month_full}</span>
                  <b>{money(m.revenue, currency)}</b>
                </span>
              )}
            </button>
          );
        })}
      </div>
    </figure>
  );
}

// ── Occupancy gauge (SVG circular) ────────────────────────────────────────────
function OccGauge({ pct }) {
  const r = 50, cx = 64, cy = 64;
  const circ = 2 * Math.PI * r;
  const fill = circ * (pct / 100);
  return (
    <svg width="128" height="128" viewBox="0 0 128 128" aria-hidden="true">
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(139,105,20,0.10)" strokeWidth="10"/>
      <circle cx={cx} cy={cy} r={r} fill="none"
        stroke="url(#occGrad)" strokeWidth="10"
        strokeDasharray={`${fill} ${circ}`}
        strokeLinecap="round"
        style={{ transform: "rotate(-90deg)", transformOrigin: "64px 64px", transition: "stroke-dasharray 1.2s cubic-bezier(0.4,0,0.2,1)" }}
      />
      <defs>
        <linearGradient id="occGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#8B6914"/>
          <stop offset="100%" stopColor="#E8C45A"/>
        </linearGradient>
      </defs>
      <text x={cx} y={cy - 5} textAnchor="middle" fill="#2D1F0A"
        style={{ font: "800 1.9rem/1 'Plus Jakarta Sans', sans-serif", letterSpacing: "-0.04em" }}>{pct}</text>
      <text x={cx} y={cy + 16} textAnchor="middle" fill="#8A7A6A"
        style={{ font: "600 0.62rem/1 'Plus Jakarta Sans', sans-serif", letterSpacing: "0.1em", textTransform: "uppercase" }}>% occ</text>
    </svg>
  );
}

// ── Overview ──────────────────────────────────────────────────────────────────
function Overview({ a, slug, goTo }) {
  const [s, setS] = useState(null);
  useEffect(() => {
    a.summary(slug).then(setS).catch(() => setS(null));
  }, [a, slug]);
  if (!s) return <div className="adm-loading">Loading overview…</div>;

  const hour       = new Date().getHours();
  const greeting   = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const dateLabel  = fmtDate(s.today, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const totalUnits = s.occupancy?.[0]?.total ?? 0;
  const occPct     = totalUnits ? Math.round((s.in_house / totalUnits) * 100) : 0;

  return (
    <div className="ov-wrap">

      {/* ── Hero header ── */}
      <div className="ov-hero">
        <div className="ov-hero-text">
          <p className="ov-hero-date">{dateLabel}</p>
          <h2 className="ov-hero-title">{greeting}</h2>
          <p className="ov-hero-sub">Here's your day at Leisureville Sigiriya</p>
          <div className="ov-hero-kpi-strip">
            <div className="ov-hero-kpi">
              <span className="ov-hero-kpi-val">{money(s.revenue_mtd, s.currency)}</span>
              <span className="ov-hero-kpi-lbl">Revenue MTD</span>
            </div>
            <div className="ov-hero-kpi-sep"/>
            <div className="ov-hero-kpi">
              <span className="ov-hero-kpi-val">{s.adr_mtd ? money(s.adr_mtd, s.currency) : "—"}</span>
              <span className="ov-hero-kpi-lbl">Avg Daily Rate</span>
            </div>
            <div className="ov-hero-kpi-sep"/>
            <div className="ov-hero-kpi">
              <span className="ov-hero-kpi-val">{s.occupancy_pct_mtd ?? 0}%</span>
              <span className="ov-hero-kpi-lbl">Occupancy MTD</span>
            </div>
          </div>
        </div>
        {totalUnits > 0 && (
          <div className="ov-hero-occ">
            <OccGauge pct={occPct}/>
            <div className="ov-hero-occ-rooms">{s.in_house} of {totalUnits} rooms tonight</div>
          </div>
        )}
      </div>

      {/* ── 3 stat cards ── */}
      <div className="ov-glance-3">
        <StatCard color="blue"   iconKey="arrivals"   value={s.arrivals_today}  label="Arriving today"   delay={0}   action="View bookings" onClick={() => goTo("bookings")}/>
        <StatCard color="violet" iconKey="departures" value={s.departures_today} label="Departing today"  delay={100} action="View bookings" onClick={() => goTo("bookings")}/>
        <StatCard color="green"  iconKey="inhouse"    value={s.in_house}         label="Staying tonight"  delay={200} action="View bookings" onClick={() => goTo("bookings")}
          barPct={totalUnits > 0 ? Math.round((s.in_house / totalUnits) * 100) : undefined}/>
      </div>

      {/* ── Needs attention compact banner ── */}
      {(s.pending > 0 || s.open_handoffs > 0) && (
        <div className="ov-attention-strip">
          <div className="ov-attention-left">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01"/>
            </svg>
            <span>
              {s.pending > 0 && `${s.pending} booking${s.pending !== 1 ? "s" : ""} pending confirmation`}
              {s.pending > 0 && s.open_handoffs > 0 && " · "}
              {s.open_handoffs > 0 && `${s.open_handoffs} open conversation${s.open_handoffs !== 1 ? "s" : ""} need staff`}
            </span>
          </div>
          <div className="ov-attention-actions">
            {s.pending > 0 && (
              <button className="ov-attention-btn" onClick={() => goTo("bookings")}>
                Review bookings
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
              </button>
            )}
            {s.open_handoffs > 0 && (
              <button className="ov-attention-btn" onClick={() => goTo("conversations")}>
                View messages
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── Charts row: Occupancy (left 3fr) + Revenue panel (right 2fr) ── */}
      <div className="ov-charts-row">

        {/* Occupancy 14-day forecast */}
        <div className="ov-chart-card ov-chart-card--fill">
          <div className="ov-chart-card-head">
            <div>
              <span className="ov-chart-card-title">14-Day Occupancy</span>
              <span className="ov-chart-card-sub" style={{ marginLeft: 8 }}>rooms per night</span>
            </div>
            <div className="occ-legend">
              {[["#D4A843","Normal"],["#F59E0B","High"],["#EF4444","Full"]].map(([c,l]) => (
                <span key={l} className="occ-legend-item">
                  <span className="occ-legend-dot" style={{ background: c }} />
                  {l}
                </span>
              ))}
            </div>
          </div>
          <Occupancy days={s.occupancy} />
        </div>

        {/* Revenue snapshot */}
        <div className="ov-chart-card ov-rev-panel">
          <div className="ov-chart-card-head">
            <span className="ov-chart-card-title">Revenue</span>
            <span className="ov-chart-card-sub">month-to-date</span>
          </div>

          <div className="ov-rev-hero">
            <span className="ov-rev-hero-label">This Month</span>
            <span className="ov-rev-hero-value">{money(s.revenue_mtd, s.currency)}</span>
            <span className="ov-rev-hero-sub">confirmed check-ins</span>
          </div>

          <div className="ov-rev-kpi-grid">
            <div className="ov-rev-kpi">
              <span className="ov-rev-kpi-label">Next 30 Days</span>
              <span className="ov-rev-kpi-val">{money(s.revenue_next30, s.currency)}</span>
              <span className="ov-rev-kpi-hint">confirmed + pending</span>
            </div>
            <div className="ov-rev-kpi">
              <span className="ov-rev-kpi-label">ADR</span>
              <span className="ov-rev-kpi-val">{money(s.adr_mtd, s.currency)}</span>
              <span className="ov-rev-kpi-hint">avg daily rate MTD</span>
            </div>
            <div className="ov-rev-kpi">
              <span className="ov-rev-kpi-label">RevPAR</span>
              <span className="ov-rev-kpi-val">{money(s.revpar_mtd, s.currency)}</span>
              <span className="ov-rev-kpi-hint">rev per avail room</span>
            </div>
            <div className="ov-rev-kpi">
              <span className="ov-rev-kpi-label">Occupancy MTD</span>
              <span className="ov-rev-kpi-val">{s.occupancy_pct_mtd ?? 0}%</span>
              <span className="ov-rev-kpi-hint">room nights sold</span>
            </div>
          </div>
        </div>
      </div>

      {/* ── Revenue trend / forecast chart ── */}
      <div className="ov-chart-card ov-chart-card--wide">
        {s.revenue_trend && s.revenue_trend.some(m => m.revenue > 0) ? (
          <RevenueTrend months={s.revenue_trend} currency={s.currency} />
        ) : (
          <RevenueForecast days={s.revenue_forecast} currency={s.currency} />
        )}
      </div>

    </div>
  );
}

// ── Pending booking action card ───────────────────────────────────────────────
function BookingActionCard({ b, onConfirm, onCancel, onResend }) {
  const [loading, setLoading] = useState(null);
  async function handle(action) {
    setLoading(action);
    try {
      if (action === "confirm") await onConfirm();
      else if (action === "cancel") await onCancel();
      else if (action === "resend") await onResend();
    } finally { setLoading(null); }
  }
  const initials = (b.guest_name || "?").split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div className="bac">
      <div className="bac-head">
        <div className="bac-head-left">
          <span className="bac-ref">{b.reference}</span>
          <Status value={b.status}/>
        </div>
        <div className="bac-head-right">
          <span className="bac-price">{money(b.total, b.currency)}</span>
          <span className="bac-check-in">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z"/></svg>
            Check-in {fmtDate(b.check_in, { day: "numeric", month: "short", year: "numeric" })}
          </span>
        </div>
      </div>

      <div className="bac-body">
        <div className="bac-guest">
          <div className="bac-avatar" aria-hidden="true">{initials}</div>
          <div className="bac-guest-info">
            <strong>{b.guest_name}</strong>
            <a href={`mailto:${b.email}`}>{b.email}</a>
            {b.phone && <span>{b.phone}</span>}
          </div>
        </div>

        <div className="bac-stay">
          <div className="bac-room-line">
            {b.units > 1 ? `${b.units} × ` : ""}{b.room}
            <span className="bac-meal">{b.meal_plan}</span>
          </div>
          <div className="bac-dates-line">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z"/></svg>
            {fmtDate(b.check_in, { day: "numeric", month: "short" })} → {fmtDate(b.check_out, { day: "numeric", month: "short" })}
            <span>· {b.nights} night{b.nights !== 1 ? "s" : ""}</span>
          </div>
          <div className="bac-guests-line">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            {b.adults} adult{b.adults !== 1 ? "s" : ""}{b.children ? ` · ${b.children} child${b.children !== 1 ? "ren" : ""}` : ""}
          </div>
          {b.special_requests && (
            <div className="bac-requests">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
              <span>{b.special_requests}</span>
            </div>
          )}
        </div>
      </div>

      <div className="bac-actions">
        <button className="adm-btn adm-btn-ghost-sm" onClick={() => handle("cancel")} disabled={!!loading}>
          {loading === "cancel" ? "Cancelling…" : "Cancel"}
        </button>
        {b.payment_status === "paid" ? (
          <span className="bac-paid-badge">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>
            Payment received
          </span>
        ) : (
          <>
            {onResend && (
              <button className="adm-btn adm-btn-ghost-sm" onClick={() => handle("resend")} disabled={!!loading} title="Resend confirmation email to guest">
                {loading === "resend" ? "Sending…" : (
                  <><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>Resend</>
                )}
              </button>
            )}
            <button className="adm-btn adm-btn-confirm" onClick={() => handle("confirm")} disabled={!!loading}>
              {loading === "confirm"
                ? <><span className="adm-spinner"/><span>Confirming…</span></>
                : <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg><span>Confirm booking</span></>
              }
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// ── CSV helpers ───────────────────────────────────────────────────────────────
function toCSV(rows) {
  const headers = [
    "Reference", "Status", "Guest Name", "Email", "Phone",
    "Room", "Meal Plan", "Check-in", "Check-out", "Nights",
    "Adults", "Children", "Units", "Total", "Currency",
    "Special Requests", "Source", "Booked At",
  ];
  const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [
    headers.join(","),
    ...rows.map(b => [
      b.reference, b.status, b.guest_name, b.email, b.phone,
      b.room, b.meal_plan, b.check_in, b.check_out, b.nights,
      b.adults, b.children ?? 0, b.units ?? 1, b.total, b.currency,
      b.special_requests || "", b.source || "chat", b.created_at || "",
    ].map(esc).join(",")),
  ];
  return lines.join("\r\n");
}

function downloadCSV(content, filename) {
  // ﻿ = UTF-8 BOM so Excel opens the file without garbled characters
  const blob = new Blob(["﻿" + content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const el = document.createElement("a");
  el.href = url; el.download = filename; el.click();
  URL.revokeObjectURL(url);
}

// ── Create Booking modal ──────────────────────────────────────────────────────
function CreateBookingModal({ a, slug, onSuccess, onClose }) {
  const [form, setForm] = useState({
    guest_name: "", email: "", phone: "",
    check_in: "", check_out: "",
    room_type_code: "", adults: 2, children: 0,
    meal_plan: "RO", special_requests: "",
  });
  const [allRooms, setAllRooms]       = useState([]);
  const [availRooms, setAvailRooms]   = useState(null);  // null = not fetched yet
  const [dayStatus, setDayStatus]     = useState({});    // iso → "free"|"partial"|"full"|"blocked"
  const [calYear, setCalYear]         = useState(() => new Date().getFullYear());
  const [calMonth, setCalMonth]       = useState(() => new Date().getMonth());
  const [loading, setLoading]         = useState(false);
  const [availLoading, setAvailLoading] = useState(false);
  const [error, setError]             = useState("");
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  // Load all rooms once
  useEffect(() => {
    a.rooms(slug).then(r => {
      setAllRooms(r);
      if (r.length && !form.room_type_code) set("room_type_code", r[0].code);
    }).catch(() => {});
  }, [a, slug]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load month occupancy whenever the visible month changes
  useEffect(() => {
    a.monthOccupancy(slug, calYear, calMonth + 1)
      .then(d => setDayStatus(prev => ({ ...prev, ...d.days })))
      .catch(() => {});
  }, [a, slug, calYear, calMonth]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch room availability when both dates are selected
  useEffect(() => {
    if (!form.check_in || !form.check_out || form.check_out <= form.check_in) {
      setAvailRooms(null);
      return;
    }
    setAvailLoading(true);
    a.roomsAvailability(slug, form.check_in, form.check_out)
      .then(d => {
        setAvailRooms(d.rooms);
        // Auto-select first available room if current selection is unavailable
        setForm(f => {
          const still = d.rooms.find(r => r.code === f.room_type_code && r.available);
          if (still) return f;
          const first = d.rooms.find(r => r.available);
          return { ...f, room_type_code: first ? first.code : f.room_type_code };
        });
      })
      .catch(() => setAvailRooms(null))
      .finally(() => setAvailLoading(false));
  }, [a, slug, form.check_in, form.check_out]); // eslint-disable-line react-hooks/exhaustive-deps

  // The room list shown in the dropdown
  const roomsToShow = availRooms
    ? availRooms.filter(r => r.available)
    : allRooms;

  // blocked set for the range picker
  const blockedSet = useMemo(() => {
    const s = new Set();
    Object.entries(dayStatus).forEach(([iso, st]) => { if (st === "blocked" || st === "full") s.add(iso); });
    return s;
  }, [dayStatus]);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const r = await a.createBooking(slug, {
        ...form,
        adults: Number(form.adults),
        children: Number(form.children),
      });
      onSuccess(r);
    } catch (err) {
      setError(err.message || "Failed to create booking");
    } finally {
      setLoading(false);
    }
  }

  const nights = form.check_in && form.check_out
    ? Math.round((new Date(form.check_out) - new Date(form.check_in)) / 86400000) : 0;

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, backdropFilter: "blur(2px)" }}
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div style={{ background: "#FFFDF9", borderRadius: 16, width: "100%", maxWidth: 760, boxShadow: "0 24px 64px rgba(45,31,10,0.3)", maxHeight: "92vh", overflowY: "auto", border: "1px solid #E8DCC8" }}>

        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "20px 24px 16px", borderBottom: "1px solid #E8DCC8" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, color: "#2D1F0A" }}>Manual Booking</h3>
            <p style={{ margin: "3px 0 0", fontSize: "0.78rem", color: "#8A7A6A" }}>Phone call, walk-in, or direct reservation</p>
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: "1.5rem", color: "#8A7A6A", padding: "0 4px", lineHeight: 1 }} aria-label="Close">×</button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: "20px 24px 24px" }}>
          {error && (
            <div style={{ background: "#FEF2F2", border: "1px solid #FECACA", color: "#DC2626", borderRadius: 8, padding: "10px 14px", marginBottom: 16, fontSize: "0.85rem" }}>{error}</div>
          )}

          {/* Guest details row */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 20 }}>
            <div className="adm-field" style={{ gridColumn: "1 / -1" }}>
              <label htmlFor="cb-name">Guest Name *</label>
              <input id="cb-name" required placeholder="e.g. Priya Sharma" value={form.guest_name} onChange={e => set("guest_name", e.target.value)} />
            </div>
            <div className="adm-field">
              <label htmlFor="cb-email">Email *</label>
              <input id="cb-email" type="email" required placeholder="guest@email.com" value={form.email} onChange={e => set("email", e.target.value)} />
            </div>
            <div className="adm-field">
              <label htmlFor="cb-phone">Phone *</label>
              <input id="cb-phone" type="tel" required placeholder="+94 7X XXX XXXX" value={form.phone} onChange={e => set("phone", e.target.value)} />
            </div>
            <div className="adm-field">
              <label htmlFor="cb-adults">Adults *</label>
              <input id="cb-adults" type="number" required min={1} max={10} value={form.adults} onChange={e => set("adults", e.target.value)} />
            </div>
          </div>

          {/* Two-column: calendar + room/details */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, alignItems: "start" }}>

            {/* Left: date range picker */}
            <div>
              <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "#5A4535", marginBottom: 10 }}>
                Select Dates *
                {form.check_in && form.check_out && nights > 0 && (
                  <span style={{ fontWeight: 400, color: "#8A7A6A", marginLeft: 8 }}>
                    {fmtDate(form.check_in, { day: "numeric", month: "short" })} – {fmtDate(form.check_out, { day: "numeric", month: "short" })} · {nights} night{nights !== 1 ? "s" : ""}
                  </span>
                )}
              </div>
              <div style={{ background: "#FAF7F2", border: "1px solid #E8DCC8", borderRadius: 10, padding: 14 }}>
                <AdminRangePicker
                  start={form.check_in}
                  end={form.check_out}
                  onStart={v => { set("check_in", v); set("check_out", ""); }}
                  onEnd={v => set("check_out", v)}
                  blockedSet={blockedSet}
                  dayStatus={dayStatus}
                  onMonthChange={(y, m) => { setCalYear(y); setCalMonth(m); }}
                />
              </div>
              {/* Legend */}
              <div style={{ display: "flex", gap: 12, marginTop: 8, fontSize: "0.7rem", color: "#8A7A6A" }}>
                <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: "#FEF9C3", border: "1px solid #FDE68A", display: "inline-block" }}/> Partial
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: "#FEE2E2", border: "1px solid #FECACA", display: "inline-block" }}/> Full / Blocked
                </span>
              </div>
            </div>

            {/* Right: room + guests + requests */}
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="adm-field">
                <label htmlFor="cb-room">
                  Room *
                  {availLoading && <span style={{ marginLeft: 6, fontSize: "0.7rem", color: "#8A7A6A" }}>checking…</span>}
                  {availRooms && !availLoading && (
                    <span style={{ marginLeft: 6, fontSize: "0.7rem", color: "#059669" }}>
                      {roomsToShow.length} available
                    </span>
                  )}
                </label>
                <select id="cb-room" required value={form.room_type_code} onChange={e => set("room_type_code", e.target.value)} disabled={availLoading}>
                  {roomsToShow.length > 0
                    ? roomsToShow.map(r => <option key={r.code} value={r.code}>{r.name}</option>)
                    : allRooms.map(r => <option key={r.code} value={r.code}>{r.name}</option>)
                  }
                  {availRooms && roomsToShow.length === 0 && (
                    <option value="" disabled>No rooms available for these dates</option>
                  )}
                </select>
                {availRooms && roomsToShow.length === 0 && (
                  <p style={{ margin: "4px 0 0", fontSize: "0.75rem", color: "#DC2626" }}>All rooms are booked for these dates.</p>
                )}
              </div>
              <div className="adm-field">
                <label htmlFor="cb-children">Children</label>
                <input id="cb-children" type="number" min={0} max={10} value={form.children} onChange={e => set("children", e.target.value)} />
              </div>
              <div className="adm-field" style={{ flex: 1 }}>
                <label htmlFor="cb-requests">Special Requests</label>
                <textarea id="cb-requests" rows={4} placeholder="Any special requests or notes…" value={form.special_requests} onChange={e => set("special_requests", e.target.value)} style={{ resize: "vertical" }} />
              </div>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20, borderTop: "1px solid #E8DCC8", paddingTop: 16 }}>
            <button type="button" className="adm-btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="adm-btn adm-btn-primary"
              disabled={loading || !form.check_in || !form.check_out || nights <= 0 || (availRooms && roomsToShow.length === 0)}>
              {loading ? <><span className="adm-spinner" /> Creating…</> : "Create Booking"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Receipt upload modal ──────────────────────────────────────────────────────
function ReceiptModal({ a, slug, booking, onSuccess, onClose }) {
  const [file, setFile]       = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState("");

  async function handleUpload(e) {
    e.preventDefault();
    if (!file) return;
    setLoading(true);
    setError("");
    try {
      await a.uploadReceipt(slug, booking.reference, file);
      onSuccess();
    } catch (err) {
      setError(err.message || "Upload failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div style={{ background: "var(--adm-surface,#fff)", borderRadius: 12, width: "100%", maxWidth: 420, boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "20px 24px 16px", borderBottom: "1px solid var(--adm-border,#E2E8F0)" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, color: "var(--adm-ink,#0F172A)" }}>Upload Payment Receipt</h3>
            <p style={{ margin: "2px 0 0", fontSize: "0.78rem", color: "var(--adm-muted,#64748B)" }}>{booking.reference} · {booking.guest_name}</p>
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: "1.4rem", color: "var(--adm-muted,#64748B)", padding: "0 4px", lineHeight: 1 }} aria-label="Close">×</button>
        </div>
        <form onSubmit={handleUpload} style={{ padding: "20px 24px 24px" }}>
          {error && (
            <div style={{ background: "#FEF2F2", border: "1px solid #FECACA", color: "#DC2626", borderRadius: 8, padding: "10px 14px", marginBottom: 16, fontSize: "0.85rem" }}>
              {error}
            </div>
          )}
          <label
            style={{ display: "block", border: "2px dashed var(--adm-border,#E2E8F0)", borderRadius: 10, padding: "24px 16px", textAlign: "center", cursor: "pointer", background: file ? "var(--adm-hover,#F8FAFC)" : "transparent", transition: "background 0.15s" }}
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) setFile(f); }}
          >
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" style={{ display: "none" }} onChange={e => setFile(e.target.files[0] || null)} />
            {file ? (
              <>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#22C55E" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ marginBottom: 6 }}><path d="M20 6L9 17l-5-5"/></svg>
                <div style={{ fontWeight: 600, color: "var(--adm-ink,#0F172A)", fontSize: "0.9rem" }}>{file.name}</div>
                <div style={{ fontSize: "0.78rem", color: "var(--adm-muted,#64748B)", marginTop: 4 }}>{(file.size / 1024).toFixed(0)} KB</div>
              </>
            ) : (
              <>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--adm-muted,#64748B)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ marginBottom: 8 }}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                <div style={{ fontSize: "0.9rem", color: "var(--adm-ink,#0F172A)", fontWeight: 500 }}>Click or drag to upload</div>
                <div style={{ fontSize: "0.78rem", color: "var(--adm-muted,#64748B)", marginTop: 4 }}>JPEG, PNG, WebP or PDF · max 10 MB</div>
              </>
            )}
          </label>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
            <button type="button" className="adm-btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="adm-btn adm-btn-primary" disabled={!file || loading}>
              {loading ? <><span className="adm-spinner" /> Uploading…</> : "Upload Receipt"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Bookings tab ──────────────────────────────────────────────────────────────
function Bookings({ a, slug, toast, onRefresh, initialSearch = "", onJumpConsumed, refreshKey = 0 }) {
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState("pending");
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch);       // debounced
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageInfo, setPageInfo] = useState({ total: 0, pages: 1 });
  const [pendingReviews, setPendingReviews] = useState(0);
  const [sendingReviews, setSendingReviews] = useState(false);
  const [pendingPreArrival, setPendingPreArrival] = useState(0);
  const [sendingPreArrival, setSendingPreArrival] = useState(false);
  const [receiptModal, setReceiptModal] = useState(null); // booking row or null
  const [sendingWA, setSendingWA]       = useState(null); // ref or null
  const [markingPaid, setMarkingPaid]   = useState(null); // ref or null

  // When navigated here from Conversations with a booking reference, apply it
  useEffect(() => {
    if (!initialSearch) return;
    setSearchInput(initialSearch);
    setSearch(initialSearch);
    setFilter("");
    onJumpConsumed?.();
  }, [initialSearch]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounce search input 400 ms
  useEffect(() => {
    const id = setTimeout(() => setSearch(searchInput), 400);
    return () => clearTimeout(id);
  }, [searchInput]);

  const load = useCallback(() => {
    setRows(null);
    a.bookings(slug, { status: filter, search, dateFrom, dateTo, page, pageSize: 50 })
      .then(r => { setRows(r.items); setPageInfo({ total: r.total, pages: r.pages }); })
      .catch(() => { setRows([]); setPageInfo({ total: 0, pages: 1 }); });
  }, [a, slug, filter, search, dateFrom, dateTo, page, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  // Reset to page 1 when any filter changes
  useEffect(() => { setPage(1); }, [filter, search, dateFrom, dateTo]);

  const [expandedRow, setExpandedRow] = useState(null);
  const hasDateFilter = dateFrom || dateTo;
  function clearDates() { setDateFrom(""); setDateTo(""); }
  function toggleRow(ref) { setExpandedRow(r => r === ref ? null : ref); }

  useEffect(() => {
    a.reviewsPending(slug).then(r => setPendingReviews(r.pending)).catch(() => {});
    a.preArrivalPending(slug).then(r => setPendingPreArrival(r.pending)).catch(() => {});
  }, [a, slug]);

  async function sendReviewEmails() {
    setSendingReviews(true);
    try {
      const r = await a.sendReviews(slug);
      toast.success(r.sent > 0 ? `${r.sent} review email${r.sent !== 1 ? "s" : ""} sent` : "No pending review emails");
      if (r.sent > 0) { setPendingReviews(0); load(); }
    } catch (e) { toast.error(`Failed: ${e.message}`); }
    finally { setSendingReviews(false); }
  }

  async function sendPreArrivalEmails() {
    setSendingPreArrival(true);
    try {
      const r = await a.sendPreArrival(slug);
      toast.success(r.sent > 0 ? `${r.sent} pre-arrival email${r.sent !== 1 ? "s" : ""} sent` : "No pending pre-arrival emails");
      if (r.sent > 0) { setPendingPreArrival(0); load(); }
    } catch (e) { toast.error(`Failed: ${e.message}`); }
    finally { setSendingPreArrival(false); }
  }

  async function setStatus(ref, status) {
    try {
      await a.setBooking(slug, ref, status);
      toast.success(status === "confirmed" ? `Booking ${ref} confirmed` : `Booking ${ref} cancelled`);
      load();
      onRefresh?.();
    } catch (e) {
      toast.error(`Failed to update ${ref}: ${e.message}`);
    }
  }

  async function resend(ref) {
    try {
      const r = await a.resendConfirmation(slug, ref);
      toast.success(`Confirmation email resent to ${r.sent_to}`);
    } catch (e) {
      toast.error(e.message || "Failed to resend email");
    }
  }

  async function sendPaymentWA(ref) {
    setSendingWA(ref);
    try {
      const r = await a.sendPaymentWhatsApp(slug, ref);
      if (r.sent) {
        toast.success(`Payment details sent to ${r.to} via WhatsApp`);
      } else {
        toast.error("WhatsApp not configured — WA_PROJECT_KEY / WA_SEND_URL not set");
      }
    } catch (e) {
      toast.error(e.message || "Failed to send WhatsApp");
    } finally {
      setSendingWA(null);
    }
  }

  async function markAsPaid(ref) {
    if (!window.confirm(`Mark booking ${ref} as paid and confirm it?`)) return;
    setMarkingPaid(ref);
    try {
      await a.markPaid(slug, ref);
      toast.success(`Booking ${ref} confirmed — guest notified`);
      load();
      onRefresh?.();
    } catch (e) {
      toast.error(e.message || "Failed to confirm booking");
    } finally {
      setMarkingPaid(null);
    }
  }

  // Only show bookings that need manual review (paid bookings auto-confirm via backend)
  const pending = useMemo(() => (rows || []).filter(b => b.status === "pending" && b.payment_status !== "paid"), [rows]);
  const filtered = rows || [];
  const showPagination = pageInfo.pages > 1;

  return (
    <>
      {receiptModal && (
        <ReceiptModal
          a={a} slug={slug} booking={receiptModal}
          onSuccess={() => {
            toast.success("Receipt uploaded");
            setReceiptModal(null);
            load();
          }}
          onClose={() => setReceiptModal(null)}
        />
      )}
      <div className="adm-toolbar">
        {/* Row 1 — status tabs on the left, action buttons on the right */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", flexWrap: "wrap" }}>
          <div className="seg" role="tablist" aria-label="Filter bookings">
            {[["pending", "Pending"], ["confirmed", "Confirmed"], ["cancelled", "Cancelled"], ["", "All"]].map(([v, l]) => (
              <button key={l} role="tab" aria-selected={filter === v} onClick={() => setFilter(v)}>{l}</button>
            ))}
          </div>
          <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {pendingPreArrival > 0 && (
              <button className="adm-btn adm-btn-ghost-sm" onClick={sendPreArrivalEmails} disabled={sendingPreArrival}
                title={`Send pre-arrival emails to ${pendingPreArrival} guest${pendingPreArrival !== 1 ? "s" : ""} arriving in 48 hours`}>
                {sendingPreArrival ? <><span className="adm-spinner"/><span>Sending…</span></> : (
                  <>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                    <span>Pre-arrival emails ({pendingPreArrival})</span>
                  </>
                )}
              </button>
            )}
            {pendingReviews > 0 && (
              <button className="adm-btn adm-btn-ghost-sm" onClick={sendReviewEmails} disabled={sendingReviews}
                title={`Send review request emails to ${pendingReviews} guest${pendingReviews !== 1 ? "s" : ""} who checked out recently`}>
                {sendingReviews ? (
                  <><span className="adm-spinner"/><span>Sending…</span></>
                ) : (
                  <>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                    <span>Send review emails ({pendingReviews})</span>
                  </>
                )}
              </button>
            )}
            <button className="adm-btn adm-btn-ghost-sm" disabled={!filtered.length}
              onClick={() => {
                const tag = filter || "all";
                const date = new Date().toISOString().slice(0, 10);
                downloadCSV(toCSV(filtered), `${slug}-bookings-${tag}-${date}.csv`);
              }}
              title={filtered.length ? `Export ${filtered.length} row${filtered.length !== 1 ? "s" : ""} as CSV` : "No rows to export"}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
              Export CSV
            </button>
          </div>
        </div>

        {/* Row 2 — search + date filters */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", flexWrap: "wrap" }}>
          <label className="adm-search" style={{ flex: "1 1 200px" }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
            </svg>
            <input
              type="search"
              placeholder="Search by name, email or reference…"
              value={searchInput}
              onChange={e => setSearchInput(e.target.value)}
            />
          </label>
          <label className="adm-date-filter">
            <span>From</span>
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} max={dateTo || undefined} />
          </label>
          <label className="adm-date-filter">
            <span>To</span>
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} min={dateFrom || undefined} />
          </label>
          {hasDateFilter && (
            <button className="adm-btn adm-btn-ghost-sm" onClick={clearDates} title="Clear date filter">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
              Clear dates
            </button>
          )}
        </div>
      </div>

      {!rows ? (
        <div className="adm-loading">Loading bookings…</div>
      ) : filtered.length === 0 ? (
        <p className="empty">
          {(search || hasDateFilter) ? "No bookings match the current filters." : "No bookings in this category. New chat reservations arrive here as Awaiting confirmation."}
        </p>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Reference</th><th>Guest</th><th>Room</th><th>Stay</th>
                <th>Guests</th><th className="num">Total</th><th>Status</th><th/>
              </tr>
            </thead>
            <tbody>
              {filtered.map(b => {
                const isExpanded = expandedRow === b.reference;
                const isPhone = b.source === "phone";
                const isWhatsApp = b.source === "whatsapp";
                return (
                  <>
                    <tr
                      key={b.reference}
                      className={b.status === "pending" ? "row-pending" : ""}
                      style={{ cursor: "pointer" }}
                      onClick={() => toggleRow(b.reference)}
                    >
                      <td className="ref">
                        {b.reference}
                        {b.created_at && (
                          <small style={{ display: "block", fontSize: "0.68rem", color: "#94A3B8", marginTop: 2, fontWeight: 400 }}>
                            {fmtBookedAt(b.created_at)}
                          </small>
                        )}
                      </td>
                      <td>
                        <div className="bk-guest-cell">
                          <div className="bk-avatar" aria-hidden="true">{(b.guest_name || "?").charAt(0).toUpperCase()}</div>
                          <div>
                            {b.guest_name}
                            <small><a href={`mailto:${b.email}`} onClick={e => e.stopPropagation()}>{b.email}</a></small>
                            {b.phone && <small>{b.phone}</small>}
                          </div>
                        </div>
                      </td>
                      <td>
                        {b.units > 1 ? `${b.units} × ` : ""}{b.room}
                        <small>{b.meal_plan}</small>
                      </td>
                      <td>
                        {fmtDate(b.check_in, { day: "numeric", month: "short" })} – {fmtDate(b.check_out, { day: "numeric", month: "short" })}
                        <small>{b.nights} night{b.nights !== 1 ? "s" : ""}</small>
                      </td>
                      <td>{b.adults}{b.children ? ` + ${b.children}` : ""}</td>
                      <td className="num">{money(b.total, b.currency)}</td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <Status value={b.status}/>
                        {(isPhone || isWhatsApp || b.payment_receipt_name) && (
                          <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 5, fontSize: "0.72rem", color: "#94A3B8" }}>
                            {isPhone && (
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 11.5a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.62 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.6a16 16 0 0 0 6 6l.96-1.84a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21.99 15l-.07.92z"/></svg>
                                Phone
                              </span>
                            )}
                            {isWhatsApp && (
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 3, color: "#25D366" }}>
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">
                                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/>
                                  <path d="M11.994 1.001C5.971 1.001 1.001 5.971 1.001 11.994c0 1.95.504 3.785 1.388 5.38L1 23l5.772-1.37c1.555.843 3.33 1.325 5.222 1.325 6.023 0 10.993-4.97 10.993-10.993S18.017 1 11.994 1zm0 20.065a9.082 9.082 0 0 1-4.63-1.265l-.332-.197-3.428.812.826-3.344-.216-.343a9.059 9.059 0 0 1-1.388-4.84c0-5.015 4.08-9.095 9.092-9.095 5.015 0 9.096 4.08 9.096 9.095 0 5.011-4.08 9.077-9.02 9.077z"/>
                                </svg>
                                WhatsApp
                              </span>
                            )}
                            {(isPhone || isWhatsApp) && b.payment_receipt_name && <span aria-hidden="true">·</span>}
                            {b.payment_receipt_name && (
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 3, color: "#059669" }}>
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>
                                Receipt
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="actions" onClick={e => e.stopPropagation()}>
                        <button
                          className="adm-btn adm-btn-ghost-sm"
                          onClick={() => toggleRow(b.reference)}
                          aria-expanded={isExpanded}
                          style={{ gap: 4, padding: "4px 10px" }}
                        >
                          Actions
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transition: "transform 0.2s", transform: isExpanded ? "rotate(180deg)" : "none" }}><polyline points="6 9 12 15 18 9"/></svg>
                        </button>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr key={`${b.reference}-panel`} style={{ background: "var(--adm-hover,#F8FAFC)" }}>
                        <td colSpan={8} style={{ padding: "0 0 0 0", borderTop: "none" }}>
                          <div style={{ padding: "16px 20px 20px", display: "flex", flexDirection: "column", gap: 16 }}>

                            {/* Phone / WhatsApp bank transfer payment flow */}
                            {(isPhone || isWhatsApp) && b.status === "pending" && (() => {
                              const hasReceipt = !!b.payment_receipt_name;
                              const rcptTime = b.payment_receipt_at && !isNaN(new Date(b.payment_receipt_at))
                                ? cvTimeAgo(b.payment_receipt_at) : "recently";
                              return (
                                <div style={{ border: "1px solid var(--adm-border,#E2E8F0)", borderRadius: 10, overflow: "hidden" }}>
                                  <div style={{ background: "var(--adm-hover,#F8FAFC)", borderBottom: "1px solid var(--adm-border,#E2E8F0)", padding: "10px 16px", display: "flex", alignItems: "center", gap: 7 }}>
                                    {isPhone ? (
                                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--adm-muted,#64748B)" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 11.5a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.62 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.6a16 16 0 0 0 6 6l.96-1.84a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21.99 15l-.07.92z"/></svg>
                                    ) : (
                                      <svg width="13" height="13" viewBox="0 0 24 24" fill="#25D366" stroke="none" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M11.994 1.001C5.971 1.001 1.001 5.971 1.001 11.994c0 1.95.504 3.785 1.388 5.38L1 23l5.772-1.37c1.555.843 3.33 1.325 5.222 1.325 6.023 0 10.993-4.97 10.993-10.993S18.017 1 11.994 1zm0 20.065a9.082 9.082 0 0 1-4.63-1.265l-.332-.197-3.428.812.826-3.344-.216-.343a9.059 9.059 0 0 1-1.388-4.84c0-5.015 4.08-9.095 9.092-9.095 5.015 0 9.096 4.08 9.096 9.095 0 5.011-4.08 9.077-9.02 9.077z"/></svg>
                                    )}
                                    <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--adm-ink,#0F172A)" }}>{isPhone ? "Phone" : "WhatsApp"} Booking — Bank Transfer</span>
                                  </div>
                                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", background: "#fff" }}>

                                    {/* Step 1 */}
                                    <div style={{ padding: "14px 16px", borderRight: "1px solid var(--adm-border,#E2E8F0)" }}>
                                      <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 6 }}>
                                        <span style={{ width: 20, height: 20, borderRadius: "50%", background: "var(--accent,#8B6914)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "0.68rem", fontWeight: 700, flexShrink: 0 }}>1</span>
                                        <span style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--adm-ink,#0F172A)" }}>{isPhone ? "Send Payment WhatsApp" : "Bank Transfer Details Sent"}</span>
                                      </div>
                                      <p style={{ fontSize: "0.75rem", color: "var(--adm-muted,#64748B)", margin: "0 0 10px", lineHeight: 1.5 }}>
                                        {isPhone
                                          ? <>Send bank transfer details to guest's WhatsApp: <strong>{b.phone}</strong></>
                                          : <>Bank details were sent to the guest via WhatsApp. Resend if needed to: <strong>{b.wa_number || b.phone}</strong></>}
                                      </p>
                                      <button
                                        className="adm-btn adm-btn-ghost-sm"
                                        style={{ gap: 5, width: "100%", justifyContent: "center" }}
                                        onClick={() => sendPaymentWA(b.reference)}
                                        disabled={sendingWA === b.reference}
                                      >
                                        {sendingWA === b.reference ? (
                                          <><span className="adm-spinner" style={{ width: 11, height: 11 }} /> Sending…</>
                                        ) : (
                                          <>
                                            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M11.994 1.001C5.971 1.001 1.001 5.971 1.001 11.994c0 1.95.504 3.785 1.388 5.38L1 23l5.772-1.37c1.555.843 3.33 1.325 5.222 1.325 6.023 0 10.993-4.97 10.993-10.993S18.017 1 11.994 1zm0 20.065a9.082 9.082 0 0 1-4.63-1.265l-.332-.197-3.428.812.826-3.344-.216-.343a9.059 9.059 0 0 1-1.388-4.84c0-5.015 4.08-9.095 9.092-9.095 5.015 0 9.096 4.08 9.096 9.095 0 5.011-4.08 9.077-9.02 9.077z"/></svg>
                                            Send Payment WhatsApp
                                          </>
                                        )}
                                      </button>
                                    </div>

                                    {/* Step 2 */}
                                    <div style={{ padding: "14px 16px", borderRight: "1px solid var(--adm-border,#E2E8F0)", background: hasReceipt ? "var(--adm-hover,#F8FAFC)" : "#fff" }}>
                                      <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 6 }}>
                                        <span style={{ width: 20, height: 20, borderRadius: "50%", background: hasReceipt ? "var(--accent,#8B6914)" : "var(--adm-border,#CBD5E1)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "0.68rem", fontWeight: 700, flexShrink: 0 }}>2</span>
                                        <span style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--adm-ink,#0F172A)" }}>Upload Receipt</span>
                                      </div>
                                      <p style={{ fontSize: "0.75rem", color: "var(--adm-muted,#64748B)", margin: "0 0 10px", lineHeight: 1.5 }}>
                                        {hasReceipt
                                          ? <><strong style={{ color: "var(--adm-ink,#0F172A)" }}>{b.payment_receipt_name}</strong> — uploaded {rcptTime}</>
                                          : isPhone ? "Guest sends bank transfer receipt photo or PDF via WhatsApp" : "Upload the receipt photo the guest sent via WhatsApp"}
                                      </p>
                                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                        <button className="adm-btn adm-btn-ghost-sm" style={{ gap: 5, flex: 1, justifyContent: "center" }} onClick={() => setReceiptModal(b)}>
                                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                          {hasReceipt ? "Replace" : "Upload Receipt"}
                                        </button>
                                        {hasReceipt && (
                                          <a href={a.receiptUrl(slug, b.reference)} target="_blank" rel="noopener noreferrer"
                                            className="adm-btn adm-btn-ghost-sm" style={{ gap: 5, textDecoration: "none", justifyContent: "center" }}>
                                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                            View
                                          </a>
                                        )}
                                      </div>
                                    </div>

                                    {/* Step 3 */}
                                    <div style={{ padding: "14px 16px", opacity: hasReceipt ? 1 : 0.45 }}>
                                      <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 6 }}>
                                        <span style={{ width: 20, height: 20, borderRadius: "50%", background: hasReceipt ? "var(--accent,#8B6914)" : "var(--adm-border,#CBD5E1)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "0.68rem", fontWeight: 700, flexShrink: 0 }}>3</span>
                                        <span style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--adm-ink,#0F172A)" }}>Confirm Payment</span>
                                      </div>
                                      <p style={{ fontSize: "0.75rem", color: "var(--adm-muted,#64748B)", margin: "0 0 10px", lineHeight: 1.5 }}>
                                        {hasReceipt ? "Receipt verified — confirm to notify the guest" : "Upload the receipt first to enable this step"}
                                      </p>
                                      <button
                                        className="adm-btn adm-btn-primary"
                                        style={{ gap: 5, width: "100%", justifyContent: "center", fontSize: "0.8rem" }}
                                        onClick={() => markAsPaid(b.reference)}
                                        disabled={!hasReceipt || markingPaid === b.reference}
                                      >
                                        {markingPaid === b.reference ? (
                                          <><span className="adm-spinner" style={{ width: 11, height: 11 }} /> Confirming…</>
                                        ) : (
                                          <>
                                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>
                                            Mark as Paid & Confirm
                                          </>
                                        )}
                                      </button>
                                    </div>

                                  </div>
                                </div>
                              );
                            })()}

                            {/* Standard actions */}
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                              {(() => {
                                const req = (b.special_requests || "").trim();
                                const showReq = req && req.toLowerCase() !== "none" && req.toLowerCase() !== "nil";
                                return showReq ? (
                                  <div style={{ fontSize: "0.8rem", color: "var(--adm-muted,#64748B)", background: "var(--adm-hover,#F1F5F9)", borderRadius: 6, padding: "5px 10px", maxWidth: 340, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={req}>
                                    Special request: {req}
                                  </div>
                                ) : null;
                              })()}
                              <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
                                {b.payment_receipt_name && (b.status === "confirmed" || b.status === "cancelled") && (
                                  <a href={a.receiptUrl(slug, b.reference)} target="_blank" rel="noopener noreferrer"
                                    className="adm-btn adm-btn-ghost-sm" style={{ gap: 5, textDecoration: "none", color: "#059669", borderColor: "#059669" }}>
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                    View Receipt
                                  </a>
                                )}
                                {b.status !== "cancelled" && (
                                  <button className="adm-btn adm-btn-ghost-sm" style={{ gap: 5 }} onClick={() => resend(b.reference)}>
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                                    Resend Email
                                  </button>
                                )}
                                {b.status === "pending" && !isPhone && !isWhatsApp && (
                                  <button className="adm-btn adm-btn-ghost-sm" style={{ gap: 5, color: "var(--accent,#8B6914)", borderColor: "var(--accent,#8B6914)" }} onClick={() => { setStatus(b.reference, "confirmed"); setExpandedRow(null); }}>
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>
                                    Confirm Booking
                                  </button>
                                )}
                                {b.status !== "cancelled" && (
                                  <button className="adm-btn adm-btn-ghost-sm" style={{ gap: 5, color: "#DC2626", borderColor: "#DC2626" }} onClick={() => { setStatus(b.reference, "cancelled"); setExpandedRow(null); }}>
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
                                    Cancel Booking
                                  </button>
                                )}
                              </div>
                            </div>

                          </div>
                        </td>
                      </tr>
                    )}
                  </>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {showPagination && (
        <div className="adm-pagination">
          <button className="adm-btn adm-btn-ghost-sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>← Prev</button>
          <span className="adm-pagination-info">Page {page} of {pageInfo.pages} · {pageInfo.total} bookings</span>
          <button className="adm-btn adm-btn-ghost-sm" disabled={page >= pageInfo.pages} onClick={() => setPage(p => p + 1)}>Next →</button>
        </div>
      )}
    </>
  );
}

// ── Conversations tab ─────────────────────────────────────────────────────────
function cvTimeAgo(iso) {
  const s = Math.floor((Date.now() - new Date(iso)) / 1000);
  if (s < 60)    return "just now";
  if (s < 3600)  return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return fmtDate(iso, { day: "numeric", month: "short" });
}
function cvDuration(startIso, endIso) {
  const s = Math.floor((new Date(endIso) - new Date(startIso)) / 1000);
  if (s < 60)    return `${s}s`;
  if (s < 3600)  return `${Math.floor(s / 60)}m`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}
function cvInitial(email) {
  if (!email) return "?";
  return email[0].toUpperCase();
}
function cvAvatarColor(email) {
  if (!email) return "#94A3B8";
  const h = [...email].reduce((a, c) => a + c.charCodeAt(0), 0);
  const palettes = ["#0F766E","#1D4ED8","#7C3AED","#B45309","#BE185D","#047857","#C2410C"];
  return palettes[h % palettes.length];
}

const CV_TOOL_LABEL = {
  check_availability: "Checked availability",
  get_quote:          "Generated quote",
  create_reservation: "Created booking",
  cancel_reservation: "Cancelled booking",
  get_reservation:    "Looked up booking",
  list_room_types:    "Listed rooms",
  get_property_info:  "Fetched property info",
  request_handoff:    "Requested staff handoff",
};

function Conversations({ a, slug, onChange, onViewBooking }) {
  const [list,   setList]   = useState(null);
  const [sel,    setSel]    = useState(null);
  const [detail, setDetail] = useState(null);
  const [filter, setFilter] = useState("all");

  const load = useCallback(() => a.conversations(slug).then(setList), [a, slug]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    setDetail(null);
    if (sel) a.conversation(slug, sel).then(setDetail);
  }, [a, slug, sel]);

  useEffect(() => {
    if (!sel) return;
    const handler = e => { if (e.key === "Escape") setSel(null); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [sel]);

  const all       = list || [];
  const booked    = all.filter(c => !!c.booking_reference);
  const attention = all.filter(c => c.handoff_requested);
  const whatsapp  = all.filter(c => c.source === "whatsapp");
  const filtered  = filter === "booked"    ? booked
                  : filter === "attention" ? attention
                  : filter === "whatsapp"  ? whatsapp
                  : all;

  if (!list) return <div className="adm-loading">Loading…</div>;

  return (
    <div className="cv-page">

      {/* ── Stats strip ── */}
      <div className="cv-stats">
        <div className="cv-stat">
          <div className="cv-stat-icon" style={{ background: "#F5EDD9", color: "#8B6914" }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
          </div>
          <div><p className="cv-stat-value">{all.length}</p><p className="cv-stat-label">Total conversations</p></div>
        </div>
        <div className="cv-stat">
          <div className="cv-stat-icon" style={{ background: "#D1FAE5", color: "#065F46" }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z"/></svg>
          </div>
          <div><p className="cv-stat-value">{booked.length}</p><p className="cv-stat-label">Bookings via chat</p></div>
        </div>
        <div className="cv-stat">
          <div className="cv-stat-icon" style={{ background: "#FEF3C7", color: "#92400E" }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01"/></svg>
          </div>
          <div><p className="cv-stat-value">{attention.length}</p><p className="cv-stat-label">Needs attention</p></div>
        </div>
      </div>

      {/* ── Filter tabs ── */}
      <div className="cv-filter-tabs">
        {[["all", "All", all.length], ["booked", "Booked", booked.length], ["attention", "Needs Attention", attention.length], ["whatsapp", "WhatsApp", whatsapp.length]].map(([key, label, count]) => (
          <button key={key} className={`cv-filter-tab${filter === key ? " cv-filter-tab--active" : ""}`} onClick={() => setFilter(key)}>
            {key === "whatsapp" && (
              <svg width="10" height="10" viewBox="0 0 24 24" fill="#25D366" style={{ marginRight: 3, verticalAlign: "middle" }} aria-hidden="true">
                <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
              </svg>
            )}
            {label}
            <span className="cv-filter-count">{count}</span>
          </button>
        ))}
      </div>

      {/* ── Conversations list ── */}
      {filtered.length === 0 ? (
        <div className="cv-empty">
          <div style={{ width: 52, height: 52, borderRadius: "50%", background: "#F5EDD9", border: "1px solid #E8DCC8", display: "inline-flex", alignItems: "center", justifyContent: "center", marginBottom: 4 }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
          </div>
          <p>{filter === "all" ? "No conversations yet." : filter === "booked" ? "No booked conversations." : "No conversations needing attention."}</p>
          <small>
            {filter === "all"
              ? "Guest chats with the AI concierge will appear here."
              : filter === "booked"
              ? "Conversations that resulted in a booking will appear here."
              : "Conversations where a guest requested staff help will appear here."}
          </small>
        </div>
      ) : (
        <div className="cv-list">
          {filtered.map(c => {
            const color = cvAvatarColor(c.guest_email);
            return (
              <div key={c.id} className="cv-row" onClick={() => setSel(c.id)} role="button" tabIndex={0}
                onKeyDown={e => e.key === "Enter" && setSel(c.id)}>
                <div className="cv-row-avatar" style={{ background: color, position: "relative" }}>
                  {cvInitial(c.guest_email)}
                  {c.source === "whatsapp" && (
                    <span className="cv-wa-badge" title="WhatsApp" aria-label="WhatsApp">
                      <svg width="10" height="10" viewBox="0 0 24 24" fill="#fff" aria-hidden="true">
                        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
                      </svg>
                    </span>
                  )}
                </div>
                <div className="cv-row-main">
                  <div className="cv-row-top">
                    <span className="cv-row-guest">{c.guest_email || "Anonymous guest"}</span>
                    <span className="cv-row-time">{cvTimeAgo(c.last_at)}</span>
                  </div>
                  <div className="cv-row-middle">
                    {c.handoff_requested && (
                      <span className="cv-badge cv-badge-attention">
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01"/></svg>
                        Needs attention
                      </span>
                    )}
                    {c.booking_reference ? (
                      <span className="cv-badge cv-badge-booking">
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>
                        {c.booking_reference}
                      </span>
                    ) : !c.handoff_requested && (
                      <span className="cv-badge cv-badge-exploring">
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
                        Exploring
                      </span>
                    )}
                    <span className="cv-row-meta-pill">{c.messages} msgs</span>
                    <span className="cv-row-meta-pill">{cvDuration(c.started_at, c.last_at)} chat</span>
                  </div>
                  <p className="cv-row-preview">{c.preview}</p>
                </div>
                <div className="cv-row-chevron" aria-hidden="true">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6"/></svg>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Transcript drawer ── */}
      {sel && (
        <>
          <div className="cv-backdrop" onClick={() => setSel(null)} aria-hidden="true"/>
          <div className="cv-drawer" role="dialog" aria-modal="true" aria-label="Chat transcript">
            {!detail ? (
              <div className="adm-loading" style={{ padding: "60px 0" }}>Loading…</div>
            ) : (() => {
              const color = cvAvatarColor(detail.guest_email);
              const dur   = cvDuration(detail.started_at, detail.last_at);
              return (
                <>
                  {/* Header */}
                  <div className="cv-drawer-header">
                    <div className="cv-header-avatar" style={{ background: color }}>
                      {cvInitial(detail.guest_email)}
                    </div>
                    <div className="cv-header-info">
                      <p className="cv-header-guest">{detail.guest_email || "Anonymous guest"}</p>
                      <div className="cv-header-meta">
                        <span>{fmtDate(detail.started_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                        <span>{dur} session</span>
                        <span>{detail.messages.length} messages</span>
                      </div>
                    </div>
                    <button className="cv-drawer-close" onClick={() => setSel(null)} aria-label="Close">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
                    </button>
                  </div>

                  {/* Handoff / attention bar */}
                  {detail.handoff_requested && (
                    <div className="cv-attention-bar">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01"/></svg>
                      <span style={{ flex: 1 }}>Guest requested staff assistance{detail.handoff_reason ? ` — ${detail.handoff_reason}` : ""}</span>
                      <button className="adm-btn adm-btn-ghost-sm" onClick={async () => { await a.resolve(slug, detail.id); load(); setSel(null); onChange?.(); }}>
                        Mark resolved
                      </button>
                    </div>
                  )}

                  {/* Booking bar */}
                  {detail.booking_reference && (
                    <div className="cv-booking-bar">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>
                      <span>Booking reference:</span>
                      <strong className="cv-booking-ref">{detail.booking_reference}</strong>
                      {onViewBooking && (
                        <button className="adm-btn adm-btn-ghost-sm" onClick={() => { onViewBooking(detail.booking_reference); setSel(null); }}>
                          Open booking →
                        </button>
                      )}
                    </div>
                  )}

                  {/* Messages */}
                  <div className="cv-thread">
                    {detail.messages.map((m, i) => {
                      const isGuest = m.role === "user";
                      const prev = detail.messages[i - 1];
                      const showDivider = i === 0 || !prev ||
                        Math.abs(new Date(m.at) - new Date(prev.at)) > 300000;
                      return (
                        <div key={i} className={`cv-msg ${isGuest ? "cv-msg-guest" : "cv-msg-ai"}`}>
                          {showDivider && (
                            <div className="cv-msg-divider">
                              {fmtDate(m.at, { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })}
                            </div>
                          )}
                          <div className="cv-msg-row">
                            {!isGuest && (
                              <div className="cv-msg-ai-avatar" aria-hidden="true">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                              </div>
                            )}
                            <div className="cv-msg-bubble">
                              {isGuest ? <p>{m.content}</p> : <RichText text={m.content}/>}
                              {m.tools_used?.length > 0 && (
                                <div className="cv-tools">
                                  {m.tools_used.map((t, ti) => (
                                    <span key={ti} className="cv-tool-chip">
                                      <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>
                                      {CV_TOOL_LABEL[t] || t}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {m.events?.map((e, j) => <EventCard key={j} event={e}/>)}
                            </div>
                            {isGuest && (
                              <div className="cv-msg-guest-avatar" style={{ background: color }} aria-hidden="true">
                                {cvInitial(detail.guest_email)}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </div>
        </>
      )}
    </div>
  );
}

// ── Calendar tab ──────────────────────────────────────────────────────────────
const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const WEEK_DAYS   = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];

// Colours assigned to room types in order of base_rate (cheapest first)
const RT_COLORS = ["#2f5d3a", "#3b82f6", "#f59e0b", "#8b5cf6"];

function CalendarView({ a, slug }) {
  const now = new Date();
  const [year,  setYear]  = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [data,  setData]  = useState(null);
  const [sel,   setSel]   = useState(null);
  const [blockedSet, setBlockedSet] = useState(new Set());

  useEffect(() => {
    setData(null);
    const firstDay = `${year}-${String(month).padStart(2,"0")}-01`;
    const lastDay  = new Date(year, month, 0);
    const toDate   = `${year}-${String(month).padStart(2,"0")}-${String(lastDay.getDate()).padStart(2,"0")}`;
    Promise.all([
      a.calendar(slug, year, month).catch(() => ({ days: [], total_units: 0, room_type_index: [] })),
      a.blockedDates(slug, { from: firstDay, to: toDate }).catch(() => []),
    ]).then(([cal, bds]) => {
      setData(cal);
      setBlockedSet(new Set(bds.map(bd => bd.date)));
    });
  }, [a, slug, year, month]);

  function prevMonth() {
    if (month === 1) { setYear(y => y - 1); setMonth(12); } else setMonth(m => m - 1);
    setSel(null);
  }
  function nextMonth() {
    if (month === 12) { setYear(y => y + 1); setMonth(1); } else setMonth(m => m + 1);
    setSel(null);
  }
  function goToday() { setYear(now.getFullYear()); setMonth(now.getMonth() + 1); setSel(null); }

  const todayStr    = now.toISOString().slice(0, 10);
  const isThisMonth = year === now.getFullYear() && month === now.getMonth() + 1;
  const firstDow    = data ? (new Date(year, month - 1, 1).getDay() + 6) % 7 : 0;
  const selDay      = data?.days.find(d => d.date === sel);
  const rtIndex     = data?.room_type_index || [];
  const selOccPct   = selDay && data?.total_units ? Math.round((selDay.occupied / data.total_units) * 100) : 0;

  const totalArrivals   = data ? data.days.reduce((s, d) => s + (d.arrivals?.length   || 0), 0) : 0;
  const totalDepartures = data ? data.days.reduce((s, d) => s + (d.departures?.length || 0), 0) : 0;
  const avgOcc = data?.total_units && data.days.length
    ? Math.round(data.days.reduce((s, d) => s + (d.occupied || 0), 0) / data.days.length / data.total_units * 100)
    : 0;
  const peakDay  = data?.days.length ? data.days.reduce((p, d) => (!p || (d.occupied || 0) > (p.occupied || 0)) ? d : p, null) : null;
  const upcoming = data ? data.days.filter(d => d.date >= todayStr && d.arrivals?.length > 0).slice(0, 5) : [];

  if (!data) return <div className="adm-loading">Loading calendar…</div>;

  const OCC_LEGEND = [
    { level: "empty",   label: "Empty",   color: "#E8ECF0" },
    { level: "low",     label: "Low",     color: "#BBF7D0" },
    { level: "mid",     label: "Mid",     color: "#FDE68A" },
    { level: "high",    label: "High",    color: "#FED7AA" },
    { level: "full",    label: "Full",    color: "#FECACA" },
    { level: "blocked", label: "Blocked", color: "#FEF0E6", stripe: true },
  ];

  return (
    <div className="cal-wrap">
      <div className="cal-layout">

        {/* ── Left panel: calendar ── */}
        <div className="cal-panel-left">

          {/* Nav header */}
          <div className="cal-nav">
            <button className="cal-nav-btn" onClick={prevMonth} aria-label="Previous month">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>
            </button>
            <div className="cal-nav-center">
              <h3 className="cal-title">{MONTH_NAMES[month - 1]} {year}</h3>
              {!isThisMonth && (
                <button className="cal-today-chip" onClick={goToday}>Today</button>
              )}
            </div>
            <button className="cal-nav-btn" onClick={nextMonth} aria-label="Next month">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>
            </button>
          </div>

          {/* Calendar grid */}
          <div className="cal-grid">
            {WEEK_DAYS.map(d => <div key={d} className="cal-weekday">{d}</div>)}
            {Array.from({ length: firstDow }, (_, i) => <div key={`e${i}`} className="cal-day cal-day-empty" />)}
            {data.days.map(day => {
              const num        = parseInt(day.date.slice(8), 10);
              const isToday    = day.date === todayStr;
              const isSel      = day.date === sel;
              const dow        = new Date(day.date + "T00:00:00").getDay();
              const isWeekend  = dow === 0 || dow === 6;
              const isBlocked  = blockedSet.has(day.date);
              const occPct     = data.total_units ? (day.occupied / data.total_units) * 100 : 0;
              const occLevel   = isBlocked ? "blocked" : (occPct >= 100 ? "full" : occPct >= 80 ? "high" : occPct >= 50 ? "mid" : occPct > 0 ? "low" : "empty");
              return (
                <button
                  key={day.date}
                  className={`cal-day cal-occ-${occLevel}${isToday ? " cal-today" : ""}${isSel ? " cal-selected" : ""}${isWeekend ? " cal-day-weekend" : ""}${isBlocked ? " cal-day-blocked" : ""}`}
                  onClick={() => setSel(isSel ? null : day.date)}
                  aria-label={`${fmtDate(day.date, { weekday: "long", day: "numeric", month: "long" })}${isBlocked ? ", blocked" : `, ${day.occupied} of ${data.total_units} rooms`}`}
                  aria-pressed={isSel}
                >
                  {!isBlocked && data.total_units > 0 && <div className="cal-occ-fill" style={{ height: `${occPct}%` }} />}
                  {isBlocked && <div className="cal-blocked-fill" aria-hidden="true" />}
                  <span className="cal-day-num">{num}</span>
                  {day.arrivals?.length > 0 && !isBlocked && (
                    <span className="cal-arrival-dot" aria-hidden="true" />
                  )}
                  {data.total_units > 0 && !isBlocked && (
                    <span className="cal-occ-txt">{day.occupied}/{data.total_units}</span>
                  )}
                  {isBlocked && (
                    <span className="cal-blocked-label" aria-hidden="true">Blocked</span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Occupancy legend */}
          <div className="cal-legend-row">
            {OCC_LEGEND.map(({ level, label, color, stripe }) => (
              <span key={level} className="cal-legend-item">
                <span className="cal-legend-swatch" style={{
                  background: stripe
                    ? `repeating-linear-gradient(45deg, #C4723A 0, #C4723A 3px, ${color} 3px, ${color} 8px)`
                    : color
                }} />
                {label}
              </span>
            ))}
          </div>
        </div>

        {/* ── Right panel: month overview or day detail ── */}
        <div className="cal-panel-right">
          {!selDay ? (
            <div className="cal-overview">

              {/* Month overview header */}
              <div className="cal-ov-header">
                <div>
                  <span className="cal-ov-header-label">Month at a Glance</span>
                  <h4 className="cal-ov-header-month">{MONTH_NAMES[month - 1]} {year}</h4>
                </div>
                <div className="cal-ov-header-occ">
                  <span className="cal-ov-header-occ-num">{avgOcc}%</span>
                  <span className="cal-ov-header-occ-lbl">avg occupancy</span>
                </div>
              </div>

              {/* Month stats row */}
              <div className="cal-ov-stats">
                <div className="cal-ov-stat">
                  <div className="cal-ov-stat-icon cal-ov-stat-icon--blue">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                  </div>
                  <span className="cal-ov-stat-num">{totalArrivals}</span>
                  <span className="cal-ov-stat-lbl">Arrivals</span>
                </div>
                <div className="cal-ov-stat">
                  <div className="cal-ov-stat-icon cal-ov-stat-icon--red">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>
                  </div>
                  <span className="cal-ov-stat-num">{totalDepartures}</span>
                  <span className="cal-ov-stat-lbl">Departures</span>
                </div>
                <div className="cal-ov-stat">
                  <div className="cal-ov-stat-icon cal-ov-stat-icon--green">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
                  </div>
                  <span className="cal-ov-stat-num">{avgOcc}%</span>
                  <span className="cal-ov-stat-lbl">Avg Occ.</span>
                </div>
                <div className="cal-ov-stat">
                  <div className="cal-ov-stat-icon cal-ov-stat-icon--amber">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>
                  </div>
                  <span className="cal-ov-stat-num">{peakDay ? parseInt(peakDay.date.slice(8), 10) : "—"}</span>
                  <span className="cal-ov-stat-lbl">Peak Day</span>
                </div>
              </div>

              {/* Upcoming arrivals */}
              <div className="cal-upcoming">
                <span className="cal-upcoming-title">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                  Upcoming Arrivals
                </span>
                {upcoming.length > 0 ? upcoming.map(d => {
                  const upDow = new Date(d.date + "T00:00:00").getDay();
                  const DOW_SHORT = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
                  const MON_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
                  const upMon = parseInt(d.date.slice(5, 7), 10) - 1;
                  return (
                    <button key={d.date} className="cal-upcoming-row" onClick={() => setSel(d.date)}>
                      <div className="cal-upcoming-date">
                        <span className="cal-upcoming-day">{parseInt(d.date.slice(8), 10)}</span>
                        <span className="cal-upcoming-mon">{MON_SHORT[upMon]}</span>
                        <span className="cal-upcoming-dow">{DOW_SHORT[upDow]}</span>
                      </div>
                      <div className="cal-upcoming-avatars">
                        {d.arrivals.slice(0, 3).map(b => (
                          <div key={b.reference} className="cal-upcoming-av" title={b.guest_name}>
                            {(b.guest_name || "?").charAt(0).toUpperCase()}
                          </div>
                        ))}
                        {d.arrivals.length > 3 && <div className="cal-upcoming-av cal-upcoming-av-more">+{d.arrivals.length - 3}</div>}
                      </div>
                      <div className="cal-upcoming-info">
                        <span className="cal-upcoming-guest">
                          {d.arrivals.length === 1 ? d.arrivals[0].guest_name : `${d.arrivals.length} guests arriving`}
                        </span>
                        <span className="cal-upcoming-room">
                          {d.arrivals.length === 1 && d.arrivals[0]?.room ? d.arrivals[0].room : `${d.arrivals.length} check-in${d.arrivals.length !== 1 ? "s" : ""}`}
                        </span>
                      </div>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="cal-upcoming-chevron" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>
                    </button>
                  );
                }) : (
                  <div className="cal-ov-empty">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z"/></svg>
                    <span>No upcoming arrivals this month</span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="cal-detail">
              {/* Day header */}
              <div className="cal-detail-head">
                <div className="cal-detail-date-row">
                  <div className="cal-detail-date-info">
                    <span className="cal-detail-dow">{fmtDate(selDay.date, { weekday: "long" })}</span>
                    <strong className="cal-detail-date-str">{fmtDate(selDay.date, { day: "numeric", month: "long", year: "numeric" })}</strong>
                  </div>
                  <button className="cal-detail-close" onClick={() => setSel(null)} aria-label="Close day detail">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
                  </button>
                </div>

                {/* Occupancy meter */}
                {(() => {
                  const fillColor = selOccPct >= 100
                    ? "linear-gradient(90deg,#E89080,#9B3A28)"
                    : selOccPct >= 80
                    ? "linear-gradient(90deg,#E8B07A,#C4723A)"
                    : selOccPct >= 50
                    ? "linear-gradient(90deg,#E8C97A,#D4A843)"
                    : "linear-gradient(90deg,#8FC9A0,#4B7A5A)";
                  return (
                    <div className="cal-occ-meter">
                      <div className={`cal-occ-meter-pct${selOccPct >= 100 ? " cal-occ-pct-full" : selOccPct >= 80 ? " cal-occ-pct-high" : ""}`}>
                        {selOccPct}<span>%</span>
                      </div>
                      <div className="cal-occ-meter-right">
                        <div className="cal-occ-meter-label">
                          <span>{selDay.occupied} of {data.total_units} rooms occupied</span>
                          <span className={`cal-occ-meter-badge${selOccPct >= 100 ? " occ-full" : selOccPct >= 80 ? " occ-high" : selOccPct >= 50 ? " occ-mid" : selOccPct > 0 ? " occ-low" : ""}`}>
                            {selOccPct >= 100 ? "Full" : selOccPct >= 80 ? "High" : selOccPct >= 50 ? "Medium" : selOccPct > 0 ? "Low" : "Empty"}
                          </span>
                        </div>
                        <div className="cal-occ-meter-track">
                          <div className="cal-occ-meter-fill" style={{ width: `${selOccPct}%`, background: fillColor }} />
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Room availability */}
              <div className="cal-detail-section">
                <span className="cal-section-lbl">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
                  Room availability
                </span>
                {(selDay.room_types || []).map((rt, i) => {
                  const info  = rtIndex.find(x => x.code === rt.code);
                  const free  = rt.total - rt.occupied;
                  const color = RT_COLORS[i % RT_COLORS.length];
                  return (
                    <div key={rt.code} className="cal-rt-row">
                      <span className="cal-rt-dot" style={{ background: color }} />
                      <span className="cal-rt-name">{info?.name || rt.code}</span>
                      <div className="cal-rt-track">
                        <div className="cal-rt-track-fill" style={{ width: `${rt.pct}%`, background: color }} />
                      </div>
                      <span className={`cal-rt-count${rt.occupied >= rt.total ? " cal-rt-full" : free === 1 ? " cal-rt-low" : ""}`}>
                        {rt.occupied}/{rt.total}
                        {rt.occupied >= rt.total && <span className="cal-rt-badge">FULL</span>}
                        {rt.occupied < rt.total && free === 1 && <span className="cal-rt-badge cal-rt-badge-amber">1 left</span>}
                      </span>
                    </div>
                  );
                })}
              </div>

              {selDay.arrivals?.length > 0 && (
                <div className="cal-detail-section">
                  <span className="cal-section-lbl cal-section-lbl--in">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                    Check-ins
                    <span className="cal-section-count">{selDay.arrivals.length}</span>
                  </span>
                  {selDay.arrivals.map(b => (
                    <div key={b.reference} className="cal-booking-row">
                      <div className="cal-booking-avatar cal-bav--in">{(b.guest_name || "?").charAt(0).toUpperCase()}</div>
                      <div className="cal-booking-info">
                        <span className="cal-booking-name">{b.guest_name}</span>
                        <span className="cal-booking-meta">{b.room}{b.nights ? ` · ${b.nights} nights` : ""} · <span className="ref">{b.reference}</span></span>
                      </div>
                      <Status value={b.status} />
                    </div>
                  ))}
                </div>
              )}

              {selDay.inhouse?.length > 0 && (
                <div className="cal-detail-section">
                  <span className="cal-section-lbl cal-section-lbl--house">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"/></svg>
                    In House
                    <span className="cal-section-count">{selDay.inhouse.length}</span>
                  </span>
                  {selDay.inhouse.map(b => (
                    <div key={b.reference} className="cal-booking-row">
                      <div className="cal-booking-avatar cal-bav--house">{(b.guest_name || "?").charAt(0).toUpperCase()}</div>
                      <div className="cal-booking-info">
                        <span className="cal-booking-name">{b.guest_name}</span>
                        <span className="cal-booking-meta">{b.room} · <span className="ref">{b.reference}</span></span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {selDay.departures?.length > 0 && (
                <div className="cal-detail-section">
                  <span className="cal-section-lbl cal-section-lbl--out">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>
                    Check-outs
                    <span className="cal-section-count">{selDay.departures.length}</span>
                  </span>
                  {selDay.departures.map(b => (
                    <div key={b.reference} className="cal-booking-row">
                      <div className="cal-booking-avatar cal-bav--out">{(b.guest_name || "?").charAt(0).toUpperCase()}</div>
                      <div className="cal-booking-info">
                        <span className="cal-booking-name">{b.guest_name}</span>
                        <span className="cal-booking-meta"><span className="ref">{b.reference}</span></span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {!selDay.arrivals?.length && !selDay.inhouse?.length && !selDay.departures?.length && (
                <div className="cal-empty-day">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z"/></svg>
                  <span>No arrivals or departures</span>
                </div>
              )}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}

// ── Super-admin: Properties management ───────────────────────────────────────
const KINDS     = ["hotel","villa","guesthouse","resort","apartment"];
const CURRENCIES = ["LKR","USD","EUR","GBP","AUD","SGD","AED"];

const EMPTY_PROP_FORM = {
  name: "", slug: "", kind: "villa", location: "", currency: "LKR",
  timezone: "Asia/Colombo", reference_prefix: "", check_in_time: "14:00",
  check_out_time: "11:00", assistant_name: "Concierge",
  tone: "warm, concise and professional",
  free_cancellation_days: 7,
  admin_email: "", admin_password: "",
};

function slugify(name) {
  return name.toLowerCase().replace(/[^a-z0-9\s-]/g,"").trim().replace(/\s+/g,"-").replace(/-+/g,"-");
}
function autoPrefix(slug) {
  return slug.split("-").map(w => w[0]?.toUpperCase()||"").join("").slice(0,6) || "BK";
}

function SuperProperties({ token, toast }) {
  const [rows,    setRows]    = useState(null);
  const [creating, setCreating] = useState(false);
  const [form,    setForm]    = useState(EMPTY_PROP_FORM);
  const [saving,  setSaving]  = useState(false);
  const [adv,     setAdv]     = useState(false);

  const sa = superAdminApiClient;

  const load = useCallback(() => {
    sa.listProperties().then(setRows).catch(() => setRows([]));
  }, [sa]);

  useEffect(() => { load(); }, [load]);

  function set(k, v) {
    setForm(f => {
      const next = { ...f, [k]: v };
      if (k === "name")  { next.slug = slugify(v); next.reference_prefix = autoPrefix(next.slug); }
      if (k === "slug")  { next.reference_prefix = autoPrefix(v); }
      return next;
    });
  }

  async function handleCreate(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await sa.createProperty(form);
      toast.success(`"${res.name}" created — slug: ${res.slug}`);
      setCreating(false);
      setForm(EMPTY_PROP_FORM);
      load();
    } catch (err) {
      toast.error(err.message || "Failed to create property");
    }
    setSaving(false);
  }

  const origin = window.location.origin;

  return (
    <>
      <div className="adm-toolbar">
        <span style={{ fontSize: "0.95rem", fontWeight: 600 }}>Properties</span>
        {rows && <span className="badge" style={{ background: "var(--line)", color: "var(--muted)" }}>{rows.length}</span>}
        <button className="adm-btn adm-btn-primary" style={{ marginLeft: "auto" }}
          onClick={() => { setCreating(c => !c); setForm(EMPTY_PROP_FORM); setAdv(false); }}>
          {creating ? "Cancel" : "+ New property"}
        </button>
      </div>

      {creating && (
        <form className="prop-form" onSubmit={handleCreate}>
          <div className="prop-form-grid">
            <div className="adm-field" style={{ gridColumn: "span 2" }}>
              <label htmlFor="pf-name">Property name *</label>
              <input id="pf-name" required value={form.name} placeholder="e.g. Kandy Hills Resort"
                onChange={e => set("name", e.target.value)} autoFocus />
            </div>
            <div className="adm-field">
              <label htmlFor="pf-slug">Slug (URL key) *</label>
              <input id="pf-slug" required value={form.slug} placeholder="kandy-hills-resort"
                style={{ fontFamily: "monospace" }}
                onChange={e => set("slug", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g,""))} />
              {form.slug && <small className="adm-field-hint">/admin/{form.slug}</small>}
            </div>
            <div className="adm-field">
              <label htmlFor="pf-kind">Type *</label>
              <select id="pf-kind" value={form.kind} onChange={e => set("kind", e.target.value)}>
                {KINDS.map(k => <option key={k} value={k}>{k.charAt(0).toUpperCase()+k.slice(1)}</option>)}
              </select>
            </div>
            <div className="adm-field" style={{ gridColumn: "span 2" }}>
              <label htmlFor="pf-loc">Location *</label>
              <input id="pf-loc" required value={form.location} placeholder="Kandy, Central Province, Sri Lanka"
                onChange={e => set("location", e.target.value)} />
            </div>
            <div className="adm-field">
              <label htmlFor="pf-cur">Currency *</label>
              <select id="pf-cur" value={form.currency} onChange={e => set("currency", e.target.value)}>
                {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="adm-field">
              <label htmlFor="pf-ref">Reference prefix *</label>
              <input id="pf-ref" required value={form.reference_prefix} placeholder="KH"
                maxLength={6} style={{ fontFamily: "monospace", letterSpacing: "0.08em" }}
                onChange={e => set("reference_prefix", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,""))} />
              <small className="adm-field-hint">Booking refs: {form.reference_prefix || "??"}240001</small>
            </div>
            <div className="adm-field">
              <label htmlFor="pf-email">Admin email *</label>
              <input id="pf-email" type="email" required value={form.admin_email}
                placeholder="admin@hotel.com" onChange={e => set("admin_email", e.target.value)} />
            </div>
            <div className="adm-field">
              <label htmlFor="pf-pass">Admin password *</label>
              <input id="pf-pass" type="password" required value={form.admin_password}
                placeholder="Min 8 characters" minLength={8}
                onChange={e => set("admin_password", e.target.value)} />
            </div>
          </div>

          <button type="button" className="prop-adv-toggle"
            onClick={() => setAdv(a => !a)}>
            {adv ? "▾" : "▸"} Advanced settings
          </button>

          {adv && (
            <div className="prop-form-grid" style={{ marginTop: 12 }}>
              <div className="adm-field">
                <label htmlFor="pf-tz">Timezone</label>
                <input id="pf-tz" value={form.timezone}
                  onChange={e => set("timezone", e.target.value)} />
              </div>
              <div className="adm-field">
                <label htmlFor="pf-aname">AI assistant name</label>
                <input id="pf-aname" value={form.assistant_name}
                  onChange={e => set("assistant_name", e.target.value)} />
              </div>
              <div className="adm-field">
                <label htmlFor="pf-ci">Check-in time</label>
                <input id="pf-ci" type="time" value={form.check_in_time}
                  onChange={e => set("check_in_time", e.target.value)} />
              </div>
              <div className="adm-field">
                <label htmlFor="pf-co">Check-out time</label>
                <input id="pf-co" type="time" value={form.check_out_time}
                  onChange={e => set("check_out_time", e.target.value)} />
              </div>
              <div className="adm-field">
                <label htmlFor="pf-cancel">Free cancellation days</label>
                <input id="pf-cancel" type="number" min="0" value={form.free_cancellation_days}
                  onChange={e => set("free_cancellation_days", parseInt(e.target.value)||0)} />
              </div>
            </div>
          )}

          <div className="prop-form-actions" style={{ marginTop: 20 }}>
            <button type="button" className="adm-btn adm-btn-ghost-sm"
              onClick={() => setCreating(false)}>Cancel</button>
            <button type="submit" className="adm-btn adm-btn-primary" disabled={saving}>
              {saving ? <><span className="adm-spinner"/><span>Creating…</span></> : "Create property"}
            </button>
          </div>
        </form>
      )}

      <div className="table-wrap" style={{ marginTop: creating ? 24 : 0 }}>
        {rows === null ? (
          <div style={{ padding: "32px", textAlign: "center", color: "var(--muted)" }}>Loading…</div>
        ) : rows.length === 0 ? (
          <div style={{ padding: "32px", textAlign: "center", color: "var(--muted)" }}>
            No properties yet. Create your first one above.
          </div>
        ) : (
          <table className="data">
            <thead>
              <tr>
                <th>Property</th>
                <th>Slug</th>
                <th>Type</th>
                <th>Currency</th>
                <th>Admin login</th>
                <th className="actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(p => (
                <tr key={p.slug}>
                  <td>
                    <strong>{p.name}</strong>
                    <small>{p.location}</small>
                  </td>
                  <td><code style={{ fontSize: "0.82rem", fontFamily: "monospace" }}>{p.slug}</code></td>
                  <td><span className="status">{p.kind}</span></td>
                  <td>{p.currency}</td>
                  <td>
                    {p.has_credentials
                      ? <span style={{ fontSize: "0.84rem" }}>{p.admin_email}</span>
                      : <span style={{ fontSize: "0.78rem", color: "var(--muted)" }}>Not set</span>}
                  </td>
                  <td className="actions">
                    <a href={`${origin}/admin/${p.slug}`} target="_blank" rel="noreferrer"
                      className="adm-btn adm-btn-ghost-sm">Staff login</a>
                    <a href={`${origin}/widget/${p.slug}`} target="_blank" rel="noreferrer"
                      className="adm-btn adm-btn-ghost-sm" style={{ marginLeft: 6 }}>Widget</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

// ── Knowledge Base editor ─────────────────────────────────────────────────────
const KB_SOURCE_PALETTES = [
  { bg: "#EFF6FF", text: "#1D4ED8", border: "#BFDBFE", dot: "#3B82F6" },
  { bg: "#F0FDF4", text: "#166534", border: "#BBF7D0", dot: "#22C55E" },
  { bg: "#FFF7ED", text: "#9A3412", border: "#FED7AA", dot: "#F97316" },
  { bg: "#FDF4FF", text: "#6B21A8", border: "#E9D5FF", dot: "#A855F7" },
  { bg: "#FFFBEB", text: "#92400E", border: "#FDE68A", dot: "#F59E0B" },
  { bg: "#FFF1F2", text: "#9F1239", border: "#FECDD3", dot: "#F43F5E" },
];

function KnowledgeBase({ a, slug, toast }) {
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadSource, setUploadSource] = useState("");
  const [uploading, setUploading] = useState(false);
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState(new Set());
  const [expandedChunks, setExpandedChunks] = useState(new Set());
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef(null);

  const load = useCallback(() => {
    setRows(null);
    a.kb(slug).then(setRows).catch(() => setRows([]));
  }, [a, slug]);
  useEffect(() => { load(); }, [load]);

  const startAdd = () => { setEditing({ source: "", content: "" }); setUploadOpen(false); };
  const startEdit = (row) => { setEditing({ id: row.id, source: row.source, content: row.content }); setUploadOpen(false); };
  const cancelEdit = () => setEditing(null);

  const sources = useMemo(() => rows ? [...new Set(rows.map(r => r.source))].sort() : [], [rows]);

  const sourceColorMap = useMemo(() => {
    const map = {};
    sources.forEach((s, i) => { map[s] = KB_SOURCE_PALETTES[i % KB_SOURCE_PALETTES.length]; });
    return map;
  }, [sources]);

  const filtered = useMemo(() => {
    if (!rows) return [];
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(r => r.source.toLowerCase().includes(q) || r.content.toLowerCase().includes(q));
  }, [rows, search]);

  const grouped = useMemo(() => {
    const g = {};
    filtered.forEach(r => { (g[r.source] = g[r.source] || []).push(r); });
    return g;
  }, [filtered]);

  const groupedSources = useMemo(() => Object.keys(grouped).sort(), [grouped]);

  function toggleCollapse(source) {
    setCollapsed(prev => {
      const next = new Set(prev);
      next.has(source) ? next.delete(source) : next.add(source);
      return next;
    });
  }

  function toggleExpand(id) {
    setExpandedChunks(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function handleSave(e) {
    e.preventDefault();
    const { id, source, content } = editing;
    if (!source.trim() || !content.trim()) return;
    setSaving(true);
    try {
      if (id) {
        await a.updateKb(slug, id, { source: source.trim(), content: content.trim() });
        toast.success("Chunk updated");
      } else {
        await a.createKb(slug, { source: source.trim(), content: content.trim() });
        toast.success("Chunk added — AI will use it immediately");
      }
      setEditing(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id) {
    setDeleting(id);
    setConfirmDelete(null);
    try {
      await a.deleteKb(slug, id);
      toast.success("Chunk deleted");
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(null);
    }
  }

  async function handleUpload(e) {
    e.preventDefault();
    if (!uploadFile || !uploadSource.trim()) return;
    setUploading(true);
    try {
      const result = await a.uploadKb(slug, uploadFile, uploadSource.trim());
      toast.success(`${result.chunks_added} chunk${result.chunks_added !== 1 ? "s" : ""} added from "${uploadFile.name}"`);
      setUploadOpen(false);
      setUploadFile(null);
      setUploadSource("");
      if (fileRef.current) fileRef.current.value = "";
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
    }
  }

  const PREVIEW_LEN = 180;

  return (
    <>
      {/* ── Top bar ── */}
      <div className="kb-header">
        <div className="kb-header-meta">
          {rows && <span className="badge badge-blue">{rows.length} chunk{rows.length !== 1 ? "s" : ""}</span>}
          {rows && sources.length > 0 && <span className="badge">{sources.length} source{sources.length !== 1 ? "s" : ""}</span>}
        </div>
        <div className="kb-header-right">
          <div className="kb-search-wrap">
            <svg className="kb-search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
            </svg>
            <input
              className="kb-search-input"
              placeholder="Search chunks…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            {search && (
              <button type="button" className="kb-search-clear" onClick={() => setSearch("")} aria-label="Clear">×</button>
            )}
          </div>
          <button type="button" className="adm-btn" onClick={() => { setUploadOpen(o => !o); setEditing(null); }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 5 }}>
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
            </svg>
            {uploadOpen ? "Cancel" : "Upload doc"}
          </button>
          <button
            type="button"
            className="adm-btn adm-btn-primary"
            onClick={() => { editing && !editing.id ? cancelEdit() : startAdd(); }}
          >
            {editing && !editing.id ? "Cancel" : "+ Add chunk"}
          </button>
        </div>
      </div>

      {/* ── Upload panel ── */}
      {uploadOpen && (
        <form className="kb-panel" onSubmit={handleUpload}>
          <div className="kb-panel-title">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
            </svg>
            Upload Document
          </div>
          <p className="kb-panel-hint">PDF or DOCX — automatically split into chunks and added to the knowledge base.</p>
          <div
            className={`kb-dropzone${dragOver ? " kb-dropzone-active" : ""}${uploadFile ? " kb-dropzone-filled" : ""}`}
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => {
              e.preventDefault(); setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f && (f.name.endsWith(".pdf") || f.name.endsWith(".docx"))) {
                setUploadFile(f);
                if (!uploadSource.trim()) setUploadSource(f.name.replace(/\.[^.]+$/, "").replace(/[-_]/g, " "));
              }
            }}
            onClick={() => fileRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={e => e.key === "Enter" && fileRef.current?.click()}
          >
            {uploadFile ? (
              <>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
                </svg>
                <span className="kb-dropzone-filename">{uploadFile.name}</span>
                <span className="kb-dropzone-filesize">{(uploadFile.size / 1024).toFixed(0)} KB</span>
                <span className="kb-dropzone-change">Click to change file</span>
              </>
            ) : (
              <>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/>
                  <path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/>
                </svg>
                <span className="kb-dropzone-label">Drag & drop here, or <span className="kb-dropzone-browse">browse</span></span>
                <span className="kb-dropzone-filesize">PDF or DOCX · Max 10 MB</span>
              </>
            )}
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.docx"
              style={{ display: "none" }}
              onChange={e => {
                const f = e.target.files?.[0] || null;
                setUploadFile(f);
                if (f && !uploadSource.trim()) setUploadSource(f.name.replace(/\.[^.]+$/, "").replace(/[-_]/g, " "));
              }}
            />
          </div>
          <div className="adm-field">
            <label htmlFor="kb-upload-source">Source / Category *</label>
            <input
              id="kb-upload-source"
              required
              placeholder="e.g. Hotel Fact Sheet, Policies, Dining Menu"
              value={uploadSource}
              onChange={e => setUploadSource(e.target.value)}
              list="kb-sources-list"
            />
            {sources.length > 0 && (
              <datalist id="kb-sources-list">
                {sources.map(s => <option key={s} value={s} />)}
              </datalist>
            )}
          </div>
          <div className="kb-form-actions">
            <button type="submit" className="adm-btn adm-btn-primary" disabled={uploading || !uploadFile || !uploadSource.trim()}>
              {uploading ? "Uploading & chunking…" : "Upload & add to KB"}
            </button>
            <button type="button" className="adm-btn" onClick={() => { setUploadOpen(false); setUploadFile(null); setUploadSource(""); }}>Cancel</button>
          </div>
        </form>
      )}

      {/* ── Add / Edit panel ── */}
      {editing && (
        <form className="kb-panel" onSubmit={handleSave}>
          <div className="kb-panel-title">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {editing.id
                ? <><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></>
                : <><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></>
              }
            </svg>
            {editing.id ? "Edit Chunk" : "New Chunk"}
          </div>
          <div className="adm-field">
            <label htmlFor="kb-source">Source / Category *</label>
            <input
              id="kb-source"
              required
              placeholder="e.g. Policies, FAQ, Rooms"
              value={editing.source}
              onChange={e => setEditing(ed => ({ ...ed, source: e.target.value }))}
              list="kb-sources-list"
            />
            {sources.length > 0 && (
              <datalist id="kb-sources-list">
                {sources.map(s => <option key={s} value={s} />)}
              </datalist>
            )}
            <span className="adm-field-hint">Group related chunks under the same source name.</span>
          </div>
          <div className="adm-field">
            <label htmlFor="kb-content">Content *</label>
            <textarea
              id="kb-content"
              required
              rows={6}
              placeholder="Enter the knowledge chunk text. Keep each chunk focused on one topic for best retrieval."
              value={editing.content}
              onChange={e => setEditing(ed => ({ ...ed, content: e.target.value }))}
            />
            <span className="adm-field-hint">{editing.content.length} characters</span>
          </div>
          <div className="kb-form-actions">
            <button type="submit" className="adm-btn adm-btn-primary" disabled={saving}>
              {saving ? "Saving…" : (editing.id ? "Update chunk" : "Add chunk")}
            </button>
            <button type="button" className="adm-btn" onClick={cancelEdit}>Cancel</button>
          </div>
        </form>
      )}

      {/* ── Loading ── */}
      {rows === null && (
        <div className="adm-spinner-wrap"><span className="adm-spinner" /></div>
      )}

      {/* ── Empty state ── */}
      {rows?.length === 0 && (
        <div className="adm-empty">
          <p>No knowledge chunks yet.</p>
          <p style={{ fontSize: "0.85rem", opacity: 0.6 }}>Add chunks to teach the AI about your property's policies, FAQs, facilities, and more.</p>
        </div>
      )}

      {/* ── Search empty ── */}
      {rows?.length > 0 && filtered.length === 0 && (
        <div className="adm-empty">
          <p>No chunks match "<strong>{search}</strong>"</p>
          <button type="button" className="adm-btn" style={{ marginTop: 8 }} onClick={() => setSearch("")}>Clear search</button>
        </div>
      )}

      {/* ── Grouped list ── */}
      {filtered.length > 0 && (
        <div className="kb-groups">
          {groupedSources.map(source => {
            const chunks = grouped[source];
            const c = sourceColorMap[source] || KB_SOURCE_PALETTES[0];
            const isCollapsed = collapsed.has(source);
            return (
              <div className="kb-group" key={source}>
                <button type="button" className="kb-group-header" onClick={() => toggleCollapse(source)}>
                  <span className="kb-group-dot" style={{ background: c.dot }} />
                  <span className="kb-group-name">{source}</span>
                  <span className="kb-group-count" style={{ background: c.bg, color: c.text, border: `1px solid ${c.border}` }}>
                    {chunks.length}
                  </span>
                  <svg
                    className={`kb-group-chevron${isCollapsed ? "" : " kb-group-chevron-open"}`}
                    width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                    style={{ marginLeft: "auto", flexShrink: 0 }}
                  >
                    <polyline points="6 9 12 15 18 9"/>
                  </svg>
                </button>

                {!isCollapsed && (
                  <div className="kb-group-chunks">
                    {chunks.map(row => {
                      const isExpanded = expandedChunks.has(row.id);
                      const needsTruncate = row.content.length > PREVIEW_LEN;
                      const displayText = needsTruncate && !isExpanded
                        ? row.content.slice(0, PREVIEW_LEN) + "…"
                        : row.content;
                      const isEditing = editing?.id === row.id;
                      const isPendingDelete = confirmDelete === row.id;

                      return (
                        <div
                          className={`kb-card${isEditing ? " kb-card-editing" : ""}${isPendingDelete ? " kb-card-danger" : ""}`}
                          key={row.id}
                        >
                          <div className="kb-card-body">
                            <p className="kb-card-text">{displayText}</p>
                            {needsTruncate && (
                              <button type="button" className="kb-card-toggle" onClick={() => toggleExpand(row.id)}>
                                {isExpanded ? "Show less ↑" : "Show more ↓"}
                              </button>
                            )}
                          </div>
                          <div className="kb-card-footer">
                            <span className="kb-card-chars">{row.content.length} chars</span>
                            <div className="kb-card-actions">
                              {isPendingDelete ? (
                                <>
                                  <span className="kb-delete-label">Delete this chunk?</span>
                                  <button
                                    type="button"
                                    className="adm-btn adm-btn-sm adm-btn-danger"
                                    disabled={deleting === row.id}
                                    onClick={() => handleDelete(row.id)}
                                  >
                                    {deleting === row.id ? "…" : "Yes, delete"}
                                  </button>
                                  <button type="button" className="adm-btn adm-btn-sm" onClick={() => setConfirmDelete(null)}>
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="adm-btn adm-btn-sm"
                                    onClick={() => isEditing ? cancelEdit() : startEdit(row)}
                                  >
                                    {isEditing ? "Cancel edit" : "Edit"}
                                  </button>
                                  <button
                                    type="button"
                                    className="adm-btn adm-btn-sm adm-btn-danger"
                                    onClick={() => setConfirmDelete(row.id)}
                                  >
                                    Delete
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

// ── Rooms & pricing ───────────────────────────────────────────────────────────
const EMPTY_ROOM = {
  code: "", name: "", description: "", beds: "", size_sqm: "",
  max_adults: 2, max_children: 0, amenities: "", base_rate: "", total_units: 1, image_url: "",
};

function RoomForm({ initial, onSave, onCancel, saving, currency }) {
  const [f, setF] = useState(initial);
  const [imgOk, setImgOk] = useState(true);
  const set = (k, v) => setF(prev => ({ ...prev, [k]: v }));
  return (
    <form className="room-form" onSubmit={e => { e.preventDefault(); onSave(f); }}>
      <div className="room-form-grid">
        <div className="adm-field">
          <label htmlFor="rf-code">Room Code *</label>
          <input id="rf-code" required placeholder="e.g. STD, DLX, STE"
            value={f.code} onChange={e => set("code", e.target.value.toUpperCase())}
            style={{ fontFamily: "monospace", letterSpacing: "0.05em" }} />
          <span className="adm-field-hint">Short uppercase identifier — used in bookings.</span>
        </div>
        <div className="adm-field">
          <label htmlFor="rf-name">Room Name *</label>
          <input id="rf-name" required placeholder="e.g. Deluxe Garden Suite"
            value={f.name} onChange={e => set("name", e.target.value)} />
        </div>
        <div className="adm-field">
          <label htmlFor="rf-beds">Bed Configuration *</label>
          <input id="rf-beds" required placeholder="e.g. King bed, 2 Twin beds"
            value={f.beds} onChange={e => set("beds", e.target.value)} />
        </div>
        <div className="adm-field">
          <label htmlFor="rf-size">Size (m²)</label>
          <input id="rf-size" type="number" min="1" placeholder="e.g. 32"
            value={f.size_sqm} onChange={e => set("size_sqm", e.target.value)} />
        </div>
        <div className="adm-field">
          <label htmlFor="rf-adults">Max Adults *</label>
          <input id="rf-adults" type="number" required min="1" max="20"
            value={f.max_adults} onChange={e => set("max_adults", e.target.value)} />
        </div>
        <div className="adm-field">
          <label htmlFor="rf-children">Max Children</label>
          <input id="rf-children" type="number" min="0" max="10"
            value={f.max_children} onChange={e => set("max_children", e.target.value)} />
        </div>
        <div className="adm-field">
          <label htmlFor="rf-rate">Base Rate / Night ({currency}) *</label>
          <input id="rf-rate" type="number" required min="1" step="0.01" placeholder="e.g. 15000"
            value={f.base_rate} onChange={e => set("base_rate", e.target.value)} />
        </div>
        <div className="adm-field">
          <label htmlFor="rf-units">Total Units *</label>
          <input id="rf-units" type="number" required min="1" placeholder="e.g. 5"
            value={f.total_units} onChange={e => set("total_units", e.target.value)} />
          <span className="adm-field-hint">How many rooms of this type exist.</span>
        </div>
      </div>
      <div className="adm-field">
        <label htmlFor="rf-desc">Description</label>
        <textarea id="rf-desc" rows={3} placeholder="Short description shown to guests and the AI concierge."
          value={f.description} onChange={e => set("description", e.target.value)} />
      </div>
      <div className="adm-field">
        <label htmlFor="rf-amenities">Amenities</label>
        <input id="rf-amenities" placeholder="e.g. AC, Wi-Fi, Mini-bar, En-suite bath (comma-separated)"
          value={f.amenities} onChange={e => set("amenities", e.target.value)} />
        <span className="adm-field-hint">Comma-separated list — the AI uses this to answer guest questions.</span>
      </div>
      <div className="adm-field">
        <label htmlFor="rf-img">Image URL</label>
        <input id="rf-img" type="text" placeholder="https://… or /images/rooms/filename.jpg"
          value={f.image_url}
          onChange={e => { set("image_url", e.target.value); setImgOk(true); }} />
        <span className="adm-field-hint">External URL <strong>or</strong> local path — drop files in <code>website/public/images/rooms/</code> and use <code>/images/rooms/filename.jpg</code>.</span>
        {f.image_url && (
          <div className="room-img-preview">
            {imgOk ? (
              <img
                src={f.image_url}
                alt="Room preview"
                className="room-img-preview-img"
                onError={() => setImgOk(false)}
              />
            ) : (
              <div className="room-img-preview-error">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01"/></svg>
                Image could not be loaded — check the URL.
                <button type="button" className="adm-btn adm-btn-ghost-sm" onClick={() => setImgOk(true)}>Retry</button>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="kb-form-actions">
        <button type="submit" className="adm-btn adm-btn-primary" disabled={saving}>
          {saving ? "Saving…" : (initial.id ? "Update room" : "Add room")}
        </button>
        <button type="button" className="adm-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function Rooms({ a, slug, toast, currency }) {
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null); // null | room object (id=undefined for new)
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(null);

  const load = useCallback(() => {
    setRows(null);
    a.rooms(slug).then(setRows).catch(() => setRows([]));
  }, [a, slug]);
  useEffect(() => { load(); }, [load]);

  function toForm(r) {
    return { ...r, size_sqm: r.size_sqm ?? "", amenities: (r.amenities || []).join(", "), image_url: r.image_url || "" };
  }
  function fromForm(f) {
    return {
      code: f.code.trim().toUpperCase(),
      name: f.name.trim(),
      description: f.description.trim(),
      beds: f.beds.trim(),
      size_sqm: f.size_sqm ? parseInt(f.size_sqm) : null,
      max_adults: parseInt(f.max_adults),
      max_children: parseInt(f.max_children) || 0,
      amenities: f.amenities.split(",").map(s => s.trim()).filter(Boolean),
      base_rate: parseFloat(f.base_rate),
      total_units: parseInt(f.total_units),
      image_url: f.image_url.trim() || null,
    };
  }

  async function handleSave(f) {
    setSaving(true);
    try {
      const body = fromForm(f);
      if (editing.id) {
        await a.updateRoom(slug, editing.id, body);
        toast.success("Room updated");
      } else {
        await a.createRoom(slug, body);
        toast.success("Room type added");
      }
      setEditing(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id, name) {
    if (!window.confirm(`Delete "${name}"? This cannot be undone.`)) return;
    setDeleting(id);
    try {
      await a.deleteRoom(slug, id);
      toast.success("Room type deleted");
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(null);
    }
  }

  return (
    <>
      <div className="adm-toolbar">
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ fontSize: "1rem", fontWeight: 700, color: "var(--adm-ink,#0F172A)" }}>Rooms &amp; Pricing</span>
          {rows && (
            <span style={{ fontSize: "0.78rem", color: "var(--adm-muted,#64748B)" }}>
              {rows.length} room type{rows.length !== 1 ? "s" : ""} &middot; {rows.reduce((s, r) => s + r.total_units, 0)} total units
            </span>
          )}
        </div>
        <button className="adm-btn adm-btn-primary" style={{ marginLeft: "auto" }}
          onClick={() => editing && !editing.id ? setEditing(null) : setEditing({ ...EMPTY_ROOM })}>
          {editing && !editing.id ? "Cancel" : "+ Add room type"}
        </button>
      </div>

      {editing && !editing.id && (
        <RoomForm initial={editing} onSave={handleSave} onCancel={() => setEditing(null)} saving={saving} currency={currency} />
      )}

      {rows === null ? (
        <div className="adm-spinner-wrap"><span className="adm-spinner" /></div>
      ) : rows.length === 0 ? (
        <div className="adm-empty">
          <p>No room types yet.</p>
          <p style={{ fontSize: "0.85rem", opacity: 0.6 }}>Add room types to enable bookings and let the AI concierge quote accurate rates.</p>
        </div>
      ) : (
        <div className="room-list">
          {rows.map(row => (
            editing?.id === row.id ? (
              <div key={row.id} className="room-card room-card-editing">
                <RoomForm initial={toForm(row)} onSave={handleSave} onCancel={() => setEditing(null)} saving={saving} currency={currency} />
              </div>
            ) : (
              <div key={row.id} className="room-card">
                <div className="room-card-img-wrap">
                  {row.image_url ? (
                    <img src={row.image_url} alt={row.name} className="room-card-img"
                      onError={e => { e.target.parentElement.style.display = "none"; }} />
                  ) : (
                    <div className="room-card-img-placeholder">
                      <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 22V8l9-6 9 6v14M9 22V12h6v10"/>
                      </svg>
                    </div>
                  )}
                  <span className="room-card-code">{row.code}</span>
                </div>
                <div className="room-card-body">
                  <div className="room-card-header">
                    <h3 className="room-card-name">{row.name}</h3>
                    <div className="room-card-actions">
                      <button className="adm-btn adm-btn-sm" onClick={() => setEditing(toForm(row))}>Edit</button>
                      <button className="adm-btn adm-btn-sm adm-btn-danger"
                        disabled={deleting === row.id}
                        onClick={() => handleDelete(row.id, row.name)}>
                        {deleting === row.id ? "…" : "Delete"}
                      </button>
                    </div>
                  </div>
                  <div className="room-card-meta">
                    <span>{row.beds}</span>
                    {row.size_sqm && <span>{row.size_sqm} m²</span>}
                    <span>Up to {row.max_adults} adult{row.max_adults !== 1 ? "s" : ""}{row.max_children > 0 ? ` + ${row.max_children} children` : ""}</span>
                  </div>
                  {row.description && <p className="room-card-desc">{row.description}</p>}
                  {row.amenities?.length > 0 && (
                    <div className="room-card-amenities">
                      {row.amenities.slice(0, 5).map(a => <span key={a} className="room-amenity-tag">{a}</span>)}
                      {row.amenities.length > 5 && <span className="room-amenity-tag room-amenity-more">+{row.amenities.length - 5}</span>}
                    </div>
                  )}
                  <div className="room-card-footer">
                    <div className="room-card-rate">
                      <span className="room-rate-value">{money(row.base_rate, currency)}</span>
                      <span className="room-rate-label">/ night</span>
                    </div>
                    <span className="room-card-units">{row.total_units} unit{row.total_units !== 1 ? "s" : ""}</span>
                  </div>
                </div>
              </div>
            )
          ))}
        </div>
      )}
    </>
  );
}

// ── Admin shell ───────────────────────────────────────────────────────────────
// ── Analytics tab ─────────────────────────────────────────────────────────────
function OccupancyTrend({ months }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(...months.map(m => m.occupancy_pct), 1);
  return (
    <figure className="rev-chart">
      <div className="rev-plot rev-plot-6" onMouseLeave={() => setHover(null)}>
        {months.map((m, i) => {
          const pct = (m.occupancy_pct / 100) * 100;
          return (
            <button key={m.month_full} className="rev-col"
              onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
              aria-label={`${m.month_full}: ${m.occupancy_pct}% occupied`}>
              <span className="rev-bar" style={{
                height: `${Math.max(pct, m.occupancy_pct > 0 ? 4 : 0)}%`,
                opacity: m.is_current ? 1 : 0.65,
              }}/>
              <span className="rev-x" style={{ fontWeight: m.is_current ? 700 : 400 }}>{m.month}</span>
              {hover === i && (
                <span className="rev-tip" role="tooltip">
                  {m.month_full}
                  <b>{m.occupancy_pct}% occupied</b>
                  <small>{m.room_nights} / {m.available} room-nights</small>
                </span>
              )}
            </button>
          );
        })}
      </div>
    </figure>
  );
}

function HBarChart({ rows, valueKey, labelKey, pctKey, formatVal }) {
  const maxPct = Math.max(...rows.map(r => r[pctKey] || 0), 1);
  return (
    <div className="anl-hbar-list">
      {rows.map((r, i) => (
        <div key={i} className="anl-hbar-row">
          <span className="anl-hbar-rank">{i + 1}</span>
          <span className="anl-hbar-label">{r[labelKey]}</span>
          <div className="anl-hbar-track">
            <div className="anl-hbar-fill" style={{ width: `${Math.max((r[pctKey] || 0) / maxPct * 100, r[pctKey] > 0 ? 2 : 0)}%` }}/>
          </div>
          <span className="anl-hbar-val">{formatVal ? formatVal(r[valueKey], r) : r[valueKey]}</span>
        </div>
      ))}
      {rows.length === 0 && <p className="anl-empty">No data yet.</p>}
    </div>
  );
}

const ANL_PRESETS = [
  { key: 'all', label: 'All time' },
  { key: 'yr',  label: 'This year' },
  { key: '12m', label: 'Last 12m' },
  { key: '6m',  label: 'Last 6m' },
  { key: '30d', label: 'Last 30d' },
  { key: '7d',  label: 'Last 7d' },
  { key: 'custom', label: 'Custom' },
];

function anlDateRange(preset) {
  const now  = new Date();
  const fmt  = (d) => d.toISOString().slice(0, 10);
  const subD = (n) => new Date(now - n * 86400000);
  const subM = (n) => { const d = new Date(now); d.setMonth(d.getMonth() - n); return d; };
  if (preset === '7d')  return { from: fmt(subD(6)),  to: fmt(now) };
  if (preset === '30d') return { from: fmt(subD(29)), to: fmt(now) };
  if (preset === '6m')  return { from: fmt(subM(6)),  to: fmt(now) };
  if (preset === '12m') return { from: fmt(subM(12)), to: fmt(now) };
  if (preset === 'yr')  return { from: `${now.getFullYear()}-01-01`, to: fmt(now) };
  return { from: null, to: null };
}

function Analytics({ a, slug }) {
  const [data,       setData]       = useState(null);
  const [fetching,   setFetching]   = useState(true);
  const [preset,     setPreset]     = useState('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo,   setCustomTo]   = useState('');

  function load(p, cFrom, cTo) {
    setFetching(true);
    const { from, to } = p === 'custom'
      ? { from: cFrom || null, to: cTo || null }
      : anlDateRange(p);
    a.analytics(slug, from, to)
      .then(d => { setData(d); setFetching(false); })
      .catch(() => { setData({}); setFetching(false); });
  }

  useEffect(() => { load('all', '', ''); }, [a, slug]);

  function pickPreset(p) {
    setPreset(p);
    if (p !== 'custom') load(p, customFrom, customTo);
  }

  if (fetching && !data) return <div className="adm-loading">Loading analytics…</div>;

  const s          = data?.summary  || {};
  const currency   = data?.currency || "USD";
  const cancelBad  = (s.cancellation_rate ?? 0) > 20;
  const dr         = data?.date_range || {};
  const heroSub    = dr.from || dr.to
    ? `${dr.from ? dr.from : '…'} → ${dr.to ? dr.to : 'today'}`
    : 'All confirmed bookings · all time';
  const revEyebrow = (data?.revenue_12m?.length ?? 0) === 12 && !dr.from && !dr.to
    ? '12-Month View' : `${data?.revenue_12m?.length ?? 0}-Month View`;
  const occEyebrow = (data?.occupancy_6m?.length ?? 0) === 6 && !dr.from && !dr.to
    ? '6-Month View' : `${data?.occupancy_6m?.length ?? 0}-Month View`;

  return (
    <div className="anl-wrap">

      {/* ── Date range filter ── */}
      <div className="anl-range-bar">
        <div className="anl-range-presets">
          {ANL_PRESETS.map(p => (
            <button
              key={p.key}
              className={`anl-range-pill${preset === p.key ? ' anl-range-pill--on' : ''}`}
              onClick={() => pickPreset(p.key)}
            >
              {p.label}
            </button>
          ))}
        </div>
        {preset === 'custom' && (
          <div className="anl-custom-range">
            <input type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)} className="anl-date-inp" aria-label="From date" />
            <span className="anl-range-arr">→</span>
            <input type="date" value={customTo}   onChange={e => setCustomTo(e.target.value)}   className="anl-date-inp" aria-label="To date" />
            <button className="anl-apply-btn" onClick={() => load('custom', customFrom, customTo)}>Apply</button>
          </div>
        )}
        {fetching && <span className="anl-refreshing">Refreshing…</span>}
      </div>

      {/* ── Hero banner ── */}
      <div className="anl-hero">
        <div className="anl-hero-left">
          <div className="anl-hero-eyebrow">Total Revenue</div>
          <div className="anl-hero-rev">{money(s.total_revenue ?? 0, currency)}</div>
          <div className="anl-hero-sub">{heroSub}</div>
        </div>
        <div className="anl-hero-divider" />
        <div className="anl-hero-right">
          <div className="anl-hero-mini">
            <span className="anl-hero-mini-val">{s.total_bookings ?? 0}</span>
            <span className="anl-hero-mini-lbl">Confirmed Bookings</span>
          </div>
          <div className="anl-hero-mini">
            <span className="anl-hero-mini-val">{money(s.avg_booking_value ?? 0, currency)}</span>
            <span className="anl-hero-mini-lbl">Avg Booking Value</span>
          </div>
        </div>
      </div>

      {/* ── Secondary KPIs ── */}
      <div className="anl-kpi-row">
        <div className="anl-kpi-card">
          <div className="anl-kpi-icon">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
            </svg>
          </div>
          <div className="anl-kpi-val">{s.avg_lead_days ?? 0} <small>days</small></div>
          <div className="anl-kpi-lbl">Avg Lead Time</div>
          <div className="anl-kpi-sub">advance booking window</div>
        </div>
        <div className="anl-kpi-card">
          <div className="anl-kpi-icon">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>
            </svg>
          </div>
          <div className="anl-kpi-val">{s.avg_nights ?? 0} <small>nights</small></div>
          <div className="anl-kpi-lbl">Avg Stay Length</div>
          <div className="anl-kpi-sub">per confirmed booking</div>
        </div>
        <div className={`anl-kpi-card${cancelBad ? " anl-kpi-card--warn" : ""}`}>
          <div className={`anl-kpi-icon${cancelBad ? " anl-kpi-icon--warn" : ""}`}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>
            </svg>
          </div>
          <div className="anl-kpi-val" style={cancelBad ? { color: "#EF4444" } : {}}>{s.cancellation_rate ?? 0}%</div>
          <div className="anl-kpi-lbl">Cancellation Rate</div>
          <div className="anl-kpi-sub">of all bookings</div>
        </div>
      </div>

      {/* ── Revenue trend ── */}
      {data?.revenue_12m?.length > 0 && (
        <div className="anl-chart-wrap">
          <div className="anl-chart-hd">
            <div className="anl-eyebrow">{revEyebrow}</div>
            <div className="anl-chart-title">Revenue Trend</div>
          </div>
          <RevenueTrend months={data.revenue_12m} currency={currency} />
        </div>
      )}

      {/* ── 2-col: occupancy + sources ── */}
      <div className="anl-row-2">
        {data?.occupancy_6m?.length > 0 && (
          <div className="anl-chart-wrap">
            <div className="anl-chart-hd">
              <div className="anl-eyebrow">{occEyebrow}</div>
              <div className="anl-chart-title">Occupancy Rate</div>
            </div>
            <OccupancyTrend months={data.occupancy_6m} />
          </div>
        )}
        {data?.by_source?.length > 0 && (
          <div className="anl-chart-wrap">
            <div className="anl-chart-hd">
              <div className="anl-eyebrow">Where guests come from</div>
              <div className="anl-chart-title">Booking Sources</div>
            </div>
            <HBarChart
              rows={data.by_source}
              labelKey="label"
              valueKey="count"
              pctKey="pct"
              formatVal={(v, r) => `${v} (${r.pct}%)`}
            />
          </div>
        )}
      </div>

      {/* ── 2-col: room performance + lead time distribution ── */}
      <div className="anl-row-2">
        {data?.by_room?.length > 0 && (
          <div className="anl-chart-wrap">
            <div className="anl-chart-hd">
              <div className="anl-eyebrow">By revenue</div>
              <div className="anl-chart-title">Room Performance</div>
            </div>
            <HBarChart
              rows={data.by_room}
              labelKey="name"
              valueKey="revenue"
              pctKey="revenue"
              formatVal={(v) => money(v, currency)}
            />
          </div>
        )}
        {data?.lead_time && (
          <div className="anl-chart-wrap">
            <div className="anl-chart-hd">
              <div className="anl-eyebrow">Advance booking window</div>
              <div className="anl-chart-title">Lead Time Distribution</div>
            </div>
            <HBarChart
              rows={data.lead_time}
              labelKey="label"
              valueKey="count"
              pctKey="pct"
              formatVal={(v, r) => `${v} (${r.pct}%)`}
            />
          </div>
        )}
      </div>

      {/* ── Room detail table ── */}
      {data?.by_room?.length > 0 && (
        <div className="anl-chart-wrap">
          <div className="anl-chart-hd">
            <div className="anl-eyebrow">Detailed breakdown</div>
            <div className="anl-chart-title">Room Type Detail</div>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Room Type</th>
                  <th className="num">Bookings</th>
                  <th className="num">Room Nights</th>
                  <th className="num">Revenue</th>
                  <th className="num">Avg / Booking</th>
                </tr>
              </thead>
              <tbody>
                {data.by_room.map(r => (
                  <tr key={r.code}>
                    <td>
                      <span style={{ fontFamily: "monospace", fontSize: "0.78em", opacity: 0.5, marginRight: 6 }}>{r.code}</span>
                      {r.name}
                    </td>
                    <td className="num">{r.bookings}</td>
                    <td className="num">{r.nights}</td>
                    <td className="num">{money(r.revenue, currency)}</td>
                    <td className="num">{money(r.avg_rate, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

    </div>
  );
}

// ── Embed Widget tab ──────────────────────────────────────────────────────────
function Embed({ a, slug }) {
  const [settings, setSettings] = useState(null);
  const [copied,   setCopied]   = useState(false);

  useEffect(() => {
    a.settings(slug).then(setSettings).catch(() => {});
  }, [a, slug]);

  const host     = window.location.origin;
  const accent   = settings?.accent           || "#2f5d3a";
  const position = settings?.widget_position  || "right";
  const label    = settings?.widget_label     || "Chat with us";

  const snippet = [
    `<script src="${host}/embed.js"`,
    `        data-property="${slug}"`,
    `        data-accent="${accent}"`,
    `        data-position="${position}"`,
    `        data-label="${label}"`,
    `        defer><\/script>`,
  ].join("\n");

  function copy() {
    navigator.clipboard.writeText(snippet).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    });
  }

  return (
    <div className="emb-wrap">
      <div className="adm-section-head">
        <div>
          <h2 className="adm-section-title">Embed Widget</h2>
          <p className="adm-section-sub">Add the AI concierge to your hotel website with a single line of code.</p>
        </div>
        <a href={`/widget/${slug}`} target="_blank" rel="noreferrer" className="adm-btn">
          Preview widget →
        </a>
      </div>

      {/* ── Snippet ── */}
      <div className="emb-card">
        <div className="emb-card-head">
          <span className="emb-card-title">Your embed snippet</span>
          <button className={`emb-copy-btn${copied ? " emb-copy-done" : ""}`} onClick={copy}>
            {copied
              ? <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg> Copied!</>
              : <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Copy</>
            }
          </button>
        </div>
        <pre className="emb-snippet">{snippet}</pre>
        <p className="emb-hint">
          Paste this just before the <code>&lt;/body&gt;</code> tag on every page of your website.
          Replace <code>{host}</code> with your production domain when you go live.
        </p>
      </div>

      {/* ── Button preview ── */}
      <div className="emb-card emb-preview-card">
        <span className="emb-card-title">Button preview</span>
        <div className="emb-preview-row">
          <div className="emb-btn-demo" style={{ background: accent }} aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
            </svg>
          </div>
          <div className="emb-preview-meta">
            <strong>Colour</strong> <code>{accent}</code>
            <strong>Position</strong> <code>{position}</code>
            <strong>Label</strong> <code>{label}</code>
          </div>
        </div>
      </div>

      {/* ── Install steps ── */}
      <div className="emb-card">
        <span className="emb-card-title">How to install</span>
        <ol className="emb-steps">
          <li>Copy the snippet above using the <strong>Copy</strong> button.</li>
          <li>Open your website's HTML file or CMS template (e.g. WordPress footer.php, Wix Custom Code, Webflow Page Settings → Custom Code).</li>
          <li>Paste it just before the closing <code>&lt;/body&gt;</code> tag.</li>
          <li>Replace the host URL with your production domain when deploying.</li>
          <li>Save and publish — the chat button appears on every page automatically.</li>
        </ol>
        <div className="emb-platforms">
          {["WordPress","Wix","Squarespace","Webflow","Shopify","Custom HTML"].map(p => (
            <span key={p} className="emb-platform">{p}</span>
          ))}
        </div>
      </div>

      {/* ── Test page ── */}
      <div className="emb-card emb-test-card">
        <span className="emb-card-title">Test pages</span>
        <div className="emb-test-links">
          <a href={`/widget/${slug}`} target="_blank" rel="noreferrer" className="emb-test-link">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3"/></svg>
            Widget standalone — <code>/widget/{slug}</code>
          </a>
          <a href="/embed-test.html" target="_blank" rel="noreferrer" className="emb-test-link">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3"/></svg>
            Demo hotel website with embed — <code>/embed-test.html</code>
          </a>
        </div>
      </div>
    </div>
  );
}


// ── Bookings + Calendar combined view ────────────────────────────────────────
function BookingsCalendar({ a, slug, toast, onRefresh, initialSearch, onJumpConsumed }) {
  const [subTab, setSubTab] = useState("calendar");
  const [createModal, setCreateModal] = useState(false);
  const [bkRefreshKey, setBkRefreshKey] = useState(0);

  useEffect(() => { if (initialSearch) setSubTab("bookings"); }, [initialSearch]);

  return (
    <>
      {createModal && (
        <CreateBookingModal
          a={a} slug={slug}
          onSuccess={b => {
            toast.success(`Booking ${b.reference} created for ${b.guest_name}`);
            setCreateModal(false);
            setSubTab("bookings");
            setBkRefreshKey(k => k + 1);
            onRefresh?.();
          }}
          onClose={() => setCreateModal(false)}
        />
      )}

      {/* Sub-tab header row */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 24 }}>
        <div className="adm-subtabs" style={{ marginBottom: 0 }}>
          <button className={`adm-subtab${subTab === "calendar" ? " adm-subtab-active" : ""}`} onClick={() => setSubTab("calendar")}>Calendar</button>
          <button className={`adm-subtab${subTab === "bookings" ? " adm-subtab-active" : ""}`} onClick={() => setSubTab("bookings")}>Bookings</button>
        </div>
        <button
          className="adm-btn adm-btn-ghost-sm"
          onClick={() => setCreateModal(true)}
          title="Create a manual booking (phone call, walk-in, etc.)"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 11.5a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.62 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.6a16 16 0 0 0 6 6l.96-1.84a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21.99 15l-.07.92z"/>
          </svg>
          Manual Booking
        </button>
      </div>

      {subTab === "calendar" && <CalendarView a={a} slug={slug} />}
      {subTab === "bookings" && <Bookings a={a} slug={slug} toast={toast} onRefresh={onRefresh} initialSearch={initialSearch} onJumpConsumed={onJumpConsumed} refreshKey={bkRefreshKey} />}
    </>
  );
}

// ── Admin range calendar picker ───────────────────────────────────────────────
function AdminRangePicker({ start, end, onStart, onEnd, blockedSet = new Set(), dayStatus = {}, onMonthChange }) {
  const today = new Date(); today.setHours(0,0,0,0);
  const todayIso = today.toISOString().slice(0,10);

  const initYear  = start ? parseInt(start.slice(0,4)) : today.getFullYear();
  const initMonth = start ? parseInt(start.slice(5,7)) - 1 : today.getMonth();
  const [viewYear,  setViewYear]  = useState(initYear);
  const [viewMonth, setViewMonth] = useState(initMonth);
  const [hovered,   setHovered]   = useState(null);

  function isoOf(y, m, d) {
    return `${y}-${String(m+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
  }
  function prevMonth() {
    const y = viewMonth === 0 ? viewYear - 1 : viewYear;
    const m = viewMonth === 0 ? 11 : viewMonth - 1;
    setViewYear(y); setViewMonth(m);
    onMonthChange?.(y, m);
  }
  function nextMonth() {
    const y = viewMonth === 11 ? viewYear + 1 : viewYear;
    const m = viewMonth === 11 ? 0 : viewMonth + 1;
    setViewYear(y); setViewMonth(m);
    onMonthChange?.(y, m);
  }

  function handleClick(iso) {
    if (start && !end && iso === start) {
      // Click the already-selected start → clear everything
      onStart(""); onEnd("");
    } else if (start && end && (iso === start || iso === end)) {
      // Click either endpoint when range is complete → reset to just this date
      onStart(iso); onEnd("");
    } else if (!start || (start && end)) {
      onStart(iso); onEnd("");
    } else {
      if (iso < start) { onStart(iso); onEnd(""); }
      else { onEnd(iso); }
    }
  }

  const effEnd = end || (start && hovered && hovered >= start ? hovered : null);

  const daysInMonth = new Date(viewYear, viewMonth+1, 0).getDate();
  const firstDow    = new Date(viewYear, viewMonth, 1).getDay(); // 0=Sun
  const monthName   = new Date(viewYear, viewMonth, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const ACCENT = "#8B6914";

  return (
    <div style={{ userSelect: "none" }}>
      {/* Nav */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <button type="button" onClick={prevMonth}
          style={{ width: 28, height: 28, borderRadius: 7, border: "1px solid #E8DCC8", background: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "#8A7A6A" }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <span style={{ fontSize: "0.88rem", fontWeight: 700, color: "#2D1F0A" }}>{monthName}</span>
        <button type="button" onClick={nextMonth}
          style={{ width: 28, height: 28, borderRadius: 7, border: "1px solid #E8DCC8", background: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "#8A7A6A" }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6"/></svg>
        </button>
      </div>

      {/* Weekday headers */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2, marginBottom: 4 }}>
        {["Su","Mo","Tu","We","Th","Fr","Sa"].map(d => (
          <div key={d} style={{ textAlign: "center", fontSize: "0.65rem", fontWeight: 700, color: "#B5A898", padding: "2px 0", letterSpacing: "0.04em" }}>{d}</div>
        ))}
      </div>

      {/* Day cells */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2 }}>
        {cells.map((d, i) => {
          if (!d) return <div key={`e${i}`} />;
          const iso = isoOf(viewYear, viewMonth, d);
          const isToday    = iso === todayIso;
          const isStart    = iso === start;
          const isEnd      = iso === end;
          const inRange    = start && effEnd && iso > start && iso < effEnd;
          const isBlocked  = blockedSet.has(iso);
          const isHovered  = iso === hovered;
          const st         = dayStatus[iso]; // "free"|"partial"|"full"|"blocked"|undefined

          let bg = "#fff", color = "#2D1F0A", border = "1px solid transparent", fw = 400, radius = 7;
          if (isStart || isEnd) { bg = ACCENT; color = "#fff"; fw = 700; border = `1px solid ${ACCENT}`; }
          else if (inRange)     { bg = "#F5EDD9"; color = "#6B4F0F"; border = "1px solid #E8DCC8"; radius = 2; }
          else if (isBlocked || st === "blocked" || st === "full") { bg = "#FEF2F2"; color = "#DC2626"; border = "1px solid #FECACA"; }
          else if (st === "partial") { bg = "#FFFBEB"; border = "1px solid #FDE68A"; }
          else if (isToday)     { border = `1.5px solid ${ACCENT}`; color = ACCENT; fw = 600; }
          else if (isHovered)   { bg = "#FAF7F2"; border = "1px solid #E8DCC8"; }

          const dotColor = st === "partial" ? "#F59E0B" : st === "full" || st === "blocked" ? "#EF4444" : null;

          return (
            <div
              key={iso}
              onClick={() => handleClick(iso)}
              onMouseEnter={() => setHovered(iso)}
              onMouseLeave={() => setHovered(null)}
              style={{
                textAlign: "center", padding: "7px 2px", borderRadius: radius,
                fontSize: "0.8rem", fontWeight: fw, cursor: "pointer",
                background: bg, color, border, lineHeight: 1,
                position: "relative", transition: "all 0.1s",
              }}
            >
              {d}
              {dotColor && !isStart && !isEnd && (
                <span style={{ position: "absolute", bottom: 2, left: "50%", transform: "translateX(-50%)", width: 4, height: 4, borderRadius: "50%", background: dotColor }} />
              )}
            </div>
          );
        })}
      </div>

      {/* Clear link */}
      {(start || end) && (
        <div style={{ marginTop: 10, textAlign: "right" }}>
          <button
            type="button"
            onClick={() => { onStart(""); onEnd(""); }}
            style={{ background: "none", border: "none", cursor: "pointer", fontSize: "0.75rem", color: "#8A7A6A", textDecoration: "underline", padding: 0 }}
          >
            Clear selection
          </button>
        </div>
      )}
    </div>
  );
}

// ── Blocked Dates (SLT internal + manual) ────────────────────────────────────
function BlockedDates({ a, slug, toast }) {
  const [entries, setEntries]   = useState([]);
  const [rooms,   setRooms]     = useState([]);
  const [loading, setLoading]   = useState(true);
  const [adding,  setAdding]    = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  const [fStart,  setFStart]    = useState("");
  const [fEnd,    setFEnd]      = useState("");
  const [fRoom,   setFRoom]     = useState("");
  const [fReason, setFReason]   = useState("slt_internal");
  const [saving,  setSaving]    = useState(false);

  useEffect(() => { load(); }, [slug]); // eslint-disable-line

  async function load(silent = false) {
    if (!silent) setLoading(true);
    try {
      const [bds, rs] = await Promise.all([a.blockedDates(slug), a.rooms(slug)]);
      setEntries(bds);
      setRooms(rs);
    } catch (e) {
      toast(e.message || "Failed to load blocked dates", true);
    } finally {
      if (!silent) setLoading(false);
    }
  }

  function datesInRange(start, end) {
    const out = [];
    const s = new Date(start), e = new Date(end);
    if (isNaN(s) || isNaN(e) || s > e) return out;
    const cur = new Date(s);
    while (cur <= e) {
      out.push(cur.toISOString().slice(0, 10));
      cur.setDate(cur.getDate() + 1);
    }
    return out;
  }

  async function handleAdd() {
    if (!fStart) return;
    const dates = datesInRange(fStart, fEnd || fStart);
    if (dates.length === 0) return;
    if (dates.length > 90) { toast("Select a range of 90 days or fewer", true); return; }
    setSaving(true);
    try {
      const roomId = fRoom ? parseInt(fRoom) : null;
      const res = await a.addBlockedDates(slug, { dates, room_type_id: roomId, reason: fReason });
      // Reload fresh data while still in saving state (no loading spinner)
      const [bds, rs] = await Promise.all([a.blockedDates(slug), a.rooms(slug)]);
      // Atomic: form closes + entries update + rooms update in one render
      setAdding(false);
      setFStart(""); setFEnd(""); setFRoom(""); setFReason("slt_internal");
      setEntries(bds);
      setRooms(rs);
      toast(`${res.added} date${res.added !== 1 ? "s" : ""} blocked successfully`);
    } catch (e) {
      toast(e.message || "Failed to add blocked dates", true);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id) {
    setDeletingId(id);
    try {
      await a.deleteBlockedDate(slug, id);
      setEntries(prev => prev.filter(e => e.id !== id));
      toast("Block removed");
    } catch (e) {
      toast(e.message || "Failed to remove", true);
    } finally {
      setDeletingId(null);
    }
  }

  const grouped = [];
  for (const bd of entries) {
    const month = bd.date.slice(0, 7);
    const last = grouped[grouped.length - 1];
    if (!last || last.month !== month) grouped.push({ month, items: [bd] });
    else last.items.push(bd);
  }

  function fmtMonth(m) {
    const [y, mo] = m.split("-");
    return new Date(+y, +mo - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  }
  function fmtDay(d) {
    const dt = new Date(d + "T00:00:00");
    return {
      day:  dt.toLocaleDateString("en-GB", { day: "numeric" }),
      wd:   dt.toLocaleDateString("en-GB", { weekday: "short" }),
      mon:  dt.toLocaleDateString("en-GB", { month: "short" }),
    };
  }

  const REASON_CFG = {
    slt_internal: { label: "SLT Internal", bg: "#FEF3C7", color: "#92400E", dot: "#F59E0B" },
    maintenance:  { label: "Maintenance",  bg: "#FEE2E2", color: "#991B1B", dot: "#EF4444" },
    manual:       { label: "Manual block", bg: "#F5EDD9", color: "#8B6914", dot: "#D4A843" },
  };

  const previewCount = fStart ? datesInRange(fStart, fEnd || fStart).length : 0;
  const previewRoom  = fRoom ? rooms.find(r => r.id === parseInt(fRoom))?.name : null;

  if (loading) return (
    <div style={{ padding: "60px 0", textAlign: "center" }}>
      <div style={{ width: 32, height: 32, border: "3px solid #E8DCC8", borderTopColor: "#8B6914", borderRadius: "50%", margin: "0 auto 12px", animation: "spin 0.8s linear infinite" }} />
      <p style={{ fontSize: "0.85rem", color: "#8A7A6A" }}>Loading blocked dates…</p>
    </div>
  );

  return (
    <div>
      {/* Header */}
      <div className="adm-section-head" style={{ marginBottom: 24 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h2 className="adm-section-title" style={{ margin: 0 }}>Blocked Dates</h2>
            {entries.length > 0 && (
              <span style={{
                fontSize: "0.72rem", fontWeight: 700, padding: "2px 9px",
                borderRadius: 20, background: "#FEE2E2", color: "#991B1B",
              }}>
                {entries.length} blocked
              </span>
            )}
          </div>
          <p className="adm-section-sub" style={{ marginTop: 4 }}>
            Dates closed to guest bookings — SLT internal reservations, maintenance, or manual holds.
          </p>
        </div>
        <button
          className="adm-btn"
          onClick={() => { setAdding(!adding); if (adding) { setFStart(""); setFEnd(""); setFRoom(""); setFReason("slt_internal"); } }}
          style={adding ? { background: "#F5EDD9", color: "#8B6914", border: "1px solid #E8DCC8" } : {}}
        >
          {adding ? (
            <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 6 }}><path d="M18 6L6 18M6 6l12 12"/></svg>Cancel</>
          ) : (
            <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 6 }}><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>Block dates</>
          )}
        </button>
      </div>

      {/* Add form */}
      {adding && (
        <div style={{
          background: "linear-gradient(135deg, #FFFDF9 0%, #FBF5E8 100%)",
          border: "1.5px solid #E8DCC8", borderRadius: 16,
          padding: "24px 26px", marginBottom: 28,
          boxShadow: "0 4px 20px rgba(45,31,10,0.07)",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 20, paddingBottom: 16, borderBottom: "1px solid #E8DCC8" }}>
            <div style={{ width: 32, height: 32, borderRadius: 9, background: "#F5EDD9", border: "1px solid #E8DCC8", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
              </svg>
            </div>
            <span style={{ fontSize: "0.95rem", fontWeight: 700, color: "#2D1F0A" }}>New block</span>
          </div>

          {/* Calendar picker */}
          <div style={{ marginBottom: 20 }}>
            <label className="adm-label" style={{ marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}>
              Select dates <span style={{ color: "#EF4444" }}>*</span>
              <span style={{ fontWeight: 400, color: "#8A7A6A", fontSize: "0.78rem" }}>Click once for a single day, click a second date for a range</span>
            </label>
            <div style={{ background: "#FFFDF9", border: "1.5px solid #E8DCC8", borderRadius: 14, padding: "16px 18px" }}>
              <AdminRangePicker
                start={fStart}
                end={fEnd}
                onStart={setFStart}
                onEnd={setFEnd}
                blockedSet={new Set(entries.map(e => e.date))}
              />
            </div>
            {/* Selected range summary */}
            {fStart && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, padding: "8px 12px", background: "#F5EDD9", borderRadius: 9, border: "1px solid #E8DCC8" }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
                </svg>
                <span style={{ fontSize: "0.82rem", color: "#8B6914", fontWeight: 600, flex: 1 }}>
                  {fEnd && fEnd !== fStart
                    ? <>{new Date(fStart+"T00:00:00").toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})} → {new Date(fEnd+"T00:00:00").toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})}</>
                    : <>{new Date(fStart+"T00:00:00").toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</>
                  }
                </span>
                <button
                  onClick={() => { setFStart(""); setFEnd(""); }}
                  style={{ fontSize: "0.72rem", color: "#8A7A6A", background: "none", border: "none", cursor: "pointer", padding: "0 4px", textDecoration: "underline" }}
                >
                  Clear
                </button>
              </div>
            )}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 14 }}>
            <div>
              <label className="adm-label">Applies to</label>
              <select className="adm-input" value={fRoom} onChange={e => setFRoom(e.target.value)}>
                <option value="">All rooms</option>
                {rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div>
              <label className="adm-label">Reason</label>
              <select className="adm-input" value={fReason} onChange={e => setFReason(e.target.value)}>
                <option value="slt_internal">SLT Internal booking</option>
                <option value="maintenance">Maintenance / renovation</option>
                <option value="manual">Manual block</option>
              </select>
            </div>
          </div>

          {/* Preview pill */}
          {fStart && (
            <div style={{
              display: "inline-flex", alignItems: "center", gap: 8,
              background: "#F0FDF4", border: "1px solid #BBF7D0",
              borderRadius: 8, padding: "8px 14px", marginBottom: 16,
            }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#16A34A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12"/>
              </svg>
              <span style={{ fontSize: "0.82rem", color: "#15803D", fontWeight: 500 }}>
                <strong>{previewCount} day{previewCount !== 1 ? "s" : ""}</strong> will be blocked
                {previewRoom ? <> for <strong>{previewRoom}</strong></> : <> for <strong>all rooms</strong></>}
              </span>
            </div>
          )}

          <div style={{ display: "flex", gap: 10 }}>
            <button
              className="adm-btn"
              disabled={!fStart || saving}
              onClick={handleAdd}
              style={{ minWidth: 140 }}
            >
              {saving ? (
                <><span style={{ display: "inline-block", width: 12, height: 12, border: "2px solid rgba(255,255,255,0.4)", borderTopColor: "#fff", borderRadius: "50%", animation: "spin 0.7s linear infinite", marginRight: 8 }} />Saving…</>
              ) : "Confirm block"}
            </button>
            <button
              className="adm-btn adm-btn-secondary"
              onClick={() => { setAdding(false); setFStart(""); setFEnd(""); setFRoom(""); setFReason("slt_internal"); }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Empty state */}
      {entries.length === 0 && !adding && (
        <div style={{
          textAlign: "center", padding: "64px 24px",
          background: "linear-gradient(135deg, #FFFDF9 0%, #FBF5E8 100%)",
          borderRadius: 16, border: "1.5px dashed #D4A843",
        }}>
          <div style={{
            width: 60, height: 60, borderRadius: "50%",
            background: "linear-gradient(135deg, #F5EDD9, #EDE0C4)",
            border: "1px solid #E8DCC8",
            display: "inline-flex",
            alignItems: "center", justifyContent: "center", marginBottom: 18,
          }}>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
            </svg>
          </div>
          <p style={{ fontSize: "0.98rem", fontWeight: 700, color: "#2D1F0A", margin: "0 0 6px" }}>No blocked dates</p>
          <p style={{ fontSize: "0.84rem", color: "#8A7A6A", margin: "0 0 20px" }}>All dates are open for guest bookings.</p>
          <button
            className="adm-btn"
            onClick={() => setAdding(true)}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 6 }}><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Block some dates
          </button>
        </div>
      )}

      {/* Grouped list */}
      {grouped.map(({ month, items }) => (
        <div key={month} style={{ marginBottom: 28 }}>
          {/* Month header */}
          <div style={{
            display: "flex", alignItems: "center", gap: 10, marginBottom: 12,
          }}>
            <span style={{
              fontSize: "0.72rem", fontWeight: 700, letterSpacing: "0.1em",
              textTransform: "uppercase", color: "#6B4F0F",
            }}>
              {fmtMonth(month)}
            </span>
            <span style={{
              fontSize: "0.68rem", fontWeight: 700, padding: "2px 9px",
              borderRadius: 20, background: "#F5EDD9", color: "#8B6914",
              border: "1px solid #E8DCC8",
            }}>
              {items.length} day{items.length !== 1 ? "s" : ""}
            </span>
            <div style={{ flex: 1, height: 1, background: "#E8DCC8" }} />
          </div>

          {/* Date rows */}
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            {items.map(bd => {
              const { day, wd, mon } = fmtDay(bd.date);
              const roomName = bd.room_type_id
                ? (rooms.find(r => r.id === bd.room_type_id)?.name || "Room")
                : "All rooms";
              const rc = REASON_CFG[bd.reason] || REASON_CFG.manual;
              const isDeleting = deletingId === bd.id;

              return (
                <div
                  key={bd.id}
                  style={{
                    display: "flex", alignItems: "center", gap: 12,
                    padding: "11px 14px", borderRadius: 12,
                    background: "#FFFDF9", border: "1px solid #E8DCC8",
                    transition: "box-shadow 0.15s, background 0.15s",
                    opacity: isDeleting ? 0.5 : 1,
                  }}
                  onMouseEnter={e => { e.currentTarget.style.boxShadow = "0 3px 12px rgba(45,31,10,0.09)"; e.currentTarget.style.background = "#FBF5E8"; }}
                  onMouseLeave={e => { e.currentTarget.style.boxShadow = "none"; e.currentTarget.style.background = "#FFFDF9"; }}
                >
                  {/* Date badge */}
                  <div style={{
                    width: 46, flexShrink: 0, textAlign: "center",
                    background: "linear-gradient(135deg, #F5EDD9, #EDE0C4)",
                    border: "1px solid #DDD0B8",
                    borderRadius: 10, padding: "6px 4px",
                  }}>
                    <div style={{ fontSize: "0.58rem", fontWeight: 700, textTransform: "uppercase", color: "#8B6914", letterSpacing: "0.05em", lineHeight: 1 }}>{wd}</div>
                    <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "#2D1F0A", lineHeight: 1.2 }}>{day}</div>
                    <div style={{ fontSize: "0.58rem", fontWeight: 700, textTransform: "uppercase", color: "#8B6914", letterSpacing: "0.05em", lineHeight: 1 }}>{mon}</div>
                  </div>

                  {/* Room scope */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: "0.88rem", fontWeight: 600, color: "#2D1F0A", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {roomName}
                    </div>
                    <div style={{ fontSize: "0.74rem", color: "#8A7A6A", marginTop: 2 }}>
                      {bd.source === "slt_sync" ? "Synced from SLT" : "Added manually"}
                    </div>
                  </div>

                  {/* Reason badge */}
                  <span style={{
                    flexShrink: 0, fontSize: "0.72rem", fontWeight: 700,
                    padding: "4px 11px", borderRadius: 20,
                    background: rc.bg, color: rc.color,
                    border: `1px solid ${rc.dot}33`,
                    display: "flex", alignItems: "center", gap: 5,
                  }}>
                    <span style={{ width: 6, height: 6, borderRadius: "50%", background: rc.dot, flexShrink: 0 }} />
                    {rc.label}
                  </span>

                  {/* Delete button */}
                  <button
                    onClick={() => handleDelete(bd.id)}
                    disabled={isDeleting}
                    title="Remove block"
                    style={{
                      flexShrink: 0, width: 32, height: 32, borderRadius: 9,
                      border: "1px solid #E8DCC8", background: "#FFFDF9",
                      cursor: isDeleting ? "not-allowed" : "pointer",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      color: "#C8B89A", transition: "all 0.15s",
                    }}
                    onMouseEnter={e => { e.currentTarget.style.background = "#FEF2F2"; e.currentTarget.style.borderColor = "#FECACA"; e.currentTarget.style.color = "#EF4444"; }}
                    onMouseLeave={e => { e.currentTarget.style.background = "#FFFDF9"; e.currentTarget.style.borderColor = "#E8DCC8"; e.currentTarget.style.color = "#C8B89A"; }}
                  >
                    {isDeleting
                      ? <span style={{ width: 10, height: 10, border: "2px solid #CBD5E1", borderTopColor: "#EF4444", borderRadius: "50%", animation: "spin 0.7s linear infinite" }} />
                      : <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>
                    }
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {entries.length > 0 && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "8px 0 4px", color: "#8A7A6A" }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
          </svg>
          <span style={{ fontSize: "0.78rem" }}>{entries.length} blocked date{entries.length !== 1 ? "s" : ""} total</span>
        </div>
      )}
    </div>
  );
}


function NotificationsPage({ notifs, onViewBooking, currency: cur }) {
  const STATUS = {
    confirmed: { bg: "#D1FAE5", color: "#065F46", dot: "#10B981", label: "Confirmed" },
    pending:   { bg: "#FEF3C7", color: "#92400E", dot: "#F59E0B", label: "Pending" },
    cancelled: { bg: "#FEE2E2", color: "#991B1B", dot: "#EF4444", label: "Cancelled" },
  };
  const confirmed = notifs.filter(n => n.status === "confirmed").length;
  const pending   = notifs.filter(n => n.status === "pending").length;

  return (
    <div>
      <div className="adm-section-head" style={{ marginBottom: 24 }}>
        <div>
          <h2 className="adm-section-title" style={{ margin: 0 }}>Notifications</h2>
          <p className="adm-section-sub" style={{ marginTop: 4 }}>Recent booking activity — last 48 hours</p>
        </div>
      </div>

      {/* Stats */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: 24 }}>
        {[
          { label: "Recent bookings", value: notifs.length, icon: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z", bg: "#F5EDD9", color: "#8B6914" },
          { label: "Confirmed",       value: confirmed,     icon: "M20 6L9 17l-5-5",  bg: "#D1FAE5", color: "#065F46" },
          { label: "Pending",         value: pending,       icon: "M12 8v4l3 3M12 2a10 10 0 1 0 0 20A10 10 0 0 0 12 2z", bg: "#FEF3C7", color: "#92400E" },
        ].map(s => (
          <div key={s.label} style={{ background: "#FFFDF9", border: "1px solid #E8DCC8", borderRadius: 14, padding: "16px 18px", display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: s.bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={s.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={s.icon}/></svg>
            </div>
            <div>
              <p style={{ fontSize: "1.6rem", fontWeight: 800, color: "#2D1F0A", margin: 0, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{s.value}</p>
              <p style={{ fontSize: "0.75rem", color: "#8A7A6A", margin: "3px 0 0" }}>{s.label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* List */}
      {notifs.length === 0 ? (
        <div style={{ textAlign: "center", padding: "64px 24px", background: "linear-gradient(135deg,#FFFDF9,#FBF5E8)", borderRadius: 16, border: "1.5px dashed #D4A843" }}>
          <div style={{ width: 56, height: 56, borderRadius: "50%", background: "linear-gradient(135deg,#F5EDD9,#EDE0C4)", border: "1px solid #E8DCC8", display: "inline-flex", alignItems: "center", justifyContent: "center", marginBottom: 16 }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9zM13.73 21a2 2 0 0 1-3.46 0z"/></svg>
          </div>
          <p style={{ fontSize: "0.98rem", fontWeight: 700, color: "#2D1F0A", margin: "0 0 6px" }}>No recent activity</p>
          <p style={{ fontSize: "0.84rem", color: "#8A7A6A", margin: 0 }}>New bookings from the last 48 hours will appear here.</p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {notifs.map(n => {
            const st = STATUS[n.status] || STATUS.pending;
            return (
              <div
                key={n.reference}
                onClick={() => onViewBooking(n.reference)}
                role="button" tabIndex={0}
                onKeyDown={e => e.key === "Enter" && onViewBooking(n.reference)}
                style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 16px", background: "#FFFDF9", border: "1px solid #E8DCC8", borderRadius: 14, cursor: "pointer", transition: "box-shadow 0.15s, background 0.15s" }}
                onMouseEnter={e => { e.currentTarget.style.boxShadow = "0 4px 16px rgba(45,31,10,0.09)"; e.currentTarget.style.background = "#FBF5E8"; }}
                onMouseLeave={e => { e.currentTarget.style.boxShadow = "none"; e.currentTarget.style.background = "#FFFDF9"; }}
              >
                {/* Avatar */}
                <div style={{ width: 42, height: 42, borderRadius: "50%", background: "linear-gradient(135deg,#F5EDD9,#EDE0C4)", border: "1px solid #E8DCC8", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontWeight: 700, fontSize: "1rem", color: "#8B6914" }}>
                  {(n.guest_name || "?").charAt(0).toUpperCase()}
                </div>
                {/* Info */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                    <span style={{ fontWeight: 600, fontSize: "0.9rem", color: "#2D1F0A", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n.guest_name}</span>
                    <span style={{ fontSize: "0.68rem", fontWeight: 700, color: "#8B6914", fontFamily: "ui-monospace,monospace", background: "#F5EDD9", border: "1px solid #E8DCC8", borderRadius: 6, padding: "1px 7px", flexShrink: 0 }}>{n.reference}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span style={{ fontSize: "0.78rem", color: "#8A7A6A" }}>{n.room}</span>
                    <span style={{ color: "#D4C4B0", fontSize: "0.65rem" }}>·</span>
                    <span style={{ fontSize: "0.78rem", color: "#8A7A6A" }}>Check-in {new Date(n.check_in + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
                  </div>
                </div>
                {/* Right side */}
                <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, flexShrink: 0 }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: "0.7rem", fontWeight: 700, padding: "3px 10px", borderRadius: 20, background: st.bg, color: st.color, border: `1px solid ${st.dot}44` }}>
                    <span style={{ width: 5, height: 5, borderRadius: "50%", background: st.dot }} />
                    {st.label}
                  </span>
                  <span style={{ fontSize: "0.78rem", color: "#8A7A6A" }}>{cvTimeAgo(n.created_at)}</span>
                </div>
                {/* Chevron */}
                <div style={{ color: "#D4C4B0", flexShrink: 0 }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6"/></svg>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Property Settings tab ────────────────────────────────────────────────────
function PropertySettings({ a, slug, toast }) {
  const [bt, setBt] = useState(null);
  const [form, setForm] = useState({ bank: "", branch: "", account_name: "", account_number: "", swift: "" });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    a.bankTransfer(slug).then(d => { setBt(d); setForm(d); }).catch(() => {});
  }, [a, slug]);

  function field(key, label, placeholder = "") {
    return (
      <div className="ps-field">
        <label className="ps-label">{label}</label>
        <input
          className="ps-input"
          value={form[key] || ""}
          placeholder={placeholder}
          onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
        />
      </div>
    );
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await a.updateBankTransfer(slug, form);
      setBt(updated);
      setForm(updated);
      toast.success("Bank transfer details saved");
    } catch (err) {
      toast.error(err.message || "Save failed");
    } finally {
      setSaving(false);
    }
  }

  if (!bt) return <div className="adm-loading">Loading…</div>;

  return (
    <div className="adm-section">
      <div className="adm-section-head">
        <div>
          <h2 className="adm-section-title">Payment Settings</h2>
          <p className="adm-section-sub">Configure bank transfer details shown to guests in WhatsApp payment messages.</p>
        </div>
      </div>

      <form onSubmit={save}>
        <div className="ps-card">
          <h3 className="ps-card-title">Bank Transfer Details</h3>
          <p className="ps-card-sub">These details appear in the payment WhatsApp message sent to guests who choose bank transfer.</p>
          <div className="ps-grid">
            {field("bank",           "Bank Name",       "e.g. Bank of Ceylon")}
            {field("branch",         "Branch",          "e.g. Dambulla")}
            {field("account_name",   "Account Name",    "e.g. Leisureville Sigiriya Pvt Ltd")}
            {field("account_number", "Account Number",  "e.g. 123456789")}
            {field("swift",          "SWIFT / BIC",     "e.g. BCEYLKLX (optional)")}
          </div>
          <div className="ps-actions">
            <button type="submit" className="adm-btn" disabled={saving}>
              {saving ? "Saving…" : "Save Details"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

const NAV_GROUPS = [
  { label: "Operations", items: [
    ["overview",       "Today",         "M3 22V10l9-7 9 7v12M9 22v-7h6v7"],
    ["bookings",       "Bookings",      "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z"],
    ["conversations",  "Conversations", "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"],
    ["notifications",  "Notifications", "M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9zM13.73 21a2 2 0 0 1-3.46 0z"],
    ["analytics",      "Analytics",     "M18 20V10M12 20V4M6 20v-6"],
  ]},
  { label: "Content", items: [
    ["rooms",          "Rooms",         "M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10"],
    ["blocked",        "Blocked Dates", "M18.364 18.364A9 9 0 0 0 5.636 5.636m12.728 12.728A9 9 0 0 1 5.636 5.636m12.728 12.728L5.636 5.636"],
    ["kb",             "Knowledge",     "M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"],
  ]},
  { label: "Config", items: [
    ["settings",       "Settings",      "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"],
  ]},
];

export default function AdminPanel({ user }) {
  const [props,       setProps]       = useState([]);
  const [slug,        setSlug]        = useState(SLUG);
  const [tab,         setTab]         = useState("overview");
  const [handoffs,    setHandoffs]    = useState(0);
  const [pending,     setPending]     = useState(0);
const [currency,    setCurrency]    = useState("USD");
  const [lastRefresh, setLastRefresh] = useState(null);
  const [refreshing,  setRefreshing]  = useState(false);
  const [tick,        setTick]        = useState(0);
  const [bookingJump, setBookingJump] = useState("");
  const [notifs,      setNotifs]      = useState([]);
  const [unread,      setUnread]      = useState(0);
  const [notifsOpen,  setNotifsOpen]  = useState(false);
  const notifRef = useRef(null);
  const toast = useToast();

  const a = adminApiClient;

  const refreshBadges = useCallback(() => {
    if (!slug) return;
    a.summary(slug).then(s => {
      setHandoffs(s.open_handoffs);
      setPending(s.pending);
setLastRefresh(Date.now());
    }).catch(() => {});
  }, [a, slug]);

  const loadNotifs = useCallback(() => {
    if (!slug) return;
    a.notifications(slug).then(items => {
      setNotifs(items);
      const lastSeen = localStorage.getItem(`notif_seen_${slug}`) || '1970-01-01T00:00:00.000Z';
      setUnread(items.filter(n => n.created_at > lastSeen).length);
    }).catch(() => {});
  }, [a, slug]);

  const manualRefresh = useCallback(async () => {
    if (!slug || refreshing) return;
    setRefreshing(true);
    try {
      const s = await a.summary(slug);
      setHandoffs(s.open_handoffs);
      setPending(s.pending);
      setLastRefresh(Date.now());
    } catch {}
    setRefreshing(false);
  }, [a, slug, refreshing]);

  // Auto-poll every 30 s
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) refreshBadges(); }, POLL_MS);
    const onVis = () => { if (!document.hidden) refreshBadges(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
  }, [slug, refreshBadges]);

  // Poll notifications every 30 s
  useEffect(() => {
    loadNotifs();
    const id = setInterval(() => { if (!document.hidden) loadNotifs(); }, POLL_MS);
    return () => clearInterval(id);
  }, [slug, loadNotifs]);

  // Close notification panel on outside click
  useEffect(() => {
    if (!notifsOpen) return;
    const handler = e => { if (notifRef.current && !notifRef.current.contains(e.target)) setNotifsOpen(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [notifsOpen]);

  // Tick every 15 s so timeSince() stays fresh
  useEffect(() => {
    const id = setInterval(() => setTick(n => n + 1), 15_000);
    return () => clearInterval(id);
  }, []);

  // Load property info
  useEffect(() => {
    publicApi.property(SLUG).then(p => {
      setProps([p]);
      setCurrency(p.currency);
    }).catch(() => {});
  }, []);

  // Initial badge load
  useEffect(() => {
    a.summary(slug)
      .then(s => {
        setHandoffs(s.open_handoffs);
        setPending(s.pending);
        setCurrency(s.currency);
        setLastRefresh(Date.now());
      })
      .catch(() => {});
  }, [a, slug]);

  const current = props.find(p => p.slug === slug);

  return (
    <div className="admin adm-layout">
      <ToastStack items={toast.items}/>

      {/* ── Sidebar ── */}
      <aside className="adm-sidebar">

        {/* Brand */}
        <div className="adm-sidebar-brand">
          <div className="adm-brand-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 22V10l9-7 9 7v12M9 22v-7h6v7"/>
            </svg>
          </div>
          <div>
            <span className="adm-brand-name">Concierge</span>
            <span className="adm-brand-sub">Admin Panel</span>
          </div>
        </div>

        {/* Property */}
        <div className="adm-sidebar-prop">
          <div className="adm-prop-avatar" aria-hidden="true">
            {(current?.name || SLUG).charAt(0).toUpperCase()}
          </div>
          <div className="adm-prop-info">
            <div className="adm-prop-name">{current?.name || SLUG}</div>
            {current?.location && <span className="adm-sidebar-location">{current.location}</span>}
          </div>
          <span className="adm-prop-live-dot" title="Active"/>
        </div>

        {/* Navigation */}
        <nav className="adm-sidebar-nav" aria-label="Admin navigation" ref={notifRef}>
          {NAV_GROUPS.map(group => (
            <div key={group.label} className="adm-nav-group">
              <span className="adm-nav-group-label">{group.label}</span>
              {group.items.map(([id, label, iconPath]) => (
                <button
                  key={id}
                  className={`adm-nav-item${tab === id ? " adm-nav-active" : ""}`}
                  onClick={() => {
                    setTab(id);
                    if (id === "notifications") {
                      localStorage.setItem(`notif_seen_${slug}`, new Date().toISOString());
                      setUnread(0);
                    }
                  }}
                  aria-current={tab === id ? "page" : undefined}
                >
                  <span className="adm-nav-icon">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d={iconPath}/>
                    </svg>
                  </span>
                  <span className="adm-nav-label">{label}</span>
                  {id === "bookings"       && pending  > 0 && <span className="badge badge-amber">{pending}</span>}
                  {id === "conversations" && handoffs > 0 && <span className="badge">{handoffs}</span>}
                  {id === "notifications" && unread   > 0 && <span className="badge" style={{ background: "#EF4444" }}>{unread > 9 ? "9+" : unread}</span>}
                </button>
              ))}

            </div>
          ))}
        </nav>

        {/* Footer */}
        <div className="adm-sidebar-foot">
          {/* Live refresh row */}
          {lastRefresh && (
            <div className="adm-live" title="Auto-refreshes every 30 s">
              <span className="adm-live-dot" aria-hidden="true" />
              <span className="adm-live-label" aria-live="polite">
                {tick >= 0 && timeSince(lastRefresh)}
              </span>
              <button
                className={`adm-refresh-btn${refreshing ? " spinning" : ""}`}
                onClick={manualRefresh}
                aria-label="Refresh now"
                disabled={refreshing}
                title="Refresh now"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M23 4v6h-6M1 20v-6h6"/>
                  <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
                </svg>
              </button>
            </div>
          )}

          {/* User row */}
          {user?.name && (
            <div className="adm-foot-user">
              <div className="adm-foot-avatar" aria-hidden="true">
                {user.name.charAt(0).toUpperCase()}
              </div>
              <div className="adm-foot-user-info">
                <span className="adm-foot-user-name">{user.name}</span>
                {user.email && <span className="adm-foot-user-email">{user.email}</span>}
              </div>
            </div>
          )}

          {/* Action links */}
          <div className="adm-foot-links">
            <a href="/" className="adm-foot-link">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3"/>
              </svg>
              Guest site
            </a>
            <button className="adm-foot-link adm-foot-signout" onClick={() => signOut({ callbackUrl: "/admin" })}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>
              </svg>
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* ── Content area ── */}
      <div className="adm-content">
        <main className="admin-main" key={slug}>
          {slug && tab === "overview"      && <Overview      a={a} slug={slug} goTo={setTab}/>}
          {slug && tab === "bookings"      && <BookingsCalendar a={a} slug={slug} toast={toast} onRefresh={refreshBadges} initialSearch={bookingJump} onJumpConsumed={() => setBookingJump("")}/>}
          {slug && tab === "conversations" && <Conversations    a={a} slug={slug} onChange={refreshBadges} onViewBooking={ref => { setBookingJump(ref); setTab("bookings"); }}/>}
          {slug && tab === "kb"            && <KnowledgeBase    a={a} slug={slug} toast={toast}/>}
          {slug && tab === "rooms"         && <Rooms            a={a} slug={slug} toast={toast} currency={currency}/>}
          {slug && tab === "blocked"       && <BlockedDates     a={a} slug={slug} toast={toast}/>}
          {slug && tab === "notifications" && <NotificationsPage notifs={notifs} currency={currency} onViewBooking={ref => { setBookingJump(ref); setTab("bookings"); }}/>}
          {slug && tab === "analytics"     && <Analytics        a={a} slug={slug}/>}
          {slug && tab === "settings"      && <PropertySettings a={a} slug={slug} toast={toast}/>}
        </main>
      </div>
    </div>
  );
}
