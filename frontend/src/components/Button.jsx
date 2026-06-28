export default function Button({
  children,
  onClick,
  variant = "primary",
  disabled = false,
  type = "button",
  fullWidth = false,
}) {
  const variants = {
    primary: {
      background: disabled ? "var(--color-border)" : "var(--color-accent)",
      color: disabled ? "var(--color-text-muted)" : "#fff",
      border: "none",
    },
    secondary: {
      background: "transparent",
      color: "var(--color-text-primary)",
      border: "1px solid var(--color-border)",
    },
    danger: {
      background: disabled ? "var(--color-border)" : "var(--color-error)",
      color: disabled ? "var(--color-text-muted)" : "#fff",
      border: "none",
    },
  };

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      style={{
        ...variants[variant],
        padding: "0.7rem 1.4rem",
        borderRadius: "var(--radius-sm)",
        fontSize: "0.9rem",
        fontWeight: 600,
        width: fullWidth ? "100%" : "auto",
        cursor: disabled ? "not-allowed" : "pointer",
        transition: "filter 0.15s, transform 0.1s",
        opacity: disabled ? 0.6 : 1,
      }}
      onMouseDown={(e) => !disabled && (e.currentTarget.style.transform = "scale(0.98)")}
      onMouseUp={(e) => (e.currentTarget.style.transform = "scale(1)")}
    >
      {children}
    </button>
  );
}
