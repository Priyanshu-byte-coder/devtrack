import "@testing-library/jest-dom/vitest";
import {
  act,
  fireEvent,
  render as rtlRender,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../messages/en.json";
import type { StudioCard } from "../../src/components/profile/CardStudio";
import ShareProfileSection from "../../src/components/ShareProfileSection";
import {
  buildShareText,
  shareUrl,
} from "../../src/lib/gamification/share-text";

function render(ui: React.ReactElement) {
  return rtlRender(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>
  );
}

vi.mock("qrcode.react", () => ({ QRCodeCanvas: () => <canvas /> }));

const RANK = { rank: 1, total: 13, tier: "legend" as const, level: 54 };

describe("ShareProfileSection QR code", () => {
  it("opens the QR dialog on demand and closes it again", async () => {
    render(
      <ShareProfileSection
        username="octocat"
        streak={3}
        profileUrl="https://devtrack.example/u/octocat"
        isOwner={false}
        rank={null}
      />
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /qr code/i }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Close QR code modal" })
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("ShareProfileSection card and links", () => {
  it("previews the profile's real share card", () => {
    render(
      <ShareProfileSection
        username="Octocat"
        streak={3}
        profileUrl="https://devtrack.example/u/octocat"
        isOwner
        rank={RANK}
      />
    );
    const card = screen.getByRole("img", {
      name: /octocat's devtrack card: #1 of 13/i,
    });
    expect(card).toHaveAttribute("src", "/u/octocat/opengraph-image");
  });

  it("tags the X link with where it was shared", () => {
    render(
      <ShareProfileSection
        username="octocat"
        streak={3}
        profileUrl="https://devtrack.example/u/octocat"
        isOwner
        rank={RANK}
      />
    );
    const href = screen
      .getByRole("link", { name: /share octocat's profile on x/i })
      .getAttribute("href")!;
    const url = new URL(
      decodeURIComponent(new URL(href).searchParams.get("url")!)
    );
    expect(url.searchParams.get("utm_source")).toBe("x");
    expect(url.searchParams.get("utm_campaign")).toBe("share");
    expect(new URL(href).searchParams.get("text")).toContain("I'm #1 of 13");
  });
});

describe("ShareProfileSection for the owner", () => {
  const card = {
    state: "ranked" as const,
    login: "octocat",
    rank: 1,
    total: 13,
    tier: "legend" as const,
    scoreV2: 900,
    level: 54,
    movement: { kind: "same" as const },
    streak: 3,
    commits: 100,
    prs: 20,
    reviews: 5,
    opensource: 1,
    badges: 9,
  };
  let seen: (() => void) | undefined;

  beforeEach(() => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: (entries: unknown[]) => void) {
          seen = () => callback([{ isIntersecting: true }]);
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
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
  });

  const show = () =>
    render(
      <ShareProfileSection
        username="Octocat"
        streak={3}
        profileUrl="https://devtrack.example/u/octocat"
        isOwner
        rank={RANK}
        studio={{ card, hidden: [] }}
      />
    );

  it("loads the studio when it comes near the screen", async () => {
    show();
    expect(screen.queryByRole("img")).toBeNull();
    act(() => seen!());
    expect(
      await screen.findByRole("img", { name: /preview of octocat's/i })
    ).toBeInTheDocument();
    // The other tabs' pictures stay unloaded.
    expect(document.querySelector('img[src*="/api/badge/rank"]')).toBeNull();
  });

  it("opens the README tab for links to #readme-badges, again and again", async () => {
    window.history.replaceState(null, "", "/u/octocat#readme-badges");
    show();
    const tab = (name: string) => screen.getByRole("tab", { name });
    expect(tab("README")).toHaveAttribute("aria-selected", "true");
    expect(
      await screen.findByAltText("Your DevTrack rank badge")
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Hall of Fame card" })
    ).toBeInTheDocument();
    fireEvent.click(tab("Card"));
    expect(window.location.hash).toBe("");
    expect(tab("Card")).toHaveAttribute("aria-selected", "true");
    window.history.replaceState(null, "", "/u/octocat#readme-badges");
    fireEvent(window, new HashChangeEvent("hashchange"));
    expect(tab("README")).toHaveAttribute("aria-selected", "true");
  });

  it("has somewhere to scroll when that link is followed twice", async () => {
    show();
    render(<a href="#readme-badges">Put it on your README</a>);
    const link = screen.getByRole("link", { name: "Put it on your README" });
    const readme = screen.getByRole("tab", { name: "README" });
    fireEvent.click(link);
    await waitFor(() =>
      expect(readme).toHaveAttribute("aria-selected", "true")
    );
    // The second click changes nothing in the address, so no event fires and
    // the browser scrolls to the element it names.
    fireEvent.click(link);
    expect(window.location.hash).toBe("#readme-badges");
    expect(document.getElementById("readme-badges")).toContainElement(readme);
    expect(readme).toHaveAttribute("aria-selected", "true");
  });

  it("offers the ranked choices when the first rank arrives", async () => {
    const section = (studio: StudioCard) => (
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <ShareProfileSection
          username="Octocat"
          streak={3}
          profileUrl="https://devtrack.example/u/octocat"
          isOwner
          rank={null}
          studio={studio}
        />
      </NextIntlClientProvider>
    );
    const { rerender } = rtlRender(
      section({
        card: { state: "unranked", login: "octocat" },
        hidden: [],
        counting: true,
      })
    );
    act(() => seen!());
    await screen.findByRole("radio", { name: "Rocket" });
    rerender(section({ card, hidden: [] }));
    expect(screen.getByRole("radio", { name: "Trophy" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Commits/ })).toBeChecked();
  });

  it("moves between tabs with the arrow keys", () => {
    show();
    fireEvent.keyDown(screen.getByRole("tab", { name: "Card" }), {
      key: "ArrowLeft",
    });
    const qr = screen.getByRole("tab", { name: "QR code" });
    expect(qr).toHaveAttribute("aria-selected", "true");
    expect(qr).toHaveFocus();
  });
});

describe("buildShareText", () => {
  it("speaks in first person only for the owner", () => {
    expect(
      buildShareText({
        username: "octocat",
        isOwner: true,
        rank: RANK,
        streak: 0,
      })
    ).toMatch(/^I'm #1 of 13/);
    expect(
      buildShareText({
        username: "octocat",
        isOwner: false,
        rank: RANK,
        streak: 0,
      })
    ).toMatch(/^@octocat is #1 of 13/);
  });

  it("names the tier and level", () => {
    expect(
      buildShareText({
        username: "octocat",
        isOwner: true,
        rank: RANK,
        streak: 0,
      })
    ).toContain("Legend tier · LV 54");
  });

  it("falls back to the streak when the profile isn't ranked", () => {
    expect(
      buildShareText({
        username: "octocat",
        isOwner: false,
        rank: null,
        streak: 7,
      })
    ).toContain("@octocat's coding stats");
    expect(
      buildShareText({
        username: "octocat",
        isOwner: true,
        rank: null,
        streak: 7,
      })
    ).toContain("7-day streak");
  });

  it("omits a zero-day streak from unranked profile share text", () => {
    const profile = { username: "octocat", rank: null, streak: 0 };

    expect(buildShareText({ ...profile, isOwner: false })).toBe(
      "Check out @octocat's coding stats on DevTrack"
    );
    expect(buildShareText({ ...profile, isOwner: true })).toBe(
      "Tracking my coding on DevTrack. Climb the leaderboard with me:"
    );
  });

  it("adds UTM tags without dropping existing query parameters", () => {
    const url = new URL(
      shareUrl("https://devtrack.live/u/octocat?ref=readme", "linkedin")
    );
    expect(url.searchParams.get("ref")).toBe("readme");
    expect(url.searchParams.get("utm_source")).toBe("linkedin");
    expect(url.searchParams.get("utm_medium")).toBe("social");
  });
});
