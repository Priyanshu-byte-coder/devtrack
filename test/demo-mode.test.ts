import { afterEach, describe, expect, it, vi } from "vitest";
import { isDemoMode } from "@/lib/demo-mode";

describe("isDemoMode", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is off when NEXT_PUBLIC_DEVTRACK_DEMO is unset", () => {
    expect(isDemoMode()).toBe(false);
  });

  it("is on only for the exact value 'true'", () => {
    vi.stubEnv("NEXT_PUBLIC_DEVTRACK_DEMO", "true");
    expect(isDemoMode()).toBe(true);

    for (const value of ["", "false", "1", "TRUE"]) {
      vi.stubEnv("NEXT_PUBLIC_DEVTRACK_DEMO", value);
      expect(isDemoMode()).toBe(false);
    }
  });

  it("ignores the server-only DEVTRACK_DEMO flag", () => {
    vi.stubEnv("DEVTRACK_DEMO", "true");
    expect(isDemoMode()).toBe(false);
  });
});
