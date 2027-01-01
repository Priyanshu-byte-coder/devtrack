import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import RankMovementBadge from "@/components/gamification/RankMovementBadge";
import en from "../messages/en.json";
import es from "../messages/es.json";
import hi from "../messages/hi.json";
import ptBR from "../messages/pt-BR.json";

/** The dash for "no change" beside the big rank number, hidden by hq.css. */
const HIDDEN = readFileSync("src/components/dashboard/hq.css", "utf8").match(
  /\.hq-rank__place > (\[[^\]]+\]) \{\s*display: none;/
)?.[1];

describe("RankMovementBadge", () => {
  it.each([
    ["en", en],
    ["es", es],
    ["hi", hi],
    ["pt-BR", ptBR],
  ])("lets the rank card hide only the dash in %s", (locale, messages) => {
    const badge = (
      movement: Parameters<typeof RankMovementBadge>[0]["movement"]
    ) =>
      render(
        <NextIntlClientProvider locale={locale} messages={messages}>
          <RankMovementBadge movement={movement} />
        </NextIntlClientProvider>
      ).container.firstElementChild!;

    expect(HIDDEN).toBeDefined();
    expect(badge({ kind: "same" }).matches(HIDDEN!)).toBe(true);
    expect(badge({ kind: "up", places: 3 }).matches(HIDDEN!)).toBe(false);
  });
});
