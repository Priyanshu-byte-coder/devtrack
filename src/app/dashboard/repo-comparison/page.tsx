"use client";

import { openIssueCountUrl, readOpenIssueCount } from "@/lib/open-issue-count";
import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { WidgetMessage } from "@/components/dashboard/Widget";
import Car from "@/components/repo-comparison/Car";
import Races, {
  type RepoComparisonRow,
} from "@/components/repo-comparison/Races";
import { MAX_REPOS, laneColor } from "@/components/repo-comparison/lanes";
import PageHeader from "@/components/shell/PageHeader";
import "@/components/repo-comparison/races.css";

export default function RepoComparisonPage() {
  const t = useTranslations("repoComparison");

  const [input, setInput] = useState("");
  const [repos, setRepos] = useState<string[]>([]);
  const [repoData, setRepoData] = useState<RepoComparisonRow[]>([]);
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  const addRepo = async () => {
    const trimmed = input.trim();
    const parts = trimmed.split("/");

    if (parts.length !== 2) {
      toast.error(t("errors.format"));
      return;
    }

    const [owner, repo] = parts;

    if (!owner || !repo) {
      toast.error(t("errors.missingOwnerOrRepo"));
      return;
    }

    if (trimmed.includes(" ")) {
      toast.error(t("errors.noSpaces"));
      return;
    }

    if (repos.some((name) => name.toLowerCase() === trimmed.toLowerCase()))
      return;

    if (repos.length >= MAX_REPOS) {
      toast.error(t("errors.maxRepos"));
      return;
    }

    try {
      const res = await fetch(`https://api.github.com/repos/${owner}/${repo}`);

      if (!res.ok) {
        toast.error(t("errors.notFound"));
        return;
      }

      const data = await res.json();

      const name: string = data.full_name;
      setRepos((current) =>
        current.length >= MAX_REPOS ||
        current.some((repo) => repo.toLowerCase() === name.toLowerCase())
          ? current
          : [...current, name]
      );
      setInput((current) => (current.trim() === trimmed ? "" : current));
    } catch {
      toast.error(t("errors.networkCheck"));
    }
  };

  const removeRepo = (repo: string) => {
    setRepos((current) => current.filter((r) => r !== repo));
  };

  const fetchRepoData = async () => {
    if (repos.length < 2) {
      toast.error(t("errors.minRepos"));
      return;
    }

    setLoading(true);
    setRepoData([]);
    setUnavailable([]);

    try {
      const results = await Promise.allSettled(
        repos.map(async (fullName, lane): Promise<RepoComparisonRow> => {
          const res = await fetch(`https://api.github.com/repos/${fullName}`);
          if (!res.ok) throw new Error("Repository lookup failed");

          const data = await res.json();
          const issuesRes = await fetch(
            openIssueCountUrl(data.full_name)
          ).catch(() => null);
          const issues = issuesRes?.ok
            ? readOpenIssueCount(await issuesRes.json().catch(() => null))
            : null;

          return {
            name: data.full_name,
            lane,
            stars: data.stargazers_count,
            forks: data.forks_count,
            watchers: data.subscribers_count,
            issues,
          };
        })
      );

      const loaded: RepoComparisonRow[] = [];
      const failed: string[] = [];
      results.forEach((result, index) => {
        if (result.status === "fulfilled") loaded.push(result.value);
        else failed.push(repos[index]);
      });
      setRepoData(loaded);
      setUnavailable(failed);
      if (loaded.length === 0) toast.error(t("errors.loadData"));
    } finally {
      setLoading(false);
    }
  };

  const notice = unavailable.length > 0 && (
    <div role="status">
      <WidgetMessage error>
        <p>{t("errors.unavailableRepos")}</p>
        <ul>
          {unavailable.map((repo) => (
            <li key={repo} className="break-all font-semibold">
              {repo}
            </li>
          ))}
        </ul>
      </WidgetMessage>
    </div>
  );

  return (
    <>
      <PageHeader title={t("title")} />
      <div className="race-page" aria-busy={loading}>
        <form
          className="race-form"
          onSubmit={(event) => {
            event.preventDefault();
            void addRepo();
          }}
        >
          <span className="nd-field">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t("inputPlaceholder")}
              aria-label={t("inputAria")}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
            />
          </span>
          <button
            type="submit"
            aria-label={t("addRepoAria")}
            className="nd-btn nd-btn-alt"
          >
            {t("addRepo")}
          </button>
        </form>
        {repos.length === 0 && <p className="text-lg">{t("emptyState")}</p>}

        <ul className="race-grid">
          {repos.map((repo, lane) => (
            <li key={repo} style={{ ["--tone" as string]: laneColor(lane) }}>
              <Car />
              <strong>{repo}</strong>
              <button
                type="button"
                onClick={() => removeRepo(repo)}
                aria-label={t("removeRepoAria", { repo })}
                className="dash-close"
              >
                <X aria-hidden="true" />
              </button>
            </li>
          ))}
          {Array.from({ length: MAX_REPOS - repos.length }, (_, i) => (
            <li key={i} aria-hidden="true" />
          ))}
        </ul>

        <div>
          <button
            type="button"
            onClick={fetchRepoData}
            className="nd-btn"
            disabled={loading}
            aria-label={t("compareAria")}
          >
            {loading ? t("comparing") : t("compareRepos")}
          </button>
        </div>

        {repoData.length > 0 ? (
          <Races rows={repoData} notice={notice} />
        ) : (
          notice
        )}
      </div>
    </>
  );
}
