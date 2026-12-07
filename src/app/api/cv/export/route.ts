import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import {
  resumeFileSlug,
  resumeToMarkdown,
  resumeToPdf,
} from "@/lib/cv/cv-export";
import { safeHttpUrl } from "@/lib/safe-url";
import { readBoundedText, RequestBodyTooLargeError } from "@/lib/request-body";
import type { CVExportRequest } from "@/types/cv-types";

export const dynamic = "force-dynamic";

// A resume is a few KiB of text; 256 KiB leaves room for heavy hand edits.
const MAX_BODY_BYTES = 256 * 1024;

/* ------------------------------------------------------------------ */
/*  Input validation                                                   */
/* ------------------------------------------------------------------ */

type Check = (value: unknown) => boolean;

const isRecord: Check = (v) =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isString: Check = (v) => typeof v === "string";
const isStringArray: Check = (v) => Array.isArray(v) && v.every(isString);
/** A lone UTF-16 surrogate makes encodeURIComponent throw (the login becomes a URL). */
const isWellFormedString: Check = (v) =>
  isString(v) && (v as string).isWellFormed();
const arrayOf =
  (check: Check): Check =>
  (v) =>
    Array.isArray(v) && v.every(check);
/** Fields older resumes omit (or null) are allowed; a present value must fit. */
const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined || v === null || check(v);

const isBullet: Check = (v) =>
  isRecord(v) && isString((v as { text?: unknown }).text);

/** `technologies` and `highlights` are read without a fallback, so they are required. */
const isProject: Check = (v) => {
  if (!isRecord(v)) return false;
  const p = v as Record<string, unknown>;
  return (
    isString(p.name) &&
    optional(isString)(p.description) &&
    optional(isString)(p.url) &&
    isStringArray(p.technologies) &&
    isStringArray(p.highlights)
  );
};

const isSkillCategory: Check = (v) => {
  if (!isRecord(v)) return false;
  const c = v as Record<string, unknown>;
  return isString(c.category) && optional(isStringArray)(c.skills);
};

const isProfile: Check = (v) => {
  if (!isRecord(v)) return false;
  const p = v as Record<string, unknown>;
  return (
    optional(isWellFormedString)(p.login) &&
    optional(isString)(p.name) &&
    optional(isString)(p.email) &&
    optional(isString)(p.location) &&
    optional(isString)(p.website)
  );
};

/**
 * True when the fields the exporters read have the right types. The route
 * and exporters sanitise the rest, so values are not otherwise restricted.
 */
function isExportableResume(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const c = value as Record<string, unknown>;
  return (
    isString(c.role) &&
    optional(isString)(c.professionalSummary) &&
    optional(arrayOf(isBullet))(c.bulletPoints) &&
    optional(arrayOf(isProject))(c.projectDescriptions) &&
    optional(arrayOf(isSkillCategory))(c.skills) &&
    optional(isProfile)(c.profile)
  );
}

/* ------------------------------------------------------------------ */
/*  Route handler                                                      */
/* ------------------------------------------------------------------ */

/**
 * POST /api/cv/export
 *
 * Exports resume content in the requested format (json | markdown | pdf).
 * Request body: `{ format: "pdf" | "markdown" | "json", content: ResumeContent }`
 */
export async function POST(request: Request) {
  try {
    /* ── 1. Auth ─────────────────────────────────────────────── */
    const session = await getServerSession(authOptions);

    if (!session?.githubId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    /* ── 2. Parse body ───────────────────────────────────────── */
    let rawBody: string;
    try {
      rawBody = await readBoundedText(request, MAX_BODY_BYTES);
    } catch (error) {
      if (error instanceof RequestBodyTooLargeError) {
        return NextResponse.json(
          { error: "Request too large" },
          { status: 413 }
        );
      }
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    const body = isRecord(parsed)
      ? (parsed as unknown as CVExportRequest)
      : null;
    const format = body?.format;
    const content = body?.content;

    if (!format || !content || typeof content.role !== "string") {
      return NextResponse.json(
        { error: "Missing required fields: format, content" },
        { status: 400 }
      );
    }

    const validFormats = ["pdf", "markdown", "json"] as const;
    if (!validFormats.includes(format)) {
      return NextResponse.json(
        { error: `Invalid format. Must be one of: ${validFormats.join(", ")}` },
        { status: 400 }
      );
    }

    if (!isExportableResume(content)) {
      return NextResponse.json(
        { error: "Invalid resume content" },
        { status: 400 }
      );
    }

    // jsPDF's built-in "helvetica" font (used by resumeToPdf) only has
    // Latin-1 glyphs, so toPdfSafeText strips Devanagari text entirely —
    // producing a PDF with silently missing content. Fail loudly and point
    // the user at a format that preserves the text instead.
    if (format === "pdf" && content.locale === "hi") {
      return NextResponse.json(
        {
          error:
            "PDF export doesn't support Hindi text yet. Use Markdown or JSON export instead.",
        },
        { status: 422 }
      );
    }

    // Resumes generated before contact headers existed fall back to the
    // signed-in account so the export is never anonymous.
    const rawProfile = content.profile ?? {
      name: session.user?.name ?? null,
      login: session.githubLogin ?? "",
      email: session.user?.email ?? null,
      location: null,
      website: null,
    };

    const resume = {
      ...content,
      professionalSummary: content.professionalSummary ?? "",
      bulletPoints: content.bulletPoints ?? [],
      projectDescriptions: (content.projectDescriptions ?? []).map((p) => ({
        ...p,
        url: safeHttpUrl(p.url) ?? "",
      })),
      skills: (content.skills ?? [])
        .map((cat) => ({
          ...cat,
          skills: (cat.skills ?? []).map((s) => s.trim()).filter(Boolean),
        }))
        .filter((cat) => cat.skills.length > 0),
      profile: {
        ...rawProfile,
        website:
          safeHttpUrl(rawProfile.website, { allowBareDomain: true }) ?? null,
      },
    };
    const slug = resumeFileSlug(resume);

    /* ── 3. Export based on format ────────────────────────────── */
    if (format === "json") {
      return new NextResponse(JSON.stringify(resume, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Content-Disposition": `attachment; filename="${slug}.json"`,
        },
      });
    }

    if (format === "markdown") {
      return new NextResponse(resumeToMarkdown(resume), {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": `attachment; filename="${slug}.md"`,
        },
      });
    }

    const pdf = await resumeToPdf(resume);
    return new NextResponse(pdf, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${slug}.pdf"`,
      },
    });
  } catch (err) {
    console.error("CV export error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
