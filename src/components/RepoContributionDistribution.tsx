"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useAccount } from "./AccountContext";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import Facts from "@/components/dashboard/Facts";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import "@/components/dashboard/repos/repos.css";

const COLORS = [
  "var(--c-cyan)",
  "var(--c-gold)",
  "var(--c-purple)",
  "var(--c-green)",
  "var(--c-orange)",
  "var(--c-blue)",
  "var(--c-red)",
  "#8fa0d8",
];

type RepoChartItem = {
  name: string;
  commits: number;
  percentage: number;
};

type ChartType = "pie" | "bar";

type ChartTooltipPayload = {
  payload?: RepoChartItem;
  value?: number;
};

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function getStringValue(
  record: Record<string, unknown>,
  keys: string[],
  fallback: string
) {
  for (const key of keys) {
    const value = record[key];

    if (typeof value === "string" && value.trim().length > 0) {
      return value;
    }
  }

  return fallback;
}

function getNumberValue(record: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = record[key];

    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }

    if (
      typeof value === "string" &&
      value.trim() !== "" &&
      Number.isFinite(Number(value))
    ) {
      return Number(value);
    }
  }

  return 0;
}

function getRepoArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;

  const record = asRecord(payload);

  if (Array.isArray(record.repos)) return record.repos;
  if (Array.isArray(record.data)) return record.data;
  if (Array.isArray(record.repositories)) return record.repositories;

  return [];
}

function normalizeRepos(
  payload: unknown,
  unknownRepositoryName: string
): RepoChartItem[] {
  const repos = getRepoArray(payload);

  const mapped = repos
    .map((item) => {
      const repo = asRecord(item);

      const name = getStringValue(
        repo,
        ["name", "repo", "repository", "full_name", "fullName"],
        unknownRepositoryName
      );

      const commits = getNumberValue(repo, [
        "commits",
        "commitCount",
        "contributions",
        "count",
        "totalCommits",
      ]);

      return { name, commits };
    })
    .filter((repo) => repo.commits > 0)
    .sort((a, b) => b.commits - a.commits)
    .slice(0, 8);

  const total = mapped.reduce((sum, repo) => sum + repo.commits, 0);

  return mapped.map((repo) => ({
    ...repo,
    percentage:
      total > 0 ? Number(((repo.commits / total) * 100).toFixed(1)) : 0,
  }));
}

function ChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ChartTooltipPayload[];
}) {
  const t = useTranslations("repositories.contributionDistribution");

  if (!active || !payload?.length || !payload[0]?.payload) {
    return null;
  }

  const repo = payload[0].payload;

  return (
    <div className="repo-tip">
      <p className="font-semibold">{repo.name}</p>
      <p>{t("tooltipCommits", { count: repo.commits })}</p>
      <p>{t("tooltipShare", { percentage: repo.percentage })}</p>
    </div>
  );
}

export default function RepoContributionDistribution({
  days = 365,
}: {
  days?: number;
}) {
  const t = useTranslations("repositories.contributionDistribution");
  const { selectedAccount } = useAccount();
  const unknownRepositoryName = t("unknownRepository");
  const [data, setData] = useState<RepoChartItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [chartType, setChartType] = useState<ChartType>("pie");

  useEffect(() => {
    let cancelled = false;

    async function loadRepos() {
      try {
        setLoading(true);
        setError(false);

        const accountParam =
          selectedAccount !== null
            ? `&accountId=${encodeURIComponent(selectedAccount)}`
            : "";
        const response = await fetch(
          `/api/metrics/repos?days=${days}${accountParam}`
        );

        if (!response.ok) {
          throw new Error("Failed to fetch repository metrics.");
        }

        const payload: unknown = await response.json();
        const normalized = normalizeRepos(payload, unknownRepositoryName);

        if (!cancelled) {
          setData(normalized);
        }
      } catch {
        if (!cancelled) {
          setError(true);
          setData([]);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadRepos();

    return () => {
      cancelled = true;
    };
  }, [days, selectedAccount, unknownRepositoryName]);

  const totalCommits = useMemo(
    () => data.reduce((sum, repo) => sum + repo.commits, 0),
    [data]
  );

  return (
    <Widget
      title={t("title")}
      tone="var(--c-gold)"
      controls={
        <div
          className="dash-choice"
          role="group"
          aria-label={t("chartTypeAria")}
        >
          {(["pie", "bar"] as const).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => setChartType(type)}
              aria-pressed={chartType === type}
              className="nd-line nd-chip"
            >
              {t(type)}
            </button>
          ))}
        </div>
      }
    >
      {loading ? (
        <div>
          <span className="sr-only">{t("loading")}</span>
          <div aria-hidden="true" className="dash-wait h-72" />
        </div>
      ) : error ? (
        <WidgetMessage error>{t("failedToLoad")}</WidgetMessage>
      ) : data.length === 0 ? (
        <WidgetMessage>{t("empty")}</WidgetMessage>
      ) : (
        <>
          <Facts
            facts={[
              { label: t("statRepositories"), value: data.length },
              {
                label: t("statTotalCommits"),
                value: totalCommits,
                color: "var(--c-gold)",
              },
              {
                label: t("statTopRepo"),
                value: data[0]?.name.split("/").pop(),
                hint: data[0]?.name,
              },
            ]}
          />
          <div
            className="repo-shares"
            data-pie={chartType === "pie" || undefined}
          >
            {chartType === "pie" && (
              <div className="h-64 w-full" aria-hidden="true">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data}
                      dataKey="commits"
                      nameKey="name"
                      innerRadius="55%"
                      outerRadius="98%"
                      paddingAngle={2}
                      stroke="none"
                    >
                      {data.map((repo, index) => (
                        <Cell
                          key={repo.name}
                          fill={COLORS[index % COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip content={<ChartTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
            <ul aria-label={t("listAria")}>
              {data.map((repo, index) => (
                <li
                  key={repo.name}
                  style={{
                    ["--tone" as string]: COLORS[index % COLORS.length],
                  }}
                >
                  <i aria-hidden="true" />
                  <span title={repo.name}>{repo.name}</span>
                  <b>
                    {repo.commits} · {repo.percentage}%
                  </b>
                  {chartType === "bar" && (
                    <div className="dash-meter" aria-hidden="true">
                      <span
                        style={{
                          width: `${(repo.commits / data[0].commits) * 100}%`,
                        }}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </Widget>
  );
}
