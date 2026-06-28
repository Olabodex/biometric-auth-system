import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Card from "../components/Card";
import Button from "../components/Button";
import FaceCapture from "../components/FaceCapture";
import { api } from "../api/client";
import { getOrCreateWallet, clearWallet, setActiveSession } from "../utils/wallet";

const MODES = {
  SELECT: "select",
  LOGIN_CAPTURE: "login_capture",
  REGISTER_FORM: "register_form",
  REGISTER_CAPTURE: "register_capture",
  SUBMITTING: "submitting",
  DONE: "done",
};

export default function Enroll({ onEnrolled }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState(MODES.SELECT);
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [selectedUser, setSelectedUser] = useState(null);

  const [form, setForm] = useState({ fullName: "", email: "" });
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  useEffect(() => {
    loadUsers();
  }, []);

  async function loadUsers() {
    setUsersLoading(true);
    try {
      const list = await api.listUsers();
      setUsers(list);
    } catch {
      // Non-fatal — the registration flow still works without this list.
      setUsers([]);
    } finally {
      setUsersLoading(false);
    }
  }

  function startLogin(user) {
    setSelectedUser(user);
    setError(null);
    setMode(MODES.LOGIN_CAPTURE);
  }

  function startRegister() {
    setForm({ fullName: "", email: "" });
    setError(null);
    setMode(MODES.REGISTER_FORM);
  }

  function backToSelect() {
    setSelectedUser(null);
    setError(null);
    setMode(MODES.SELECT);
  }

  async function handleLoginCapture({ descriptor, livenessPassed }) {
    setMode(MODES.SUBMITTING);
    setError(null);
    try {
      const response = await api.verify({
        wallet_address: selectedUser.wallet_address,
        face_descriptor: descriptor,
        liveness_passed: livenessPassed,
      });
      if (!response.matched) {
        setError(
          `Face did not match ${selectedUser.full_name}'s enrolled biometric (distance ${response.distance}, threshold ${response.threshold}). Please try again.`
        );
        setMode(MODES.LOGIN_CAPTURE);
        return;
      }
      // Logged in: this browser's "active session" becomes this user's
      // address. We do NOT touch the device's own generated wallet/private
      // key — logging in never needs it, since nothing is signed
      // client-side.
      setActiveSession(selectedUser.wallet_address);
      onEnrolled?.(selectedUser.wallet_address);
      navigate("/dashboard");
    } catch (err) {
      setError(err.message);
      setMode(MODES.LOGIN_CAPTURE);
    }
  }

  function handleRegisterFormSubmit(e) {
    e.preventDefault();
    if (!form.fullName.trim() || !form.email.trim()) {
      setError("Please fill in both fields.");
      return;
    }
    setError(null);
    setMode(MODES.REGISTER_CAPTURE);
  }

  async function handleRegisterCapture({ descriptor, livenessPassed }) {
    setMode(MODES.SUBMITTING);
    setError(null);
    try {
      // A fresh registration always gets a brand-new keypair, even if this
      // browser previously owned a different one (e.g. after "switch
      // user"). This guarantees each registered identity has its own real
      // address rather than colliding with whatever this device generated
      // before.
      clearWallet();
      const wallet = getOrCreateWallet();
      const response = await api.register({
        full_name: form.fullName,
        email: form.email,
        wallet_address: wallet.address,
        face_descriptor: descriptor,
        liveness_passed: livenessPassed,
      });
      setResult(response);
      setMode(MODES.DONE);
      setActiveSession(wallet.address);
      onEnrolled?.(wallet.address);
      loadUsers();
    } catch (err) {
      setError(err.message);
      setMode(MODES.REGISTER_FORM);
    }
  }

  return (
    <div style={styles.container}>
      <div style={styles.heroRow}>
        <h1 style={styles.title}>Biometric identity access</h1>
        <p style={styles.subtitle}>
          Log in with your face if you've already enrolled, or register a new identity. Every
          transaction is cryptographically bound to a live biometric match anchored on the
          Sepolia testnet.
        </p>
      </div>

      <Card style={{ maxWidth: 460, margin: "0 auto" }}>
        {mode === MODES.SELECT && (
          <div>
            <h3 style={styles.sectionHeading}>Returning users</h3>
            {usersLoading && <p style={styles.statusText}>Loading registered users...</p>}
            {!usersLoading && users.length === 0 && (
              <p style={styles.emptyText}>No one has enrolled on this system yet.</p>
            )}
            {!usersLoading && users.length > 0 && (
              <div style={styles.userList}>
                {users.map((u) => (
                  <button
                    key={u.wallet_address}
                    style={styles.userRow}
                    onClick={() => startLogin(u)}
                  >
                    <span style={styles.userAvatar}>{u.full_name.charAt(0).toUpperCase()}</span>
                    <span style={styles.userInfo}>
                      <span style={styles.userName}>{u.full_name}</span>
                      <span className="mono" style={styles.userAddress}>
                        {u.wallet_address.slice(0, 8)}...{u.wallet_address.slice(-6)}
                      </span>
                    </span>
                    <span style={styles.userAction}>Log in →</span>
                  </button>
                ))}
              </div>
            )}

            <div style={styles.divider} />

            <Button onClick={startRegister} fullWidth variant="secondary">
              Register a new identity
            </Button>
          </div>
        )}

        {mode === MODES.LOGIN_CAPTURE && selectedUser && (
          <div style={styles.captureWrap}>
            <h3 style={{ marginBottom: "0.25rem" }}>Welcome back, {selectedUser.full_name}</h3>
            <p style={styles.statusText}>Verify your identity with your face to continue.</p>
            <FaceCapture mode="verify" onCapture={handleLoginCapture} />
            {error && <p style={styles.error}>{error}</p>}
            <button style={styles.backLink} onClick={backToSelect}>
              ← Back to user list
            </button>
          </div>
        )}

        {mode === MODES.REGISTER_FORM && (
          <form onSubmit={handleRegisterFormSubmit} style={styles.form}>
            <h3 style={{ marginBottom: "0.25rem" }}>Register a new identity</h3>
            <Field label="Full name">
              <input
                style={styles.input}
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="Bode Al-Ameen"
                autoFocus
              />
            </Field>
            <Field label="Email">
              <input
                style={styles.input}
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="you@example.com"
              />
            </Field>
            {error && <p style={styles.error}>{error}</p>}
            <Button type="submit" fullWidth>
              Continue to face enrollment
            </Button>
            <button type="button" style={styles.backLink} onClick={backToSelect}>
              ← Back to user list
            </button>
          </form>
        )}

        {mode === MODES.REGISTER_CAPTURE && (
          <div style={styles.captureWrap}>
            <FaceCapture mode="enroll" onCapture={handleRegisterCapture} />
            {error && <p style={styles.error}>{error}</p>}
            <button style={styles.backLink} onClick={() => setMode(MODES.REGISTER_FORM)}>
              ← Back
            </button>
          </div>
        )}

        {mode === MODES.SUBMITTING && (
          <div style={styles.centered}>
            <Spinner />
            <p style={styles.statusText}>Verifying and syncing with the blockchain...</p>
          </div>
        )}

        {mode === MODES.DONE && result && (
          <div style={styles.centered}>
            <SuccessIcon />
            <h3 style={{ marginTop: "0.75rem" }}>You're enrolled</h3>
            <div style={styles.resultBox}>
              <ResultRow label="Wallet" value={result.wallet_address} />
              <ResultRow label="Template hash" value={result.template_hash} />
              <ResultRow label="Tx hash" value={result.tx_hash} />
            </div>
            <Button onClick={() => navigate("/dashboard")} fullWidth>
              Go to dashboard
            </Button>
            <button style={{ ...styles.backLink, marginTop: "0.9rem" }} onClick={backToSelect}>
              Back to user list
            </button>
          </div>
        )}
      </Card>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label style={styles.fieldLabel}>
      <span>{label}</span>
      {children}
    </label>
  );
}

function ResultRow({ label, value }) {
  return (
    <div style={styles.resultRow}>
      <span style={styles.resultLabel}>{label}</span>
      <span className="mono" style={styles.resultValue} title={value}>
        {value.length > 22 ? `${value.slice(0, 10)}...${value.slice(-8)}` : value}
      </span>
    </div>
  );
}

function Spinner() {
  return (
    <div style={styles.spinner}>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}

function SuccessIcon() {
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
      <circle cx="20" cy="20" r="19" stroke="var(--color-success)" strokeWidth="2" />
      <path d="M12 21 L18 27 L29 14" stroke="var(--color-success)" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const styles = {
  container: { display: "flex", flexDirection: "column", gap: "2.5rem" },
  heroRow: { textAlign: "center", maxWidth: 560, margin: "0 auto" },
  title: { fontSize: "2rem", marginBottom: "0.75rem" },
  subtitle: { color: "var(--color-text-secondary)", fontSize: "0.95rem", lineHeight: 1.6 },
  sectionHeading: { fontSize: "0.95rem", marginBottom: "0.9rem" },
  userList: {
    display: "flex",
    flexDirection: "column",
    gap: "0.5rem",
    marginBottom: "1.25rem",
    maxHeight: 280,
    overflowY: "auto",
  },
  userRow: {
    display: "flex",
    alignItems: "center",
    gap: "0.75rem",
    padding: "0.65rem 0.8rem",
    background: "var(--color-surface-raised)",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-sm)",
    textAlign: "left",
    width: "100%",
  },
  userAvatar: {
    width: 34,
    height: 34,
    borderRadius: "50%",
    background: "var(--color-accent-dim)",
    color: "var(--color-accent)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: 600,
    fontSize: "0.9rem",
    flexShrink: 0,
  },
  userInfo: { display: "flex", flexDirection: "column", gap: "0.15rem", flex: 1, minWidth: 0 },
  userName: { fontSize: "0.88rem", fontWeight: 500 },
  userAddress: { fontSize: "0.7rem", color: "var(--color-text-muted)" },
  userAction: { fontSize: "0.78rem", color: "var(--color-accent)", fontWeight: 500, flexShrink: 0 },
  divider: { height: 1, background: "var(--color-border)", margin: "0.5rem 0 1.25rem" },
  emptyText: { fontSize: "0.85rem", color: "var(--color-text-muted)", marginBottom: "1.25rem" },
  form: { display: "flex", flexDirection: "column", gap: "1.1rem" },
  fieldLabel: {
    display: "flex",
    flexDirection: "column",
    gap: "0.4rem",
    fontSize: "0.8rem",
    color: "var(--color-text-secondary)",
    fontWeight: 500,
  },
  input: {
    background: "var(--color-surface-raised)",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-sm)",
    padding: "0.65rem 0.85rem",
    color: "var(--color-text-primary)",
    fontSize: "0.92rem",
  },
  error: { color: "var(--color-error)", fontSize: "0.83rem", margin: 0, textAlign: "center" },
  captureWrap: { display: "flex", flexDirection: "column", alignItems: "center", gap: "1rem" },
  backLink: {
    background: "none",
    border: "none",
    color: "var(--color-text-muted)",
    fontSize: "0.8rem",
  },
  centered: { display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center" },
  statusText: { color: "var(--color-text-secondary)", fontSize: "0.88rem", marginTop: "0.25rem", marginBottom: "1rem" },
  spinner: {
    width: 32,
    height: 32,
    border: "3px solid var(--color-border)",
    borderTopColor: "var(--color-accent)",
    borderRadius: "50%",
    animation: "spin 0.8s linear infinite",
  },
  resultBox: {
    width: "100%",
    background: "var(--color-surface-raised)",
    borderRadius: "var(--radius-sm)",
    padding: "1rem",
    margin: "1rem 0 1.5rem",
    display: "flex",
    flexDirection: "column",
    gap: "0.6rem",
  },
  resultRow: { display: "flex", justifyContent: "space-between", gap: "1rem" },
  resultLabel: { fontSize: "0.78rem", color: "var(--color-text-muted)" },
  resultValue: { fontSize: "0.78rem", color: "var(--color-text-secondary)" },
};
