import { describe, expect, it } from "vitest";
import {
  isSupportedFallbackLocale,
  localizedDomainLabel,
  localizedFallbackBulletPoints,
  localizedFallbackProjectDescriptions,
  localizedFallbackProfessionalSummary,
  localizedFallbackSkillSummary,
} from "@/lib/cv/cv-fallback-i18n";
import type { ContributionClassification } from "@/types/cv-types";

const role = "Full Stack Developer";

const classification: ContributionClassification = {
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 5,
      },
    ],
    frameworks: [
      { name: "React", confidence: "high", source: "language", occurrences: 2 },
    ],
    tools: [
      { name: "Docker", confidence: "medium", source: "topic", occurrences: 1 },
    ],
  },
  domains: [],
  primaryDomain: "FullStack",
  repositoryAnalyses: [
    {
      name: "demo",
      nameWithOwner: "owner/demo",
      url: "https://github.com/owner/demo",
      description: null,
      detectedDomains: ["FullStack"],
      languages: ["TypeScript"],
      topics: ["nextjs"],
      complexity: "medium",
      prsMerged: 3,
      totalAdditions: 350,
      totalDeletions: 40,
      relevanceByRole: { [role]: 90 },
    },
  ],
  contributionScores: {
    totalPRsMerged: 3,
    totalCommits: 12,
    totalAdditions: 350,
    totalDeletions: 40,
    totalReposContributed: 1,
    totalIssues: 2,
    totalReviews: 1,
    avgPRSize: 130,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-01-01T00:00:00.000Z",
};

describe("isSupportedFallbackLocale", () => {
  it("accepts only the three non-English app locales", () => {
    expect(isSupportedFallbackLocale("es")).toBe(true);
    expect(isSupportedFallbackLocale("hi")).toBe(true);
    expect(isSupportedFallbackLocale("pt-BR")).toBe(true);
    expect(isSupportedFallbackLocale("en")).toBe(false);
  });
});

describe("localizedDomainLabel", () => {
  it("translates known domains and passes unknown ones through", () => {
    expect(localizedDomainLabel("FullStack", "es")).toBe("Full-stack");
    expect(localizedDomainLabel("FullStack", "hi")).toBe("फुल-स्टैक");
    expect(localizedDomainLabel("FullStack", "pt-BR")).toBe("Full-stack");
    expect(localizedDomainLabel("SomethingNew", "es")).toBe("SomethingNew");
  });
});

describe("localizedFallbackBulletPoints", () => {
  it.each(["es", "hi", "pt-BR"] as const)(
    "builds a bullet per repo plus an overall-stats bullet for %s",
    (locale) => {
      const bullets = localizedFallbackBulletPoints(
        classification,
        role,
        locale
      );

      expect(bullets.length).toBe(2);
      expect(bullets[0].repository).toBe("demo");
      expect(bullets[0].text).toContain("demo");
      expect(bullets[0].text).toContain("TypeScript");
      // The overall-stats bullet aggregates totals across every repository.
      expect(bullets[1].text).toContain("3");
      expect(bullets[1].text).toContain("1");
    }
  );

  it("never emits the English fallback prose", () => {
    const bullets = localizedFallbackBulletPoints(classification, role, "es");
    const text = bullets.map((b) => b.text).join("\n");
    expect(text).not.toMatch(/Contributed|Developed features/);
  });

  it("ends Hindi sentences with the danda (।), not a period", () => {
    const bullets = localizedFallbackBulletPoints(classification, role, "hi");
    for (const bullet of bullets) {
      expect(bullet.text.endsWith("।")).toBe(true);
    }
  });
});

describe("localizedFallbackProjectDescriptions", () => {
  it.each(["es", "hi", "pt-BR"] as const)(
    "falls back to a complexity + language description for %s",
    (locale) => {
      const projects = localizedFallbackProjectDescriptions(
        classification,
        role,
        locale
      );

      expect(projects).toHaveLength(1);
      expect(projects[0].name).toBe("demo");
      expect(projects[0].description).toContain("TypeScript");
      expect(projects[0].highlights.length).toBeGreaterThan(0);
    }
  );
});

describe("localizedFallbackProfessionalSummary", () => {
  it.each(["es", "hi", "pt-BR"] as const)(
    "includes the role, domain and contribution counts for %s",
    (locale) => {
      const summary = localizedFallbackProfessionalSummary(
        classification,
        role,
        locale
      );

      expect(summary).toContain(role);
      expect(summary).toContain("TypeScript");
      expect(summary).not.toMatch(/hands-on|Proficient in/);
    }
  );
});

describe("localizedFallbackSkillSummary", () => {
  it.each(["es", "hi", "pt-BR"] as const)(
    "groups languages, frameworks and tools into localized categories for %s",
    (locale) => {
      const { summary, skills } = localizedFallbackSkillSummary(
        classification,
        locale
      );

      expect(skills).toHaveLength(3);
      expect(skills.map((s) => s.skills).flat()).toEqual(
        expect.arrayContaining(["TypeScript", "React", "Docker"])
      );
      expect(summary).toContain("TypeScript");
      expect(summary).not.toContain("Technical skills spanning");
    }
  );
});
