import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import es from "../messages/es.json";
import hi from "../messages/hi.json";
import ptBR from "../messages/pt-BR.json";

type MessageTree = Record<string, unknown>;

function flattenMessages(value: MessageTree, prefix = ""): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, child] of Object.entries(value)) {
    const full = prefix ? prefix + "." + key : key;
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
  it("has matching keys and placeholders in all four locales", () => {
    const dictionaries = [
      en.dashboardHomeWidgets,
      es.dashboardHomeWidgets,
      hi.dashboardHomeWidgets,
      ptBR.dashboardHomeWidgets,
    ].map((messages) => flattenMessages(messages as MessageTree));

    const expectedKeys = Object.keys(dictionaries[0]).sort();
    expect(expectedKeys.length).toBeGreaterThan(0);

    for (const dictionary of dictionaries.slice(1)) {
      expect(Object.keys(dictionary).sort()).toEqual(expectedKeys);
      for (const key of expectedKeys) {
        expect(placeholders(dictionary[key])).toEqual(
          placeholders(dictionaries[0][key])
        );
      }
    }
  });
});
