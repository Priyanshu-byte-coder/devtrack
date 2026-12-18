import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ImpactMapWidget from "@/components/impact-map/ImpactMapWidget";
import ImpactMapDashboardCard from "@/components/impact-map/ImpactMapDashboardCard";
import type { ImpactMapDataset } from "@/lib/impact-map";

vi.mock("@/components/AccountContext", () => ({
  useAccount: () => ({ selectedAccount: null }),
}));

vi.mock("@/components/Link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const nowIso = new Date().toISOString();

const mockDataset: ImpactMapDataset = {
  developer: {
    login: "pratik",
    name: "Pratik",
    avatarUrl: "https://avatars.githubusercontent.com/u/1",
    url: "https://github.com/pratik",
  },
  repositories: {
    "org/alpha": {
      nameWithOwner: "org/alpha",
      url: "https://github.com/org/alpha",
      stars: 1450,
      primaryLanguage: { name: "TypeScript", color: "#3178c6" },
      isPrivate: false,
      ownerLogin: "org",
    },
    "org/beta": {
      nameWithOwner: "org/beta",
      url: "https://github.com/org/beta",
      stars: 210,
      primaryLanguage: { name: "Rust", color: "#dea584" },
      isPrivate: false,
      ownerLogin: "org",
    },
  },
  collaborators: {
    alice: {
      login: "alice",
      avatarUrl: "https://avatars.githubusercontent.com/u/2",
      url: "https://github.com/alice",
    },
  },
  events: [
    {
      id: "ev-1",
      type: "merged_pr",
      occurredAt: nowIso,
      repo: "org/alpha",
      collaborator: "alice",
      title: "Implement network graph",
      url: "https://github.com/org/alpha/pull/10",
    },
    {
      id: "ev-2",
      type: "issue",
      occurredAt: nowIso,
      repo: "org/beta",
      collaborator: null,
      title: "Improve accessibility labels",
      url: "https://github.com/org/beta/issues/4",
    },
  ],
  fetchedAt: nowIso,
  partial: false,
};

describe("ImpactMapWidget", () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(mockDataset),
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders summary metrics, graph nodes, and inspects repository & collaborator nodes", async () => {
    render(<ImpactMapWidget />);

    await waitFor(() =>
      expect(
        screen.getByRole("img", { name: /impact map network graph/i })
      ).toBeInTheDocument()
    );

    expect(screen.getByText("Open-Source Impact Map")).toBeVisible();
    expect(screen.getAllByText("org/alpha").length).toBeGreaterThan(0);
    expect(screen.getAllByText("@alice").length).toBeGreaterThan(0);

    // Click repository node to inspect
    const repoButton = screen.getByRole("button", { name: /org\/alpha/i });
    fireEvent.click(repoButton);

    await waitFor(() => expect(screen.getByText("1,450")).toBeVisible());
    const inspector = screen.getByRole("complementary", {
      name: /impact node details/i,
    });
    expect(within(inspector).getByText("Merged PRs")).toBeVisible();
    expect(
      screen.getByRole("link", { name: /view on github/i })
    ).toHaveAttribute("href", "https://github.com/org/alpha");

    // Click connected collaborator chip inside inspector
    const aliceBtn = screen.getByRole("button", { name: "@alice" });
    fireEvent.click(aliceBtn);

    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: /player card/i })
      ).toHaveAttribute("href", "/u/alice")
    );
  });

  it("filters contributions and supports zoom and reset controls", async () => {
    render(<ImpactMapWidget />);

    await waitFor(() =>
      expect(
        screen.getByLabelText("Filter by contribution type")
      ).toBeInTheDocument()
    );

    // Filter to Issues only -> org/beta remains, alice disappears
    fireEvent.change(screen.getByLabelText("Filter by contribution type"), {
      target: { value: "issue" },
    });

    expect(
      screen.queryByRole("button", { name: /org\/alpha/i })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /org\/beta/i })
    ).toBeInTheDocument();

    // Zoom controls
    expect(screen.getByText("100%")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("120%")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(screen.getByText("100%")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset graph layout" }));
    expect(screen.getByText("100%")).toBeVisible();
  });

  it("shows rate limit error and retries cleanly", async () => {
    (global.fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve(mockDataset),
      });

    render(<ImpactMapWidget />);

    await waitFor(() =>
      expect(screen.getByText(/rate limiting your account/i)).toBeVisible()
    );

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() =>
      expect(
        screen.getByRole("img", { name: /impact map network graph/i })
      ).toBeInTheDocument()
    );
  });

  it("renders empty state when no contributions exist", async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          ...mockDataset,
          events: [],
        }),
    });

    render(<ImpactMapWidget />);

    await waitFor(() =>
      expect(
        screen.getByText(/no contributions match these filters/i)
      ).toBeVisible()
    );
  });
});

describe("ImpactMapDashboardCard", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders compact metrics and links to Repositories Impact Map", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve(mockDataset),
    }) as unknown as typeof fetch;

    render(<ImpactMapDashboardCard />);

    await waitFor(() => expect(screen.getByText("org/alpha")).toBeVisible());
    expect(screen.getByText("@alice")).toBeVisible();
    expect(screen.getByRole("link", { name: /explore map/i })).toHaveAttribute(
      "href",
      "/dashboard/repositories#impact-map"
    );
  });
});
