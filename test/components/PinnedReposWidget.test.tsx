import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PinnedReposWidget from "@/components/PinnedReposWidget";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import type { PinnedRepoDetails } from "@/lib/pinned-repos";

function reply(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  );
}

const sampleRepos: PinnedRepoDetails[] = [
  {
    name: "octocat/devtrack",
    description: "Developer activity tracker",
    url: "https://github.com/octocat/devtrack",
    stargazerCount: 120,
    forkCount: 18,
    primaryLanguage: { name: "TypeScript", color: "#3178c6" },
    sparkline: [1, 2, 0, 4, 3, 5],
  },
];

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

describe("PinnedReposWidget", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi
      .fn()
      .mockImplementation(() => reply(200, { pinnedRepos: sampleRepos }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows loading skeleton while fetching and renders repos on success", async () => {
    let resolveFetch!: (res: Response) => void;
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );

    const { container } = renderWithIntl(<PinnedReposWidget />);

    expect(screen.getByText("Repository Spotlight 🚀")).toBeInTheDocument();
    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(
      0
    );
    expect(fetchMock).toHaveBeenCalledWith("/api/user/pinned-repos/details");

    resolveFetch(
      new Response(JSON.stringify({ pinnedRepos: sampleRepos }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );

    await waitFor(() => {
      expect(screen.getByText("devtrack")).toBeInTheDocument();
    });

    expect(screen.getByRole("link", { name: "Manage Pins" })).toHaveAttribute(
      "href",
      "/dashboard/settings"
    );
  });

  it("renders error state and retries on button click", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock
      .mockImplementationOnce(() => reply(500, { error: "Server error" }))
      .mockImplementationOnce(() => reply(200, { pinnedRepos: sampleRepos }));

    renderWithIntl(<PinnedReposWidget />);

    await waitFor(() => {
      expect(
        screen.getByText("Failed to load pinned spotlight repositories.")
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByText("devtrack")).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("renders empty state on private dashboard and returns null on public profile", async () => {
    fetchMock.mockImplementation(() => reply(200, { pinnedRepos: [] }));

    renderWithIntl(<PinnedReposWidget />);

    await waitFor(() => {
      expect(
        screen.getByText("Showcase your best projects!")
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole("link", { name: "Go to Settings" })
    ).toHaveAttribute("href", "/dashboard/settings");

    cleanup();

    const { container } = renderWithIntl(
      <PinnedReposWidget initialRepos={[]} isPublic={true} />
    );
    expect(container.firstChild).toBeNull();
  });

  it("uses initialRepos without fetching and hides Manage Pins when isPublic is true", () => {
    renderWithIntl(
      <PinnedReposWidget initialRepos={sampleRepos} isPublic={true} />
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText("devtrack")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Manage Pins" })).toBeNull();
  });

  it("shows Spanish text when the locale is Spanish", () => {
    renderInSpanish(<PinnedReposWidget initialRepos={sampleRepos} />);

    expect(screen.getByText("Repositorios destacados 🚀")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Gestionar fijados" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Abrir en GitHub" })
    ).toBeInTheDocument();
    expect(screen.getByText("15 commits")).toBeInTheDocument();
  });
});
