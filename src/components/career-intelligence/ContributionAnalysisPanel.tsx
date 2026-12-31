"use client";

import { ExternalLink } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Widget from "@/components/dashboard/Widget";
import { domainDisplayName } from "@/lib/cv/domain-labels";
import type {
  ContributionClassification,
  EngineeringDomain,
  TechItem,
} from "@/types/cv-types";

const DOMAIN_COLORS: Record<EngineeringDomain, string> = {
  Frontend: "var(--c-cyan)",
  Backend: "var(--c-green)",
  AI_ML: "#c98bff",
  DevOps: "var(--c-gold)",
  DataScience: "#5b95ff",
  Security: "#ff7088",
  Mobile: "#ff7cc3",
  Systems: "#9db4ff",
  FullStack: "var(--c-orange)",
};

const CONFIDENCE_COLORS: Record<TechItem["confidence"], string> = {
  high: "var(--c-green)",
  medium: "var(--c-gold)",
  low: "var(--muted-foreground)",
};

/** What the scan found: fields of work, technologies and repositories. */
export default function ContributionAnalysisPanel({
  analysis,
}: {
  analysis: ContributionClassification;
}) {
  const t = useTranslations("careerIntelligence");
  const format = new Intl.NumberFormat(useLocale());
  const { techStack, domains, repositoryAnalyses } = analysis;

  const domainName = (domain: string) =>
    t.has(`domains.${domain}`)
      ? t(`domains.${domain}`)
      : domainDisplayName(domain);
  const domainColor = (domain: EngineeringDomain) =>
    DOMAIN_COLORS[domain] ?? DOMAIN_COLORS.FullStack;

  const stack = [
    { title: t("panel.languages"), items: techStack.languages },
    { title: t("panel.frameworks"), items: techStack.frameworks },
    { title: t("panel.tools"), items: techStack.tools },
  ].filter(({ items }) => items.length > 0);

  return (
    <div className="dash-stack">
      <div className="dash-split">
        <Widget title={t("panel.engineeringDomains")} tone="var(--c-cyan)">
          <ul className="grid gap-7">
            {domains.map(({ domain, score, evidence }) => (
              <li
                key={domain}
                style={{ ["--tone" as string]: domainColor(domain) }}
              >
                <p className="cv-domain">
                  <strong>{domainName(domain)}</strong>
                  <b>{format.format(score)}%</b>
                </p>
                <div className="dash-meter" aria-hidden="true">
                  <span style={{ width: `${score}%` }} />
                </div>
                {evidence.length > 0 && (
                  <p className="mt-2 break-words">
                    {t("panel.evidence", {
                      evidence: evidence.slice(0, 2).join(" • "),
                    })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Widget>

        <Widget title={t("panel.technologyStack")} tone="var(--c-purple)">
          <div className="grid gap-8">
            {stack.map(({ title, items }) => (
              <div key={title}>
                <h3 className="cv-group">{title}</h3>
                <ul className="cv-tech">
                  {items.slice(0, 10).map(({ name, confidence }) => (
                    <li key={name}>
                      <strong>{name}</strong>{" "}
                      <span
                        className="dash-ink"
                        style={{
                          ["--ink" as string]: CONFIDENCE_COLORS[confidence],
                        }}
                      >
                        {t(`panel.confidence.${confidence}`)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Widget>
      </div>

      <Widget title={t("panel.topRepositories")} tone="#5b95ff">
        <ul className="dash-items">
          {repositoryAnalyses.slice(0, 6).map((repo) => (
            <li key={repo.nameWithOwner}>
              <a
                href={repo.url}
                target="_blank"
                rel="noopener noreferrer"
                className="dash-name inline-flex min-h-11 items-center gap-2 hover:underline"
              >
                {repo.name}
                <ExternalLink aria-hidden="true" className="h-5 w-5" />
              </a>
              <p className="max-w-3xl">
                {repo.description ?? t("panel.noDescription")}
              </p>
              <p className="dash-tags">
                {repo.prsMerged > 0 && (
                  <span data-good>
                    {t("panel.prsMergedBadge", {
                      count: format.format(repo.prsMerged),
                    })}
                  </span>
                )}
                <span>
                  {t("panel.complexity", { complexity: repo.complexity })}
                </span>
                {repo.detectedDomains.map((domain) => (
                  <span
                    key={domain}
                    className="dash-ink"
                    style={{ ["--ink" as string]: domainColor(domain) }}
                  >
                    {domainName(domain)}
                  </span>
                ))}
                {repo.languages.slice(0, 3).map((language) => (
                  <span key={language}>{language}</span>
                ))}
              </p>
            </li>
          ))}
        </ul>
      </Widget>
    </div>
  );
}
