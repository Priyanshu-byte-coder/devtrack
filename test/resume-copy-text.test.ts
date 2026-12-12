import { describe, it, expect } from "vitest";
import { resumeAsText } from "../src/components/career-intelligence/ExportPanel";
import type { ResumeContent } from "../src/types/cv-types";

describe("resumeAsText", () => {
  it("includes contact details", () => {
    const content = {
      role: "AI Engineer",
      professionalSummary: "Summary",
      skills: [],
      bulletPoints: [],
      projectDescriptions: [],
      profile: {
        name: "Test User",
        login: "testuser",
        email: "test@example.com",
      },
    } as unknown as ResumeContent;

    const text = resumeAsText(content, (key) => key);

    expect(text).toContain("test@example.com");
    expect(text).toContain("github.com/testuser");
  });
});
