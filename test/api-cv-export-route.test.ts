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

  describe("request body validation", () => {
    const MAX_BODY_BYTES = 256 * 1024;
    const project = {
      name: "proj",
      nameWithOwner: "dev/proj",
      url: "https://github.com/dev/proj",
      description: "Desc",
      highlights: ["Shipped it"],
      technologies: ["TypeScript"],
    };
    const rawRequest = (body: string, headers: Record<string, string> = {}) =>
      new NextRequest("http://localhost/api/cv/export", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body,
      });

    it("returns 400 for malformed JSON", async () => {
      const res = await POST(rawRequest("{not json"));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid JSON" });
    });

    it("returns 400 for an empty request body", async () => {
      const empty = await POST(rawRequest(""));
      expect(empty.status).toBe(400);
      expect(await empty.json()).toEqual({ error: "Invalid JSON" });

      const noBody = await POST(
        new NextRequest("http://localhost/api/cv/export", { method: "POST" })
      );
      expect(noBody.status).toBe(400);
      expect(await noBody.json()).toEqual({ error: "Invalid JSON" });
    });

    it.each([
      ["null", "null"],
      ["an array", "[]"],
      ["a number", "5"],
      ["a string", '"resume"'],
    ])("returns 400 when the body is %s", async (_label, raw) => {
      const res = await POST(rawRequest(raw));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "Missing required fields: format, content",
      });
    });

    it.each([
      ["role is a number", { role: 5 }],
      ["professionalSummary is a number", { professionalSummary: 5 }],
      ["skills is a string", { skills: "abc" }],
      ["skills holds null", { skills: [null] }],
      [
        "a skill category name is a number",
        { skills: [{ category: 5, skills: [] }] },
      ],
      [
        "a skill category's skills is a string",
        { skills: [{ category: "x", skills: "abc" }] },
      ],
      [
        "a skill category's skills holds a number",
        { skills: [{ category: "x", skills: [1] }] },
      ],
      ["bulletPoints is a string", { bulletPoints: "abc" }],
      ["bulletPoints holds null", { bulletPoints: [null] }],
      ["a bullet's text is a number", { bulletPoints: [{ text: 5 }] }],
      ["projectDescriptions is a string", { projectDescriptions: "abc" }],
      ["projectDescriptions holds null", { projectDescriptions: [null] }],
      [
        "a project has no technologies",
        { projectDescriptions: [{ ...project, technologies: undefined }] },
      ],
      [
        "a project has no highlights",
        { projectDescriptions: [{ ...project, highlights: undefined }] },
      ],
      [
        "a project's technologies holds a number",
        { projectDescriptions: [{ ...project, technologies: ["a", 1] }] },
      ],
      [
        "a project's highlights is a string",
        { projectDescriptions: [{ ...project, highlights: "abc" }] },
      ],
      [
        "a project name is a number",
        { projectDescriptions: [{ ...project, name: 5 }] },
      ],
      [
        "a project description is a number",
        { projectDescriptions: [{ ...project, description: 5 }] },
      ],
      [
        "a project url is a number",
        { projectDescriptions: [{ ...project, url: 5 }] },
      ],
      ["profile is a string", { profile: "dev" }],
      ["profile.login is a number", { profile: { login: 5 } }],
      [
        "profile.login has a lone high surrogate",
        { profile: { login: "dev\uD800" } },
      ],
      [
        "profile.login has a lone low surrogate",
        { profile: { login: "\uDC00dev" } },
      ],
      ["profile.name is a number", { profile: { login: "dev", name: 5 } }],
      ["profile.email is a number", { profile: { login: "dev", email: 5 } }],
      [
        "profile.location is a number",
        { profile: { login: "dev", location: 5 } },
      ],
      [
        "profile.website is a number",
        { profile: { login: "dev", website: 5 } },
      ],
    ])("returns 400 when %s", async (label, patch) => {
      const res = await POST(
        postRequest({ format: "json", content: { ...content, ...patch } })
      );
      // `role` is checked before the shape, so it keeps its existing message.
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: label.startsWith("role")
          ? "Missing required fields: format, content"
          : "Invalid resume content",
      });
    });

    it.each(["json", "markdown", "pdf"])(
      "returns 400 for invalid content in a %s export",
      async (format) => {
        const res = await POST(
          postRequest({ format, content: { ...content, bulletPoints: "abc" } })
        );
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: "Invalid resume content" });
      }
    );

    it.each([
      ["markdown", resumeToMarkdown],
      ["pdf", resumeToPdf],
    ])(
      "does not call the %s exporter for invalid content",
      async (format, exporter) => {
        const res = await POST(
          postRequest({ format, content: { ...content, bulletPoints: "abc" } })
        );
        expect(res.status).toBe(400);
        expect(exporter).not.toHaveBeenCalled();
      }
    );

    it("accepts well-formed surrogate pairs in profile.login", async () => {
      const res = await POST(
        postRequest({
          format: "markdown",
          content: { ...content, profile: { login: "dev\u{1F600}" } },
        })
      );
      expect(res.status).toBe(200);
    });

    it("returns 413 when the body is over 256 KiB", async () => {
      const raw = JSON.stringify({
        format: "pdf",
        content: {
          ...content,
          professionalSummary: "a".repeat(MAX_BODY_BYTES),
        },
      });
      expect(Buffer.byteLength(raw)).toBeGreaterThan(MAX_BODY_BYTES);
      const res = await POST(rawRequest(raw));
      expect(res.status).toBe(413);
      expect(await res.json()).toEqual({ error: "Request too large" });
      expect(resumeToPdf).not.toHaveBeenCalled();
    });

    it("returns 413 when the declared Content-Length is over 256 KiB", async () => {
      // The body itself is small and valid, so only the header can cause this.
      const res = await POST(
        rawRequest(JSON.stringify({ format: "json", content }), {
          "Content-Length": String(MAX_BODY_BYTES + 1),
        })
      );
      expect(res.status).toBe(413);
    });

    it("returns 413 when a small Content-Length understates an oversized body", async () => {
      const raw = JSON.stringify({
        format: "json",
        content: {
          ...content,
          professionalSummary: "a".repeat(MAX_BODY_BYTES),
        },
      });
      const res = await POST(rawRequest(raw, { "Content-Length": "10" }));
      expect(res.status).toBe(413);
      expect(await res.json()).toEqual({ error: "Request too large" });
    });

    it("limits the body by bytes, not characters", async () => {
      // 90,000 euro signs are 90,000 characters but 270,000 UTF-8 bytes.
      const raw = JSON.stringify({
        format: "json",
        content: { ...content, professionalSummary: "\u20AC".repeat(90_000) },
      });
      expect(raw.length).toBeLessThan(MAX_BODY_BYTES);
      expect(Buffer.byteLength(raw)).toBeGreaterThan(MAX_BODY_BYTES);
      const res = await POST(rawRequest(raw));
      expect(res.status).toBe(413);
    });

    it("accepts a body of exactly 256 KiB", async () => {
      const wrap = (padding: number) =>
        JSON.stringify({
          format: "json",
          content: { ...content, professionalSummary: "a".repeat(padding) },
        });
      const padding = MAX_BODY_BYTES - Buffer.byteLength(wrap(0));
      const raw = wrap(padding);
      expect(Buffer.byteLength(raw)).toBe(MAX_BODY_BYTES);
      const res = await POST(rawRequest(raw));
      expect(res.status).toBe(200);
    });

    it("still exports legacy content that omits optional fields", async () => {
      const res = await POST(
        postRequest({
          format: "json",
          content: {
            role: "Full Stack Developer",
            skills: [{ category: "Languages" }],
            profile: { login: "dev" },
          },
        })
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.professionalSummary).toBe("");
      expect(body.bulletPoints).toEqual([]);
      expect(body.projectDescriptions).toEqual([]);
    });

    it("still exports a complete resume with nulls in the optional profile fields", async () => {
      const res = await POST(
        postRequest({
          format: "markdown",
          content: {
            ...content,
            projectDescriptions: [project],
            bulletPoints: [
              {
                text: "Built things",
                repository: "dev/proj",
                confidence: 90,
                technologies: [],
              },
            ],
            profile: {
              name: null,
              login: "dev",
              email: null,
              location: null,
              website: null,
            },
          },
        })
      );
      expect(res.status).toBe(200);
      expect(resumeToMarkdown).toHaveBeenCalledTimes(1);
    });
  });
});
