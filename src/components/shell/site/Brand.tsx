import s from "./site.module.css";

/** The DevTrack mark: three tiers of a pyramid, lit from the top. */
export function Mark() {
  return (
    <svg viewBox="0 0 22 22" aria-hidden="true" className={s.mark}>
      <rect x="8" y="2" width="6" height="5" rx="1.2" fill="var(--gold)" />
      <rect x="4.5" y="8.5" width="13" height="5" rx="1.2" fill="var(--p1)" />
      <rect x="1" y="15" width="20" height="5" rx="1.2" fill="var(--white)" />
    </svg>
  );
}
