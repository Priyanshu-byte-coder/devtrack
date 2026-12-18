export type ImpactTimeRange = "30d" | "90d" | "180d" | "365d";

export type ImpactContributionType =
  "all" | "pr" | "merged_pr" | "review" | "issue" | "commit";

export type ImpactActivityType = Exclude<ImpactContributionType, "all">;

export const IMPACT_TIME_RANGE_DAYS: Record<ImpactTimeRange, number> = {
  "30d": 30,
  "90d": 90,
  "180d": 180,
  "365d": 365,
};

export interface ImpactRepoMeta {
  nameWithOwner: string;
  url: string;
  stars: number;
  primaryLanguage: { name: string; color: string | null } | null;
  isPrivate: boolean;
  ownerLogin: string;
}

export interface ImpactCollaboratorMeta {
  login: string;
  avatarUrl: string;
  url: string;
}

export interface ImpactActivityEvent {
  id: string;
  type: ImpactActivityType;
  occurredAt: string;
  repo: string;
  collaborator: string | null;
  title: string;
  url: string;
  count?: number;
}

export interface ImpactDeveloperProfile {
  login: string;
  name: string | null;
  avatarUrl: string;
  url: string;
}

export interface ImpactMapDataset {
  developer: ImpactDeveloperProfile;
  repositories: Record<string, ImpactRepoMeta>;
  collaborators: Record<string, ImpactCollaboratorMeta>;
  events: ImpactActivityEvent[];
  fetchedAt: string;
  partial: boolean;
  note?: string;
}

export interface ImpactFilters {
  repository: string;
  collaborator: string;
  contributionType: ImpactContributionType;
  timeRange: ImpactTimeRange;
}

export const DEFAULT_IMPACT_FILTERS: ImpactFilters = {
  repository: "all",
  collaborator: "all",
  contributionType: "all",
  timeRange: "90d",
};

export type ContributionBreakdown = Record<ImpactActivityType, number>;

export function emptyBreakdown(): ContributionBreakdown {
  return {
    pr: 0,
    merged_pr: 0,
    review: 0,
    issue: 0,
    commit: 0,
  };
}

export interface ImpactDeveloperNode {
  id: string;
  kind: "developer";
  label: string;
  login: string;
  name: string | null;
  avatarUrl: string;
  url: string;
  totalContributions: number;
}

export interface ImpactRepositoryNode {
  id: string;
  kind: "repository";
  label: string;
  nameWithOwner: string;
  url: string;
  stars: number;
  primaryLanguage: { name: string; color: string | null } | null;
  isPrivate: boolean;
  contributionCount: number;
  breakdown: ContributionBreakdown;
  collaboratorCount: number;
  collaborators: string[];
}

export interface ImpactCollaboratorNode {
  id: string;
  kind: "collaborator";
  label: string;
  login: string;
  avatarUrl: string;
  url: string;
  interactionCount: number;
  sharedRepoCount: number;
  sharedRepos: string[];
  breakdown: ContributionBreakdown;
}

export type ImpactNode =
  ImpactDeveloperNode | ImpactRepositoryNode | ImpactCollaboratorNode;

export type ImpactEdgeKind =
  "developer_repo" | "collaborator_repo" | "developer_collaborator";

export interface ImpactEdge {
  id: string;
  source: string;
  target: string;
  kind: ImpactEdgeKind;
  weight: number;
  breakdown: ContributionBreakdown;
  sharedRepos?: string[];
}

export interface ImpactSummary {
  totalRepositories: number;
  uniqueCollaborators: number;
  totalContributions: number;
  mostActiveRepository: {
    nameWithOwner: string;
    count: number;
    url: string;
  } | null;
  mostFrequentCollaboration: {
    login: string;
    count: number;
    sharedRepos: number;
    avatarUrl: string;
    url: string;
  } | null;
}

export interface ImpactGraphResult {
  nodes: ImpactNode[];
  edges: ImpactEdge[];
  summary: ImpactSummary;
  filteredEvents: ImpactActivityEvent[];
  availableRepositories: Array<{ nameWithOwner: string; count: number }>;
  availableCollaborators: Array<{ login: string; count: number }>;
}

export interface NodePosition {
  x: number;
  y: number;
}

function matchesContributionType(
  eventType: ImpactActivityType,
  filterType: ImpactContributionType
): boolean {
  if (filterType === "all") return true;
  if (filterType === "pr") {
    return eventType === "pr" || eventType === "merged_pr";
  }
  return eventType === filterType;
}

export function isBotLogin(login: string): boolean {
  const lower = login.toLowerCase();
  return (
    lower.endsWith("[bot]") ||
    lower === "dependabot" ||
    lower === "renovate" ||
    lower === "ghost"
  );
}

/**
 * Pure graph builder: transforms raw GitHub contribution events into nodes,
 * edges, summary metrics, and filter options.
 */
export function buildImpactGraph(
  dataset: ImpactMapDataset,
  filters: ImpactFilters,
  now: Date = new Date()
): ImpactGraphResult {
  const cutoffMs =
    now.getTime() - IMPACT_TIME_RANGE_DAYS[filters.timeRange] * 86_400_000;

  const timeScopedEvents = dataset.events.filter((event) => {
    const ts = Date.parse(event.occurredAt);
    return Number.isFinite(ts) ? ts >= cutoffMs : true;
  });

  // Compute available filter options from the time-scoped dataset
  const repoOptionCounts = new Map<string, number>();
  const collabOptionCounts = new Map<string, number>();
  for (const event of timeScopedEvents) {
    const weight = event.count ?? 1;
    repoOptionCounts.set(
      event.repo,
      (repoOptionCounts.get(event.repo) ?? 0) + weight
    );
    if (event.collaborator) {
      collabOptionCounts.set(
        event.collaborator,
        (collabOptionCounts.get(event.collaborator) ?? 0) + weight
      );
    }
  }

  const availableRepositories = Array.from(repoOptionCounts.entries())
    .map(([nameWithOwner, count]) => ({ nameWithOwner, count }))
    .sort(
      (a, b) =>
        b.count - a.count || a.nameWithOwner.localeCompare(b.nameWithOwner)
    );

  const availableCollaborators = Array.from(collabOptionCounts.entries())
    .map(([login, count]) => ({ login, count }))
    .sort((a, b) => b.count - a.count || a.login.localeCompare(b.login));

  // Apply all active filters
  const filteredEvents = timeScopedEvents.filter((event) => {
    if (!matchesContributionType(event.type, filters.contributionType)) {
      return false;
    }
    if (filters.repository !== "all" && event.repo !== filters.repository) {
      return false;
    }
    if (
      filters.collaborator !== "all" &&
      event.collaborator !== filters.collaborator
    ) {
      return false;
    }
    return true;
  });

  const devId = `dev:${dataset.developer.login}`;
  let totalContributions = 0;

  const repoAgg = new Map<
    string,
    {
      count: number;
      breakdown: ContributionBreakdown;
      collaborators: Set<string>;
      seenEventKeys: Set<string>;
    }
  >();

  const collabAgg = new Map<
    string,
    {
      count: number;
      breakdown: ContributionBreakdown;
      repos: Set<string>;
      directCount: number;
      directBreakdown: ContributionBreakdown;
    }
  >();

  const collabRepoEdges = new Map<
    string,
    {
      repo: string;
      collaborator: string;
      weight: number;
      breakdown: ContributionBreakdown;
    }
  >();

  for (const event of filteredEvents) {
    const weight = Math.max(1, event.count ?? 1);
    // Avoid double-counting the same underlying PR/issue when multiple collaborators are listed
    const dedupeKey = `${event.type}:${event.url}:${event.repo}`;

    let repoEntry = repoAgg.get(event.repo);
    if (!repoEntry) {
      repoEntry = {
        count: 0,
        breakdown: emptyBreakdown(),
        collaborators: new Set<string>(),
        seenEventKeys: new Set<string>(),
      };
      repoAgg.set(event.repo, repoEntry);
    }

    if (!repoEntry.seenEventKeys.has(dedupeKey)) {
      repoEntry.seenEventKeys.add(dedupeKey);
      repoEntry.count += weight;
      repoEntry.breakdown[event.type] += weight;
      totalContributions += weight;
    }

    if (event.collaborator) {
      repoEntry.collaborators.add(event.collaborator);

      let collabEntry = collabAgg.get(event.collaborator);
      if (!collabEntry) {
        collabEntry = {
          count: 0,
          breakdown: emptyBreakdown(),
          repos: new Set<string>(),
          directCount: 0,
          directBreakdown: emptyBreakdown(),
        };
        collabAgg.set(event.collaborator, collabEntry);
      }

      collabEntry.count += 1;
      collabEntry.breakdown[event.type] += 1;
      collabEntry.repos.add(event.repo);

      // PRs, merged PRs, reviews, and issues represent direct collaboration
      if (event.type !== "commit") {
        collabEntry.directCount += 1;
        collabEntry.directBreakdown[event.type] += 1;
      }

      const edgeKey = `${event.collaborator}::${event.repo}`;
      let crEdge = collabRepoEdges.get(edgeKey);
      if (!crEdge) {
        crEdge = {
          repo: event.repo,
          collaborator: event.collaborator,
          weight: 0,
          breakdown: emptyBreakdown(),
        };
        collabRepoEdges.set(edgeKey, crEdge);
      }
      crEdge.weight += 1;
      crEdge.breakdown[event.type] += 1;
    }
  }

  const nodes: ImpactNode[] = [];
  const edges: ImpactEdge[] = [];

  if (filteredEvents.length > 0) {
    nodes.push({
      id: devId,
      kind: "developer",
      label: dataset.developer.login,
      login: dataset.developer.login,
      name: dataset.developer.name,
      avatarUrl: dataset.developer.avatarUrl,
      url: dataset.developer.url,
      totalContributions,
    });
  }

  const repoEntries = Array.from(repoAgg.entries()).sort(
    (a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0])
  );

  for (const [nameWithOwner, agg] of repoEntries) {
    const meta = dataset.repositories[nameWithOwner];
    const repoNodeId = `repo:${nameWithOwner}`;
    const collaborators = Array.from(agg.collaborators).sort();

    nodes.push({
      id: repoNodeId,
      kind: "repository",
      label: nameWithOwner.split("/")[1] ?? nameWithOwner,
      nameWithOwner,
      url: meta?.url ?? `https://github.com/${nameWithOwner}`,
      stars: meta?.stars ?? 0,
      primaryLanguage: meta?.primaryLanguage ?? null,
      isPrivate: meta?.isPrivate ?? false,
      contributionCount: agg.count,
      breakdown: agg.breakdown,
      collaboratorCount: collaborators.length,
      collaborators,
    });

    edges.push({
      id: `edge:${devId}->${repoNodeId}`,
      source: devId,
      target: repoNodeId,
      kind: "developer_repo",
      weight: agg.count,
      breakdown: agg.breakdown,
    });
  }

  const collabEntries = Array.from(collabAgg.entries()).sort(
    (a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0])
  );

  for (const [login, agg] of collabEntries) {
    const meta = dataset.collaborators[login];
    const collabNodeId = `collab:${login}`;
    const sharedRepos = Array.from(agg.repos).sort();

    nodes.push({
      id: collabNodeId,
      kind: "collaborator",
      label: `@${login}`,
      login,
      avatarUrl:
        meta?.avatarUrl ??
        `https://avatars.githubusercontent.com/${encodeURIComponent(login)}`,
      url: meta?.url ?? `https://github.com/${encodeURIComponent(login)}`,
      interactionCount: agg.count,
      sharedRepoCount: sharedRepos.length,
      sharedRepos,
      breakdown: agg.breakdown,
    });

    if (agg.directCount > 0) {
      edges.push({
        id: `edge:${devId}->${collabNodeId}`,
        source: devId,
        target: collabNodeId,
        kind: "developer_collaborator",
        weight: agg.directCount,
        breakdown: agg.directBreakdown,
        sharedRepos,
      });
    }
  }

  for (const cr of collabRepoEdges.values()) {
    const collabNodeId = `collab:${cr.collaborator}`;
    const repoNodeId = `repo:${cr.repo}`;
    edges.push({
      id: `edge:${collabNodeId}->${repoNodeId}`,
      source: collabNodeId,
      target: repoNodeId,
      kind: "collaborator_repo",
      weight: cr.weight,
      breakdown: cr.breakdown,
    });
  }

  const topRepoEntry = repoEntries[0];
  const topCollabEntry = collabEntries[0];
  const topCollabMeta = topCollabEntry
    ? dataset.collaborators[topCollabEntry[0]]
    : undefined;

  const summary: ImpactSummary = {
    totalRepositories: repoEntries.length,
    uniqueCollaborators: collabEntries.length,
    totalContributions,
    mostActiveRepository: topRepoEntry
      ? {
          nameWithOwner: topRepoEntry[0],
          count: topRepoEntry[1].count,
          url:
            dataset.repositories[topRepoEntry[0]]?.url ??
            `https://github.com/${topRepoEntry[0]}`,
        }
      : null,
    mostFrequentCollaboration: topCollabEntry
      ? {
          login: topCollabEntry[0],
          count: topCollabEntry[1].count,
          sharedRepos: topCollabEntry[1].repos.size,
          avatarUrl:
            topCollabMeta?.avatarUrl ??
            `https://avatars.githubusercontent.com/${encodeURIComponent(topCollabEntry[0])}`,
          url:
            topCollabMeta?.url ??
            `https://github.com/${encodeURIComponent(topCollabEntry[0])}`,
        }
      : null,
  };

  return {
    nodes,
    edges,
    summary,
    filteredEvents,
    availableRepositories,
    availableCollaborators,
  };
}

/**
 * Deterministic radial + force-repulsion layout for the Impact Map graph.
 * Keeps the developer centered, repositories in an inner ring, and
 * collaborators clustered near their connected repositories.
 */
export function computeImpactLayout(
  nodes: ImpactNode[],
  edges: ImpactEdge[],
  width = 860,
  height = 540
): Record<string, NodePosition> {
  const positions: Record<string, NodePosition> = {};
  if (nodes.length === 0) return positions;

  const cx = width / 2;
  const cy = height / 2;

  const devNodes = nodes.filter((n) => n.kind === "developer");
  const repoNodes = nodes.filter((n) => n.kind === "repository");
  const collabNodes = nodes.filter((n) => n.kind === "collaborator");

  for (const dev of devNodes) {
    positions[dev.id] = { x: cx, y: cy };
  }

  const innerRadius = Math.min(width, height) * 0.27;
  repoNodes.forEach((repo, index) => {
    const angle =
      (index / Math.max(1, repoNodes.length)) * Math.PI * 2 - Math.PI / 2;
    positions[repo.id] = {
      x: cx + Math.cos(angle) * innerRadius,
      y: cy + Math.sin(angle) * innerRadius,
    };
  });

  const outerRadius = Math.min(width, height) * 0.42;
  collabNodes.forEach((collab, index) => {
    const connectedRepos = edges
      .filter((e) => e.source === collab.id && e.kind === "collaborator_repo")
      .map((e) => positions[e.target])
      .filter((p): p is NodePosition => Boolean(p));

    if (connectedRepos.length > 0) {
      const avgX =
        connectedRepos.reduce((sum, p) => sum + p.x, 0) / connectedRepos.length;
      const avgY =
        connectedRepos.reduce((sum, p) => sum + p.y, 0) / connectedRepos.length;
      const dx = avgX - cx;
      const dy = avgY - cy;
      const baseAngle = Math.atan2(dy, dx);
      const jitter = ((index % 5) - 2) * 0.16;
      const angle = baseAngle + jitter;
      positions[collab.id] = {
        x: cx + Math.cos(angle) * outerRadius,
        y: cy + Math.sin(angle) * outerRadius,
      };
    } else {
      const angle =
        (index / Math.max(1, collabNodes.length)) * Math.PI * 2 - Math.PI / 3;
      positions[collab.id] = {
        x: cx + Math.cos(angle) * outerRadius,
        y: cy + Math.sin(angle) * outerRadius,
      };
    }
  });

  // Light collision-avoidance pass for non-developer nodes
  const movable = nodes.filter((n) => n.kind !== "developer");
  const minSpacing = 62;
  const padding = 44;

  for (let iter = 0; iter < 40; iter++) {
    for (let i = 0; i < movable.length; i++) {
      const a = positions[movable[i].id];
      for (let j = i + 1; j < movable.length; j++) {
        const b = positions[movable[j].id];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        if (dist < minSpacing) {
          const push = (minSpacing - dist) * 0.35;
          const ux = dx / dist;
          const uy = dy / dist;
          a.x -= ux * push;
          a.y -= uy * push;
          b.x += ux * push;
          b.y += uy * push;
        }
      }
      // Keep inside viewport bounds
      a.x = Math.max(padding, Math.min(width - padding, a.x));
      a.y = Math.max(padding, Math.min(height - padding, a.y));
    }
  }

  return positions;
}

/**
 * Merges multiple ImpactMapDatasets (e.g., from linked GitHub accounts).
 */
export function mergeImpactDatasets(
  datasets: ImpactMapDataset[]
): ImpactMapDataset {
  if (datasets.length === 0) {
    throw new Error("Cannot merge empty impact datasets");
  }
  if (datasets.length === 1) return datasets[0];

  const primary = datasets[0];
  const repositories: Record<string, ImpactRepoMeta> = {};
  const collaborators: Record<string, ImpactCollaboratorMeta> = {};
  const eventMap = new Map<string, ImpactActivityEvent>();
  let partial = false;
  const notes: string[] = [];

  for (const ds of datasets) {
    if (ds.partial) partial = true;
    if (ds.note) notes.push(ds.note);
    Object.assign(repositories, ds.repositories);
    Object.assign(collaborators, ds.collaborators);
    for (const ev of ds.events) {
      if (!eventMap.has(ev.id)) {
        eventMap.set(ev.id, ev);
      }
    }
  }

  return {
    developer: primary.developer,
    repositories,
    collaborators,
    events: Array.from(eventMap.values()).sort((a, b) =>
      b.occurredAt.localeCompare(a.occurredAt)
    ),
    fetchedAt: primary.fetchedAt,
    partial,
    note: notes.length > 0 ? notes[0] : undefined,
  };
}
