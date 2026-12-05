import React from "react";
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BadgeSection from "@/components/BadgeSection";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";

const toastErrorMock = vi.hoisted(() => vi.fn());

vi.mock("sonner", () => ({
  toast: {
    error: toastErrorMock,
  },
}));

function renderWithIntl(
  ui: React.ReactElement,
  locale: "en" | "es" = "en",
  messages: typeof enMessages = enMessages
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      {ui}
    </NextIntlClientProvider>
  );
}

describe("BadgeSection", () => {
  let writeTextMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    toastErrorMock.mockReset();
    writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders preview images and absolute markdown snippets with UTM profile links", () => {
    renderWithIntl(<BadgeSection username="OctoCat" />);

    const origin = window.location.origin;

    const rankImg = screen.getByAltText("Your DevTrack rank badge");
    expect(rankImg).toHaveAttribute("src", "/api/badge/rank?user=OctoCat");

    const streakImgs = screen.getAllByAltText("DevTrack Streak");
    expect(streakImgs).toHaveLength(2);
    expect(streakImgs[0]).toHaveAttribute(
      "src",
      "/api/badge/streak-shield?user=OctoCat"
    );

    const commitsImgs = screen.getAllByAltText("DevTrack Commits");
    expect(commitsImgs).toHaveLength(2);
    expect(commitsImgs[0]).toHaveAttribute(
      "src",
      "/api/badge/commits?user=OctoCat"
    );

    const expectedRankMd = `[![DevTrack rank](${origin}/api/badge/rank?user=OctoCat)](${origin}/u/octocat?utm_source=github&utm_medium=readme&utm_campaign=rank-badge)`;
    const expectedStreakMd = `[![DevTrack Streak](${origin}/api/badge/streak-shield?user=OctoCat)](${origin}/u/octocat?utm_source=github&utm_medium=readme&utm_campaign=streak-badge)`;
    const expectedCommitsMd = `[![DevTrack Commits](${origin}/api/badge/commits?user=OctoCat)](${origin}/u/octocat?utm_source=github&utm_medium=readme&utm_campaign=commits-badge)`;

    expect(screen.getByText(expectedRankMd)).toBeInTheDocument();
    expect(screen.getByText(expectedStreakMd)).toBeInTheDocument();
    expect(screen.getByText(expectedCommitsMd)).toBeInTheDocument();
    expect(
      screen.getByText(`${expectedStreakMd} ${expectedCommitsMd}`)
    ).toBeInTheDocument();
  });

  it("renders translated badge labels in Spanish", () => {
    renderWithIntl(<BadgeSection username="Alice" />, "es", esMessages);
    expect(screen.getByRole("heading", { name: "Muéstralo en GitHub" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Clasificación que muestra la insignia" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Temporada" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Esta semana" })).toBeInTheDocument();
  });

  it("updates rank badge preview URL and markdown when switching boards", () => {
    renderWithIntl(<BadgeSection username="Alice" />);
    const origin = window.location.origin;

    const globalBtn = screen.getByRole("button", { name: "Global" });
    const seasonBtn = screen.getByRole("button", { name: "Season" });
    const weekBtn = screen.getByRole("button", { name: "This week" });

    expect(globalBtn).toHaveAttribute("aria-pressed", "true");
    expect(seasonBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(seasonBtn);
    expect(seasonBtn).toHaveAttribute("aria-pressed", "true");
    expect(globalBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByAltText("Your DevTrack rank badge")).toHaveAttribute(
      "src",
      "/api/badge/rank?user=Alice&board=month"
    );
    expect(
      screen.getByText(
        `[![DevTrack rank](${origin}/api/badge/rank?user=Alice&board=month)](${origin}/u/alice?utm_source=github&utm_medium=readme&utm_campaign=rank-badge)`
      )
    ).toBeInTheDocument();

    fireEvent.click(weekBtn);
    expect(weekBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByAltText("Your DevTrack rank badge")).toHaveAttribute(
      "src",
      "/api/badge/rank?user=Alice&board=week"
    );
  });

  it("copies markdown to clipboard and shows toast for 2000ms", async () => {
    renderWithIntl(<BadgeSection username="Alice" />);
    const origin = window.location.origin;

    const toastEl = screen.getByRole("status").firstElementChild!;
    expect(toastEl).toHaveClass("opacity-0");

    const copyButtons = screen.getAllByRole("button", { name: /copy/i });
    expect(copyButtons).toHaveLength(4);

    await act(async () => {
      fireEvent.click(copyButtons[1]); // Streak badge
    });

    expect(writeTextMock).toHaveBeenCalledWith(
      `[![DevTrack Streak](${origin}/api/badge/streak-shield?user=Alice)](${origin}/u/alice?utm_source=github&utm_medium=readme&utm_campaign=streak-badge)`
    );
    expect(toastEl).toHaveClass("opacity-100");
    expect(toastEl).toHaveTextContent("Badge markdown copied to clipboard");

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    expect(toastEl).toHaveClass("opacity-0");
  });

  it("calls toast.error when clipboard copy fails", async () => {
    writeTextMock.mockRejectedValueOnce(new Error("Clipboard denied"));

    renderWithIntl(<BadgeSection username="Alice" />);

    const copyButtons = screen.getAllByRole("button", { name: /copy/i });
    await act(async () => {
      fireEvent.click(copyButtons[0]);
    });

    expect(toastErrorMock).toHaveBeenCalledWith(
      "Failed to copy badge markdown."
    );
    expect(screen.getByRole("status").firstElementChild).toHaveClass(
      "opacity-0"
    );
  });
});
