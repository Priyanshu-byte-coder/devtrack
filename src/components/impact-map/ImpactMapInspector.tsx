"use client";

import {
  ExternalLink,
  FolderGit2,
  GitPullRequest,
  Star,
  User,
  Users,
  X,
} from "lucide-react";
import Link from "@/components/Link";
import type {
  ContributionBreakdown,
  ImpactActivityEvent,
  ImpactNode,
} from "@/lib/impact-map";

interface ImpactMapInspectorProps {
  selectedNode: ImpactNode | null;
  events: ImpactActivityEvent[];
  onClose: () => void;
  onSelectNodeById: (id: string) => void;
}

const BREAKDOWN_LABELS: Array<{
  key: keyof ContributionBreakdown;
  label: string;
}> = [
  { key: "merged_pr", label: "Merged PRs" },
  { key: "pr", label: "Open / Closed PRs" },
  { key: "review", label: "Code Reviews" },
  { key: "issue", label: "Issues" },
  { key: "commit", label: "Commits" },
];

export default function ImpactMapInspector({
  selectedNode,
  events,
  onClose,
  onSelectNodeById,
}: ImpactMapInspectorProps) {
  if (!selectedNode) {
    return (
      <aside
        aria-label="Impact node details"
        className="flex h-full flex-col justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--card-muted)]/50 p-5 text-center"
      >
        <Users
          className="mx-auto mb-2 h-6 w-6 text-[var(--muted-foreground)]"
          aria-hidden="true"
        />
        <p className="text-sm font-medium text-[var(--card-foreground)]">
          Inspect your network
        </p>
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">
          Click any repository or collaborator node in the graph to inspect
          contribution breakdowns, shared repos, and GitHub links.
        </p>
      </aside>
    );
  }

  const relatedEvents = events
    .filter((ev) => {
      if (selectedNode.kind === "repository") {
        return ev.repo === selectedNode.nameWithOwner;
      }
      if (selectedNode.kind === "collaborator") {
        return ev.collaborator === selectedNode.login;
      }
      return true;
    })
    .slice(0, 5);

  return (
    <aside
      aria-label="Impact node details"
      className="flex h-full flex-col gap-4 rounded-lg border border-[var(--border)] bg-[var(--card-muted)] p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          {selectedNode.kind === "repository" ? (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--card)]">
              <FolderGit2
                className="h-4 w-4 text-[var(--accent)]"
                aria-hidden="true"
              />
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={selectedNode.avatarUrl}
              alt={selectedNode.login}
              className="h-9 w-9 shrink-0 rounded-full border border-[var(--border)] object-cover"
            />
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[var(--card-foreground)]">
              {selectedNode.kind === "repository"
                ? selectedNode.nameWithOwner
                : `@${selectedNode.login}`}
            </p>
            <p className="text-xs capitalize text-[var(--muted-foreground)]">
              {selectedNode.kind}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--control)] hover:text-[var(--card-foreground)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {selectedNode.kind === "repository" ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted-foreground)]">
            <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--card)] px-2 py-0.5">
              <Star className="h-3 w-3 text-amber-400" aria-hidden="true" />
              {selectedNode.stars.toLocaleString()}
            </span>
            {selectedNode.primaryLanguage ? (
              <span className="inline-flex items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--card)] px-2 py-0.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor:
                      selectedNode.primaryLanguage.color ?? "var(--accent)",
                  }}
                />
                {selectedNode.primaryLanguage.name}
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--card)] px-2 py-0.5">
              <Users className="h-3 w-3" aria-hidden="true" />
              {selectedNode.collaboratorCount} collaborators
            </span>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
              Contribution breakdown
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {BREAKDOWN_LABELS.map(({ key, label }) => {
                const val = selectedNode.breakdown[key];
                if (val === 0) return null;
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between rounded border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-xs"
                  >
                    <span className="text-[var(--muted-foreground)]">
                      {label}
                    </span>
                    <span className="font-semibold text-[var(--card-foreground)]">
                      {val}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {selectedNode.collaborators.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
                Connected collaborators
              </p>
              <div className="flex flex-wrap gap-1.5">
                {selectedNode.collaborators.slice(0, 10).map((login) => (
                  <button
                    key={login}
                    type="button"
                    onClick={() => onSelectNodeById(`collab:${login}`)}
                    className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2.5 py-0.5 text-xs text-[var(--card-foreground)] hover:border-[var(--accent)] hover:bg-[var(--control)]"
                  >
                    @{login}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2 pt-1">
            <a
              href={selectedNode.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--card-foreground)] hover:bg-[var(--control)]"
            >
              View on GitHub
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
        </>
      ) : selectedNode.kind === "collaborator" ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded border border-[var(--border)] bg-[var(--card)] p-2.5">
              <p className="text-[11px] text-[var(--muted-foreground)]">
                Interactions
              </p>
              <p className="text-base font-bold text-[var(--card-foreground)]">
                {selectedNode.interactionCount}
              </p>
            </div>
            <div className="rounded border border-[var(--border)] bg-[var(--card)] p-2.5">
              <p className="text-[11px] text-[var(--muted-foreground)]">
                Shared repos
              </p>
              <p className="text-base font-bold text-[var(--card-foreground)]">
                {selectedNode.sharedRepoCount}
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
              Shared repositories
            </p>
            <div className="flex flex-wrap gap-1.5">
              {selectedNode.sharedRepos.map((repo) => (
                <button
                  key={repo}
                  type="button"
                  onClick={() => onSelectNodeById(`repo:${repo}`)}
                  className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-xs text-[var(--card-foreground)] hover:border-[var(--accent)] hover:bg-[var(--control)]"
                >
                  {repo}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <a
              href={selectedNode.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--card-foreground)] hover:bg-[var(--control)]"
            >
              GitHub profile
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            <Link
              href={`/u/${encodeURIComponent(selectedNode.login)}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--card-foreground)] hover:bg-[var(--control)]"
            >
              <User className="h-3 w-3" aria-hidden="true" />
              Player card
            </Link>
          </div>
        </>
      ) : (
        <>
          <div className="rounded border border-[var(--border)] bg-[var(--card)] p-3">
            <p className="text-xs text-[var(--muted-foreground)]">
              Tracked contributions in current view
            </p>
            <p className="mt-0.5 text-lg font-bold text-[var(--card-foreground)]">
              {selectedNode.totalContributions}
            </p>
          </div>
          <a
            href={selectedNode.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--card-foreground)] hover:bg-[var(--control)]"
          >
            GitHub profile
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </>
      )}

      {relatedEvents.length > 0 ? (
        <div className="space-y-1.5 border-t border-[var(--border)] pt-3">
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
            Recent activity
          </p>
          <ul className="space-y-1.5">
            {relatedEvents.map((ev) => (
              <li key={ev.id} className="text-xs">
                <a
                  href={ev.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-start gap-1.5 rounded p-1 text-[var(--card-foreground)] hover:bg-[var(--control)]"
                >
                  <GitPullRequest
                    className="mt-0.5 h-3 w-3 shrink-0 text-[var(--accent)]"
                    aria-hidden="true"
                  />
                  <span className="line-clamp-2">{ev.title}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </aside>
  );
}
