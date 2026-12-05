/**
 * Type definitions for JD-Matched Career Intelligence & Verifiable Evidence Engine.
 *
 * Separates deterministic GitHub evidence matching from LLM synthesis and
 * tracks grounding verification metadata so the UI can prove every claim.
 */

import type {
  ContributionClassification,
  EngineeringDomain,
  ResumeBulletPoint,
} from "@/types/cv-types";

/* ------------------------------------------------------------------ */
/*  Job Description Extraction                                         */
/* ------------------------------------------------------------------ */

export type RequirementCategory =
  "language" | "framework" | "tool" | "domain" | "practice";

export type RequirementPriority = "must" | "nice";

export interface JobRequirement {
  /** Stable identifier within a match run (e.g. "req-1"). */
  id: string;
  /** Concise requirement name (e.g. "TypeScript", "LLM APIs"). */
  label: string;
  category: RequirementCategory;
  priority: RequirementPriority;
  /** Canonical search terms used by the deterministic evidence matcher. */
  keywords: string[];
}

export interface ExtractedJobSpec {
  roleTitle: string;
  seniority: "intern" | "junior" | "mid" | "senior" | "unspecified";
  requirements: JobRequirement[];
  extractionSource: "ai" | "deterministic";
}

/* ------------------------------------------------------------------ */
/*  Deterministic Evidence Matching                                    */
/* ------------------------------------------------------------------ */

export type MatchStatus = "proven" | "partial" | "gap";

export interface RepoEvidenceRef {
  name: string;
  nameWithOwner: string;
  url: string;
  reason: string;
  prsMerged: number;
  totalAdditions: number;
}

export interface RequirementMatch {
  requirement: JobRequirement;
  status: MatchStatus;
  /** 0-100 deterministic confidence score for this requirement. */
  confidence: number;
  /** Short factual explanation derived strictly from GitHub signals. */
  explanation: string;
  /** Concrete repositories proving or partially supporting this requirement. */
  evidenceRepos: RepoEvidenceRef[];
  /** Verified tech names from the user's footprint that matched. */
  matchedTech: string[];
}

export interface RankedRepositoryMatch {
  name: string;
  nameWithOwner: string;
  url: string;
  description: string | null;
  relevanceScore: number;
  matchedRequirementIds: string[];
  languages: string[];
  prsMerged: number;
  totalAdditions: number;
  complexity: "low" | "medium" | "high";
}

export type FitBand = "strong" | "promising" | "stretch" | "early";

export interface JobMatchSummary {
  fitScore: number; // 0-100
  fitBand: FitBand;
  provenCount: number;
  partialCount: number;
  gapCount: number;
  mustHaveProven: number;
  mustHaveTotal: number;
}

export interface DeterministicJobMatch {
  jobSpec: ExtractedJobSpec;
  summary: JobMatchSummary;
  requirementMatches: RequirementMatch[];
  rankedRepos: RankedRepositoryMatch[];
  primaryDomain: EngineeringDomain;
}

/* ------------------------------------------------------------------ */
/*  Grounded Synthesis & Faithfulness Verification                     */
/* ------------------------------------------------------------------ */

export interface VerifiedTailoredBullet extends ResumeBulletPoint {
  repositoryUrl: string | null;
  requirementIds: string[];
}

export type GapQuestEffort = "quick-pr" | "weekend-build" | "multi-day";

export interface GapClosureQuest {
  requirementId: string;
  requirementLabel: string;
  title: string;
  action: string;
  suggestedRepo: string | null;
  effort: GapQuestEffort;
}

export interface GroundingAudit {
  /** Whether the synthesized prose came from AI (verified) or deterministic templates. */
  source: "ai" | "fallback";
  /** True when every returned bullet, repo, tech tag, and number passed verification. */
  verified: boolean;
  checkedBullets: number;
  keptBullets: number;
  rejectedBullets: number;
  ungroundedNumbersBlocked: number;
  inventedTechStripped: number;
  fallbackReason?: string;
}

export interface JobMatchResult {
  jobSpec: ExtractedJobSpec;
  summary: JobMatchSummary;
  requirementMatches: RequirementMatch[];
  rankedRepos: RankedRepositoryMatch[];
  tailoredBullets: VerifiedTailoredBullet[];
  gapQuests: GapClosureQuest[];
  applicationPitch: string;
  verification: GroundingAudit;
  generatedAt: string;
}

/* ------------------------------------------------------------------ */
/*  API Request / Response Contracts                                   */
/* ------------------------------------------------------------------ */

export interface CVJobMatchRequest {
  jobDescription: string;
  /** Skip cached match for this JD fingerprint. */
  regenerate?: boolean;
  /** Client copy of analysis used only if server cache is empty (mirrors /api/cv/generate). */
  analysis?: ContributionClassification;
}

export interface CVJobMatchResponse {
  result: JobMatchResult;
  cached: boolean;
}
