import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Card from "../components/Card";
import Button from "../components/Button";
import FaceCapture from "../components/FaceCapture";
import RecognitionStats from "../components/RecognitionStats";
import { api } from "../api/client";
import { session, getActiveSession, setActiveSession } from "../utils/wallet";

const recipientDemo = { full_name: "Demo recipient", wallet_address: "0x000000000000000000000000000000000000dEaD" };

export default function Dashboard({ onLogout }) {
  const navigate = useNavigate();
  const walletAddress = getActiveSession();

  const [balance, setBalance] = useState(null);
  const [users, setUsers] = useState([]);
  const [recent, setRecent] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notFound, setNotFound] = useState(false);

  const [depositAmount, setDepositAmount] = useState("10");
  const [passkey, setPasskey] = useState(false);
  const [addingKey, setAddingKey] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [copied, setCopied] = useState(false);
  const [timings, setTimings] = useState([]);
  useEffect(() => {
    const add = e => setTimings(t => [e.detail, ...t].slice(0, 6));
    window.addEventListener("bio-timing", add);
    return () => window.removeEventListener("bio-timing", add);
  }, []);
  const [depositing, setDepositing] = useState(false);

  const [txModalOpen, setTxModalOpen] = useState(false);

  // Bumped after each transaction so the stats panel refetches: every
  // authorization attempt (success or failure) changes the recognition rate.
  const [statsKey, setStatsKey] = useState(0);

  const refresh = useCallback(async () => {
    if (!walletAddress) return;
    try {
      const [bal, hist, allUsers] = await Promise.all([
        api.getBalance(walletAddress),
        api.getHistory(walletAddress),
        api.listUsers(),
      ]);
      setPasskey(bal.passkey_enabled);
      setLoadError("");
      setBalance(bal.balance);
      setHistory(hist);
      api.recent(walletAddress).then(rows => setRecent(Array.isArray(rows) ? rows : [])).catch(() => setRecent([]));
      setUsers([recipientDemo, ...allUsers.filter((u) => u.wallet_address !== walletAddress)]);
      setNotFound(false);
    } catch (err) {
      if (err.message.includes("not registered")) setNotFound(true);
      else setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, [walletAddress]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function handleLogout() {
    try { await api.logout(); }
    finally {
      setActiveSession(null);
      onLogout?.();
      navigate("/enroll");
    }
  }

  if (!walletAddress) {
    return <div className="welcome"><h1>Open your demo wallet</h1><p>Enroll or sign in with your face to view your balance.</p><Link className="cta" to="/enroll">Start demo →</Link></div>;
  }
  if (loading) return <EmptyState message="Loading your wallet..." />;
  if (loadError || notFound) return <div className="welcome">
    <p>{loadError || "This profile is no longer available."}</p>
    {loadError && <button className="text-link" onClick={refresh}>Retry</button>}
    <Link className="cta" to="/enroll">Return to profiles</Link>
  </div>;

  return (
    <div style={styles.container}>
      <div style={styles.topBar}>
        <span style={styles.sessionLabel}>
          Signed in as <span className="mono" style={styles.sessionAddress}>
            {walletAddress.slice(0, 10)}...{walletAddress.slice(-6)}
          </span>
        </span>
        <button style={styles.logoutBtn} onClick={handleLogout}>
          Log out
        </button>
      </div>

      <div className="guide">
        <span className="eyebrow">Guided demo</span>
        <h2>{history.some(t => t.success && t.direction === "sent") ? "Transfer complete · open your receipt below" :
          balance > 0 ? "Send 1 BIO to the demo recipient" : "Add 10 BIO to try a transfer"}</h2>
        <p className="fine">Only simulated credits move. The demo recipient cannot return them. Log out to try face login.</p>
        {session()?.distance != null && <p className="fine">Last login · Euclidean distance {session().distance}</p>}
      </div>
      <section style={styles.balanceSection}>
        <Card style={styles.balanceCard}>
          <span style={styles.balanceLabel}>Wallet balance</span>
          <span style={styles.balanceValue}>
            {hidden ? "••••" : balance?.toFixed(2)} <span style={styles.unit}>BIO</span>
          </span>
          <span className="mono" style={styles.address}>{walletAddress}</span>
          <div className="tools">
            <button className="text-link" onClick={() => setHidden(!hidden)}>{hidden ? "Show" : "Hide"} balance</button>
            <button className="text-link" onClick={async () => {
              try { await navigator.clipboard.writeText(walletAddress); setCopied(true); }
              catch { window.prompt("Copy wallet address", walletAddress); }
            }}>{copied ? "Copied" : "Copy address"}</button>
          </div>
        </Card>

        <Card style={styles.depositCard}>
          <span style={styles.cardHeading}>Top up balance</span>
          <p style={styles.cardSubtext}>
            Simulated faucet for demo purposes — adds testnet play-money to your on-chain balance.
          </p>
          <div className="deposit-row" style={styles.depositRow}>
            <input
              style={styles.amountInput}
              type="number"
              min="0"
              placeholder="Amount"
              value={depositAmount}
              onChange={(e) => setDepositAmount(e.target.value)}
            />
            <Button
              variant="secondary"
              disabled={depositing || !depositAmount}
              onClick={async () => {
                setDepositing(true);
                try {
                  await api.deposit({ wallet_address: walletAddress, amount: parseFloat(depositAmount) });
                  setDepositAmount("");
                  await refresh();
                } catch (err) {
                  alert(err.message);
                } finally {
                  setDepositing(false);
                }
              }}
            >
              {depositing ? "Adding..." : "Add funds"}
            </Button>
          </div>
        </Card>
      </section>

      <section>
        <div style={styles.sectionHeader}>
          <h2 style={styles.sectionTitle}>Send a transaction</h2>
          <p style={styles.sectionSubtitle}>
            Every transfer requires a fresh, live biometric match against your enrolled face
            before it reaches the blockchain.
          </p>
        </div>
        <Button onClick={() => setTxModalOpen(true)} disabled={users.length === 0}>
          {users.length === 0 ? "Add a second profile to send funds" : "New transaction"}
        </Button>
      </section>

      <section>
        <h2 style={styles.sectionTitle}>Demo performance</h2>
        <RecognitionStats key={statsKey} walletAddress={walletAddress} />
      </section>

      <section>
        <h2 style={styles.sectionTitle}>Transaction history</h2>
        {history.length > 0 && <div className="chart" aria-label="Last twelve transfer amounts, oldest first">
          {history.slice(0, 12).reverse().map((tx,i) => <span key={i} title={tx.direction + " · " + tx.amount + " BIO"}
            style={{height: Math.max(6, tx.amount / Math.max(...history.slice(0,12).map(t => t.amount),1) * 100) + "%",
            background: tx.success ? tx.direction === "sent" ? "var(--color-accent-hover)" : "var(--color-success)" : "var(--color-error)"}} />)}
        </div>}
        {history.length > 0 && <p className="fine">Latest amounts · Blue sent · Green received · Red blocked</p>}
        <TransactionHistory history={history} walletAddress={walletAddress} />
      </section>

      <details className="guide"><summary>Authentication history</summary>
        {!recent.length && <p className="fine">Log in or attempt a transfer to see the results here.</p>}
        {recent.map((row, i) => <div className="attempt" key={i}>
          <strong>{row.type} · {row.success ? "Passed" : row.category?.replaceAll("_"," ") || "Blocked"}</strong>
          <div className="fine">{new Date(row.time).toLocaleString()}
            {row.distance != null && " · Distance " + row.distance.toFixed(4) + " / threshold " + row.threshold}</div>
        </div>)}
      </details>
      <details className="guide"><summary>Passkey protection · {passkey ? "Enabled" : "Optional"}</summary>
        <p className="fine">Transfers of 100 BIO or more require a passkey and a face match. A passkey stays with your device or password manager. Removing a demo profile removes its server registration.</p>
        {!passkey && <button className="text-link" disabled={addingKey} onClick={async () => {
          setAddingKey(true);
          try { await api.addPasskey(walletAddress); setPasskey(true); }
          catch (err) { alert(err.message); }
          finally { setAddingKey(false); }
        }}>{addingKey ? "Waiting for device…" : "Add passkey"}</button>}
      </details>
      <details className="guide"><summary>API response times</summary>
        <p className="fine">Latest requests in this tab, including network and confirmation time.</p>
        {timings.map((t,i) => <p className="timing" key={i}>{t.route} <b>{t.ms} ms</b></p>)}
      </details>
      {txModalOpen && (
        <TransactionModal
          users={users}
          walletAddress={walletAddress}
          onClose={() => setTxModalOpen(false)}
          onComplete={() => {
            setTxModalOpen(false);
            setStatsKey((k) => k + 1);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function TransactionModal({ users, walletAddress, onClose, onComplete }) {
  const [recipient, setRecipient] = useState(users[0]?.wallet_address ?? "");
  const [amount, setAmount] = useState("1");
  const [assertion, setAssertion] = useState(null);
  const [intent, setIntent] = useState("");
  const [distance, setDistance] = useState(null);
  async function prepare() {
    setStage("preparing");
    try {
      const res = await api.prepare({from_wallet: walletAddress, to_wallet: recipient, amount: Number(amount)});
      if (res.options) {
        const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(res.options);
        const credential = await navigator.credentials.get({ publicKey });
        setAssertion(credential.toJSON());
      }
      setIntent(res.intent);
      setStage("capture");
    } catch (err) {
      setResultMsg(err.message);
      setStage("result");
    }
  }
  const [stage, setStage] = useState("form");
  const [resultMsg, setResultMsg] = useState(null);
  const [resultOk, setResultOk] = useState(null);
  const [txHash, setTxHash] = useState(null);
  const [explorerUrl, setExplorerUrl] = useState(null);

  async function handleCapture({ descriptor, livenessPassed }) {
    setStage("submitting");
    try {
      const response = await api.authorizeTransaction({
        intent, assertion,
        from_wallet: walletAddress,
        to_wallet: recipient,
        amount: parseFloat(amount),
        face_descriptor: descriptor,
        liveness_passed: livenessPassed,
      });
      setDistance(response.face_match_distance);
      setResultOk(response.success);
      setResultMsg(response.message);
      setTxHash(response.tx_hash ?? null);
      setExplorerUrl(response.explorer_url ?? null);
    } catch (err) {
      setResultOk(false);
      setResultMsg(err.message);
    } finally {
      setStage("result");
    }
  }

  return (
    <div style={styles.modalOverlay} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Transaction" style={styles.modal} onClick={(e) => e.stopPropagation()}>
        {stage === "form" && (
          <>
            <h3 style={{ marginBottom: "1.25rem" }}>New transaction</h3>
            <label style={styles.fieldLabel}>
              <span>Recipient</span>
              <select style={styles.input} value={recipient} onChange={(e) => setRecipient(e.target.value)}>
                {users.map((u) => (
                  <option key={u.wallet_address} value={u.wallet_address}>
                    {u.full_name} — {u.wallet_address.slice(0, 8)}...
                  </option>
                ))}
              </select>
            </label>
            <label style={{ ...styles.fieldLabel, marginTop: "1rem" }}>
              <span>Amount</span>
              <input
                style={styles.input}
                type="number"
                min="0"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <p className="fine">100 BIO or more requires a passkey. You can add one on the dashboard.</p>
            <div className="confirm-actions" style={styles.modalActions}>
              <Button variant="secondary" onClick={onClose}>Cancel</Button>
              <Button disabled={!(Number(amount) > 0) || !recipient} onClick={prepare}>
                Continue to biometric verification
              </Button>
            </div>
          </>
        )}

        {stage === "preparing" && <p>Preparing a single-use transfer…</p>}
        {stage === "capture" && (
          <>
            <h3 style={{ marginBottom: "1rem" }}>Verify it's you</h3>
            <p className="fine">Complete the camera check to approve {amount} BIO to {users.find(u => u.wallet_address === recipient)?.full_name}</p>
            <FaceCapture mode="verify" onCapture={handleCapture} />
            <button className="text-link" onClick={onClose}>Cancel transfer</button>
          </>
        )}

        {stage === "submitting" && (
          <div style={styles.centered}>
            <p style={styles.statusText}>Checking biometric match and submitting to the blockchain...</p>
          </div>
        )}

        {stage === "result" && (
          <div style={styles.centered}>
            <div style={{
              ...styles.resultBanner,
              background: resultOk ? "var(--color-success-dim)" : "var(--color-error-dim)",
              color: resultOk ? "var(--color-success)" : "var(--color-error)",
            }}>
              {resultOk ? "Transaction authorized" : "Transaction blocked"}
            </div>
            <p style={{ color: "var(--color-text-secondary)", fontSize: "0.88rem", margin: "1rem 0 1.5rem" }}>
              {resultMsg}
            </p>
            {distance != null && <p className="fine">Face match distance · {distance}</p>}
            {txHash && (
              <div style={styles.receiptBox}>
                <span style={styles.receiptLabel}>Transaction hash</span>
                <span className="mono" style={styles.receiptHash}>{txHash}</span>
                {explorerUrl ? (
                  <a
                    href={explorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={styles.explorerLink}
                  >
                    View on Etherscan ↗
                  </a>
                ) : (
                  <span style={styles.explorerHint}>
                    Local development chain — no public explorer available.
                  </span>
                )}
              </div>
            )}
            <Button fullWidth onClick={onComplete}>Done</Button>
          </div>
        )}
      </div>
    </div>
  );
}

function TransactionHistory({ history, walletAddress }) {
  if (history.length === 0) {
    return (
      <Card>
        <p style={{ color: "var(--color-text-muted)", fontSize: "0.88rem", textAlign: "center" }}>
          No transactions yet. Send your first one above.
        </p>
      </Card>
    );
  }

  return (
    <Card style={{ padding: 0, overflow: "hidden" }}>
      {history.map((tx, i) => {
        const isSent = tx.direction === "sent";
        const counterparty = isSent ? tx.to_wallet : tx.from_wallet;
        return (
          <div
            key={i}
            className="history-row"
            style={{
              ...styles.historyRow,
              borderBottom: i < history.length - 1 ? "1px solid var(--color-border)" : "none",
            }}
          >
            <div style={styles.historyLeft}>
              <span style={{
                ...styles.statusBadge,
                background: !tx.success
                  ? "var(--color-error-dim)"
                  : isSent
                  ? "var(--color-accent-dim)"
                  : "var(--color-success-dim)",
                color: !tx.success
                  ? "var(--color-error)"
                  : isSent
                  ? "var(--color-accent)"
                  : "var(--color-success)",
              }}>
                {!tx.success ? "Blocked" : isSent ? "Sent" : "Received"}
              </span>
              <span className="mono" style={styles.historyTo}>
                {isSent ? "→" : "←"} {counterparty.slice(0, 10)}...
              </span>
            </div>
            <div style={styles.historyRight}>
              <span style={styles.historyAmount}>
                {isSent ? "-" : "+"}{tx.amount.toFixed(2)} BIO
              </span>
              <span style={styles.historyDate}>{new Date(tx.created_at).toLocaleString()}</span>
              {tx.tx_hash && <a className="fine" download="biochain-receipt.json"
                href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(tx, null, 2))}>Download receipt</a>}
              {tx.explorer_url && (
                <a
                  href={tx.explorer_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={styles.historyExplorerLink}
                >
                  Etherscan ↗
                </a>
              )}
            </div>
          </div>
        );
      })}
    </Card>
  );
}

function EmptyState({ message }) {
  return (
    <div style={{ textAlign: "center", padding: "4rem 1rem", color: "var(--color-text-secondary)" }}>
      {message}
    </div>
  );
}

const styles = {
  container: { display: "flex", flexDirection: "column", gap: "var(--page-gap)" },
  topBar: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "1rem",
    marginBottom: "-1rem",
  },
  sessionLabel: { fontSize: "0.8rem", color: "var(--color-text-muted)" },
  sessionAddress: { color: "var(--color-text-secondary)" },
  logoutBtn: {
    flexShrink: 0,
    background: "transparent",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-sm)",
    color: "var(--color-text-secondary)",
    padding: "0.45rem 0.9rem",
    fontSize: "0.82rem",
    fontWeight: 500,
    cursor: "pointer",
    fontFamily: "inherit",
  },
  balanceSection: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 21rem), 1fr))", gap: "1.25rem" },
  balanceCard: { display: "flex", flexDirection: "column", gap: "0.4rem" },
  balanceLabel: { fontSize: "0.8rem", color: "var(--color-text-secondary)" },
  balanceValue: { fontFamily: "var(--font-display)", fontSize: "2.1rem", fontWeight: 600 },
  unit: { fontSize: "1rem", color: "var(--color-text-secondary)", fontWeight: 500 },
  address: { fontSize: "0.72rem", color: "var(--color-text-muted)", marginTop: "0.4rem" },
  depositCard: { display: "flex", flexDirection: "column", gap: "0.4rem" },
  cardHeading: { fontWeight: 600, fontSize: "0.95rem" },
  cardSubtext: { fontSize: "0.8rem", color: "var(--color-text-muted)", lineHeight: 1.5 },
  depositRow: { display: "flex", gap: "0.6rem", marginTop: "0.5rem" },
  amountInput: {
    minWidth: 0,
    flex: 1,
    background: "var(--color-surface-raised)",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-sm)",
    padding: "0.6rem 0.8rem",
    color: "var(--color-text-primary)",
    fontSize: "0.9rem",
  },
  sectionHeader: { marginBottom: "1rem" },
  sectionTitle: { fontSize: "1.2rem", marginBottom: "0.4rem" },
  sectionSubtitle: { fontSize: "0.85rem", color: "var(--color-text-secondary)" },
  historyRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "0.9rem 1.25rem",
  },
  historyLeft: { display: "flex", alignItems: "center", gap: "0.75rem" },
  historyRight: { display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "0.2rem" },
  statusBadge: {
    fontSize: "0.72rem",
    fontWeight: 600,
    padding: "0.25rem 0.6rem",
    borderRadius: "999px",
  },
  historyTo: { fontSize: "0.82rem", color: "var(--color-text-secondary)" },
  historyAmount: { fontSize: "0.88rem", fontWeight: 600 },
  historyDate: { fontSize: "0.72rem", color: "var(--color-text-muted)" },
  historyExplorerLink: {
    fontSize: "0.72rem",
    color: "var(--color-accent)",
    textDecoration: "none",
    fontWeight: 500,
  },
  receiptBox: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "0.35rem",
    width: "100%",
    background: "var(--color-surface-raised)",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-sm)",
    padding: "0.75rem",
    marginBottom: "1.25rem",
  },
  receiptLabel: {
    fontSize: "0.7rem",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: "var(--color-text-muted)",
  },
  receiptHash: {
    fontSize: "0.68rem",
    color: "var(--color-text-secondary)",
    wordBreak: "break-all",
    lineHeight: 1.45,
  },
  explorerLink: {
    fontSize: "0.8rem",
    fontWeight: 600,
    color: "var(--color-accent)",
    textDecoration: "none",
    marginTop: "0.15rem",
  },
  explorerHint: {
    fontSize: "0.7rem",
    color: "var(--color-text-muted)",
    marginTop: "0.15rem",
  },
  modalOverlay: {
    padding: "var(--gutter)",
    height: "100dvh",
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.6)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 100,
  },
  modal: {
    background: "var(--color-surface)",
    border: "1px solid var(--color-border)",
    borderRadius: "var(--radius-md)",
    padding: "var(--panel-pad)",
    width: "min(100%, 26rem)",
    maxHeight: "100%",
    overflowY: "auto",
    overscrollBehavior: "contain",
  },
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
    padding: "0.6rem 0.8rem",
    color: "var(--color-text-primary)",
    fontSize: "0.9rem",
  },
  modalActions: { display: "flex", justifyContent: "flex-end", gap: "0.6rem", marginTop: "1.5rem" },
  centered: { display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center" },
  statusText: { color: "var(--color-text-secondary)", fontSize: "0.88rem" },
  resultBanner: {
    padding: "0.6rem 1.2rem",
    borderRadius: "999px",
    fontWeight: 600,
    fontSize: "0.9rem",
  },
};
