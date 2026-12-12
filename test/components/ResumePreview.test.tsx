import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import ResumePreview from "@/components/career-intelligence/ResumePreview";
import type { ResumeContent } from "@/types/cv-types";

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      {ui}
    </NextIntlClientProvider>
  );
}

const baseContent: ResumeContent = {
  role: "Full Stack Developer",
  professionalSummary: "Builds web applications.",
  bulletPoints: [
    {
      text: "Implemented dashboard.",
      repository: "devtrack",
      confidence: 95,
      technologies: ["TypeScript", "TypeScript"],
    },
  ],
  projectDescriptions: [
    {
      name: "unsafe-repo",
      nameWithOwner: "ada/unsafe-repo",
      url: "javascript:alert(1)",
      description: "Project with unsafe link",
      highlights: ["Shipped feature"],
      technologies: ["React"],
    },
    {
      name: "safe-repo",
      nameWithOwner: "ada/safe-repo",
      url: "https://github.com/ada/safe-repo",
      description: "Project with safe link",
      highlights: ["Merged PR"],
      technologies: ["Next.js"],
    },
  ],
  skillSummary: "TypeScript and React",
  skills: [{ category: "Languages", skills: ["TypeScript", "", "Python"] }],
  generatedAt: "2026-12-01T00:00:00.000Z",
};

describe("ResumePreview", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders valid http(s) project links and refuses javascript: URLs", () => {
    renderWithIntl(
      <ResumePreview content={baseContent} onContentChange={vi.fn()} />
    );

    const projectsTab = screen.getByRole("tab", { name: "Project Highlights" });
    fireEvent.mouseDown(projectsTab);
    fireEvent.click(projectsTab);

    const safeLink = screen.getByRole("link", { name: "safe-repo" });
    expect(safeLink).toHaveAttribute(
      "href",
      "https://github.com/ada/safe-repo"
    );
    expect(safeLink).toHaveAttribute("rel", "noopener noreferrer");

    expect(
      screen.queryByRole("link", { name: "unsafe-repo" })
    ).not.toBeInTheDocument();
    expect(screen.getByText("unsafe-repo")).toBeInTheDocument();
  });

  it("hides blank skill entries in preview and prunes them on blur in edit mode", () => {
    const onContentChange = vi.fn();
    renderWithIntl(
      <ResumePreview content={baseContent} onContentChange={onContentChange} />
    );

    const skillsTab = screen.getByRole("tab", { name: "Skills & Tech" });
    fireEvent.mouseDown(skillsTab);
    fireEvent.click(skillsTab);

    expect(screen.getByText("TypeScript")).toBeInTheDocument();
    expect(screen.getByText("Python")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Edit Content/i }));
    const skillInput = screen.getByLabelText("Skills (comma separated)");
    fireEvent.blur(skillInput);

    expect(onContentChange).toHaveBeenCalledWith(
      expect.objectContaining({
        skills: [{ category: "Languages", skills: ["TypeScript", "Python"] }],
      })
    );
  });

  it("shows no empty quotes when there is no skill summary", () => {
    renderWithIntl(
      <ResumePreview
        content={{ ...baseContent, skillSummary: "", skills: [] }}
        onContentChange={vi.fn()}
      />
    );

    const skillsTab = screen.getByRole("tab", { name: "Skills & Tech" });
    fireEvent.mouseDown(skillsTab);
    fireEvent.click(skillsTab);

    expect(screen.queryByText("“”")).not.toBeInTheDocument();
  });
});
