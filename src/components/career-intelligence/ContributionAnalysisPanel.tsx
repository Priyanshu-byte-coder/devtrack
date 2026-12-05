"use client";

import { domainDisplayName } from "@/lib/cv/domain-labels";
import { Badge } from "@/components/ui/badge";
import { ExternalLink, Award, Sparkles, FolderKanban } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type {
  ContributionClassification,
  EngineeringDomain,
} from "@/types/cv-types";

interface ContributionAnalysisPanelProps {
  analysis: ContributionClassification;
}

const DOMAIN_STYLES: Record<EngineeringDomain, { color: string }> = {
  Frontend: { color: "var(--accent)" },
  Backend: { color: "var(--success)" },
  AI_ML: { color: "var(--chart-7)" },
  DevOps: { color: "var(--warning)" },
  DataScience: { color: "var(--chart-6)" },
  Security: { color: "var(--destructive)" },
  Mobile: { color: "var(--chart-5)" },
  Systems: { color: "var(--chart-4)" },
  FullStack: { color: "var(--accent-secondary)" },
};

export default function ContributionAnalysisPanel({
  analysis,
}: ContributionAnalysisPanelProps) {
  const t = useTranslations("careerIntelligence");
  const locale = useLocale();
  const { techStack, domains, repositoryAnalyses } = analysis;

  const getDomainName = (dom: string) =>
    t.has(`domains.${dom}`) ? t(`domains.${dom}`) : domainDisplayName(dom);

  const renderConfidenceBadge = (confidence: "high" | "medium" | "low") => {
    const colors = {
      high: "var(--success)",
      medium: "var(--accent)",
      low: "var(--muted-foreground)",
    };

    return (
      <span
        className="text-[10px] px-1.5 py-0.5 border font-semibold uppercase tracking-wider text-[var(--foreground)]"
        style={{
          borderColor: `color-mix(in srgb, ${colors[confidence]} 35%, var(--border))`,
          backgroundColor: `color-mix(in srgb, ${colors[confidence]} 12%, var(--card))`,
        }}
      >
        {t(`panel.confidence.${confidence}`)}
      </span>
    );
  };

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Engineering Domains */}
        <div className="px-frame bg-[var(--card)] p-6 space-y-6">
          <div className="flex items-center gap-2 pb-2 border-b border-[var(--border)]">
            <Award className="h-5 w-5 text-[var(--accent)]" />
            <h3 className="font-pixel text-xs uppercase tracking-wide text-[var(--foreground)]">
              {t("panel.engineeringDomains")}
            </h3>
          </div>

          <div className="space-y-4">
            {domains.map((ds) => {
              const style = DOMAIN_STYLES[ds.domain] || DOMAIN_STYLES.FullStack;

              return (
                <div key={ds.domain} className="space-y-1.5">
                  <div className="flex justify-between items-center text-sm font-semibold">
                    <span className="text-[var(--foreground)]">
                      {getDomainName(ds.domain)}
                    </span>
                    <span className="text-[var(--foreground)]">
                      {new Intl.NumberFormat(locale).format(ds.score)}%
                    </span>
                  </div>

                  <div className="h-2.5 w-full bg-[var(--card-muted)] overflow-hidden border border-[var(--border)]">
                    <div
                      className="h-full transition-[width] duration-1000"
                      style={{
                        width: `${ds.score}%`,
                        backgroundColor: style.color,
                      }}
                    />
                  </div>

                  {ds.evidence.length > 0 && (
                    <p className="text-[10px] text-[var(--muted-foreground)] italic">
                      {t("panel.evidence", {
                        evidence: ds.evidence.slice(0, 2).join(" • "),
                      })}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Technology Stack */}
        <div className="px-frame bg-[var(--card)] p-6 space-y-6">
          <div className="flex items-center gap-2 pb-2 border-b border-[var(--border)]">
            <Sparkles className="h-5 w-5 text-[var(--accent)]" />
            <h3 className="font-pixel text-xs uppercase tracking-wide text-[var(--foreground)]">
              {t("panel.technologyStack")}
            </h3>
          </div>

          <div className="space-y-5">
            {/* Languages */}
            {techStack.languages.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                  {t("panel.languages")}
                </h4>
                <div className="flex flex-wrap gap-2">
                  {techStack.languages.slice(0, 10).map((tech) => (
                    <Badge
                      key={tech.name}
                      variant="outline"
                      className="flex items-center gap-1.5 border-[var(--border)] bg-[var(--card-muted)] hover:bg-border/10 text-xs px-2.5 py-1 text-[var(--foreground)]"
                    >
                      {tech.name}
                      {renderConfidenceBadge(tech.confidence)}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {/* Frameworks */}
            {techStack.frameworks.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                  {t("panel.frameworks")}
                </h4>
                <div className="flex flex-wrap gap-2">
                  {techStack.frameworks.slice(0, 10).map((tech) => (
                    <Badge
                      key={tech.name}
                      variant="outline"
                      className="flex items-center gap-1.5 border-[var(--border)] bg-[var(--card-muted)] hover:bg-border/10 text-xs px-2.5 py-1 text-[var(--foreground)]"
                    >
                      {tech.name}
                      {renderConfidenceBadge(tech.confidence)}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {/* Tools */}
            {techStack.tools.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                  {t("panel.tools")}
                </h4>
                <div className="flex flex-wrap gap-2">
                  {techStack.tools.slice(0, 10).map((tech) => (
                    <Badge
                      key={tech.name}
                      variant="outline"
                      className="flex items-center gap-1.5 border-[var(--border)] bg-[var(--card-muted)] hover:bg-border/10 text-xs px-2.5 py-1 text-[var(--foreground)]"
                    >
                      {tech.name}
                      {renderConfidenceBadge(tech.confidence)}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Top Repositories */}
      <div className="px-frame bg-[var(--card)] p-6 space-y-6">
        <div className="flex items-center gap-2 pb-2 border-b border-[var(--border)]">
          <FolderKanban className="h-5 w-5 text-[var(--accent)]" />
          <h3 className="font-pixel text-xs uppercase tracking-wide text-[var(--foreground)]">
            {t("panel.topRepositories")}
          </h3>
        </div>

        <div className="divide-y divide-[var(--border)]">
          {repositoryAnalyses.slice(0, 6).map((repo) => (
            <div
              key={repo.nameWithOwner}
              className="py-4 first:pt-0 last:pb-0 flex flex-col md:flex-row justify-between items-start md:items-center gap-4"
            >
              <div className="space-y-2 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={repo.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 text-sm font-bold text-[var(--foreground)] hover:text-[var(--accent)] transition-colors"
                  >
                    {repo.name}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>

                  <Badge
                    variant="secondary"
                    className="text-[10px] px-2 py-0.5 border border-[var(--border)] uppercase font-semibold"
                  >
                    {t("panel.complexity", { complexity: repo.complexity })}
                  </Badge>

                  {repo.prsMerged > 0 && (
                    <Badge
                      variant="success"
                      className="text-[10px] px-2 py-0.5 font-semibold"
                    >
                      {t("panel.prsMergedBadge", {
                        count: new Intl.NumberFormat(locale).format(
                          repo.prsMerged
                        ),
                      })}
                    </Badge>
                  )}
                </div>

                <p className="text-xs text-[var(--muted-foreground)] line-clamp-2">
                  {repo.description ?? t("panel.noDescription")}
                </p>

                {/* Detected domains */}
                <div className="flex flex-wrap gap-1">
                  {repo.detectedDomains.map((dom) => {
                    const style = DOMAIN_STYLES[dom] || DOMAIN_STYLES.FullStack;

                    return (
                      <span
                        key={dom}
                        className="text-[11px] px-1.5 py-0.5 border font-medium text-[var(--foreground)]"
                        style={{
                          backgroundColor: `color-mix(in srgb, ${style.color} 12%, var(--card))`,
                          borderColor: `color-mix(in srgb, ${style.color} 35%, var(--border))`,
                        }}
                      >
                        {getDomainName(dom)}
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Technologies & Metrics */}
              <div className="flex flex-wrap gap-1.5 md:justify-end max-w-xs">
                {repo.languages.slice(0, 3).map((lang) => (
                  <span
                    key={lang}
                    className="text-[10px] font-medium text-[var(--muted-foreground)] px-2 py-0.5 bg-[var(--card-muted)] border border-[var(--border)]"
                  >
                    {lang}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
