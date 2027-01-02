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
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import hi from "../../messages/hi.json";
import WrappedExperience from "../../src/components/WrappedExperience";
import type { WrappedStats } from "../../src/lib/wrapped";

const mocks = vi.hoisted(() => ({
  back: vi.fn(),
  push: vi.fn(),
  start: vi.fn(async () => {}),
  stop: vi.fn(),
  setMuted: vi.fn(),
  blip: vi.fn(),
  dispose: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: mocks.back, push: mocks.push }),
}));

vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: { user: { image: "https://avatars.githubusercontent.com/u/1?v=4" } },
    status: "authenticated",
  }),
}));

// jsdom has no Web Audio; the player only needs to call the tune.
vi.mock("../../src/components/wrapped/chiptune", () => ({
  Chiptune: class {
    start = mocks.start;
    stop = mocks.stop;
    setMuted = mocks.setMuted;
    blip = mocks.blip;
    dispose = mocks.dispose;
  },
  isChiptuneSupported: () => true,
}));

vi.mock("../../src/components/buddy/useBitOnStage", () => ({
  useBitOnStage: () => {},
}));

vi.mock("html-to-image", () => ({
  toBlob: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
}));

const messagesByLocale = { en, es, hi } as const;

function renderWrapped(locale: keyof typeof messagesByLocale = "en") {
  return render(
    <NextIntlClientProvider locale={locale} messages={messagesByLocale[locale]}>
      <WrappedExperience />
    </NextIntlClientProvider>
  );
}

function reply(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  );
}

const monthly = [40, 60, 80, 90, 100, 120, 130, 110, 150, 140, 230, 150];

const mockStats: WrappedStats = {
  username: "octocat",
  year: 2026,
  totalCommits: 1420,
  longestStreak: 42,
  prsMerged: 88,
  activeDays: 215,
  mostProductiveMonth: { name: "November", commits: 230 },
  mostContributedRepo: { name: "devtrack/core", commits: 650 },
  topLanguages: [
    { name: "TypeScript", bytes: 65000, percentage: 65 },
    { name: "Rust", bytes: 25000, percentage: 25 },
    { name: "Python", bytes: 10000, percentage: 10 },
  ],
  peakCodingHour: { hour: 14, label: "2 PM", commits: 340 },
  personality: {
    id: "crusader",
    name: "Code Crusader",
    icon: "⚔️",
    description: "Always ready to conquer new codebases.",
    reason: "High velocity across multiple repos.",
  },
  generatedAt: "2026-11-26T00:00:00Z",
  partial: false,
  monthlyContributions: monthly,
  weekdayContributions: [100, 300, 250, 200, 180, 220, 170],
  hourCounts: Array.from({ length: 24 }, (_, hour) =>
    hour === 14 ? 340 : hour % 5
  ),
  dailyLevels: "0123401234".repeat(36) + "01234",
};

const nextButton = () => screen.getByRole("button", { name: "Next story" });
const previousButton = () =>
  screen.getByRole("button", { name: "Previous story" });

async function startStories(locale: keyof typeof messagesByLocale = "en") {
  renderWrapped(locale);
  const start = await screen.findByRole("button", {
    name: messagesByLocale[locale].wrapped.stories.start as string,
  });
  fireEvent.click(start);
}

/** Presses Next until `text` is on screen (or the stories run out). */
function advanceUntil(text: string | RegExp) {
  for (let step = 0; step < 15; step += 1) {
    if (screen.queryAllByText(text).length > 0) return;
    fireEvent.click(nextButton());
  }
  throw new Error(`Never reached a story showing ${String(text)}`);
}

describe("WrappedExperience", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    // The recap's default year follows the calendar; keep it in 2026.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 15, 12));
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState({}, "", "/wrapped");
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  describe("before the stories start", () => {
    it("opens on last year's recap during January", async () => {
      vi.setSystemTime(new Date(2027, 0, 1, 9));
      fetchMock.mockReturnValue(reply(200, mockStats));
      renderWrapped();

      expect(await screen.findByText("Your 2026 in code")).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/wrapped?year=2026",
        expect.objectContaining({ cache: "no-store" })
      );
      // The new year can still be picked.
      expect(screen.getByRole("option", { name: "2027" })).toBeInTheDocument();
    });

    it("opens on the current year from February", async () => {
      vi.setSystemTime(new Date(2027, 1, 1, 9));
      fetchMock.mockReturnValue(reply(200, { ...mockStats, year: 2027 }));
      renderWrapped();

      expect(await screen.findByText("Your 2027 in code")).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/wrapped?year=2027",
        expect.anything()
      );
    });

    it("shows the loader, then the start screen for the year", async () => {
      fetchMock.mockReturnValue(reply(200, mockStats));
      renderWrapped();

      expect(screen.getByRole("status")).toBeInTheDocument();
      expect(await screen.findByText("Your 2026 in code")).toBeInTheDocument();
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/wrapped?year=2026",
        expect.objectContaining({ cache: "no-store" })
      );
      expect(
        screen.getByRole("button", { name: "▶ Press start" })
      ).toBeInTheDocument();
      // No music until the player presses start.
      expect(mocks.start).not.toHaveBeenCalled();
    });

    it("shows the error screen when the request fails, and retries on Continue", async () => {
      fetchMock.mockRejectedValueOnce(new Error("Network failed"));
      fetchMock.mockReturnValueOnce(reply(200, mockStats));
      renderWrapped();

      expect(
        await screen.findByText("Wrapped is taking a breather")
      ).toBeInTheDocument();
      expect(
        screen.getByText("We could not build your Year in Code right now.")
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /continue/i }));
      expect(await screen.findByText("Your 2026 in code")).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("treats an HTTP error or a malformed payload as an error", async () => {
      fetchMock.mockReturnValueOnce(reply(500, { error: "boom" }));
      renderWrapped();
      expect(
        await screen.findByText("Wrapped is taking a breather")
      ).toBeInTheDocument();
      cleanup();

      const { topLanguages: _dropped, ...withoutLanguages } = mockStats;
      fetchMock.mockReturnValueOnce(reply(200, withoutLanguages));
      renderWrapped();
      expect(
        await screen.findByText("Wrapped is taking a breather")
      ).toBeInTheDocument();
    });

    it("notes an in-progress year", async () => {
      fetchMock.mockReturnValue(reply(200, { ...mockStats, partial: true }));
      renderWrapped();
      expect(await screen.findByText(/still in progress/i)).toBeInTheDocument();
    });

    it("refetches for the chosen year and reads ?year from the URL", async () => {
      const lastYear = new Date().getFullYear() - 1;
      window.history.replaceState({}, "", `/wrapped?year=${lastYear}`);
      fetchMock.mockImplementation((url: string) =>
        reply(200, { ...mockStats, year: Number(url.split("=")[1]) })
      );
      renderWrapped();

      await waitFor(() =>
        expect(fetchMock).toHaveBeenLastCalledWith(
          `/api/wrapped?year=${lastYear}`,
          expect.anything()
        )
      );
      const select = await screen.findByLabelText("Year");
      expect(select).toHaveValue(String(lastYear));

      fireEvent.change(select, { target: { value: String(lastYear - 1) } });
      await waitFor(() =>
        expect(fetchMock).toHaveBeenLastCalledWith(
          `/api/wrapped?year=${lastYear - 1}`,
          expect.anything()
        )
      );
      expect(
        await screen.findByText(`Your ${lastYear - 1} in code`)
      ).toBeInTheDocument();
    });
  });

  describe("the story player", () => {
    it("starts the tune and the first story on Press start", async () => {
      fetchMock.mockReturnValue(reply(200, mockStats));
      await startStories();

      expect(mocks.start).toHaveBeenCalledTimes(1);
      expect(
        screen.getByRole("heading", { name: "Hey @octocat" })
      ).toBeInTheDocument();
      expect(screen.getByText("Story 1 of 12")).toBeInTheDocument();
      expect(
        screen.getByRole("group", { name: "Story progress" })
      ).toBeInTheDocument();
      expect(previousButton()).toBeDisabled();
    });

    it("moves with the arrow buttons and the keyboard, with a blip each time", async () => {
      fetchMock.mockReturnValue(reply(200, mockStats));
      await startStories();

      fireEvent.click(nextButton());
      expect(screen.getByText("This year you pushed")).toBeInTheDocument();
      expect(screen.getByText("1,420")).toBeInTheDocument();
      expect(mocks.blip).toHaveBeenCalledTimes(1);

      fireEvent.keyDown(window, { key: "ArrowRight" });
      expect(screen.getByText("You showed up on")).toBeInTheDocument();
      expect(screen.getByText("215")).toBeInTheDocument();

      fireEvent.keyDown(window, { key: "ArrowLeft" });
      fireEvent.keyDown(window, { key: "ArrowLeft" });
      expect(
        screen.getByRole("heading", { name: "Hey @octocat" })
      ).toBeInTheDocument();
      expect(mocks.blip).toHaveBeenCalledTimes(4);
    });

    it("advances when the progress bar finishes", async () => {
      fetchMock.mockReturnValue(reply(200, mockStats));
      await startStories();

      const fill = document.querySelector(".wr-fill");
      expect(fill).not.toBeNull();
      // jsdom has no AnimationEvent, so React listens for the prefixed name.
      const name =
        "AnimationEvent" in window ? "animationend" : "webkitAnimationEnd";
      fireEvent(fill!, new Event(name, { bubbles: true }));
      expect(screen.getByText("This year you pushed")).toBeInTheDocument();
    });

    it("pauses with the button and with Space", async () => {
      fetchMock.mockReturnValue(reply(200, mockStats));
      await startStories();
      const frame = () => document.querySelector(".wr")!;

      fireEvent.click(screen.getByRole("button", { name: "Pause" }));
      expect(frame()).toHaveAttribute("data-paused", "true");
      fireEvent.click(screen.getByRole("button", { name: "Resume" }));
      expect(frame()).toHaveAttribute("data-paused", "false");

      fireEvent.keyDown(window, { key: " " });
      expect(frame()).toHaveAttribute("data-paused", "true");
    });

    it("remembers a muted choice and starts silently next time", async () => {
      fetchMock.mockImplementation(() => reply(200, mockStats));
      await startStories();

      fireEvent.click(screen.getByRole("button", { name: "Turn sound off" }));
      expect(mocks.setMuted).toHaveBeenCalledWith(true);
      expect(window.localStorage.getItem("devtrack:wrapped-muted")).toBe("1");
      cleanup();
      mocks.start.mockClear();

      await startStories();
      expect(mocks.start).not.toHaveBeenCalled();
      expect(
        screen.getByRole("button", { name: "Turn sound on" })
      ).toBeInTheDocument();
    });

    it("closes on Escape, going back to where the player came from", async () => {
      fetchMock.mockReturnValue(reply(200, mockStats));
      await startStories();

      fireEvent.keyDown(window, { key: "Escape" });
      expect(mocks.stop).toHaveBeenCalled();
      expect(mocks.back.mock.calls.length + mocks.push.mock.calls.length).toBe(
        1
      );
    });

    it("tells each part of the year in order", async () => {
      fetchMock.mockReturnValue(reply(200, mockStats));
      await startStories();

      advanceUntil("Your best combo");
      expect(screen.getByText("42")).toBeInTheDocument();

      advanceUntil("Your power-up month");
      expect(screen.getByText("November")).toBeInTheDocument();
      expect(
        screen.getByText("230 contributions landed in November.")
      ).toBeInTheDocument();

      advanceUntil("You code most on");
      expect(screen.getByText("Monday")).toBeInTheDocument();

      advanceUntil("Your main weapon");
      expect(screen.getByText("TypeScript")).toBeInTheDocument();

      advanceUntil("You got");
      expect(screen.getByText("88")).toBeInTheDocument();

      advanceUntil("Most of your commits went to");
      expect(screen.getByText("650 commits")).toBeInTheDocument();

      advanceUntil("You code best at");
      expect(screen.getByText("2 PM")).toBeInTheDocument();
      expect(screen.getByText(/Daylight builder/)).toBeInTheDocument();

      advanceUntil("This year you played as");
      expect(screen.getByText("Code Crusader")).toBeInTheDocument();
      expect(
        screen.getByText("Always ready to conquer new codebases.")
      ).toBeInTheDocument();
    });

    it("skips the weekday story for older cached recaps without the series", async () => {
      const { weekdayContributions: _w, ...older } = mockStats;
      fetchMock.mockReturnValue(reply(200, older));
      await startStories();

      expect(screen.getByText("Story 1 of 11")).toBeInTheDocument();
      advanceUntil("Your main weapon");
      expect(screen.queryByText("You code most on")).not.toBeInTheDocument();
    });

    it("covers empty languages and an unknown peak hour", async () => {
      fetchMock.mockReturnValue(
        reply(200, {
          ...mockStats,
          topLanguages: [],
          peakCodingHour: { hour: null, label: "", commits: 0 },
        })
      );
      await startStories();

      advanceUntil("Your main weapon");
      expect(screen.getByText("No language data yet.")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "How languages are counted" })
      ).not.toBeInTheDocument();

      advanceUntil("You code best at");
      expect(
        screen.getByText("Not enough commit times to read your clock.")
      ).toBeInTheDocument();
    });

    it("explains the language shares on the languages story, holding the story while open", async () => {
      fetchMock.mockReturnValue(reply(200, mockStats));
      await startStories();
      advanceUntil("Your main weapon");

      const info = screen.getByRole("button", {
        name: "How languages are counted",
      });
      fireEvent.focus(info);
      expect(document.querySelector(".wr")).toHaveAttribute(
        "data-paused",
        "true"
      );
      fireEvent.click(info);
      expect(info).toHaveAttribute("aria-expanded", "true");
      expect(
        screen.getByText("Your 10 most-committed repos in 2026.")
      ).toBeInTheDocument();

      // Escape closes the tooltip, not the whole recap.
      fireEvent.keyDown(window, { key: "Escape" });
      expect(mocks.back).not.toHaveBeenCalled();
      expect(mocks.push).not.toHaveBeenCalled();
    });

    it("hides a private top repository's name", async () => {
      fetchMock.mockReturnValue(
        reply(200, {
          ...mockStats,
          mostContributedRepo: { name: "No public repository", commits: 0 },
        })
      );
      await startStories();
      advanceUntil("Most of your commits went to");
      expect(
        screen.getByText("Your top repository is private, so it stays secret.")
      ).toBeInTheDocument();
    });
  });

  describe("the share card", () => {
    it("ends on a card to share, with both sizes, links and a replay", async () => {
      fetchMock.mockReturnValue(reply(200, mockStats));
      await startStories();
      advanceUntil("Your 2026 card");

      expect(nextButton()).toBeDisabled();
      expect(
        screen.getByRole("img", { name: "2026 Year in Code card for octocat" })
      ).toBeInTheDocument();
      expect(screen.getByRole("radio", { name: /Story/ })).toBeChecked();
      fireEvent.click(screen.getByRole("radio", { name: /Post/ }));
      expect(screen.getByRole("radio", { name: /Post/ })).toBeChecked();

      // Each network opens its own composer with the caption; the card is
      // downloaded alongside it for upload.
      const open = vi.spyOn(window, "open").mockReturnValue(null);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /^X:/ }));
      });
      const xUrl = decodeURIComponent(String(open.mock.calls[0][0]));
      expect(xUrl).toContain("x.com/intent/post");
      expect(xUrl).toContain("@Devtracklive");
      // A localhost link can't be previewed by X, so it points at the site.
      expect(xUrl).toContain(
        "https://devtrack.live/wrapped?year=2026&utm_source=x&utm_medium=social&utm_campaign=wrapped"
      );
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /^LinkedIn:/ }));
      });
      expect(String(open.mock.calls[1][0])).toContain(
        "linkedin.com/feed/?shareActive=true"
      );
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /^WhatsApp:/ }));
      });
      for (const [call, source] of [
        [1, "linkedin"],
        [2, "whatsapp"],
      ] as const)
        expect(
          new URL(String(open.mock.calls[call][0])).searchParams.get("text")
        ).toContain(
          `https://devtrack.live/wrapped?year=2026&utm_source=${source}&utm_medium=social&utm_campaign=wrapped`
        );
      open.mockRestore();
      for (const name of [/^Instagram:/, /^WhatsApp:/]) {
        expect(screen.getByRole("button", { name })).toBeInTheDocument();
      }
      expect(screen.getByRole("button", { name: "More" })).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Download" })
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "↺ Replay" }));
      expect(
        screen.getByRole("heading", { name: "Hey @octocat" })
      ).toBeInTheDocument();
    });

    it("copies the recap link", async () => {
      const writeText = vi.fn(async () => {});
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
      });
      fetchMock.mockReturnValue(reply(200, mockStats));
      await startStories();
      advanceUntil("Your 2026 card");

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
      });
      // Shared links from a local server point at the live site.
      expect(writeText).toHaveBeenCalledWith(
        "https://devtrack.live/wrapped?year=2026&utm_source=copy&utm_medium=social&utm_campaign=wrapped"
      );
      expect(
        await screen.findByRole("button", { name: "Link copied" })
      ).toBeInTheDocument();
    });
  });

  describe("translations", () => {
    it("formats numbers, months and personas for Spanish and Hindi", async () => {
      const weekend = {
        ...mockStats,
        personality: {
          id: "weekend_warrior",
          name: "Weekend Warrior",
          icon: "🔥",
          description: "x",
          reason: "45% of commits on weekends",
        },
      };
      fetchMock.mockReturnValue(reply(200, weekend));
      await startStories("es");

      fireEvent.click(
        screen.getByRole("button", { name: es.wrapped.stories.next })
      );
      expect(
        screen.getByText(new Intl.NumberFormat("es").format(1420))
      ).toBeInTheDocument();
      advanceUntilLocale(
        es.wrapped.stories.next,
        es.wrapped.stories.slides.month.lead
      );
      expect(screen.getByText("noviembre")).toBeInTheDocument();
      advanceUntilLocale(
        es.wrapped.stories.next,
        es.wrapped.stories.slides.clock.lead
      );
      expect(screen.getByText("14:00")).toBeInTheDocument();
      advanceUntilLocale(
        es.wrapped.stories.next,
        es.wrapped.stories.slides.persona.lead
      );
      expect(
        screen.getByText(es.wrapped.personas.weekend_warrior.name)
      ).toBeInTheDocument();
      cleanup();

      fetchMock.mockReturnValue(reply(200, mockStats));
      await startStories("hi");
      fireEvent.click(
        screen.getByRole("button", { name: hi.wrapped.stories.next })
      );
      expect(
        screen.getByText(new Intl.NumberFormat("hi").format(1420))
      ).toBeInTheDocument();
    });
  });
});

function advanceUntilLocale(nextLabel: string, text: string) {
  for (let step = 0; step < 15; step += 1) {
    if (screen.queryAllByText(text).length > 0) return;
    fireEvent.click(screen.getByRole("button", { name: nextLabel }));
  }
  throw new Error(`Never reached a story showing ${text}`);
}
