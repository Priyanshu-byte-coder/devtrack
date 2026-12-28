import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/cv/export/route";

// Only the session is faked. `@/lib/cv/cv-export` is deliberately NOT mocked,
// so these tests run the real Markdown and PDF exporters (JSON is built by the
// route itself). api-cv-export-route.test.ts mocks them to test the route alone.
vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn(async () => ({
    githubId: "gh-123",
    githubLogin: "dev",
    user: { name: "Dev Example", email: "dev@example.com" },
  })),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

const FORMATS = ["json", "markdown", "pdf"] as const;

const completeResume = {
  role: "Full Stack Developer",
  professionalSummary: "Full-stack developer who ships APIs.",
  skillSummary: "TypeScript, Next.js",
  generatedAt: "2026-12-01T00:00:00.000Z",
  source: "ai",
  bulletPoints: [
    {
      text: "Built the export API",
      repository: "dev/api-server",
      confidence: 90,
      technologies: ["TypeScript"],
    },
  ],
  projectDescriptions: [
    {
      name: "api-server",
      nameWithOwner: "dev/api-server",
      url: "https://github.com/dev/api-server",
      description: "REST API for resumes.",
      highlights: ["Cut p95 latency by 40%"],
      technologies: ["TypeScript", "Next.js"],
    },
    {
      name: "unsafe",
      nameWithOwner: "dev/unsafe",
      url: "javascript:alert(1)",
      description: "No link.",
      highlights: [],
      technologies: [],
    },
  ],
  skills: [{ category: "Languages", skills: ["TypeScript", "Python"] }],
  profile: {
    name: "Dev Example",
    login: "dev",
    email: "dev@example.com",
    location: "Pune",
    website: "ada.dev",
  },
};

// Older resumes: no profile, summary, bullets or projects, and a skill
// category without its skills.
const legacyResume = {
  role: "Backend Developer",
  skills: [{ category: "Languages" }],
};

async function exportResume(format: string, content: unknown) {
  return POST(
    new NextRequest("http://localhost/api/cv/export", {
      method: "POST",
      body: JSON.stringify({ format, content }),
    })
  );
}

async function pdfBytes(res: Response) {
  return Buffer.from(await res.arrayBuffer());
}

describe("POST /api/cv/export with the real exporters", () => {
  it("rejects PDF text the font cannot render while preserving Markdown", async () => {
    const content = {
      ...completeResume,
      profile: { ...completeResume.profile, name: "李雷" },
      professionalSummary: "प्रिया",
    };
    const pdf = await exportResume("pdf", content);
    expect(pdf.status).toBe(422);
    expect((await pdf.json()).error).toContain("Markdown or JSON");
    const markdown = await exportResume("markdown", content);
    expect(await markdown.text()).toContain("李雷");
  });

  describe("a complete valid resume", () => {
    it("exports JSON with unsafe URLs stripped and the website normalised", async () => {
      const res = await exportResume("json", completeResume);
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("application/json");
      const body = await res.json();
      expect(body).toMatchObject({
        role: "Full Stack Developer",
        professionalSummary: "Full-stack developer who ships APIs.",
        bulletPoints: completeResume.bulletPoints,
        skills: completeResume.skills,
        profile: { login: "dev", website: "https://ada.dev/" },
      });
      expect(body.projectDescriptions[0].url).toBe(
        "https://github.com/dev/api-server"
      );
      expect(body.projectDescriptions[1].url).toBe("");
    });

    it("exports Markdown with every section", async () => {
      const res = await exportResume("markdown", completeResume);
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe(
        "text/markdown; charset=utf-8"
      );
      expect(res.headers.get("Content-Disposition")).toBe(
        'attachment; filename="resume-dev-full-stack-developer.md"'
      );
      const md = await res.text();
      expect(md).toContain("# Dev Example");
      expect(md).toContain("**Full Stack Developer**");
      expect(md).toContain("[github.com/dev](https://github.com/dev)");
      expect(md).toContain("Full-stack developer who ships APIs.");
      expect(md).toContain("- **Languages:** TypeScript, Python");
      expect(md).toContain("- Built the export API");
      expect(md).toContain(
        "### [api-server](https://github.com/dev/api-server)"
      );
      expect(md).toContain("_TypeScript · Next.js_");
      expect(md).toContain("- Cut p95 latency by 40%");
      // The unsafe URL is not turned into a link.
      expect(md).toContain("### unsafe");
      expect(md).not.toContain("javascript:");
    });

    it("exports a PDF", async () => {
      const res = await exportResume("pdf", completeResume);
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("application/pdf");
      expect(res.headers.get("Content-Disposition")).toBe(
        'attachment; filename="resume-dev-full-stack-developer.pdf"'
      );
      const pdf = await pdfBytes(res);
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
      expect(pdf.subarray(-6).toString()).toContain("%%EOF");
      expect(pdf.length).toBeGreaterThan(1000);
    });
  });

  describe("a legacy resume that omits optional fields", () => {
    it("exports JSON with defaults for the omitted fields", async () => {
      const res = await exportResume("json", legacyResume);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.professionalSummary).toBe("");
      expect(body.bulletPoints).toEqual([]);
      expect(body.projectDescriptions).toEqual([]);
      expect(body.skills).toEqual([]);
      // No profile in the request: the signed-in account fills the header.
      expect(body.profile).toMatchObject({ name: "Dev Example", login: "dev" });
    });

    it("exports Markdown", async () => {
      const res = await exportResume("markdown", legacyResume);
      expect(res.status).toBe(200);
      const md = await res.text();
      expect(md).toContain("# Dev Example");
      expect(md).toContain("**Backend Developer**");
      expect(md).not.toContain("## Projects");
    });

    it("exports a PDF", async () => {
      const res = await exportResume("pdf", legacyResume);
      expect(res.status).toBe(200);
      const pdf = await pdfBytes(res);
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
      expect(pdf.length).toBeGreaterThan(1000);
    });

    it("falls back to the login for the heading when the profile has no name", async () => {
      const res = await exportResume("markdown", {
        ...legacyResume,
        profile: { login: "dev" },
      });
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("# dev");
    });
  });

  describe("a profile.login that is not well-formed UTF-16", () => {
    // encodeURIComponent throws on a lone surrogate, which the Markdown and PDF
    // exporters used to surface as a 500.
    it.each(FORMATS)("returns 400 for a %s export", async (format) => {
      const res = await exportResume(format, {
        ...legacyResume,
        profile: { login: "dev\uD800" },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid resume content" });
    });

    it.each(FORMATS)(
      "still exports a login with an emoji in a %s export",
      async (format) => {
        const res = await exportResume(format, {
          ...legacyResume,
          profile: { login: "dev\u{1F600}" },
        });
        expect(res.status).toBe(200);
      }
    );
  });
});
