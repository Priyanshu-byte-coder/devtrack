import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../messages/en.json";
import QuestBoard from "@/components/quests/QuestBoard";
import type { Quest, QuestBoard as Board } from "@/lib/quests/types";

const quests: Quest[] = [
  {
    id: "review-queue",
    unit: "reviews",
    target: 1,
    repo: "octo-org/api",
    difficulty: "normal",
    xp: 15,
    facts: [
      {
        kind: "waiting",
        what: "reviews",
        count: 2,
        repo: "octo-org/api",
        repoCount: 2,
      },
      { kind: "recent", unit: "reviews", count: 0 },
    ],
  },
  {
    id: "steady-commits",
    unit: "commits",
    target: 12,
    repo: null,
    difficulty: "normal",
    xp: 120,
    facts: [{ kind: "recent", unit: "commits", count: 40 }],
  },
  {
    id: "report-issue",
    unit: "issues_opened",
    target: 1,
    repo: null,
    difficulty: "stretch",
    xp: 0,
    facts: [{ kind: "recent", unit: "issues_opened", count: 0 }],
  },
];

const templateBoard: Board = {
  version: 1,
  week: "2026-W49",
  weekNumber: 49,
  deadline: "2026-12-06",
  generatedAt: "2026-12-05T12:00:00.000Z",
  source: "template",
  fallbackReason: "no-key",
  introKey: "reviews",
  quests,
  accepted: {},
};

type Reply = { status?: number; body: unknown };

let replies: Record<string, Reply[]>;
let posts: Array<{ url: string; body: unknown }>;

function respond(url: string, init?: RequestInit) {
  if (init?.method === "POST")
    posts.push({ url, body: JSON.parse(String(init.body)) });
  const queue = replies[url];
  const reply = queue.length > 1 ? queue.shift()! : queue[0];
  return Promise.resolve(
    new Response(JSON.stringify(reply.body), {
      status: reply.status ?? 200,
      headers: { "content-type": "application/json" },
    })
  );
}

function boardReply(board: Board = templateBoard, used = 2): Reply {
  return { body: { board, player: "octocat", slots: { used, max: 5 } } };
}

function renderBoard() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <QuestBoard />
    </NextIntlClientProvider>
  );
}

beforeEach(() => {
  posts = [];
  replies = {
    "/api/quests": [boardReply()],
    "/api/quests/accept": [{ status: 201, body: { goalId: "goal-1" } }],
  };
  vi.stubGlobal("fetch", vi.fn(respond));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("QuestBoard", () => {
  it("shows template quests worded from the player's own numbers", async () => {
    renderBoard();
    expect(await screen.findByText("Clear the review queue")).toBeTruthy();
    expect(screen.getByText("Quest board · week 49")).toBeTruthy();
    expect(screen.getByText("2 PRs are waiting for your review.")).toBeTruthy();
    expect(screen.getByText("Review 1 PR")).toBeTruthy();
    expect(screen.getByText("in octo-org/api")).toBeTruthy();
    expect(screen.getByText("Keep the rhythm")).toBeTruthy();
    expect(
      screen.getByText(
        "You made 40 commits in the last 4 weeks. A little more this week."
      )
    ).toBeTruthy();
    expect(screen.getByText("Make 12 commits")).toBeTruthy();
    expect(screen.getByText("Worth 120 XP")).toBeTruthy();
    expect(screen.queryByText("Worth 0 XP")).toBeNull();
    expect(screen.getByText("Due Sunday")).toBeTruthy();
    expect(screen.getByText(/Template quests/)).toBeTruthy();
    expect(screen.getByText("3 free")).toBeTruthy();
    expect(
      screen.getAllByText(
        "2 PRs are waiting on your review, octocat. Somebody out there is refreshing their notifications."
      ).length
    ).toBeGreaterThan(0);
  });

  it("links each backlog quest to the matching GitHub search", async () => {
    renderBoard();
    await screen.findByText("Clear the review queue");
    const links = screen.getAllByRole("link", { name: "Open on GitHub" });
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe(
      "https://github.com/pulls?q=" +
        encodeURIComponent(
          "is:open is:pr review-requested:@me repo:octo-org/api"
        )
    );
  });

  it("shows Bit's own words on an AI board", async () => {
    replies["/api/quests"] = [
      boardReply({
        ...templateBoard,
        source: "ai",
        fallbackReason: undefined,
        intro: "2 PRs in octo-org/api need a reviewer. That's you.",
        quests: [
          {
            ...quests[0],
            title: "Review duty",
            why: "2 PRs wait for you in octo-org/api.",
          },
          ...quests.slice(1),
        ],
      }),
    ];
    renderBoard();
    expect(await screen.findByText("Review duty")).toBeTruthy();
    expect(
      screen.getByText("2 PRs wait for you in octo-org/api.")
    ).toBeTruthy();
    expect(
      screen.getAllByText("2 PRs in octo-org/api need a reviewer. That's you.")
        .length
    ).toBeGreaterThan(0);
    expect(screen.getByText(/Written by Bit \(AI\)/)).toBeTruthy();
  });

  it("accepts a quest into the Quest log", async () => {
    const synced = vi.fn();
    window.addEventListener("devtrack:sync", synced);
    renderBoard();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Accept quest: Keep the rhythm",
      })
    );

    expect(await screen.findByText("In quest log ✓")).toBeTruthy();
    expect(posts).toEqual([
      {
        url: "/api/quests/accept",
        body: { questId: "steady-commits", title: "Keep the rhythm" },
      },
    ]);
    expect(synced).toHaveBeenCalledTimes(1);
    expect(screen.getByText("2 free")).toBeTruthy();
    expect(
      screen.getByText("Keep the rhythm is in your quest log.")
    ).toBeTruthy();
    window.removeEventListener("devtrack:sync", synced);
  });

  it("explains a full Quest log and stops offering quests", async () => {
    replies["/api/quests/accept"] = [
      { status: 409, body: { error: "quest_log_full" } },
    ];
    renderBoard();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Accept quest: Clear the review queue",
      })
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(/Quest log full/)).toBeTruthy();
    for (const button of screen.getAllByRole("button", {
      name: /Accept quest/,
    })) {
      expect((button as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it("disables Accept when there are no free slots", async () => {
    replies["/api/quests"] = [boardReply(templateBoard, 5)];
    renderBoard();
    const button = await screen.findByRole("button", {
      name: "Accept quest: Clear the review queue",
    });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("0 free")).toBeTruthy();
  });

  it("marks quests already in the Quest log", async () => {
    replies["/api/quests"] = [
      boardReply({ ...templateBoard, accepted: { "review-queue": "goal-1" } }),
    ];
    renderBoard();
    expect(await screen.findByText("In quest log ✓")).toBeTruthy();
    expect(
      screen.queryByRole("button", {
        name: "Accept quest: Clear the review queue",
      })
    ).toBeNull();
  });

  it("explains GitHub's rate limit and retries", async () => {
    replies["/api/quests"] = [
      { status: 429, body: { error: "rate limited" } },
      boardReply(),
    ];
    renderBoard();
    expect(await screen.findByText(/GitHub is rate limiting/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(screen.getByText("Clear the review queue")).toBeTruthy()
    );
  });

  it("shows how last week went", async () => {
    replies["/api/quests"] = [
      boardReply({
        ...templateBoard,
        lastWeek: { offered: 3, accepted: 2, completed: 1 },
      }),
    ];
    renderBoard();
    expect(await screen.findByText(/Last week 1\/2 cleared/)).toBeTruthy();
  });

  it("handles an empty board", async () => {
    replies["/api/quests"] = [
      boardReply({
        ...templateBoard,
        quests: [],
        introKey: "empty",
        fallbackReason: "no-candidates",
      }),
    ];
    renderBoard();
    expect(await screen.findByText(/No quests this week/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Accept quest/ })).toBeNull();
  });
});
