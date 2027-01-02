// The card renderer needs the real Uint8Array, not the one jsdom brings.
// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import sharp, { type Sharp } from "sharp";
import { describe, expect, it, vi } from "vitest";
import { GUIDES } from "@/content/guides";
import { DuelCard } from "@/lib/gamification/duel-card";
import {
  ShareCard,
  artFor,
  fitSize,
  minText,
  textEms,
  type ShareCardData,
} from "@/lib/gamification/share-card";
import { SiteCard, WrappedCard, titleLines } from "@/lib/og/site-card";
import { TIERS } from "@/lib/gamification/scoring";
import {
  CARD_ACCENTS,
  CARD_SCENES,
  CARD_STATS,
  type CardAccent,
} from "@/lib/gamification/card-spec";
import { StreakCard } from "@/lib/gamification/streak-card";
import { cardArt } from "@/lib/og/card-files";
import { cardResponse, shareCardResponse } from "@/lib/og/card-response";
import type { DuelFighter, DuelResult } from "@/lib/duel";

vi.mock("server-only", () => ({}));

const PUBLIC = join(__dirname, "..", "public");
const ranked: Extract<ShareCardData, { state: "ranked" }> = {
  state: "ranked",
  login: "octocat",
  rank: 14,
  total: 1204,
  tier: "gold",
  scoreV2: 688,
  level: 21,
  movement: { kind: "up", places: 2 },
  streak: 128,
  commits: 4821,
  prs: 312,
};
/** The words on a card, in order. */
const words = (card: React.ReactElement) =>
  renderToStaticMarkup(card)
    .replace(/<svg.*?<\/svg>/g, "")
    .split(/<[^>]+>/)
    .filter(Boolean)
    .map((w) => w.replaceAll("&#x27;", "'"));

describe("share card", () => {
  it("shows the tier, rank, score and three stats, and what to do next", () => {
    expect(words(<ShareCard data={ranked} />)).toEqual([
      "@octocat",
      "GOLD",
      "#14",
      "OF 1,204",
      "688",
      "SCORE",
      "128",
      "STREAK",
      "4,821",
      "COMMITS",
      "312",
      "PRS",
      "WHAT'S YOUR SCORE?",
      "DEVTRACK.LIVE",
    ]);
  });

  it("leaves out what the member hides", () => {
    const text = words(
      <ShareCard data={{ ...ranked, streak: null, commits: null }} />
    );
    expect(text).not.toContain("STREAK");
    expect(text).not.toContain("COMMITS");
    expect(text).toContain("PRS");
    // The level takes a free place.
    expect(text).toContain("LEVEL");
  });

  it.each([
    [1200, 630],
    [1080, 1080],
    [1080, 1920],
    [1200, 400],
  ])("draws the same facts at %ix%i", (width, height) => {
    const card = <ShareCard data={ranked} width={width} height={height} />;
    expect(renderToStaticMarkup(card)).toContain(
      `width:${width}px;height:${height}px`
    );
    for (const word of ["@octocat", "GOLD", "#14", "688", "128", "312"])
      expect(words(card)).toContain(word);
  });

  it("splits a very long name instead of shrinking it to nothing", () => {
    const text = words(
      <ShareCard
        data={{ ...ranked, login: "a-very-long-username-with-39-characters" }}
      />
    );
    expect(text.slice(0, 2)).toEqual([
      "@a-very-long-username-",
      "with-39-characters",
    ]);
  });

  it("asks for a score when there is nobody to name", () => {
    expect(words(<ShareCard data={{ state: "guest" }} />)).toEqual([
      "WHAT'S",
      "THIS DEV'S",
      "SCORE?",
      "WHAT'S YOUR SCORE?",
      "DEVTRACK.LIVE",
    ]);
  });

  it("has a picture on disk for every card", () => {
    for (const art of [
      ...TIERS.map((tier) => artFor({ ...ranked, tier })),
      artFor({ state: "guest" }),
      artFor({ state: "unranked", login: "x" }),
      "bit",
      "year",
      "tower-cyan",
      "tower-orange",
    ])
      expect(existsSync(join(PUBLIC, "og/art", `${art}.png`)), art).toBe(true);
    // The studio's backdrops, each with its small copy for the buttons.
    for (const look of LOOKS)
      for (const tier of TIERS) {
        const art = artFor({ ...ranked, tier }, { ...look, stats: [] });
        for (const file of [`art/${art}.png`, `thumb/${art}.webp`])
          expect(existsSync(join(PUBLIC, "og", file)), file).toBe(true);
      }
    for (const font of ["jersey-10", "chakra-petch-600"])
      // TrueType, which is all the card renderer reads.
      expect(
        readFileSync(join(PUBLIC, "fonts", `${font}.ttf`)).readUInt32BE(0)
      ).toBe(0x00010000);
  });

  it("measures text to fit it", () => {
    const size = fitSize("PLATINUM", 500, 999);
    expect(textEms("PLATINUM") * size).toBeLessThanOrEqual(500);
    expect(textEms("PLATINUM") * (size + 1)).toBeGreaterThan(500);
    expect(fitSize("A", 500, 90)).toBe(90);
  });
});

const LOOKS = CARD_SCENES.flatMap((scene) =>
  (Object.keys(CARD_ACCENTS) as CardAccent[]).map((accent) => ({
    scene,
    accent,
  }))
);

const LONG = "a-very-long-username-with-39-characters";
const SIZES = [
  { width: 1200, height: 630 },
  { width: 1080, height: 1080 },
  { width: 1080, height: 1920 },
  { width: 1200, height: 400 },
];
/** The widest numbers and name a card can get. */
const crowded: ShareCardData = {
  ...ranked,
  login: LONG,
  tier: "platinum",
  rank: 12345,
  total: 123456,
  movement: { kind: "up", places: 1234 },
  streak: 1234,
  commits: 123456,
  prs: 12345,
  reviews: 23456,
  opensource: 1234,
  badges: 66,
};
const STATES: Array<[string, ShareCardData]> = [
  ["ranked", ranked],
  ["crowded", crowded],
  ["all stats hidden", { ...ranked, streak: null, commits: null, prs: null }],
  ["unranked", { state: "unranked", login: "octocat" }],
  ["unranked, long name", { state: "unranked", login: LONG }],
  ["guest", { state: "guest" }],
  ["locked, long name", { state: "locked", login: LONG }],
];
/** Every set of four numbers somebody can pick. */
const FOURS = Array.from({ length: 256 }, (_, bits) =>
  CARD_STATS.filter((_, i) => bits & (1 << i))
).filter((stats) => stats.length === 4);
const NAMES: Record<string, string> = { opensource: "OSS PRS" };
const DUEL = {
  left: { login: "octocat-developer", tier: "platinum", level: 100 },
  right: { login: LONG, tier: "diamond", level: 62 },
  result: { winner: "right", flawless: true, wins: { left: 0, right: 6 } },
} as unknown as { left: DuelFighter; right: DuelFighter; result: DuelResult };

describe("text size", () => {
  const sizes = (card: React.ReactElement) =>
    [
      ...renderToStaticMarkup(card).matchAll(/font-size:(\d+)px[^>]*>([^<]*)/g),
    ].map(([, size, text]) => ({
      size: Number(size),
      text: text.replaceAll("&#x27;", "'"),
    }));

  it.each(
    SIZES.flatMap((size) =>
      STATES.map(([name, data]) => ({ ...size, name, data }))
    )
  )(
    "keeps every fact readable at 300px wide: $name, $width x $height",
    ({ data, width, height }) => {
      // Names can't be left out, so only they may be smaller.
      const facts = sizes(
        <ShareCard data={data} width={width} height={height} />
      ).filter(({ text }) => !/[a-z]/.test(text));
      expect(facts.length).toBeGreaterThan(2);
      for (const { size, text } of facts)
        expect(size, text).toBeGreaterThanOrEqual(minText({ width }) - 1);
    }
  );

  it.each(SIZES)(
    "shows all four picked numbers, readable: $width x $height",
    (size) => {
      for (const stats of FOURS) {
        const facts = sizes(
          <ShareCard
            data={crowded}
            look={{ scene: "rocket", accent: "pink", stats }}
            {...size}
          />
        ).filter(({ text }) => !/[a-z]/.test(text));
        for (const stat of stats)
          expect(facts.map((f) => f.text)).toContain(
            NAMES[stat] ?? stat.toUpperCase()
          );
        for (const { size: px, text } of facts)
          expect(px, `${stats}: ${text}`).toBeGreaterThanOrEqual(
            minText(size) - 1
          );
      }
    }
  );

  it("does the same for the streak card", () => {
    for (const { size, text } of sizes(
      <StreakCard current={1234} longest={1234} activeDays={3650} />
    ))
      expect(size, text).toBeGreaterThanOrEqual(minText({ width: 1200 }) - 1);
  });

  it("does the same for a duel", () => {
    for (const { size, text } of sizes(<DuelCard {...DUEL} />))
      if (!/[a-z]/.test(text))
        expect(size, text).toBeGreaterThanOrEqual(minText({ width: 1200 }) - 1);
  });

  it("shows the movement where there is room for it", () => {
    expect(words(<ShareCard data={ranked} {...SIZES[1]} />)).toContain("+2");
    expect(words(<ShareCard data={ranked} />)).not.toContain("+2");
  });

  it("drops the movement and the total before the rank gets small", () => {
    const text = words(<ShareCard data={crowded} />);
    expect(text).toContain("#12,345");
    expect(text).not.toContain("+1,234");
    expect(text).not.toContain("OF 123,456");
  });
});

describe("drawn cards", () => {
  /** Pixels that are lit, i.e. clearly not the near-black ground. */
  async function lit(image: Sharp) {
    const { data, info } = await image
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return {
      ...info,
      at: (x: number, y: number) => {
        const i = (y * info.width + x) * info.channels;
        return Math.max(data[i], data[i + 1], data[i + 2]) > 60;
      },
    };
  }

  /**
   * How many pixels of the words on a card land on something lit in its
   * pictures. The card is drawn without them, and each is placed where the
   * card's markup puts it.
   */
  async function covered(
    card: (art: boolean) => React.ReactElement,
    files: string[],
    size: { width: number; height: number }
  ) {
    const png = await cardResponse(card(false), size);
    const text = await lit(sharp(Buffer.from(await png.arrayBuffer())));
    expect([text.width, text.height]).toEqual([size.width, size.height]);

    const pictures = [
      ...renderToStaticMarkup(card(true)).matchAll(
        /<img[^>]*style="(position:absolute[^"]*)"[^>]*>/g
      ),
    ];
    expect(pictures).toHaveLength(files.length);
    let count = 0;
    let checked = 0;
    for (const [i, [tag, style]] of pictures.entries()) {
      const attr = (name: string) =>
        Number(tag.match(new RegExp(` ${name}="(\\d+)"`))![1]);
      const css = (name: string) => {
        const value = style.match(new RegExp(`${name}:(-?\\d+)`))?.[1];
        return value === undefined ? null : Number(value);
      };
      const [w, h] = [attr("width"), attr("height")];
      const left = css("left") ?? size.width - w - css("right")!;
      // Only the duel's pictures hang from the bottom: on top of the bar.
      const bar = Math.round(68 + (size.height - 400) * 0.048);
      const top = css("top") ?? size.height - bar - h - css("bottom")!;
      const art = await lit(
        sharp(join(PUBLIC, "og/art", `${files[i]}.png`)).resize(w, h, {
          fit: "fill",
        })
      );
      const edge = 26; // The card's outline.
      for (
        let y = Math.max(edge, top);
        y < Math.min(top + h, size.height - bar);
        y++
      )
        for (
          let x = Math.max(edge, left);
          x < Math.min(left + w, size.width - edge);
          x++
        ) {
          if (!art.at(x - left, y - top)) continue;
          checked++;
          if (text.at(x, y)) count++;
        }
    }
    expect(checked).toBeGreaterThan(10_000);
    return count;
  }

  const BLANK = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>')}`;
  const FACE = readFileSync(join(PUBLIC, "og/art/bit.png"));
  const face = `data:image/png;base64,${FACE.toString("base64")}`;

  it.each(
    SIZES.flatMap((size) =>
      STATES.map(([name, data]) => ({ size, name, data }))
    )
  )(
    "keeps words off the picture: $name, $size.width x $size.height",
    async ({ data, size }) => {
      const overlap = await covered(
        (art) => (
          <ShareCard
            data={data}
            avatar={face}
            art={art ? "art" : undefined}
            {...size}
          />
        ),
        [artFor(data)],
        size
      );
      expect(overlap).toBe(0);
    },
    20_000
  );

  it.each(
    SIZES.flatMap((size) =>
      // One colour of each: the others are the same picture repainted.
      CARD_SCENES.map((scene) => ({ size, scene }))
    )
  )(
    "keeps the longest words off the $scene, $size.width x $size.height",
    async ({ scene, size }) => {
      const look = {
        scene,
        accent: "pink",
        stats: ["commits", "reviews", "opensource", "badges"],
      } as const;
      const overlap = await covered(
        (art) => (
          <ShareCard
            data={crowded}
            look={look}
            avatar={face}
            art={art ? "art" : undefined}
            {...size}
          />
        ),
        [artFor(crowded, look)],
        size
      );
      expect(overlap).toBe(0);
    },
    20_000
  );

  it("keeps the streak card's words off its rocket", async () => {
    const overlap = await covered(
      (art) => (
        <StreakCard
          current={128}
          longest={1234}
          activeDays={3650}
          // Nothing to see, but the renderer wants a picture.
          art={art ? "art" : BLANK}
        />
      ),
      ["rocket-orange"],
      SIZES[0]
    );
    expect(overlap).toBe(0);
  }, 20_000);

  it("keeps a duel's words off the towers", async () => {
    // Its faces come from GitHub; answer those here.
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      String(input instanceof Request ? input.url : input).startsWith(
        "https://avatars."
      )
        ? Promise.resolve(
            new Response(new Uint8Array(FACE), {
              headers: { "Content-Type": "image/png" },
            })
          )
        : real(input, init)
    );
    try {
      const overlap = await covered(
        (art) => (
          <DuelCard
            {...DUEL}
            art={art ? { left: "l", right: "r" } : undefined}
          />
        ),
        ["tower-cyan", "tower-orange"],
        SIZES[0]
      );
      expect(overlap).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  }, 20_000);

  it("draws the picture too", async () => {
    const png = await shareCardResponse({ state: "guest" });
    const card = sharp(Buffer.from(await png.arrayBuffer()));
    const { width, height } = await card.metadata();
    expect([width, height]).toEqual([1200, 630]);
    expect((await cardArt("ask")).startsWith("data:image/png;base64,")).toBe(
      true
    );
    // The middle of the question mark.
    const image = await lit(card);
    let bright = 0;
    for (let y = 40; y < 540; y++) if (image.at(1000, y)) bright++;
    expect(bright).toBeGreaterThan(100);
  }, 20_000);
});

describe("link-preview cards", () => {
  // WhatsApp shows no picture when the image is over about 300 KB.
  const WHATSAPP_LIMIT = 300_000;

  it("sends the site card as a JPEG small enough for WhatsApp", async () => {
    const png = await cardResponse(<SiteCard art={await cardArt("bit")} />);
    const jpeg = await cardResponse(<SiteCard art={await cardArt("bit")} />, {
      format: "jpeg",
      headers: { "Cache-Control": "public, max-age=60" },
    });
    expect(png.headers.get("content-type")).toBe("image/png");
    expect(jpeg.headers.get("content-type")).toBe("image/jpeg");
    expect(jpeg.headers.get("cache-control")).toBe("public, max-age=60");

    const bytes = Buffer.from(await jpeg.arrayBuffer());
    expect(bytes.length).toBeLessThan(WHATSAPP_LIMIT);
    const meta = await sharp(bytes).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 1200, 630]);
  }, 20_000);

  it("passes the format through for profile cards", async () => {
    const res = await shareCardResponse(ranked, { format: "jpeg" });
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(bytes.length).toBeLessThan(WHATSAPP_LIMIT);
    expect((await sharp(bytes).metadata()).format).toBe("jpeg");
  }, 20_000);
});

describe("the other cards", () => {
  const fighter = (login: string) =>
    ({ login, tier: "gold", level: 9 }) as DuelFighter;
  const duel = (winner: DuelResult["winner"], flawless = false) =>
    words(
      <DuelCard
        left={fighter("ada")}
        right={fighter("bob")}
        result={{ winner, flawless, wins: { left: 4, right: 2 } } as DuelResult}
      />
    );

  it("names the winner of a duel, or a draw", () => {
    expect(duel("left").slice(0, 2)).toEqual(["@ada", "WINS THE DUEL"]);
    expect(duel("right", true).slice(0, 2)).toEqual([
      "@bob",
      "FLAWLESS VICTORY",
    ]);
    expect(duel(null)[0]).toBe("IT'S A DRAW");
  });

  it("carries the site's promise and the year", () => {
    expect(
      words(<SiteCard />)
        .slice(0, 4)
        .join(" ")
    ).toBe("TURN YOUR GITHUB INTO A HIGH SCORE");
    expect(words(<WrappedCard year={2026} />)).toContain("2026");
  });

  it("breaks guide titles into at most five lines and loses no word", () => {
    for (const { title } of GUIDES) {
      const lines = titleLines(title);
      expect(lines.length).toBeLessThanOrEqual(5);
      expect(lines.join(" ")).toBe(title);
    }
  });
});
