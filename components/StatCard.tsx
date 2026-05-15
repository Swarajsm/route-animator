interface Props {
  label: string;
  value: string;
  sub?: string;
}

export default function StatCard({ label, value, sub }: Props) {
  return (
    <div
      className="rounded-xl px-4 py-3 flex flex-col gap-1"
      style={{
        background: "rgba(240,240,232,0.05)",
        border: "1px solid rgba(240,240,232,0.08)",
      }}
    >
      <span
        className="text-xs font-mono uppercase tracking-widest"
        style={{ color: "rgba(240,240,232,0.38)", letterSpacing: "0.12em" }}
      >
        {label}
      </span>
      <span
        className="text-xl font-bold tracking-tight"
        style={{ color: "#f0f0e8" }}
      >
        {value}
      </span>
      {sub && (
        <span className="text-xs" style={{ color: "rgba(240,240,232,0.38)" }}>
          {sub}
        </span>
      )}
    </div>
  );
}
