import type { ResumeContent } from "@/types/cv-types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

function isProjectUrl(value: unknown): boolean {
  if (value === "") return true;
  if (typeof value !== "string") return false;
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

function isResumeContent(value: unknown): value is ResumeContent {
  if (!isRecord(value)) return false;
  const { profile, bulletPoints, projectDescriptions, skills } = value;

  return (
    typeof value.role === "string" &&
    value.role.trim().length > 0 &&
    typeof value.professionalSummary === "string" &&
    typeof value.skillSummary === "string" &&
    typeof value.generatedAt === "string" &&
    (profile === undefined ||
      (isRecord(profile) &&
        typeof profile.login === "string" &&
        profile.login.isWellFormed() &&
        ["name", "email", "location", "website"].every(
          (key) => profile[key] === null || typeof profile[key] === "string"
        ))) &&
    Array.isArray(bulletPoints) &&
    bulletPoints.every(
      (bullet) =>
        isRecord(bullet) &&
        typeof bullet.text === "string" &&
        typeof bullet.repository === "string" &&
        typeof bullet.confidence === "number" &&
        Number.isFinite(bullet.confidence) &&
        isStringArray(bullet.technologies)
    ) &&
    Array.isArray(projectDescriptions) &&
    projectDescriptions.every(
      (project) =>
        isRecord(project) &&
        typeof project.name === "string" &&
        typeof project.nameWithOwner === "string" &&
        isProjectUrl(project.url) &&
        typeof project.description === "string" &&
        isStringArray(project.highlights) &&
        isStringArray(project.technologies)
    ) &&
    Array.isArray(skills) &&
    skills.every(
      (category) =>
        isRecord(category) &&
        typeof category.category === "string" &&
        isStringArray(category.skills)
    )
  );
}

export function parseResumeExport(text: string): ResumeContent {
  const content: unknown = JSON.parse(text);

  if (isRecord(content) && isRecord(content.profile)) {
    const profile = content.profile;
    content.profile = {
      ...profile,
      login: profile.login ?? "",
      name: profile.name ?? null,
      email: profile.email ?? null,
      location: profile.location ?? null,
      website: profile.website ?? null,
    };
  }

  if (!isResumeContent(content)) throw new Error("Invalid DevTrack resume");
  return content;
}
