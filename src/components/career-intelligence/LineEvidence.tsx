import { Fragment, useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { explainBullet, type EvidenceFigure } from "@/lib/cv/cv-evidence";
import { safeHttpUrl } from "@/lib/safe-url";
import type {
  ContributionClassification,
  RepositoryAnalysis,
  ResumeBulletPoint,
} from "@/types/cv-types";
import { Technologies } from "./resume-parts";

interface LineEvidenceProps {
  bullet: ResumeBulletPoint;
  analysis: ContributionClassification;
}

/** "Why this line?": the GitHub data a resume line was written from. */
export default function LineEvidence({ bullet, analysis }: LineEvidenceProps) {
  const t = useTranslations("careerIntelligence.preview.evidence");
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className="cv-why"
      >
        {t("toggle")}
        <ChevronDown
          aria-hidden="true"
          className={open ? "rotate-180" : undefined}
        />
      </button>
      {open && (
        <div id={panelId} className="cv-evidence">
          <Evidence bullet={bullet} analysis={analysis} />
        </div>
      )}
    </div>
  );
}

function Evidence({ bullet, analysis }: LineEvidenceProps) {
  const t = useTranslations("careerIntelligence.preview.evidence");
  const { repoStatus, repo, numbers, highlights } = explainBullet(
    bullet.text,
    bullet.repository,
    analysis
  );

  return (
    <>
      {repo ? (
        <Repository repo={repo} />
      ) : (
        <p>{t(`repo.${repoStatus}`, { name: bullet.repository.trim() })}</p>
      )}

      <h4>{t("numbers.title")}</h4>
      {numbers.length === 0 ? (
        <p>{t("numbers.none")}</p>
      ) : (
        <ul>
          {numbers.map((number, i) => (
            <li key={i} data-unsupported={!number.supported || undefined}>
              <strong>{number.text}:</strong>{" "}
              {number.supported ? (
                number.sources.map((source, s) => (
                  <Fragment key={s}>
                    {s > 0 && "; "}
                    <Source source={source} />
                  </Fragment>
                ))
              ) : (
                <span>{t("numbers.unsupported")}</span>
              )}
            </li>
          ))}
        </ul>
      )}

      {highlights.length > 0 && (
        <>
          <h4>{t("highlights")}</h4>
          <ul>
            {highlights.map((highlight, i) => (
              <li key={i}>{highlight}</li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Repository({ repo }: { repo: RepositoryAnalysis }) {
  const t = useTranslations("careerIntelligence.preview.evidence");
  const href = safeHttpUrl(repo.url);
  return (
    <>
      <p>
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer">
            {repo.nameWithOwner}
          </a>
        ) : (
          <strong>{repo.nameWithOwner}</strong>
        )}
      </p>
      <p>
        {t(repo.partialLines ? "repo.statsAtLeast" : "repo.stats", {
          prs: repo.prsMerged,
          added: repo.totalAdditions,
          removed: repo.totalDeletions,
        })}
      </p>
      <Technologies names={repo.technologies ?? []} />
    </>
  );
}

/** One figure in words, e.g. "12 merged pull requests in owner/repo". */
function Source({ source }: { source: EvidenceFigure }) {
  const t = useTranslations("careerIntelligence.preview.evidence.sources");
  const format = new Intl.NumberFormat(useLocale());
  const { measure, value, repository, unit } = source;

  if (measure === "description") {
    const suffix = unit === "percent" ? "%" : unit === "multiplier" ? "x" : "";
    return (
      <span>
        {t("description", {
          value: format.format(value) + suffix,
          repo: repository ?? "",
        })}
      </span>
    );
  }
  const figure = t(measure, { value });
  return (
    <span>
      {repository
        ? t("inRepo", { figure, repo: repository })
        : t("inProfile", { figure })}
    </span>
  );
}
