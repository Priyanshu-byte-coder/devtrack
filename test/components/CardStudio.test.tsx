import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTrip } from "@/components/buddy/flight";
import CardStudio, { type StudioCard } from "@/components/profile/CardStudio";
import messages from "../../messages/en.json";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError } }));

const RANKED: StudioCard = {
  hidden: [],
  card: {
    state: "ranked",
    login: "octocat",
    rank: 14,
    total: 1204,
    tier: "gold",
    scoreV2: 688,
    level: 21,
    movement: { kind: "same" },
    streak: 128,
    commits: 4821,
    prs: 312,
    reviews: 96,
    opensource: 27,
    badges: 31,
  },
};
const HIDDEN: StudioCard = {
  hidden: ["streak", "commits", "level", "opensource"],
  card: {
    ...RANKED.card,
    streak: null,
    commits: null,
    level: null,
    opensource: null,
  } as StudioCard["card"],
};
const UNRANKED: StudioCard = {
  hidden: [],
  card: { state: "unranked", login: "octocat" },
};
const STANDARD = "wide-trophy-tier-score.streak.commits.prs";

const openQr = vi.fn();
const show = (studio = RANKED) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <CardStudio
        studio={studio}
        username="Octocat"
        profileUrl="https://devtrack.example/u/octocat"
        shareText="I'm #14"
        onOpenQr={openQr}
      />
    </NextIntlClientProvider>
  );

const preview = () => screen.getByRole("img", { name: /^Preview of/ });
const pick = (name: string) =>
  fireEvent.click(screen.getByRole("radio", { name }));
const stat = (name: string) =>
  within(screen.getByRole("group", { name: /^Stats/ })).getByRole("checkbox", {
    name: new RegExp(`${name}$`),
  });
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

/** Tells the studio whether it fills the screen. */
let onScreen: (isIntersecting: boolean) => void;

const writeText = vi.fn();
const fetchMock = vi.fn();

beforeEach(() => {
  localStorage.clear();
  toastError.mockReset();
  openQr.mockReset();
  writeText.mockReset().mockResolvedValue(undefined);
  fetchMock.mockReset().mockResolvedValue({
    ok: true,
    blob: async () => new Blob(["png"]),
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        onScreen = (isIntersecting) => callback([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    }
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  URL.createObjectURL = vi.fn(() => "blob:card");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("share studio", () => {
  it("needs no choices: one press downloads the standard card", async () => {
    show();
    expect(preview()).toHaveTextContent("GOLD#14OF 1,204688SCORE");
    expect(fetchMock).not.toHaveBeenCalled();
    press("Download");
    await waitFor(() =>
      expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled()
    );
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      // Not the hosted card: the CDN may hold an older one than the preview.
      `/api/user/card/${STANDARD}`
    );
    expect(localStorage.getItem("devtrack:card")).toBeNull();
  });

  it("changes the preview without asking the server", () => {
    show();
    pick("Rocket");
    pick("Pink");
    const art = preview().querySelector('img[src^="/og/art/"]');
    expect(art).toHaveAttribute("src", "/og/art/rocket-pink.png");
    pick("Square");
    expect(preview().innerHTML).toContain("width: 1080px; height: 1080px");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows up to four numbers; a fifth replaces the oldest", () => {
    show();
    expect(stat("Reviews")).not.toBeChecked();
    fireEvent.click(stat("Reviews"));
    expect(stat("Reviews")).toBeChecked();
    expect(stat("Score")).not.toBeChecked();
    expect(preview()).toHaveTextContent("96REVIEWS");
    expect(preview()).not.toHaveTextContent("688");
    // In the server's order, not the order they were picked.
    fireEvent.click(stat("Score"));
    expect(preview()).toHaveTextContent(/688SCORE.*96REVIEWS/);
  });

  it("always keeps one number", () => {
    show();
    for (const name of ["Streak", "Commits", "Pull requests", "Score"])
      fireEvent.click(stat(name));
    expect(stat("Score")).toBeChecked();
  });

  it("shows hidden numbers as locked and leaves them off the card", () => {
    show(HIDDEN);
    expect(stat("Commits")).toBeDisabled();
    expect(stat("Commits")).toHaveAccessibleDescription(
      "Hidden in your settings"
    );
    expect(preview()).toHaveTextContent("688SCORE312PRS96REVIEWS31BADGES");
    expect(preview()).not.toHaveTextContent("COMMITS");
  });

  it("clears the corner of the screen while it is in view", () => {
    const { unmount } = show();
    expect(getTrip().away).toBe(false);

    onScreen(true);
    expect(getTrip()).toMatchObject({ away: true, borrowed: true });
    expect(document.body).toHaveAttribute("data-studio");

    onScreen(false);
    expect(getTrip().away).toBe(false);
    expect(document.body).not.toHaveAttribute("data-studio");

    onScreen(true);
    unmount();
    expect(getTrip().away).toBe(false);
    expect(document.body).not.toHaveAttribute("data-studio");
  });

  it("remembers the card", () => {
    const { unmount } = show();
    pick("Arcade");
    pick("Green");
    unmount();
    show();
    expect(screen.getByRole("radio", { name: "Arcade" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Green" })).toBeChecked();
  });

  it("drops remembered numbers that are hidden now", () => {
    localStorage.setItem("devtrack:card", "wide-rocket-pink-commits.reviews");
    show(HIDDEN);
    expect(stat("Reviews")).toBeChecked();
    expect(stat("Commits")).not.toBeChecked();
  });

  it("starts fresh from a remembered card it can't read", () => {
    localStorage.setItem("devtrack:card", "<script>");
    show();
    expect(screen.getByRole("radio", { name: "Trophy" })).toBeChecked();
  });

  it("copies the profile link, with the card once it isn't the standard one", async () => {
    show();
    press("Copy link");
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        "https://devtrack.example/u/octocat?utm_source=copy&utm_medium=social&utm_campaign=share"
      )
    );
    pick("Pyramid");
    fireEvent.click(screen.getByRole("button", { name: /Copied!|Copy link/ }));
    await waitFor(() =>
      expect(writeText).toHaveBeenLastCalledWith(
        "https://devtrack.example/u/octocat?card=wide-pyramid-tier-score.streak.commits.prs&utm_source=copy&utm_medium=social&utm_campaign=share"
      )
    );
    const x = screen.getByRole("link", { name: /on X$/ }).getAttribute("href")!;
    const posted = new URL(new URL(x).searchParams.get("url")!);
    expect(posted.searchParams.get("card")).toContain("wide-pyramid");
    expect(posted.searchParams.get("utm_source")).toBe("x");
  });

  it("copies README code for the card as it looks", async () => {
    show();
    pick("README");
    press("Copy README code");
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        "[![@Octocat on DevTrack](https://devtrack.example/api/badge/card/octocat/readme-trophy-tier-score.streak.commits.prs)](https://devtrack.example/u/octocat?utm_source=github&utm_medium=readme&utm_campaign=share-card)"
      )
    );
  });

  it("surprises with another backdrop and colour", () => {
    show();
    press("Surprise me");
    expect(screen.getByRole("radio", { name: "Trophy" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "My tier" })).not.toBeChecked();
  });

  it("says so when the card can't be drawn, instead of saving an error", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 503,
      blob: async () => new Blob(["{}"]),
    });
    show();
    press("Download");
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Download" })).toBeEnabled();
  });

  it("offers what makes sense without a rank", () => {
    show(UNRANKED);
    expect(preview()).toHaveTextContent("IS ONDEVTRACK");
    expect(screen.queryByRole("radio", { name: "Trophy" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "My tier" })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(
      screen.getByRole("link", { name: /Join the leaderboard/ })
    ).toHaveAttribute("href", "/claim");
  });

  it("doesn't ask someone to join who is waiting for their first rank", () => {
    show({ ...UNRANKED, counting: true });
    expect(screen.getByText(/once they're counted/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Join/ })).toBeNull();
  });

  it("opens the QR code", () => {
    show();
    press("QR code");
    expect(openQr).toHaveBeenCalled();
  });
});
