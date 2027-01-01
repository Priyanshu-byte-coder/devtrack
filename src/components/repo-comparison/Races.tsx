import { useEffect, useRef, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import Car from "./Car";
import { laneColor } from "./lanes";

export type RepoComparisonRow = {
  name: string;
  /** Its place on the start grid, which gives it its colour. */
  lane: number;
  stars: number;
  forks: number;
  watchers: number;
  issues: number | null;
};

const METRICS = ["stars", "forks", "watchers", "issues"] as const;

/** One race per number: the further the car, the bigger the number. */
export default function Races({
  rows,
  notice,
}: {
  rows: RepoComparisonRow[];
  notice?: ReactNode;
}) {
  const t = useTranslations("repoComparison");
  const issues = useTranslations("repositories.analyticsSheet");
  const format = new Intl.NumberFormat(useLocale());

  // The races start below the button on a phone, so bring them into view.
  const top = useRef<HTMLElement>(null);
  useEffect(() => {
    top.current?.scrollIntoView?.({ block: "start" });
  }, []);

  return (
    <section ref={top} aria-labelledby="race-results" className="scroll-mt-24">
      <h2 id="race-results" className="nd-h2 mb-8">
        {t("resultsHeading")}
      </h2>
      {notice && <div className="mb-8">{notice}</div>}
      <div className="race-list">
        {METRICS.map((metric) => {
          const best = Math.max(...rows.map((row) => row[metric] ?? 0), 1);
          return (
            <section key={metric}>
              <h3 className="nd-h3">
                {metric === "issues"
                  ? issues("openIssues")
                  : t(`chartSeries.${metric}`)}
              </h3>
              <ol>
                {rows.map((row) => {
                  const value = row[metric];
                  const count = value === null ? "—" : format.format(value);
                  return (
                    <li
                      key={row.name}
                      // More open issues isn't a win, so nobody leads there.
                      data-first={
                        (metric !== "issues" && value === best) || undefined
                      }
                      style={{
                        ["--tone" as string]: laneColor(row.lane),
                        ["--share" as string]: (value ?? 0) / best,
                      }}
                    >
                      <span>{row.name}</span>
                      <b aria-hidden="true">{count}</b>
                      <span className="sr-only">
                        {t(`metrics.${metric}`, { count })}
                      </span>
                      <div className="race-track" aria-hidden="true">
                        <i />
                        <Car />
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
      </div>
    </section>
  );
}
