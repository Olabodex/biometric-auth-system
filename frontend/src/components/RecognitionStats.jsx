import { useCallback, useEffect, useState } from "react";
import Card from "./Card";
import { api } from "../api/client";

/**
 * Recognition-rate statistics panel.
 *
 * Form choices follow the data's job rather than decoration:
 *  - the recognition rate is a HERO FIGURE (the one number the panel leads
 *    with), not a chart — a single value is not a bar chart;
 *  - the rate against 100% is a METER (one ratio against a limit), not a
 *    two-slice pie;
 *  - the attempt counts are a KPI ROW of stat tiles;
 *  - the failure reasons are a TABLE — categories carry meaning and the
 *    counts are small, so a pie would be unreadable.
 *
 * Status colors always ship with a text label, never color alone.
 */
export default function RecognitionStats({ walletAddress }) {
  const [stats, setStats] = useState(null);
  const [scope, setScope] = useState("system");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await api.getStats(walletAddress);
      setStats(data);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [walletAddress]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <Card>
        <p style={styles.muted}>Loading recognition statistics...</p>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <p style={{ ...styles.muted, color: "var(--color-error)" }}>
          Could not load statistics: {error}
        </p>
      </Card>
    );
  }

  const active = scope === "user" && stats.user ? stats.user : stats.system;

  if (!active.has_data) {
    return (
      <Card>
        <p style={styles.muted}>
          No authentication attempts recorded yet. Statistics will appear here after
          the first login or transaction.
        </p>
      </Card>
    );
  }

  // Severity reads from the rate itself; the label beside it carries the same
  // meaning in text, so the color is never the only signal.
  const rate = active.recognition_rate;
  const rateColor =
    rate >= 95 ? "var(--color-success)" : rate >= 85 ? "var(--color-warning)" : "var(--color-error)";
  const rateVerdict = rate >= 95 ? "Excellent" : rate >= 85 ? "Acceptable" : "Needs attention";

  return (
    <Card style={{ padding: 0, overflow: "hidden" }}>
      <div className="stats-heading" style={styles.header}>
        <div>
          <h3 style={styles.title}>Biometric recognition rate</h3>
          <p style={styles.subtitle}>
            {scope === "user"
              ? "Your own authentication attempts"
              : "Authentication attempts in this browser"}
          </p>
        </div>
        {stats.user && (
          <div style={styles.toggle} role="group" aria-label="Statistics scope">
            <ScopeButton active={scope === "system"} onClick={() => setScope("system")}>
              This demo
            </ScopeButton>
            <ScopeButton active={scope === "user"} onClick={() => setScope("user")}>
              Mine
            </ScopeButton>
          </div>
        )}
      </div>

      {/* Hero figure + meter: the one number this panel exists to show. */}
      <div style={styles.heroSection}>
        <div style={styles.heroRow}>
          <span style={{ ...styles.heroValue, color: rateColor }}>{rate}%</span>
          <div style={styles.heroMeta}>
            <span style={{ ...styles.verdictBadge, color: rateColor }}>{rateVerdict}</span>
            <span style={styles.heroLabel}>
              {active.successful_attempts} of {active.decisive_attempts} biometric
              attempts recognised correctly
            </span>
          </div>
        </div>

        {/* Meter: unfilled track is a lighter step of the same ramp. */}
        <div style={styles.meterTrack} role="img"
             aria-label={`Recognition rate ${rate} percent of 100`}>
          <div style={{ ...styles.meterFill, width: `${rate}%`, background: rateColor }} />
        </div>

        {/* The arithmetic, shown so it can be checked rather than trusted. */}
        <div style={styles.formulaBox}>
          <div style={styles.formulaRow}>
            <span style={styles.formulaLabel}>Recognition rate</span>
            <span className="mono" style={styles.formulaValue}>{active.formula}</span>
          </div>
          <div style={styles.formulaRow}>
            <span style={styles.formulaLabel}>Rejection rate</span>
            <span className="mono" style={styles.formulaValue}>{active.rejection_formula}</span>
          </div>
          <p style={styles.formulaNote}>
            Recognition and rejection rates are complements: {rate}% + {active.rejection_rate}% = 100%.
          </p>
        </div>
      </div>

      {/* KPI row: the counts behind the percentage. */}
      <div style={styles.kpiGrid}>
        <StatTile label="Total attempts" value={active.total_attempts} />
        <StatTile label="Successful" value={active.successful_attempts} color="var(--color-success)" />
        <StatTile label="Biometric failures" value={active.biometric_failures} color="var(--color-error)" />
        <StatTile label="Login attempts" value={active.login_attempts} />
        <StatTile label="Transaction attempts" value={active.transaction_attempts} />
        <StatTile
          label="Avg. match distance"
          value={active.average_match_distance ?? "—"}
          hint="Lower is a closer facial match"
        />
      </div>

      {active.non_biometric_rejections > 0 && (
        <p style={styles.exclusionNote}>
          <strong style={{ color: "var(--color-text-secondary)" }}>
            {active.non_biometric_rejections}
          </strong>{" "}
          further attempt{active.non_biometric_rejections === 1 ? " was" : "s were"} rejected for
          non-biometric reasons (e.g. insufficient balance). These are excluded from the
          rate above, since the face was recognised correctly — counting them would
          understate biometric accuracy.
        </p>
      )}

      {active.failure_breakdown.length > 0 && (
        <div style={styles.breakdownSection}>
          <h4 style={styles.breakdownTitle}>Why attempts were rejected</h4>
          <table className="rejection-table" style={styles.table}>
            <thead>
              <tr>
                <th style={{ ...styles.th, textAlign: "left" }}>Reason</th>
                <th style={styles.th}>Type</th>
                <th style={{ ...styles.th, textAlign: "right" }}>Count</th>
                <th style={{ ...styles.th, textAlign: "right" }}>% of all</th>
              </tr>
            </thead>
            <tbody>
              {active.failure_breakdown.map((row) => (
                <tr key={row.category}>
                  <td style={styles.td}>
                    <span style={styles.reasonLabel}>{row.label}</span>
                    <span style={styles.reasonExplain}>{row.explanation}</span>
                  </td>
                  <td style={{ ...styles.td, textAlign: "center" }}>
                    <span
                      style={{
                        ...styles.typeBadge,
                        background: row.is_biometric
                          ? "var(--color-error-dim)"
                          : "var(--color-accent-dim)",
                        color: row.is_biometric ? "var(--color-error)" : "var(--color-accent)",
                      }}
                    >
                      {row.is_biometric ? "Biometric" : "Other"}
                    </span>
                  </td>
                  <td style={{ ...styles.td, ...styles.num }}><span className="mobile-label">Count </span>{row.count}</td>
                  <td style={{ ...styles.td, ...styles.num }}>{row.percentage_of_total}%<span className="mobile-label"> of all</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function ScopeButton({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      style={{
        ...styles.toggleBtn,
        background: active ? "var(--color-accent-dim)" : "transparent",
        color: active ? "var(--color-accent)" : "var(--color-text-muted)",
      }}
    >
      {children}
    </button>
  );
}

function StatTile({ label, value, color, hint }) {
  return (
    <div style={styles.tile}>
      <span style={styles.tileLabel}>{label}</span>
      <span style={{ ...styles.tileValue, color: color ?? "var(--color-text-primary)" }}>
        {value}
      </span>
      {hint && <span style={styles.tileHint}>{hint}</span>}
    </div>
  );
}

const styles = {
  muted: { color: "var(--color-text-muted)", fontSize: "0.88rem", textAlign: "center" },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "1rem",
    padding: "1.5rem var(--panel-pad) 1.25rem",
    borderBottom: "1px solid var(--color-border)",
  },
  title: { fontSize: "1.05rem", marginBottom: "0.3rem" },
  subtitle: { fontSize: "0.8rem", color: "var(--color-text-muted)" },
  toggle: {
    display: "flex",
    gap: "0.25rem",
    background: "var(--color-surface-raised)",
    border: "1px solid var(--color-border)",
    borderRadius: "999px",
    padding: "0.2rem",
    flexShrink: 0,
  },
  toggleBtn: {
    border: "none",
    borderRadius: "999px",
    padding: "0.35rem 0.85rem",
    fontSize: "0.78rem",
    fontWeight: 600,
    cursor: "pointer",
    fontFamily: "inherit",
  },

  heroSection: { padding: "1.5rem var(--panel-pad)" },
  heroRow: { display: "flex", alignItems: "baseline", gap: "1.1rem", flexWrap: "wrap" },
  // Proportional figures (no tabular-nums) — this is a large standalone number.
  heroValue: { fontSize: "3.4rem", fontWeight: 700, lineHeight: 1 },
  heroMeta: { display: "flex", flexDirection: "column", gap: "0.2rem" },
  verdictBadge: { fontSize: "0.85rem", fontWeight: 600 },
  heroLabel: { fontSize: "0.8rem", color: "var(--color-text-secondary)" },

  meterTrack: {
    height: 8,
    background: "var(--color-surface-raised)",
    borderRadius: 999,
    overflow: "hidden",
    margin: "1.1rem 0 1.25rem",
  },
  meterFill: { height: "100%", borderRadius: 999, transition: "width 0.4s ease" },

  formulaBox: {
    background: "var(--color-surface-raised)",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-sm)",
    padding: "0.9rem 1rem",
    display: "flex",
    flexDirection: "column",
    gap: "0.5rem",
  },
  formulaRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "1rem",
    flexWrap: "wrap",
  },
  formulaLabel: { fontSize: "0.78rem", color: "var(--color-text-muted)" },
  formulaValue: { fontSize: "0.82rem", color: "var(--color-text-secondary)" },
  formulaNote: {
    fontSize: "0.72rem",
    color: "var(--color-text-muted)",
    borderTop: "1px solid var(--color-border)",
    paddingTop: "0.5rem",
    margin: 0,
  },

  kpiGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 8rem), 1fr))",
    gap: "1px",
    background: "var(--color-border)",
    borderTop: "1px solid var(--color-border)",
    borderBottom: "1px solid var(--color-border)",
  },
  tile: {
    background: "var(--color-surface)",
    padding: "1rem 1.1rem",
    display: "flex",
    flexDirection: "column",
    gap: "0.25rem",
  },
  tileLabel: { fontSize: "0.72rem", color: "var(--color-text-muted)" },
  tileValue: { fontSize: "1.5rem", fontWeight: 600, lineHeight: 1.1 },
  tileHint: { fontSize: "0.66rem", color: "var(--color-text-muted)" },

  exclusionNote: {
    fontSize: "0.76rem",
    color: "var(--color-text-muted)",
    lineHeight: 1.6,
    padding: "1rem var(--panel-pad)",
    borderBottom: "1px solid var(--color-border)",
    margin: 0,
  },

  breakdownSection: { padding: "1.35rem var(--panel-pad) 1.6rem" },
  breakdownTitle: { fontSize: "0.9rem", marginBottom: "0.85rem" },
  table: { width: "100%", borderCollapse: "collapse" },
  th: {
    fontSize: "0.7rem",
    fontWeight: 600,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: "var(--color-text-muted)",
    padding: "0 0.6rem 0.55rem",
    borderBottom: "1px solid var(--color-border)",
  },
  td: {
    fontSize: "0.82rem",
    color: "var(--color-text-secondary)",
    padding: "0.7rem 0.6rem",
    borderBottom: "1px solid var(--color-border)",
    verticalAlign: "top",
  },
  // tabular-nums only in columns that align vertically.
  num: { textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" },
  reasonLabel: { display: "block", color: "var(--color-text-primary)", fontWeight: 500 },
  reasonExplain: {
    display: "block",
    fontSize: "0.72rem",
    color: "var(--color-text-muted)",
    marginTop: "0.2rem",
    lineHeight: 1.5,
  },
  typeBadge: {
    fontSize: "0.68rem",
    fontWeight: 600,
    padding: "0.2rem 0.5rem",
    borderRadius: "999px",
    whiteSpace: "nowrap",
  },
};
