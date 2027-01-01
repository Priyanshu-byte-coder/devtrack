import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import es from "../messages/es.json";
import hi from "../messages/hi.json";
import ptBR from "../messages/pt-BR.json";
import { ACHIEVEMENT_TRACKS } from "@/lib/gamification/achievements";

/** The badge texts are looked up by track id, which TypeScript can't check. */
describe.each([
  ["en", en],
  ["es", es],
  ["hi", hi],
  ["pt-BR", ptBR],
])("badge messages in %s", (locale, messages) => {
  const t = createTranslator({
    locale,
    messages: messages as typeof en,
    namespace: "badges",
    onError: (error) => {
      throw error;
    },
  });

  it.each(ACHIEVEMENT_TRACKS.map((track) => track.id))("covers %s", (id) => {
    expect(t(`name.${id}`)).not.toBe("");
    expect(t(`about.${id}`)).not.toBe("");
    expect(t.markup(`value.${id}`, { n: 1234, unit: (text) => text })).toMatch(
      /1.?234/
    );

    for (const started of ["yes", "no"]) {
      const next = t(`next.${id}`, {
        started,
        left: 7,
        target: 7,
        tier: "Gold",
      });
      expect(next).toContain("7");
      expect(next).toContain("Gold");
      expect(next).not.toMatch(/ {2}|[{}]/);
    }
  });
});
