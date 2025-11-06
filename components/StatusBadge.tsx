interface StatusBadgeProps {
  status: "draft" | "ready" | "scheduled";
}

const STATUS_STYLES: Record<StatusBadgeProps["status"], { bg: string; color: string }> = {
  draft: { bg: "rgba(148, 163, 184, 0.16)", color: "#cbd5f5" },
  ready: { bg: "rgba(34, 197, 94, 0.18)", color: "#86efac" },
  scheduled: { bg: "rgba(59, 130, 246, 0.18)", color: "#93c5fd" }
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const styles = STATUS_STYLES[status];
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.3rem",
        padding: "0.2rem 0.6rem",
        borderRadius: "999px",
        fontSize: "0.75rem",
        fontWeight: 600,
        background: styles.bg,
        color: styles.color,
        textTransform: "capitalize"
      }}
    >
      <span
        style={{
          display: "inline-block",
          width: "0.5rem",
          height: "0.5rem",
          borderRadius: "999px",
          background: styles.color
        }}
      />
      {status}
    </span>
  );
}
