import { describe, expect, it } from "vitest";
import { parseResumeExport } from "@/lib/cv/cv-import";
import { contactItems } from "@/lib/cv/cv-export";
import type { ResumeContent } from "@/types/cv-types";

const resume: ResumeContent = {
  role: "AI Engineer",
  professionalSummary: "Summary",
  skillSummary: "Skills",
  bulletPoints: [],
  projectDescriptions: [],
  skills: [],
  generatedAt: "2026-12-25T00:00:00.000Z",
};

describe("parseResumeExport profile login", () => {
  it("accepts a normal GitHub login", () => {
    const content: ResumeContent = {
      ...resume,
      profile: {
        login: "octocat",
        name: "Octocat",
        email: null,
        location: null,
        website: null,
      },
    };

    expect(parseResumeExport(JSON.stringify(content))).toEqual(content);
  });

  it("normalizes a legacy partial profile", () => {
    const parsed = parseResumeExport(
      JSON.stringify({ ...resume, profile: { name: "Octocat" } })
    );

    expect(parsed.profile).toEqual({
      login: "",
      name: "Octocat",
      email: null,
      location: null,
      website: null,
    });
  });

  it("accepts a legacy résumé with no profile", () => {
    expect(parseResumeExport(JSON.stringify(resume))).toEqual(resume);
  });

  it.each(["dev\uD800", "\uDC00dev"])(
    "rejects a login containing a lone surrogate",
    (login) => {
      const text = JSON.stringify({ ...resume, profile: { login } });

      expect(() => parseResumeExport(text)).toThrow("Invalid DevTrack resume");
    }
  );

  it("preserves well-formed surrogate pairs and allows contact links", () => {
    const login = "dev\u{1F600}";
    const parsed = parseResumeExport(
      JSON.stringify({ ...resume, profile: { login } })
    );

    expect(parsed.profile?.login).toBe(login);
    expect(contactItems(parsed.profile)).toContainEqual({
      label: `github.com/${login}`,
      url: `https://github.com/${encodeURIComponent(login)}`,
    });
  });
});
