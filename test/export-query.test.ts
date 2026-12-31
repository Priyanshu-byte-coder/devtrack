import { describe, expect, it } from "vitest";
import { checkedExportQuery } from "@/lib/export-query";

describe("checkedExportQuery", () => {
  it("returns the original successful response with its data and metadata", () => {
    const result = { data: [{ id: "goal-1" }], error: null, count: 1 };

    expect(checkedExportQuery(result)).toBe(result);
    const checked = checkedExportQuery(result);
    expect(checked.data).toEqual([{ id: "goal-1" }]);
    expect(checked.count).toBe(1);
  });

  it("accepts a successful empty dataset and a successful null result", () => {
    const empty = { data: [], error: null };
    const missing = { data: null, error: null };

    expect(checkedExportQuery(empty)).toBe(empty);
    expect(checkedExportQuery(missing)).toBe(missing);
  });

  it("accepts a result with an undefined error", () => {
    const result = { error: undefined, data: ["row"] };

    expect(checkedExportQuery(result)).toBe(result);
  });

  it.each([
    { data: [], error: { message: "private database detail" } },
    { data: ["partial"], error: new Error("connection failure") },
  ])("throws instead of exporting missing or partial data (%o)", (result) => {
    expect(() => checkedExportQuery(result)).toThrowError(
      /^Export data is unavailable$/
    );
  });
});
