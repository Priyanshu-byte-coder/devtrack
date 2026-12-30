import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import {
  SCORE_WEIGHTS,
  TIER_THRESHOLDS,
  TIERS,
  XP_PER,
} from "@/lib/gamification/scoring";
import DuelForm from "./DuelForm";

export function YearInSquares() {
  return (
    <section
      aria-labelledby="year-heading"
      className="lp-graph"
      data-scene="graph"
      data-line="That gap in March? We don't talk about March."
    >
      <div className="lp-pin">
        <div className="lp-split" data-copy>
          <h2 id="year-heading">A year is 365 squares</h2>
          <div className="lp-copy">
            <p>
              You already filled them in. Sign in with GitHub and DevTrack turns
              that history into XP. There&apos;s nothing to install, and XP
              never goes down.
            </p>
            <ul className="lp-stats lp-xp">
              <li>
                <b>+{XP_PER.commit}</b>per commit
              </li>
              <li>
                <b>+{XP_PER.pr}</b>per pull request
              </li>
              <li>
                <b>+{XP_PER.review}</b>per review
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

const SIGNALS: Array<{
  key: keyof typeof SCORE_WEIGHTS;
  name: string;
  body: string;
  color: string;
}> = [
  {
    key: "consistency",
    name: "Consistency",
    body: "active days and streak",
    color: "#ff6a10",
  },
  {
    key: "impact",
    name: "Impact",
    body: "PRs, reviews count half",
    color: "#ffbe2e",
  },
  { key: "volume", name: "Volume", body: "commits", color: "#2fdc6c" },
  { key: "breadth", name: "Breadth", body: "repositories", color: "#22d8ff" },
];

export function TierLadder() {
  return (
    <section
      aria-labelledby="tiers-heading"
      className="lp-tiers"
      data-scene="tiers"
    >
      <div className="lp-pin">
        <div className="lp-copy" data-copy>
          <h2 id="tiers-heading">Climb six tiers</h2>
          <p>
            Your score runs from 0 to 1000 and blends four signals. Cross a line
            and you rank up.
          </p>
          <ul className="lp-mix">
            {SIGNALS.map((signal) => {
              const pct = Math.round(SCORE_WEIGHTS[signal.key] * 100);
              return (
                <li
                  key={signal.key}
                  style={{
                    flexGrow: pct,
                    ["--c" as string]: signal.color,
                  }}
                >
                  <b>{pct}%</b>
                  {signal.name}
                  <span>{signal.body}</span>
                </li>
              );
            })}
          </ul>
        </div>
        <ol className="lp-ladder" aria-label="Tiers">
          {TIERS.map((tier) => (
            <li
              key={tier}
              data-tier={tier}
              style={{ ["--c" as string]: TIER_STYLE[tier].accent }}
            >
              <b>{TIER_STYLE[tier].label}</b>
              {TIER_THRESHOLDS[tier]}+
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Made-up players; which side wins each round is marked in the table. */
const SAMPLE_DUEL: Array<[string, string, string, winner: "left" | "right"]> = [
  ["DevTrack score", "812", "774", "left"],
  ["Current streak", "19d", "42d", "right"],
  ["Best streak", "61d", "90d", "right"],
  ["Active days", "288", "251", "left"],
  ["Contributions", "2,914", "2,208", "left"],
  ["Commits", "9,460", "7,031", "left"],
  ["Pull requests", "318", "402", "right"],
  ["Code reviews", "205", "167", "left"],
];

export function DuelInvite() {
  return (
    <section
      id="duel"
      aria-labelledby="duel-heading"
      className="lp-duel"
      data-scene="vs"
      data-line="Loser reviews the winner's PRs."
    >
      <div className="lp-pin">
        <div className="lp-copy" data-copy>
          <h2 id="duel-heading">Pick a fight</h2>
          <table>
            <caption>Sample duel: eight rounds, one winner</caption>
            <tbody>
              {SAMPLE_DUEL.map(([label, left, right, winner]) => (
                <tr key={label}>
                  <td data-win={winner === "left" || undefined}>{left}</td>
                  <th scope="row">{label}</th>
                  <td data-win={winner === "right" || undefined}>{right}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <DuelForm />
        </div>
      </div>
    </section>
  );
}
