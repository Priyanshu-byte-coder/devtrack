import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CommitSearchPanel from "@/components/CommitSearchPanel";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import type { CommitItem } from "@/lib/github";

function makeCommit(
  index: number,
  overrides?: Partial<CommitItem>
): CommitItem {
  return {
    sha: `sha-${index}`,
    message: `feat: commit message ${index}`,
    date: "2026-11-30",
    repo: `owner/repo-${index}`,
    url: `https://github.com/owner/repo-${index}/commit/sha-${index}`,
    ...overrides,
  };
}

function IntlWrapper({
  children,
  locale = "en",
  messages = en,
}: {
  children: React.ReactNode;
  locale?: string;
  messages?: typeof en;
}) {
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}

function renderWithIntl(ui: React.ReactElement) {
  return render(ui, { wrapper: IntlWrapper });
}

function renderInSpanish(ui: React.ReactElement) {
  return render(ui, {
    wrapper: ({ children }) => (
      <IntlWrapper locale="es" messages={es}>
        {children}
      </IntlWrapper>
    ),
  });
}

describe("CommitSearchPanel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("renders loading skeleton when loading is true", () => {
    const { container } = renderWithIntl(
      <CommitSearchPanel commits={[]} loading={true} />
    );
    expect(container.querySelector(".animate-pulse")).not.toBeNull();
    expect(screen.queryByRole("search")).toBeNull();
  });

  it("returns null when loading is false and commits are empty", () => {
    const { container } = renderWithIntl(
      <CommitSearchPanel commits={[]} loading={false} />
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders collapsed by default and toggles commit list visibility", () => {
    const commits = [makeCommit(1)];
    renderWithIntl(<CommitSearchPanel commits={commits} loading={false} />);

    const toggle = screen.getByRole("button", { name: "Expand commit list" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveTextContent("1 commit");
    expect(screen.queryByText("feat: commit message 1")).toBeNull();

    fireEvent.click(toggle);

    const collapseBtn = screen.getByRole("button", {
      name: "Collapse commit list",
    });
    expect(collapseBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Showing 1 of 1 commit")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /feat: commit message 1/i });
    expect(link).toHaveAttribute("href", commits[0].url);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("auto-expands on typing, debounces filtering by message or repo, and highlights matches", () => {
    const commits = [
      makeCommit(1, {
        message: "fix(auth): handle [edge] case",
        repo: "acme/web",
      }),
      makeCommit(2, { message: "chore: update deps", repo: "acme/api-core" }),
      makeCommit(3, { message: "docs: readme", repo: "other/docs" }),
    ];

    renderWithIntl(<CommitSearchPanel commits={commits} loading={false} />);

    const input = screen.getByLabelText(
      "Search commits by message or repository"
    );
    fireEvent.change(input, { target: { value: "[edge]" } });

    // Auto-expands immediately on typing
    expect(
      screen.getByRole("button", { name: "Collapse commit list" })
    ).toBeInTheDocument();

    // Debounce hasn't elapsed yet -> still shows all 3
    expect(screen.getByText("Showing 3 of 3 commits")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(
      screen.getByText("Showing 1 of 1 commit matching “[edge]”")
    ).toBeInTheDocument();
    const mark = document.querySelector("mark");
    expect(mark).not.toBeNull();
    expect(mark).toHaveTextContent("[edge]");

    // Clear search button resets query immediately
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(input).toHaveValue("");
    expect(screen.getByText("Showing 3 of 3 commits")).toBeInTheDocument();

    // Filter by repo name
    fireEvent.change(input, { target: { value: "API-CORE" } });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(
      screen.getByText("Showing 1 of 1 commit matching “API-CORE”")
    ).toBeInTheDocument();
    expect(screen.getByText("chore: update deps")).toBeInTheDocument();
  });

  it("lets users collapse and reopen filtered results without clearing the query", () => {
    const commits = [makeCommit(1), makeCommit(2)];
    renderWithIntl(<CommitSearchPanel commits={commits} loading={false} />);
    const input = screen.getByLabelText(
      "Search commits by message or repository"
    );
    fireEvent.change(input, { target: { value: "message 1" } });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(
      screen.getByText("Showing 1 of 1 commit matching “message 1”")
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Collapse commit list" })
    );
    expect(
      screen.getByRole("button", { name: "Expand commit list" })
    ).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveValue("message 1");
    expect(
      screen.queryByText("Showing 1 of 1 commit matching “message 1”")
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Expand commit list" }));
    expect(
      screen.getByText("Showing 1 of 1 commit matching “message 1”")
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Collapse commit list" })
    );
    fireEvent.change(input, { target: { value: "message 2" } });
    expect(
      screen.getByRole("button", { name: "Collapse commit list" })
    ).toHaveAttribute("aria-expanded", "true");
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(
      screen.getByText("Showing 1 of 1 commit matching “message 2”")
    ).toBeInTheDocument();
  });

  it("shows empty search message when no commits match", () => {
    const commits = [makeCommit(1)];
    renderWithIntl(<CommitSearchPanel commits={commits} loading={false} />);

    fireEvent.change(
      screen.getByLabelText("Search commits by message or repository"),
      { target: { value: "nonexistent-xyz" } }
    );
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(
      screen.getByText("No commits matching “nonexistent-xyz”")
    ).toBeInTheDocument();
  });

  it("paginates commits in batches of 50 and resets visibleCount on query change", () => {
    const commits = Array.from({ length: 65 }, (_, i) => makeCommit(i + 1));
    renderWithIntl(<CommitSearchPanel commits={commits} loading={false} />);

    fireEvent.click(screen.getByRole("button", { name: "Expand commit list" }));
    expect(screen.getByText("Showing 50 of 65 commits")).toBeInTheDocument();

    const loadMoreBtn = screen.getByRole("button", {
      name: "Load more (15 remaining)",
    });
    fireEvent.click(loadMoreBtn);

    expect(screen.getByText("Showing 65 of 65 commits")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /load more/i })).toBeNull();

    // Typing a query matching all 65 resets visibleCount back to 50
    fireEvent.change(
      screen.getByLabelText("Search commits by message or repository"),
      { target: { value: "commit message" } }
    );
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(
      screen.getByText("Showing 50 of 65 commits matching “commit message”")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Load more (15 remaining)" })
    ).toBeInTheDocument();
  });

  it("shows Spanish text when the locale is Spanish", () => {
    const commits = [makeCommit(1)];
    renderInSpanish(<CommitSearchPanel commits={commits} loading={false} />);

    const toggle = screen.getByRole("button", {
      name: "Expandir la lista de commits",
    });
    expect(toggle).toHaveTextContent("1 commit");
    expect(screen.getByPlaceholderText("Buscar commits…")).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(screen.getByText("Mostrando 1 de 1 commit")).toBeInTheDocument();
  });
});
