import { JsonLd } from "@/lib/seo/json-ld";
import { CoOp, Faq, faqJsonLd } from "./Community";
import DuelForm from "./DuelForm";
import { Finale, Story } from "./Film";
import { BOUTS, FINAL_SCORE, SUBTITLES } from "./film/script";
import { FlexBadges, PowerUps } from "./Flex";
import Hero from "./Hero";
import HeroSignInCta from "./HeroSignInCta";
import { Leaders } from "./HiScoreBoard";
import type { LandingBoard, RepoStats } from "./types";
import "./landing.css";

const fmt = new Intl.NumberFormat("en-US");

/**
 * The landing page: a short film told by the scrollbar (film/script.ts), the
 * facts, and the film's last scene, which ends in the footer's letters.
 *
 * The live data arrives as promises, so the page streams at once and the
 * scores and repository numbers fill in when they're ready.
 */
export default function ArcadeLanding({
  repoStats,
  board,
}: {
  repoStats: Promise<RepoStats>;
  board: Promise<LandingBoard>;
}) {
  return (
    <main className="lp">
      <JsonLd data={faqJsonLd()} />
      <Story hero={<Hero />} duel={<DuelForm />}>
        <ol>
          {SUBTITLES.map(([, , line]) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
        <table>
          <caption>
            Sample duel: you win {FINAL_SCORE[0]} rounds to {FINAL_SCORE[1]}
          </caption>
          <thead>
            <tr>
              <th scope="col">Round</th>
              <th scope="col">You</th>
              <th scope="col">Your friend</th>
            </tr>
          </thead>
          <tbody>
            {BOUTS.map(({ key, name, values, unit }) => (
              <tr key={key}>
                <th scope="row">{name}</th>
                {values.map((value, who) => (
                  <td key={who}>
                    {fmt.format(value)}
                    {unit}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Story>
      <Leaders board={board} />
      <PowerUps />
      <FlexBadges />
      <CoOp stats={repoStats} />
      <Faq />
      <Finale>
        <HeroSignInCta />
        <a href="#main-content" className="nd-btn nd-btn-alt">
          Look someone up
        </a>
      </Finale>
    </main>
  );
}
