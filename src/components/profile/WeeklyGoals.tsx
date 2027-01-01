import type { WeeklyGoalProgress } from "@/lib/public-profile-data";

/** This week's goals: one block for each, lit when it's done. */
export default function WeeklyGoals({
  progress,
}: {
  progress: WeeklyGoalProgress;
}) {
  const { completed, total, percentage } = progress;
  return (
    <section className="nd-section" aria-labelledby="goals-heading">
      <div className="pf-title">
        <h2 id="goals-heading" className="nd-h2">
          Weekly goals
        </h2>
        <p>
          <b>{percentage}%</b> {completed} of {total} completed
        </p>
      </div>
      <div
        role="progressbar"
        aria-valuenow={completed}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label={`Weekly goals: ${completed} of ${total} completed`}
        className="pf-blocks pf-blocks-big"
      >
        {Array.from({ length: total }, (_, i) => (
          <i key={i} data-on={i < completed || undefined} />
        ))}
      </div>
    </section>
  );
}
