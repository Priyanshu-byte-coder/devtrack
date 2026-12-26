import { describe, expect, it } from "vitest";
import { encodeWebhookBody } from "@/lib/webhook-body";

const payload = JSON.stringify({
  event: "streak.milestone",
  user: "rohit",
  message: "7 days in a row & counting = nice + good",
});

describe("encodeWebhookBody", () => {
  it("keeps the JSON as the body for a JSON receiver", () => {
    expect(encodeWebhookBody(payload, "application/json")).toBe(payload);
  });

  it("puts the JSON in a payload field for a form-encoded receiver", () => {
    const body = encodeWebhookBody(
      payload,
      "application/x-www-form-urlencoded"
    );
    expect(body.startsWith("payload=")).toBe(true);
    expect(new URLSearchParams(body).get("payload")).toBe(payload);
  });

  it("still form-encodes when the content type carries a charset", () => {
    const body = encodeWebhookBody(
      payload,
      "application/x-www-form-urlencoded; charset=utf-8"
    );
    expect(new URLSearchParams(body).get("payload")).toBe(payload);
  });

  it("round-trips characters that form encoding can mangle", () => {
    // A literal "+" has to come back as "+", not as a space.
    const awkward = JSON.stringify({ note: "a+b & c=d %20 ünïcode" });
    const body = encodeWebhookBody(
      awkward,
      "application/x-www-form-urlencoded"
    );
    expect(new URLSearchParams(body).get("payload")).toBe(awkward);
  });

  it("sends an empty payload through in both shapes", () => {
    expect(encodeWebhookBody("{}", "application/json")).toBe("{}");
    expect(
      new URLSearchParams(
        encodeWebhookBody("{}", "application/x-www-form-urlencoded")
      ).get("payload")
    ).toBe("{}");
  });
});
