import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Card from "../components/Card";
import Button from "../components/Button";
import FaceCapture from "../components/FaceCapture";
import { api } from "../api/client";
import {
  newAddress,
  setActiveSession,
  getActiveSession,
} from "../utils/wallet";

const MODES = {
  SELECT: "select",
  LOGIN_CAPTURE: "login_capture",
  REGISTER_FORM: "register_form",
  REGISTER_CAPTURE: "register_capture",
  SUBMITTING: "submitting",
  DONE: "done",
  DELETE_CONFIRM: "delete_confirm",
  DELETE_CAPTURE: "delete_capture",
  DELETE_DONE: "delete_done",
};

export default function Enroll({ onEnrolled }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState(MODES.SELECT);
  const [temporary, setTemporary] = useState(false);
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [selectedUser, setSelectedUser] = useState(null);

  const [form, setForm] = useState({ fullName: "", email: "" });
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [deleteResult, setDeleteResult] = useState(null);

  useEffect(() => {
    loadUsers();
  }, []);

  async function loadUsers() {
    setError(null);
    setUsersLoading(true);
    try {
      const list = await api.listUsers();
      setUsers(list);
    } catch (err) {
      setError(err.message);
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
    setDeleteResult(null);
    setMode(MODES.SELECT);
  }

  function startDelete(user) {
    setSelectedUser(user);
    setError(null);
    setMode(MODES.DELETE_CONFIRM);
  }

  async function handleDeleteCapture({ descriptor, livenessPassed }) {
    setMode(MODES.SUBMITTING);
    setError(null);
    try {
      const response = await api.deleteUser(selectedUser.wallet_address, {
        wallet_address: selectedUser.wallet_address,
        face_descriptor: descriptor,
        liveness_passed: livenessPassed,
      });
      // If the deleted profile was the one logged in on this browser, that
      // session now points at a profile the backend no longer has, so end it.
      if (getActiveSession() === selectedUser.wallet_address) {
        setActiveSession(null);
        onEnrolled?.(null);
      }
      setDeleteResult(response);
      setMode(MODES.DELETE_DONE);
      loadUsers();
    } catch (err) {
      // A face mismatch is the expected failure here, not an exception —
      // stay on the capture step so the owner can retry.
      setError(err.message);
      setMode(MODES.DELETE_CAPTURE);
    }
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
      setActiveSession(selectedUser.wallet_address, response.session_token, response.distance);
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
      const address = newAddress();
      const response = await api.register({
        temporary,
        full_name: form.fullName,
        email: form.email,
        wallet_address: address,
        face_descriptor: descriptor,
        liveness_passed: livenessPassed,
      });
      setResult(response);
      setMode(MODES.DONE);
      setActiveSession(address, response.session_token);
      onEnrolled?.(address);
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
          This demo shows profiles created in this browser. Use a sample name and email.
          Wallet addresses and transactions are public on Sepolia.
        </p>
      </div>

      <Card style={{ width: "100%", maxWidth: 460, margin: "0 auto" }}>
        {mode === MODES.SELECT && (
          <div>
            <h3 style={styles.sectionHeading}>Profiles in this browser</h3>
            {error && (
              <p role="alert" style={styles.error}>
                {error} <button style={styles.backLink} onClick={loadUsers}>Retry</button>
              </p>
            )}
            {usersLoading && <p style={styles.statusText}>Loading registered users...</p>}
            {!usersLoading && !error && users.length === 0 && (
              <p style={styles.emptyText}>Register your first profile to try face login.</p>
            )}
            {!usersLoading && users.length > 0 && (
              <div style={styles.userList}>
                {users.map((u) => (
                  <div key={u.wallet_address} style={styles.userRow}>
                    <button className="profile-button" style={styles.userMain} onClick={() => startLogin(u)}>
                      <span className="profile-avatar" style={styles.userAvatar}>{u.full_name.charAt(0).toUpperCase()}</span>
                      <span style={styles.userInfo}>
                        <span style={styles.userName}>{u.full_name}</span>
                        <span className="mono" style={styles.userAddress}>
                          {u.wallet_address.slice(0, 8)}...{u.wallet_address.slice(-6)}
                        </span>
                      </span>
                      <span className="login-action" style={styles.userAction}>Log in →</span>
                    </button>
                    <button
                      style={styles.deleteIconBtn}
                      onClick={() => startDelete(u)}
                      title={`Delete ${u.full_name}'s profile`}
                      aria-label={`Delete ${u.full_name}'s profile`}
                    >
                      <TrashIcon />
                    </button>
                  </div>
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
            <button type="button" className="text-link" onClick={() => {
              const id = crypto.randomUUID().slice(0, 6);
              setForm({ fullName: "Guest " + id, email: "guest-" + id + "@example.com" });
            }}>Use sample details</button>
            <Field label="Full name">
              <input
                style={styles.input}
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="Alex Morgan"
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
            <label className="fine expiry"><input type="checkbox" checked={temporary} onChange={e => setTemporary(e.target.checked)} />Expire this profile after 24 hours</label>
            <p className="fine">Camera frames stay on this device. A facial descriptor goes to the server for encrypted storage. Delete your profile here before clearing browser data. The public Sepolia record remains.</p>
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

        {mode === MODES.DELETE_CONFIRM && selectedUser && (
          <div>
            <h3 style={{ marginBottom: "0.5rem" }}>Delete this profile?</h3>
            <div style={styles.deleteTarget}>
              <span className="profile-avatar" style={styles.userAvatar}>
                {selectedUser.full_name.charAt(0).toUpperCase()}
              </span>
              <span style={styles.userInfo}>
                <span style={styles.userName}>{selectedUser.full_name}</span>
                <span className="mono" style={styles.userAddress}>
                  {selectedUser.wallet_address}
                </span>
              </span>
            </div>

            <p style={styles.deleteBody}>
              This permanently removes the profile, its encrypted biometric template,
              and all local transaction history. It cannot be undone.
            </p>

            <div style={styles.warnBox}>
              <strong style={styles.warnTitle}>The blockchain record stays</strong>
              <p style={styles.warnText}>
                The smart contract has no deregister function, so this wallet remains
                registered on-chain permanently and can never enrol again. Registering
                afterwards will create a new wallet address.
              </p>
            </div>

            <p style={styles.deleteBody}>
              You'll need to verify with <strong>{selectedUser.full_name}'s</strong> face
              before anything is deleted.
            </p>

            <div className="confirm-actions" style={styles.deleteActions}>
              <Button variant="secondary" onClick={backToSelect}>
                Cancel
              </Button>
              <Button variant="danger" onClick={() => setMode(MODES.DELETE_CAPTURE)}>
                Continue to verification
              </Button>
            </div>
          </div>
        )}

        {mode === MODES.DELETE_CAPTURE && selectedUser && (
          <div style={styles.captureWrap}>
            <h3 style={{ marginBottom: "0.25rem" }}>Verify to delete</h3>
            <p style={styles.statusText}>
              Only {selectedUser.full_name} can delete this profile. Look at the camera
              to confirm.
            </p>
            <FaceCapture mode="verify" onCapture={handleDeleteCapture} />
            {error && <p style={styles.error}>{error}</p>}
            <button style={styles.backLink} onClick={backToSelect}>
              ← Cancel
            </button>
          </div>
        )}

        {mode === MODES.DELETE_DONE && deleteResult && (
          <div style={styles.centered}>
            <TrashIcon size={36} color="var(--color-error)" />
            <h3 style={{ marginTop: "0.75rem" }}>Profile deleted</h3>
            <div style={styles.resultBox}>
              <ResultRow label="Wallet" value={deleteResult.wallet_address} />
              <ResultRow
                label="Template"
                value={deleteResult.template_deleted ? "Deleted" : "Not found"}
              />
              <ResultRow
                label="History removed"
                value={`${deleteResult.deleted_transaction_logs} tx, ${deleteResult.deleted_auth_attempts} attempts`}
              />
            </div>
            {deleteResult.still_registered_onchain && (
              <p style={styles.onchainNote}>
                This wallet is still registered on-chain and cannot be reused for a new
                enrolment.
              </p>
            )}
            <Button onClick={backToSelect} fullWidth>
              Back to user list
            </Button>
          </div>
        )}

        {mode === MODES.SUBMITTING && (
          <div style={styles.centered}>
            <Spinner />
            <p style={styles.statusText}>Checking the capture. On-chain confirmation can take a moment.</p>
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
              Next: add test funds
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
    <div className="result-row" style={styles.resultRow}>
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

function TrashIcon({ size = 15, color = "currentColor" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 7h16M10 4h4M6 7l1 13h10l1-13M10 11v6M14 11v6"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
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
  container: { display: "flex", flexDirection: "column", gap: "var(--page-gap)" },
  heroRow: { textAlign: "center", maxWidth: 560, margin: "0 auto" },
  title: { fontSize: "clamp(1.5rem, 6vw, 2rem)", marginBottom: "0.75rem" },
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
    alignItems: "stretch",
    gap: "0.35rem",
    background: "var(--color-surface-raised)",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-sm)",
    overflow: "hidden",
  },
  userMain: {
    display: "flex",
    alignItems: "center",
    gap: "0.75rem",
    padding: "0.65rem 0.8rem",
    background: "transparent",
    border: "none",
    textAlign: "left",
    flex: 1,
    minWidth: 0,
    cursor: "pointer",
    fontFamily: "inherit",
  },
  deleteIconBtn: {
    background: "transparent",
    border: "none",
    borderLeft: "1px solid var(--color-border)",
    color: "var(--color-text-muted)",
    // Wide enough to be a comfortable hit target next to the row button.
    padding: "0 0.85rem",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    flexShrink: 0,
  },
  deleteTarget: {
    display: "flex",
    alignItems: "center",
    gap: "0.75rem",
    padding: "0.7rem 0.8rem",
    background: "var(--color-surface-raised)",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-sm)",
    margin: "0.9rem 0 1rem",
  },
  deleteBody: {
    fontSize: "0.85rem",
    color: "var(--color-text-secondary)",
    lineHeight: 1.6,
    marginBottom: "1rem",
  },
  warnBox: {
    background: "var(--color-error-dim)",
    border: "1px solid rgba(239, 68, 68, 0.25)",
    borderRadius: "var(--radius-sm)",
    padding: "0.8rem 0.9rem",
    marginBottom: "1rem",
  },
  warnTitle: {
    display: "block",
    fontSize: "0.82rem",
    color: "var(--color-error)",
    marginBottom: "0.3rem",
  },
  warnText: {
    fontSize: "0.78rem",
    color: "var(--color-text-secondary)",
    lineHeight: 1.55,
    margin: 0,
  },
  deleteActions: {
    display: "flex",
    justifyContent: "flex-end",
    gap: "0.6rem",
    marginTop: "1.25rem",
  },
  onchainNote: {
    fontSize: "0.76rem",
    color: "var(--color-text-muted)",
    lineHeight: 1.55,
    marginBottom: "1.25rem",
    textAlign: "center",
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
