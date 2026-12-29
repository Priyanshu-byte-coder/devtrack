import arena from "@/components/compare/arena/arena.module.css";
import css from "@/components/compare/arena/duel.module.css";

/** The duel's shape while GitHub answers. */
export default function Loading() {
  return (
    <div className={arena.arena}>
      <div className={css.page} role="status" aria-label="Loading the duel">
        <div className={css.stage}>
          <div className={css.ghost} style={{ height: 120 }} />
          <span className={css.vs}>vs</span>
          <div className={css.ghost} style={{ height: 120 }} />
        </div>
        <div
          className={`${css.ghost} ${css.verdict}`}
          style={{ height: 220 }}
        />
        <div className={css.rounds} style={{ marginTop: 56 }}>
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className={css.ghost} style={{ height: 76 }} />
          ))}
        </div>
      </div>
    </div>
  );
}
