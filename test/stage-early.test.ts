// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { early } from "@/components/nd/stage/early";

describe("early", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.classList.remove("stage-on");
  });

  it("asks again when a file didn't arrive", async () => {
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error("connection lost"))
      .mockResolvedValue("scene");
    const result = early(load)();
    await vi.runAllTimersAsync();

    await expect(result).resolves.toBe("scene");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("gives up after three tries, and starts over when asked again", async () => {
    const load = vi.fn().mockRejectedValue(new Error("offline"));
    const get = early(load);
    const failed = expect(get()).rejects.toThrow("offline");
    await vi.runAllTimersAsync();
    await failed;
    expect(load).toHaveBeenCalledTimes(3);

    load.mockResolvedValue("scene");
    await expect(get()).resolves.toBe("scene");
  });

  it("downloads ahead only where 3D is drawn, and only once", async () => {
    const load = vi.fn().mockResolvedValue("scene");
    early(load);
    expect(load).not.toHaveBeenCalled();

    document.documentElement.classList.add("stage-on");
    const get = early(load);
    await get();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
