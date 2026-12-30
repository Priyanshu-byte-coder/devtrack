import arena from "@/components/compare/arena/arena.module.css";
import css from "@/components/compare/duel/duel.module.css";

export default function Loading() {
  return (
    <div className={arena.arena}>
      <div className={css.message} role="status">
        <div className={css.ring} data-wait="" aria-hidden="true" />
        <p>Loading the duel</p>
      </div>
    </div>
  );
}
