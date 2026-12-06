import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import RepoCarousel from "@/components/repo-analytics/RepoCarousel";
import type { ExplorerRepoCardData } from "@/lib/repo-analytics-types";

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function makeRepo(
  index: number,
  overrides?: Partial<ExplorerRepoCardData>
): ExplorerRepoCardData {
  return {
    id: String(index),
    name: `repo-${index}`,
    fullName: `octocat/repo-${index}`,
    commitCount: index,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: new Date().toISOString(),
    primaryLanguage: index % 2 === 0 ? "TypeScript" : "Python",
    htmlUrl: `https://github.com/octocat/repo-${index}`,
    activity7d: WEEK.map((day, i) => ({ day, commits: i === 0 ? 2 : 0 })),
    ...overrides,
  };
}

function renderCarousel(
  repos: ExplorerRepoCardData[],
  locale = "en",
  messages = en
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <RepoCarousel repos={repos} />
    </NextIntlClientProvider>
  );
}

describe("RepoCarousel", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders summary stats, filters and repository cards", () => {
    renderCarousel([makeRepo(1), makeRepo(2)]);

    expect(screen.getByText("Repositories")).toBeInTheDocument();
    expect(screen.getAllByText("Active this week").length).toBeGreaterThan(0);
    expect(screen.getByText("Commits, 30 days")).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("Search repositories")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "All languages" })
    ).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Sort by" })).toBeInTheDocument();

    expect(screen.getByText("repo-1")).toBeInTheDocument();
    expect(screen.getAllByText("Updated Today").length).toBe(2);
    expect(
      screen.getByRole("link", { name: "Open octocat/repo-1 on GitHub" })
    ).toBeInTheDocument();
    expect(screen.getAllByTitle("Mon: 2 commits").length).toBe(2);
    expect(screen.getAllByTitle("Tue: 0 commits").length).toBe(2);
  });

  it("shows the empty state when no repository matches the search", () => {
    renderCarousel([makeRepo(1)]);

    fireEvent.change(screen.getByPlaceholderText("Search repositories"), {
      target: { value: "does-not-exist" },
    });

    expect(screen.getByText("No repositories found")).toBeInTheDocument();
    expect(
      screen.getByText("Try another search or language.")
    ).toBeInTheDocument();
  });

  it("paginates with translated controls", () => {
    renderCarousel(Array.from({ length: 7 }, (_, i) => makeRepo(i + 1)));

    expect(
      screen.getByRole("navigation", { name: "Repository pages" })
    ).toBeInTheDocument();
    expect(screen.getByText("Page 1 / 2")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Previous page" })
    ).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));

    expect(screen.getByText("Page 2 / 2")).toBeInTheDocument();
  });

  it("shows Spanish text when the locale is Spanish", () => {
    renderCarousel([makeRepo(1)], "es", es);

    expect(screen.getByText("Repositorios")).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("Buscar repositorios")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "Todos los lenguajes" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Analíticas/ })
    ).toBeInTheDocument();
    expect(screen.getByTitle("lun: 2 commits")).toBeInTheDocument();
  });
});
