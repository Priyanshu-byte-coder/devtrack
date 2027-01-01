import { describe, expect, it } from "vitest";
import { serverMessage } from "@/i18n/server-message";

describe("serverMessage", () => {
  it("shows the API's message in English only", () => {
    expect(serverMessage("en", "Title is too long", "Failed")).toBe(
      "Title is too long"
    );
    expect(serverMessage("es", "Title is too long", "Error")).toBe("Error");
  });

  it("never shows a bare Unauthorized", () => {
    expect(serverMessage("en", "Unauthorized", "Failed")).toBe("Failed");
  });
});
