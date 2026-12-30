import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import Podium, {
  type PodiumPlace,
} from "../../src/components/leaderboard/Podium";

function place(
  username: string,
  value: string,
  extra: Partial<PodiumPlace> = {}
): PodiumPlace {
  return {
    username,
    avatarUrl: `https://avatars.githubusercontent.com/${username}?s=144`,
    profileUrl: `/u/${username}`,
    value,
    valueLabel: "score",
    stats: [{ value: "1,204", label: "commits" }],
    tier: "gold",
    isYou: false,
    ...extra,
  };
}

const render = (
  places: PodiumPlace[],
  invite?: { place?: string; returnTo: string }
) =>
  renderToString(
    <Podium places={places} caption="Overall · all time" invite={invite} />
  );

describe("Podium", () => {
  it("lists the top three in rank order", () => {
    const html = render([
      place("ada", "929"),
      place("linus", "794"),
      place("grace", "710"),
    ]);
    const order = ["ada", "linus", "grace"].map((n) => html.indexOf(`/u/${n}`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).toContain("1st place");
    expect(html).toContain("3rd place");
  });

  it("marks the viewer and handles a board shorter than three", () => {
    const html = render([place("ada", "12", { isYou: true })]);
    expect(html).toContain(">You<");
    expect(html).not.toContain("2nd place");
  });

  it("marks players the viewer follows", () => {
    const html = render([place("ada", "12", { isFollowed: true })]);
    expect(html).toContain(">Following<");
  });

  it("only crowns first place", () => {
    const html = render([place("ada", "3"), place("linus", "2")]);
    expect(html.match(/viewBox="0 0 10 7"/g)).toHaveLength(1);
  });

  it("shows the server-rendered score, not a count-up from zero", () => {
    const html = render([place("ada", "929")]);
    expect(html).toContain(">929<");
  });

  it("shows what makes up the score, and the tier", () => {
    const html = render([place("ada", "929")]);
    expect(html).toContain("1,204");
    expect(html).toContain(">Gold<");
    // What picking a tier filters by.
    expect(html).toContain('data-tier="gold"');
  });

  it("invites signed-out visitors, naming the open board", () => {
    const places = [place("ada", "929")];
    const html = render(places, {
      place: "Pune",
      returnTo: "/leaderboard?city=Pune",
    }).replace(/<!-- -->/g, "");
    expect(html).toContain("where you&#x27;d land in Pune.");
    expect(html).toContain("Sign in with GitHub</a>");
    expect(html).toContain(
      'href="/auth/signin?callbackUrl=%2Fleaderboard%3Fcity%3DPune"'
    );
    expect(render(places)).not.toContain("Sign in with GitHub");
  });
});
