import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import Podium, {
  type PodiumPlace,
} from "../../src/components/leaderboard/podium/Podium";

function place(
  name: string,
  value: string,
  rank: number,
  extra: Partial<PodiumPlace> = {}
): PodiumPlace {
  return {
    name,
    href: `/u/${name}`,
    faces: [`https://avatars.githubusercontent.com/${name}?s=260`],
    value,
    unit: "points",
    rank,
    ...extra,
  };
}

const render = (places: PodiumPlace[]) =>
  renderToString(
    <Podium label="Top three" places={places} tape="DECEMBER SEASON   " />
  )
    // React marks text-node boundaries with <!-- --> in SSR output.
    .replace(/<!-- -->/g, "");

describe("Podium", () => {
  it("keeps rank order in the DOM and says each place", () => {
    const html = render([
      place("ada", "929", 1),
      place("linus", "794", 2),
      place("grace", "710", 3),
    ]);
    const order = ["1st place,", "/u/linus", "2nd place,", "3rd place,"];
    const found = order.map((text) => html.indexOf(text));
    expect(found).not.toContain(-1);
    expect(found).toEqual([...found].sort((a, b) => a - b));
  });

  it("has the names and scores in the server's HTML, before any 3D", () => {
    const html = render([place("ada", "929", 1)]);
    expect(html).toContain('data-state="waiting"');
    expect(html).toContain('href="/u/ada"');
    expect(html).toContain(">929<");
  });

  it("leaves the towers nobody has taken open", () => {
    const html = render([place("ada", "12", 1)]);
    expect(html).not.toContain("2nd place");
    expect(html.match(/Open spot/g)).toHaveLength(2);
  });

  it("marks the viewer, and two that share a rank", () => {
    const html = render([
      place("ada", "12", 1, { note: "You" }),
      place("linus", "12", 1),
    ]);
    expect(html).toContain(">You<");
    expect(html).toContain(">Joint 1st<");
  });
});
