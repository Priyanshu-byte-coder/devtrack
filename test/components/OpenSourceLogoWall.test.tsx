import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import OpenSourceLogoWall from "@/components/OpenSourceLogoWall";
import {
  loadOpenSourceWall,
  shouldShowOpenSourceWall,
} from "@/lib/open-source-contributions";
import type { OpenSourceOwnerSummary } from "@/lib/open-source-contributions";

function makeOwner(index: number, stars = 85000, prs = 4): OpenSourceOwnerSummary {
  return {
    owner: `org-${index}`,
    ownerType: "Organization",
    avatarUrl: `https://avatars.githubusercontent.com/org-${index}`,
    totalMergedPrs: prs,
    maxStars: stars,
    repos: [
      {
        repo: `org-${index}/core`,
        stars,
        mergedPrs: prs,
        firstMergedAt: "2026-10-01T00:00:00Z",
        lastMergedAt: "2026-11-01T00:00:00Z",
      },
    ],
  };
}

describe("OpenSourceLogoWall", () => {
  afterEach(() => {
    cleanup();
    it("loadOpenSourceWall skips fetching when opensource is off and fetches when on", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      isMember: true,
      hidden: false,
      owners: [makeOwner(1, 85000, 4)],
    });

    const offResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions"],
      fetcher
    );
    expect(offResult).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();

    const onResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions", "opensource"],
      fetcher
    );
    expect(fetcher).toHaveBeenCalledWith("octocat");
    expect(onResult?.owners).toHaveLength(1);
  });
});

  it("renders nothing when owners is empty or hidden is true", () => {
    const { container: emptyContainer } = render(
      <OpenSourceLogoWall owners={[]} />
    );
    expect(emptyContainer.firstChild).toBeNull();

    const { container: hiddenContainer } = render(
      <OpenSourceLogoWall owners={[makeOwner(1)]} hidden={true} />
    );
    expect(hiddenContainer.firstChild).toBeNull();
    it("loadOpenSourceWall skips fetching when opensource is off and fetches when on", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      isMember: true,
      hidden: false,
      owners: [makeOwner(1, 85000, 4)],
    });

    const offResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions"],
      fetcher
    );
    expect(offResult).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();

    const onResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions", "opensource"],
      fetcher
    );
    expect(fetcher).toHaveBeenCalledWith("octocat");
    expect(onResult?.owners).toHaveLength(1);
  });
});

  it("renders owner logos, PR counts, star counts, and GitHub links", () => {
    render(
      <OpenSourceLogoWall
        owners={[
          makeOwner(1, 85000, 4),
          { ...makeOwner(2, 12000, 1), owner: "single-pr-org" },
        ]}
      />
    );

    expect(
      screen.getByRole("heading", { name: "Merged into 2 organisations" })
    ).toBeInTheDocument();

    const link = screen.getByRole("link", { name: /org-1/i   it("loadOpenSourceWall skips fetching when opensource is off and fetches when on", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      isMember: true,
      hidden: false,
      owners: [makeOwner(1, 85000, 4)],
    });

    const offResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions"],
      fetcher
    );
    expect(offResult).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();

    const onResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions", "opensource"],
      fetcher
    );
    expect(fetcher).toHaveBeenCalledWith("octocat");
    expect(onResult?.owners).toHaveLength(1);
  });
});
    expect(link).toHaveAttribute("href", "https://github.com/org-1");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("4 PRs · 85k★")).toBeInTheDocument();
    expect(screen.getByText("1 PR · 12k★")).toBeInTheDocument();
    it("loadOpenSourceWall skips fetching when opensource is off and fetches when on", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      isMember: true,
      hidden: false,
      owners: [makeOwner(1, 85000, 4)],
    });

    const offResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions"],
      fetcher
    );
    expect(offResult).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();

    const onResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions", "opensource"],
      fetcher
    );
    expect(fetcher).toHaveBeenCalledWith("octocat");
    expect(onResult?.owners).toHaveLength(1);
  });
});

  it("shows top 6 owners initially and expands on +N more click", () => {
    const owners = Array.from({ length: 8 }, (_, i) => makeOwner(i + 1));
    render(<OpenSourceLogoWall owners={owners} />);

    expect(
      screen.getByRole("heading", { name: "Merged into 8 organisations" })
    ).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(6);

    const expandBtn = screen.getByRole("button", { name: "+2 more"   it("loadOpenSourceWall skips fetching when opensource is off and fetches when on", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      isMember: true,
      hidden: false,
      owners: [makeOwner(1, 85000, 4)],
    });

    const offResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions"],
      fetcher
    );
    expect(offResult).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();

    const onResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions", "opensource"],
      fetcher
    );
    expect(fetcher).toHaveBeenCalledWith("octocat");
    expect(onResult?.owners).toHaveLength(1);
  });
});
    fireEvent.click(expandBtn);

    expect(screen.getAllByRole("link")).toHaveLength(8);
    expect(screen.queryByRole("button", { name: /\+2 more/i })).toBeNull();
    it("loadOpenSourceWall skips fetching when opensource is off and fetches when on", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      isMember: true,
      hidden: false,
      owners: [makeOwner(1, 85000, 4)],
    });

    const offResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions"],
      fetcher
    );
    expect(offResult).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();

    const onResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions", "opensource"],
      fetcher
    );
    expect(fetcher).toHaveBeenCalledWith("octocat");
    expect(onResult?.owners).toHaveLength(1);
  });
});

  it("gates rendering based on shouldShowOpenSourceWall(public_widgets)", () => {
    const owners = [makeOwner(1, 85000, 4)];
    const withoutOpenSource = ["streak", "contributions"];
    const withOpenSource = ["streak", "contributions", "opensource"];

    expect(shouldShowOpenSourceWall(withoutOpenSource)).toBe(false);
    expect(shouldShowOpenSourceWall(withOpenSource)).toBe(true);

    const { rerender, container } = render(
      <OpenSourceLogoWall
        owners={owners}
        hidden={!shouldShowOpenSourceWall(withoutOpenSource)}
      />
    );
    expect(container.firstChild).toBeNull();
    expect(
      screen.queryByRole("heading", { name: /Merged into/i })
    ).toBeNull();

    rerender(
      <OpenSourceLogoWall
        owners={owners}
        hidden={!shouldShowOpenSourceWall(withOpenSource)}
      />
    );
    expect(
      screen.getByRole("heading", { name: "Merged into 1 organisation" })
    ).toBeInTheDocument();
    it("loadOpenSourceWall skips fetching when opensource is off and fetches when on", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      isMember: true,
      hidden: false,
      owners: [makeOwner(1, 85000, 4)],
    });

    const offResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions"],
      fetcher
    );
    expect(offResult).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();

    const onResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions", "opensource"],
      fetcher
    );
    expect(fetcher).toHaveBeenCalledWith("octocat");
    expect(onResult?.owners).toHaveLength(1);
  });
});
  it("loadOpenSourceWall skips fetching when opensource is off and fetches when on", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      isMember: true,
      hidden: false,
      owners: [makeOwner(1, 85000, 4)],
    });

    const offResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions"],
      fetcher
    );
    expect(offResult).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();

    const onResult = await loadOpenSourceWall(
      "octocat",
      ["streak", "contributions", "opensource"],
      fetcher
    );
    expect(fetcher).toHaveBeenCalledWith("octocat");
    expect(onResult?.owners).toHaveLength(1);
  });
});
