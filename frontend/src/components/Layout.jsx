import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";

function ScanLogo() {
  return (
    <svg width="22" height="22" viewBox="0 0 32 32" fill="none">
      <path d="M8 8 L8 12 M8 8 L12 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M24 8 L24 12 M24 8 L20 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M8 24 L8 20 M8 24 L12 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M24 24 L24 20 M24 24 L20 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="16" cy="16" r="4" stroke="var(--color-success)" strokeWidth="2" />
    </svg>
  );
}

export default function Layout({ children, walletAddress }) {
  const location = useLocation();
  const [light, setLight] = useState(() => localStorage.getItem("bio-theme") === "light");
  useEffect(() => {
    document.documentElement.dataset.theme = light ? "light" : "dark";
    localStorage.setItem("bio-theme", light ? "light" : "dark");
  }, [light]);

  const navItems = [
    { path: "/enroll", label: "Demo" },
    { path: "/dashboard", label: "Dashboard" },
  ];

  return (
    <div style={styles.page}>
      <header style={styles.header}>
        <div className="site-bar" style={styles.headerInner}>
          <Link to="/" style={styles.brand}>
            <ScanLogo />
            <span style={styles.brandText}>BioChain</span>
          </Link>
          <nav style={styles.nav}>
            {navItems.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                style={{
                  ...styles.navLink,
                  ...(location.pathname === item.path ? styles.navLinkActive : {}),
                }}
              >
                {item.label}
              </Link>
            ))}
            <button className="theme" aria-label={light ? "Use dark mode" : "Use light mode"} onClick={() => setLight(!light)}>{light ? "☾" : "☀"}</button>
          </nav>
          {walletAddress && (
            <div className="wallet-badge" style={styles.walletBadge}>
              <span style={styles.walletDot} />
              <span className="mono" style={styles.walletText}>
                {walletAddress.slice(0, 6)}...{walletAddress.slice(-4)}
              </span>
            </div>
          )}
        </div>
      </header>
      <main style={styles.main}>{children}</main>
      <footer style={styles.footer}>
        <span style={styles.footerText}>
          Final Year Project — Biometric-Enabled Blockchain Authentication System
        </span>
        <span style={styles.footerText}>Ethereum Sepolia Testnet</span>
      </footer>
    </div>
  );
}

const styles = {
  page: {
    minHeight: "100dvh",
    display: "flex",
    flexDirection: "column",
  },
  header: {
    borderBottom: "1px solid var(--color-border)",
    background: "var(--color-bg)",
    backdropFilter: "blur(8px)",
    position: "sticky",
    top: 0,
    zIndex: 10,
  },
  headerInner: {
    maxWidth: 1080,
    margin: "0 auto",
    padding: "0 var(--gutter)",
    minHeight: 64,
    flexWrap: "wrap",
    display: "flex",
    alignItems: "center",
    gap: "var(--nav-gap, 2rem)",
  },
  brand: {
    display: "flex",
    alignItems: "center",
    gap: "0.6rem",
    color: "var(--color-text-primary)",
  },
  brandText: {
    fontFamily: "var(--font-display)",
    fontWeight: 600,
    fontSize: "1.05rem",
    letterSpacing: "-0.01em",
  },
  nav: {
    display: "flex",
    gap: "0.25rem",
    flex: 1,
  },
  navLink: {
    padding: "0.5rem 0.9rem",
    borderRadius: "var(--radius-sm)",
    color: "var(--color-text-secondary)",
    fontSize: "0.9rem",
    fontWeight: 500,
    transition: "color 0.15s, background 0.15s",
  },
  navLinkActive: {
    color: "var(--color-text-primary)",
    background: "var(--color-surface-raised)",
  },
  walletBadge: {
    display: "flex",
    alignItems: "center",
    gap: "0.5rem",
    padding: "0.4rem 0.75rem",
    borderRadius: "var(--radius-sm)",
    background: "var(--color-surface)",
    border: "1px solid var(--color-border)",
  },
  walletDot: {
    width: 7,
    height: 7,
    borderRadius: "50%",
    background: "var(--color-success)",
    boxShadow: "0 0 0 3px var(--color-success-dim)",
  },
  walletText: {
    fontSize: "0.8rem",
    color: "var(--color-text-secondary)",
  },
  main: {
    flex: 1,
    maxWidth: 1080,
    margin: "0 auto",
    width: "100%",
    padding: "var(--page-gap) var(--gutter) 3rem",
  },
  footer: {
    borderTop: "1px solid var(--color-border)",
    padding: "1.25rem var(--gutter)",
    display: "flex",
    justifyContent: "space-between",
    maxWidth: 1080,
    margin: "0 auto",
    width: "100%",
  },
  footerText: {
    fontSize: "0.78rem",
    color: "var(--color-text-muted)",
  },
};
