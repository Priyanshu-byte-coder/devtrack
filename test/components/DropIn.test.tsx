import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DropIn from "@/components/leaderboard/DropIn";
import { getStageCast } from "@/components/leaderboard/stagePlayers";

const preview = {
  login: "OctoCat",
  name: null,
  member: true,
  tier: "gold",
  level: 12,
  rank: 7,
  rankEstimated: false,
  players: 40,
  streak: 3,
  contributions: 100,
  prs: 4,
  topLanguage: null,
};

function answer(body: unknown, ok = true) {
  const fetchMock = vi.fn().mockResolvedValue({ ok, json: async () => body });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function drop(login: string) {
  render(<DropIn />);
  fireEvent.change(screen.getByLabelText("GitHub username"), {
    target: { value: login },
  });
  fireEvent.click(screen.getByRole("button", { name: "Drop in" }));
}

describe("dropping a player onto the pyramid", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("puts them on their tier and says where they stand", async () => {
    answer(preview);
    drop("OctoCat");
    expect(await screen.findByText("Gold, level 12")).toBeTruthy();
    expect(screen.getByText("#7")).toBeTruthy();
    expect(getStageCast().guest).toMatchObject({
      username: "OctoCat",
      tier: "gold",
      rank: 7,
    });
  });

  it("offers the rank to people who haven't joined", async () => {
    answer({ ...preview, member: false, rank: null });
    drop("OctoCat");
    const link = await screen.findByRole("link", {
      name: "Join free with GitHub",
    });
    expect(link.getAttribute("href")).toBe("/claim?login=octocat");
  });

  it("explains a failed lookup", async () => {
    answer({ error: "not-found" }, false);
    drop("nobody-here");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "No public GitHub user"
    );
  });

  it("doesn't ask for an impossible username", () => {
    const fetchMock = answer(preview);
    drop("not a login!");
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
