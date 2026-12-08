type LeaderboardFreshnessProps = {
  generatedAt: string;
  isDemo?: boolean;
};

export default function LeaderboardFreshness({
  generatedAt,
  isDemo = false,
}: LeaderboardFreshnessProps) {
  return (
    <p className="mt-3 text-right font-pixel text-[10px] uppercase tracking-[0.12em] text-[var(--muted-foreground)]">
      {isDemo ? (
        "Sample data · demo mode"
      ) : (
        <>
          Updated{" "}
          {new Date(generatedAt).toLocaleString("en-US", {
            timeZone: "UTC",
            dateStyle: "medium",
            timeStyle: "short",
          })}{" "}
          UTC
        </>
      )}
    </p>
  );
}
