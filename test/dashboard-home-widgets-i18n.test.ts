import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import es from "../messages/es.json";
import hi from "../messages/hi.json";
import ptBR from "../messages/pt-BR.json";

type MessageTree = Record<string, unknown>;

function flattenMessages(value: MessageTree, prefix = ""): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, child] of Object.entries(value)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === "object" && !Array.isArray(child)) {
      Object.assign(result, flattenMessages(child as MessageTree, full));
    } else {
      result[full] = String(child);
    }
  }
  return result;
}

function placeholders(value: string): string[] {
  return Array.from(value.matchAll(/\{([^}]+)\}/g), (match) => match[1]).sort();
}

describe("dashboard home widget translations", () => {
  it("keeps widget keys and interpolation placeholders aligned in all locales", () => {
    const dictionaries = [en, es, hi, ptBR].map((messages) => ({
      dashboard: flattenMessages(messages.dashboardHomeWidgets as MessageTree),
      dailyNote: flattenMessages(messages.goals.dailyNote as MessageTree),
    }));
    const expectedDashboardKeys = Object.keys(dictionaries[0].dashboard).sort();
    const expectedDailyNoteKeys = Object.keys(dictionaries[0].dailyNote).sort();

    for (const dictionary of dictionaries.slice(1)) {
      expect(Object.keys(dictionary.dashboard).sort()).toEqual(expectedDashboardKeys);
      expect(Object.keys(dictionary.dailyNote).sort()).toEqual(expectedDailyNoteKeys);
      for (const key of expectedDashboardKeys) {
        expect(placeholders(dictionary.dashboard[key])).toEqual(
          placeholders(dictionaries[0].dashboard[key])
        );
      }
      for (const key of expectedDailyNoteKeys) {
        expect(placeholders(dictionary.dailyNote[key])).toEqual(
          placeholders(dictionaries[0].dailyNote[key])
        );
      }
    }
  });
});
