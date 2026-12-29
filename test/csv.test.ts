import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "../src/lib/csv";

describe("csvCell", () => {
  it("returns empty string for null", () => {
    expect(csvCell(null)).toBe("");
  });

  it("returns empty string for undefined", () => {
    expect(csvCell(undefined)).toBe("");
  });

  it("returns plain string unchanged", () => {
    expect(csvCell("hello")).toBe("hello");
  });

  it("returns number as string", () => {
    expect(csvCell(42)).toBe("42");
  });

  it("returns boolean as string", () => {
    expect(csvCell(true)).toBe("true");
    expect(csvCell(false)).toBe("false");
  });

  it("wraps string with comma in double-quotes", () => {
    expect(csvCell("hello, world")).toBe('"hello, world"');
  });

  it("wraps string with double-quote in double-quotes and escapes inner quotes", () => {
    expect(csvCell('say "hello"')).toBe('"say ""hello"""');
  });

  it("wraps string with newline in double-quotes", () => {
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
  });

  it("wraps string with carriage return in double-quotes", () => {
    expect(csvCell("line1\rline2")).toBe('"line1\rline2"');
  });

  it("wraps string with all special chars (comma, quote, newline)", () => {
    expect(csvCell('a, "b"\nc')).toBe('"a, ""b""\nc"');
  });

  it("returns plain string unchanged when it has no special chars", () => {
    expect(csvCell("simple")).toBe("simple");
    expect(csvCell("hello world")).toBe("hello world");
  });

  it("prefixes a single quote on strings a spreadsheet would run as a formula", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("+cmd")).toBe("'+cmd");
    expect(csvCell("-2+3")).toBe("'-2+3");
    expect(csvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(csvCell("\t=1+1")).toBe("'\t=1+1");
  });

  it("neutralises the formula and still quotes cells with special chars", () => {
    expect(csvCell('=HYPERLINK("http://evil.example","Click")')).toBe(
      '"\'=HYPERLINK(""http://evil.example"",""Click"")"'
    );
    expect(csvCell("\r=1+1")).toBe("\"'\r=1+1\"");
  });

  it("leaves numbers and numeric strings untouched", () => {
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell("-5")).toBe("-5");
    expect(csvCell("+3.2")).toBe("+3.2");
    expect(csvCell("-.5")).toBe("-.5");
    expect(csvCell("1e-3")).toBe("1e-3");
  });

  it("does not touch strings where the trigger character is not first", () => {
    expect(csvCell("a=b")).toBe("a=b");
    expect(csvCell("user@example.com")).toBe("user@example.com");
  });
});

describe("toCsv", () => {
  it("returns empty string for empty array", () => {
    expect(toCsv([])).toBe("");
  });

  it("returns header and data row for single row", () => {
  expect(toCsv([{ name: "Alice", age: 30 }])).toBe("name,age\nAlice,30");
  });

  it("serialises multiple rows with correct values", () => {
    const rows = [
      { name: "Alice", age: 30 },
      { name: "Bob", age: 25 },
    ];
    const result = toCsv(rows);
    expect(result).toBe("name,age\nAlice,30\nBob,25");
  });

  it("omits extra keys not present in first row", () => {
    const rows = [
      { name: "Alice", age: 30 },
      { name: "Bob", extra: "ignored" },
    ];
    expect(toCsv(rows)).toBe("name,age\nAlice,30\nBob,");
  });

  it("fills empty cells for keys missing in later rows", () => {
    const rows = [
      { name: "Alice", age: 30, city: "NYC" },
      { name: "Bob" },
    ];
    expect(toCsv(rows)).toBe("name,age,city\nAlice,30,NYC\nBob,,");
  });

  it("leaves inherited properties blank while preserving own values", () => {
    const rows = [
      { name: "Alice", constructor: "Team", count: 3 },
      { name: "Bob" },
      { name: "Cara", constructor: "Solo", count: 0 },
      Object.setPrototypeOf({ name: "Dan" }, { count: 9 }),
    ];
    expect(toCsv(rows)).toBe(
      "name,constructor,count\nAlice,Team,3\nBob,,\nCara,Solo,0\nDan,,"
    );
  });

  it("handles rows without a prototype and preserves falsy values", () => {
    const row = Object.setPrototypeOf({ name: "Bob", active: false }, null);
    expect(toCsv([{ name: "Alice", active: true, note: "" }, row])).toBe(
      "name,active,note\nAlice,true,\nBob,false,"
    );
  });

  it("handles values requiring CSV escaping", () => {
    const rows = [
      { value: "simple" },
      { value: "has, comma" },
      { value: 'has "quote"' },
      { value: "multi\nline" },
    ];
    const result = toCsv(rows);

    // A quoted cell may itself contain a newline, so splitting the whole
    // document on "\n" would break that cell in two. Compare the serialised
    // output as a whole instead.
    expect(result).toBe(
      [
        "value",
        "simple",
        '"has, comma"',
        '"has ""quote"""',
        '"multi\nline"',
      ].join("\n")
    );
  });

  it("handles null and undefined in cells", () => {
    const rows = [{ a: null, b: undefined, c: "hello" }];
    const result = toCsv(rows);
    expect(result).toBe("a,b,c\n,,hello");
  });

  it("neutralises formula cells in serialised rows", () => {
    const rows = [{ title: "=1+1", count: -3 }];
    expect(toCsv(rows)).toBe("title,count\n'=1+1,-3");
  });

  it("handles numbers and booleans without quoting", () => {
    const rows = [{ n: 42, b: true }];
    const result = toCsv(rows);
    expect(result).toBe("n,b\n42,true");
  });
});
