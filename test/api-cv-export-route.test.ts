import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/cv/export/route";
import { getServerSession } from "@/lib/server-session";
import {
  resumeFileSlug,
  resumeToMarkdown,
  resumeToPdf,
} from "@/lib/cv/cv-export";
import type { ResumeContent } from "@/types/cv-types";

vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/cv/cv-export", () => ({
  resumeFileSlug: vi.fn(),
  resumeToMarkdown: vi.fn(),
  resumeToPdf: vi.fn(),
}));

const content: ResumeContent = {
  role: "Full Stack Developer",
  professionalSummary: "Full-stack developer.",
  bulletPoints: [],
  projectDescriptions: [],
  skillSummary: "TypeScript, React, Node.js",
  skills: [],
  generatedAt: "2026-12-02T00:00:00.000Z",
};

const pdfBuffer = new ArrayBuffer(4);
new Uint8Array(pdfBuffer).set([0x25, 0x50, 0x44, 0x46]);

function postRequest(body: unknown) {
  return new NextRequest("http://localhost/api/cv/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/cv/export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getServerSession).mockResolvedValue({
      githubId: "gh-123",
      githubLogin: "dev",
      accessToken: "token",
      user: { name: "Dev Example", email: "dev@example.com" },
    } as never);
    vi.mocked(resumeFileSlug).mockReturnValue("dev-resume");
    vi.mocked(resumeToMarkdown).mockReturnValue("# Dev Example\n");
    vi.mocked(resumeToPdf).mockResolvedValue(pdfBuffer);
  });

  it("returns 401 when there is no session", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null as never);
    const res = await POST(postRequest({ format: "json", content }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it("exports JSON with the resume and a download filename", async () => {
    const res = await POST(postRequest({ format: "json", content }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="dev-resume.json"'
    );
    const body = await res.json();
    expect(body.role).toBe("Full Stack Developer");
    expect(body.professionalSummary).toBe("Full-stack developer.");
    expect(body.profile).toEqual({
      name: "Dev Example",
      login: "dev",
      email: "dev@example.com",
      location: null,
      website: null,
    });
  });

  it("exports markdown", async () => {
    const res = await POST(postRequest({ format: "markdown", content }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(
      "text/markdown; charset=utf-8"
    );
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="dev-resume.md"'
    );
    expect(await res.text()).toBe("# Dev Example\n");
  });

  it("exports a PDF", async () => {
    const res = await POST(postRequest({ format: "pdf", content }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="dev-resume.pdf"'
    );
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(
      new Uint8Array([0x25, 0x50, 0x44, 0x46])
    );
  });

  it("refuses PDF export for Hindi content instead of silently stripping it", async () => {
    const hindiContent: ResumeContent = { ...content, locale: "hi" };
    const res = await POST(
      postRequest({ format: "pdf", content: hindiContent })
    );
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      error:
        "PDF export doesn't support Hindi text yet. Use Markdown or JSON export instead.",
    });
    expect(resumeToPdf).not.toHaveBeenCalled();
  });

  it("still allows Markdown and JSON export for Hindi content", async () => {
    const hindiContent: ResumeContent = { ...content, locale: "hi" };

    const mdRes = await POST(
      postRequest({ format: "markdown", content: hindiContent })
    );
    expect(mdRes.status).toBe(200);

    const jsonRes = await POST(
      postRequest({ format: "json", content: hindiContent })
    );
    expect(jsonRes.status).toBe(200);
  });

  it("returns 400 when format or content is missing", async () => {
    const res = await POST(postRequest({ format: "json" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Missing required fields: format, content",
    });
  });

  it("returns 400 when the format is not supported", async () => {
    const res = await POST(postRequest({ format: "xml", content }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Invalid format. Must be one of: pdf, markdown, json",
    });
  });

  it("strips unsafe project/website URLs and blank skills before exporting", async () => {
    const res = await POST(
      postRequest({
        format: "json",
        content: {
          ...content,
          profile: {
            name: "Dev Example",
            login: "dev",
            email: "dev@example.com",
            location: null,
            website: "javascript:alert(1)",
          },
          projectDescriptions: [
            {
              name: "unsafe-proj",
              nameWithOwner: "dev/unsafe-proj",
              url: "javascript:alert(1)",
              description: "Desc",
              highlights: [],
              technologies: [],
            },
            {
              name: "safe-proj",
              nameWithOwner: "dev/safe-proj",
              url: "https://github.com/dev/safe-proj",
              description: "Desc",
              highlights: [],
              technologies: [],
            },
          ],
          skills: [
            { category: "Languages", skills: ["TypeScript", "", "  "] },
            { category: "Empty", skills: ["  "] },
          ],
        },
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.profile.website).toBeNull();
    expect(body.projectDescriptions[0].url).toBe("");
    expect(body.projectDescriptions[1].url).toBe(
      "https://github.com/dev/safe-proj"
    );
    expect(body.skills).toEqual([
      { category: "Languages", skills: ["TypeScript"] },
    ]);
  });
});
