/**
 * Type definitions for the AI-Powered Contribution Intelligence
 * & Resume/CV Generator feature.
 */

/* ------------------------------------------------------------------ */
/*  Engineering Domains                                                */
/* ------------------------------------------------------------------ */

export type EngineeringDomain =
  | "Frontend"
  | "Backend"
  | "AI_ML"
  | "DevOps"
  | "DataScience"
  | "Security"
  | "Mobile"
  | "Systems"
  | "FullStack";

/* ------------------------------------------------------------------ */
/*  Target Job Roles                                                   */
/* ------------------------------------------------------------------ */

export type TargetRole =
  | "Machine Learning Engineer"
  | "Frontend Developer"
  | "Backend Developer"
  | "Full Stack Developer"
  | "DevOps Engineer"
  | "Data Analyst"
  | "Mobile Developer"
  | "Security Engineer"
  | string; // Allow custom roles

/* ------------------------------------------------------------------ */
/*  Raw GitHub Contribution Data                                       */
/* ------------------------------------------------------------------ */

export interface GitHubContributionData {
  user: {
    login: string;
    avatarUrl: string;
    bio: string | null;
  };
  repositories: RepositoryData[];
  contributionStats: ContributionStats;
  fetchedAt: string;
}

export interface RepositoryData {
  name: string;
  nameWithOwner: string;
  description: string | null;
  url: string;
  stargazerCount: number;
  forkCount: number;
  isForked: boolean;
  languages: string[];
  /** Share (0–1) of the repo's code in each language, from GitHub's
   *  linguist byte counts. Absent for data fetched before this was added. */
  languageShares?: Record<string, number>;
  topics: string[];
  /** At most 20 of the user's merged pull requests, newest first. */
  pullRequests: PullRequestData[];
  /** How many they have in all. Optional for older cached data. */
  mergedPRCount?: number;
  commits: CommitData[];
  /**
   * Total commits on the default branch. Commits carry no line stats (GitHub
   * times out computing them in bulk), so this is the size signal for
   * repositories without merged pull requests. Optional for older cached data.
   */
  commitCount?: number;
}

export interface PullRequestData {
  title: string;
  body: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  labels: string[];
  state: "MERGED" | "OPEN" | "CLOSED";
  mergedAt: string | null;
  createdAt: string;
}

export interface CommitData {
  message: string;
  committedDate: string;
  additions: number;
  deletions: number;
}

export interface ContributionStats {
  totalCommitContributions: number;
  totalPullRequestContributions: number;
  totalIssueContributions: number;
  totalPullRequestReviewContributions: number;
  totalContributions: number;
}

/* ------------------------------------------------------------------ */
/*  Contribution Classification                                        */
/* ------------------------------------------------------------------ */

export interface TechStack {
  languages: TechItem[];
  frameworks: TechItem[];
  tools: TechItem[];
}

export interface TechItem {
  name: string;
  confidence: "high" | "medium" | "low";
  source: "language" | "topic" | "file_path" | "pr_content" | "commit_message";
  occurrences: number;
}

export interface DomainScore {
  domain: EngineeringDomain;
  score: number; // 0-100
  evidence: string[];
}

export interface ContributionClassification {
  techStack: TechStack;
  domains: DomainScore[];
  primaryDomain: EngineeringDomain;
  repositoryAnalyses: RepositoryAnalysis[];
  contributionScores: ContributionScores;
  generatedAt: string;
}

export interface RepositoryAnalysis {
  name: string;
  nameWithOwner: string;
  url: string;
  description: string | null;
  detectedDomains: EngineeringDomain[];
  languages: string[];
  topics: string[];
  /** Technologies detected from this repository's own evidence. Optional: analyses cached before this field existed lack it. */
  technologies?: string[];
  complexity: "low" | "medium" | "high";
  prsMerged: number;
  totalAdditions: number;
  totalDeletions: number;
  /** The line totals cover only some of `prsMerged`, so they are a minimum. */
  partialLines?: boolean;
  relevanceByRole: Record<string, number>; // role -> 0-100 score
  /** Bounded summaries of merged PR titles and commit subjects for grounding. */
  contributionHighlights?: string[];
}

export interface ContributionScores {
  totalPRsMerged: number;
  totalCommits: number;
  totalAdditions: number;
  totalDeletions: number;
  totalReposContributed: number;
  totalIssues: number;
  totalReviews: number;
  avgPRSize: number;
  topLanguages: string[];
}

/* ------------------------------------------------------------------ */
/*  Resume / CV Content                                                */
/* ------------------------------------------------------------------ */

/** Contact header for exported resumes, taken from the GitHub profile. */
export interface ResumeProfile {
  name: string | null;
  login: string;
  email: string | null;
  location: string | null;
  website: string | null;
}

export interface ResumeContent {
  role: TargetRole;
  profile?: ResumeProfile;
  professionalSummary: string;
  bulletPoints: ResumeBulletPoint[];
  projectDescriptions: ProjectDescription[];
  skillSummary: string;
  skills: SkillCategory[];
  generatedAt: string;
  source?: "ai" | "fallback";
}

export interface ResumeBulletPoint {
  text: string;
  repository: string;
  confidence: number; // 0-100
  technologies: string[];
}

export interface ProjectDescription {
  name: string;
  nameWithOwner: string;
  url: string;
  description: string;
  highlights: string[];
  technologies: string[];
}

export interface SkillCategory {
  category: string;
  skills: string[];
}

/* ------------------------------------------------------------------ */
/*  Export Formats                                                      */
/* ------------------------------------------------------------------ */

export type ExportFormat = "pdf" | "markdown" | "json";

/* ------------------------------------------------------------------ */
/*  API Request / Response Types                                       */
/* ------------------------------------------------------------------ */

export interface CVAnalyzeResponse {
  analysis: ContributionClassification;
  cached: boolean;
}

export interface CVGenerateRequest {
  role: TargetRole;
  /** Skip the 24 h cache and draft fresh content. */
  regenerate?: boolean;
  /** Client copy of the analysis, used only when the server cache is empty. */
  analysis?: ContributionClassification;
}

export interface CVGenerateResponse {
  content: ResumeContent;
  cached: boolean;
}

export interface CVExportRequest {
  format: ExportFormat;
  content: ResumeContent;
}

/* ------------------------------------------------------------------ */
/*  UI State Types                                                     */
/* ------------------------------------------------------------------ */

export type CVFlowStep =
  "idle" | "analyzing" | "analyzed" | "generating" | "generated" | "exporting";

export interface CVPageState {
  step: CVFlowStep;
  analysis: ContributionClassification | null;
  selectedRole: TargetRole | null;
  resumeContent: ResumeContent | null;
  error: string | null;
}
