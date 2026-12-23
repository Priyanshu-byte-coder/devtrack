import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RepoHealthExplorer from "@/components/repo-health/RepoHealthExplorer";
import type { RepoHealthScore } from "@/types/repo-health";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const account = vi.hoisted(() => ({ selectedAccount: null as string | null }));
vi.mock("@/components/AccountContext", () => ({
  useAccount: () => account,
}));
vi.mock("@/components/Link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
// The gauge and radar are lazy recharts components that don't matter here.
vi.mock("next/dynamic", () => ({ default: () => () => null }));

function health(repo: string, score: number): RepoHealthScore {
  return {
    repo,
    score,
    grade: score >= 70 ? "green" : score >= 40 ? "yellow" : "red",
    signals: {
      commitFrequency: 5,
      prMergeRate: 0.8,
      avgPrOpenTimeHours: 10,
      openIssuesCount: 2,
      daysSinceLastCommit: 1,
      contributorCount: 3,
      documentationScore: 50,
    },
  };
}

function reply(repos: RepoHealthScore[]) {
  return { ok: true, status: 200, json: async () => ({ repos }) };
}

function renderExplorer(locale = "en", messages: object = en) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <RepoHealthExplorer />
    </NextIntlClientProvider>
  );
}

const detailTitle = (name: string) =>
  screen.getByRole("heading", { level: 2, name });

describe("RepoHealthExplorer", () => {
  beforeEach(() => {
    account.selectedAccount = null;
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("opens the top-scoring repository once the scores load", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => reply([health("o/low", 40), health("o/top", 90)]))
    );
    renderExplorer();
    await waitFor(() => expect(detailTitle("top")).toBeInTheDocument());
  });

  it.each([
    {
      scenario:
        "selects the highest score when the previous selection is absent",
      nextRepos: [health("other/lower", 72), health("other/top", 95)],
      expectedRepo: "other/top",
    },
    {
      scenario: "keeps the previous selection when it is still present",
      nextRepos: [health("other/top", 95), health("shared/selected", 72)],
      expectedRepo: "shared/selected",
    },
    {
      scenario: "clears the details when the new account has no repositories",
      nextRepos: [],
      expectedRepo: null,
    },
  ])(
    "$scenario after an account switch",
    async ({ nextRepos, expectedRepo }) => {
      account.selectedAccount = "1";
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string) => {
          const id = new URL(input, "https://example.test").searchParams.get(
            "accountId"
          );
          return reply(
            id === "1"
              ? [health("initial/top", 90), health("shared/selected", 72)]
              : nextRepos
          );
        })
      );

      const { rerender } = renderExplorer();
      await waitFor(() => expect(detailTitle("top")).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: /shared\/selected/ }));
      expect(detailTitle("selected")).toBeInTheDocument();

      account.selectedAccount = "2";
      rerender(
        <NextIntlClientProvider locale="en" messages={en}>
          <RepoHealthExplorer />
        </NextIntlClientProvider>
      );

      if (expectedRepo) {
        const selected = await screen.findByRole("button", { pressed: true });
        expect(selected.getAttribute("aria-label")).toContain(expectedRepo);
        expect(screen.getByText(expectedRepo)).toBeInTheDocument();
      } else {
        await screen.findByText(en.repoHealth.explorer.noRepos);
        expect(screen.queryByText("shared/selected")).not.toBeInTheDocument();
        // One empty message, not a "pick a repository" prompt beside it.
        expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
      }
    }
  );

  it.each(["account", "window"] as const)(
    "does not show old scores when a new %s fails to load",
    async (scope) => {
      account.selectedAccount = "1";
      const fetchScores = vi
        .fn()
        .mockResolvedValueOnce(reply([health("old/previous", 90)]))
        .mockResolvedValueOnce({ ok: false, status: 502 })
        .mockResolvedValueOnce(reply([health("new/current", 77)]));
      vi.stubGlobal("fetch", fetchScores);
      const { rerender } = renderExplorer();
      await act(async () => {});
      expect(detailTitle("previous")).toBeInTheDocument();

      await act(async () => {
        if (scope === "account") {
          account.selectedAccount = "2";
          rerender(
            <NextIntlClientProvider locale="en" messages={en}>
              <RepoHealthExplorer />
            </NextIntlClientProvider>
          );
        } else {
          fireEvent.change(
            screen.getByLabelText("Analysis window", { selector: "select" }),
            {
              target: { value: "7" },
            }
          );
        }
      });

      expect(
        screen.getByText(en.repoHealth.explorer.loadError)
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /old\/previous/ })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("heading", { level: 2, name: "previous" })
      ).not.toBeInTheDocument();

      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: en.repoHealth.explorer.tryAgain })
        );
      });
      expect(detailTitle("current")).toBeInTheDocument();
      expect(
        screen.queryByText(en.repoHealth.explorer.loadError)
      ).not.toBeInTheDocument();
      expect(fetchScores).toHaveBeenNthCalledWith(
        3,
        scope === "account"
          ? "/api/metrics/repo-health?days=30&accountId=2"
          : "/api/metrics/repo-health?days=7&accountId=1"
      );
    }
  );

  it("keeps same-scope cards when Refresh fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(reply([health("o/keep", 83)]))
        .mockResolvedValueOnce({ ok: false, status: 502 })
    );
    renderExplorer();
    await act(async () => {});
    expect(detailTitle("keep")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Refresh health scores" })
      );
    });
    expect(
      screen.getByText(en.repoHealth.explorer.loadError)
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /o\/keep/ })).toBeInTheDocument();
  });

  it("selects the top repository again after Refresh", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => reply([health("o/top", 90), health("o/low", 40)]))
    );
    renderExplorer();
    await waitFor(() => expect(detailTitle("top")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /o\/low/ }));
    expect(detailTitle("low")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Refresh health scores" })
    );
    await waitFor(() => expect(detailTitle("top")).toBeInTheDocument());
  });

  it("ignores a slow response for a window that is no longer selected", async () => {
    const pending: Array<(value: unknown) => void> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise((resolve) => pending.push(resolve)))
    );
    renderExplorer();
    await waitFor(() => expect(pending).toHaveLength(1));

    fireEvent.change(
      screen.getByLabelText("Analysis window", { selector: "select" }),
      {
        target: { value: "7" },
      }
    );
    await waitFor(() => expect(pending).toHaveLength(2));

    // The newer request (7 days) answers first, then the older one (30 days).
    pending[1](reply([health("o/week", 80)]));
    await waitFor(() => expect(detailTitle("week")).toBeInTheDocument());
    pending[0](reply([health("o/month", 60)]));

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(detailTitle("week")).toBeInTheDocument();
    expect(screen.queryByText("month")).toBeNull();
  });

  it("shows the translated error for a failed request, not an English message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 502,
        json: async () => ({ error: "GitHub API error" }),
      }))
    );
    renderExplorer("es", es);
    expect(
      await screen.findByText(es.repoHealth.explorer.loadError)
    ).toBeInTheDocument();
    expect(screen.queryByText(/Failed to load/i)).toBeNull();
  });

  it("shows the translated error when the response says it failed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ error: "Unauthorized" }),
      }))
    );
    renderExplorer("es", es);
    expect(
      await screen.findByText(es.repoHealth.explorer.loadError)
    ).toBeInTheDocument();
    expect(screen.queryByText("Unauthorized")).toBeNull();
  });

  it("keeps the repository on screen when Refresh fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          reply([health("o/top", 90), health("o/low", 40)])
        )
        .mockResolvedValueOnce({ ok: false, status: 502 })
    );
    renderExplorer();
    await waitFor(() => expect(detailTitle("top")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /o\/low/ }));

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Refresh health scores" })
      );
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      en.repoHealth.explorer.loadError
    );
    expect(detailTitle("low")).toBeInTheDocument();
  });

  it("shows only the error, with no empty list or prompt, when nothing loaded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 502 }))
    );
    renderExplorer();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      en.repoHealth.explorer.loadError
    );
    expect(
      screen.queryByRole("complementary", {
        name: en.repoHealth.explorer.repoListAria,
      })
    ).toBeNull();
    expect(screen.queryByText(en.repoHealth.explorer.noRepos)).toBeNull();
  });

  it("says when GitHub's rate limit was reached, with the reset time", async () => {
    const resetAt = new Date(Date.now() + 20 * 60_000);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 429,
        json: async () => ({
          error: "GITHUB_RATE_LIMITED",
          message: "API rate limit exceeded",
          rateLimit: { resetAt: resetAt.toISOString() },
        }),
      }))
    );
    renderExplorer();
    const time = resetAt.toLocaleTimeString("en", {
      hour: "2-digit",
      minute: "2-digit",
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      `GitHub's API limit was reached. Try again after ${time}.`
    );
    expect(screen.queryByText(/API rate limit exceeded/)).toBeNull();
  });

  it("asks for the saved window only, not 30 days first", async () => {
    localStorage.setItem("devtrack_health_range", "90");
    const fetchScores = vi.fn(async () => reply([health("o/top", 90)]));
    vi.stubGlobal("fetch", fetchScores);
    renderExplorer();
    await waitFor(() => expect(detailTitle("top")).toBeInTheDocument());
    expect(fetchScores).toHaveBeenCalledTimes(1);
    expect(fetchScores).toHaveBeenCalledWith(
      "/api/metrics/repo-health?days=90"
    );
  });

  it("opens the repository named in ?repo= when it is in the results", async () => {
    window.history.replaceState(
      null,
      "",
      "/dashboard/repo-health?repo=o%2Flow"
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => reply([health("o/top", 90), health("o/low", 40)]))
    );
    try {
      renderExplorer();
      await waitFor(() => expect(detailTitle("low")).toBeInTheDocument());
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("notes when PR statistics are sampled", async () => {
    const sampled = health("o/big", 80);
    sampled.signals.prStatsSampled = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => reply([sampled]))
    );
    renderExplorer();
    expect(
      await screen.findByText(en.repoHealth.prStatsSampled)
    ).toBeInTheDocument();
  });
});
