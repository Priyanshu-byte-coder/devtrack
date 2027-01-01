import { afterEach, describe, expect, it, vi } from "vitest";
import { loadFonts } from "@/components/nd/stage/loadFonts";

describe("loadFonts", () => {
  afterEach(() => vi.restoreAllMocks());

  function fakeFonts(fail: (font: string) => boolean) {
    const load = vi.fn((font: string) =>
      fail(font)
        ? Promise.reject(
            new DOMException("A network error occurred.", "NetworkError")
          )
        : Promise.resolve([])
    );
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { load },
    });
    return load;
  }

  it("loads each family on its own", async () => {
    const load = fakeFonts(() => false);
    await loadFonts("40px", ' "Jersey 10","Jersey 10 Fallback", Noto ');
    expect(load.mock.calls.map(([font]) => font)).toEqual([
      '40px "Jersey 10"',
      '40px "Jersey 10 Fallback"',
      "40px Noto",
    ]);
  });

  it("doesn't fail when a fallback face can't load (no Arial on Linux)", async () => {
    // Firefox rejects the fallback, whose src is local("Arial").
    const load = fakeFonts((font) => font.includes("Fallback"));
    await expect(
      loadFonts("40px", '"Jersey 10","Jersey 10 Fallback"')
    ).resolves.toBeUndefined();
    expect(load).toHaveBeenCalledWith('40px "Jersey 10"');
  });
});
