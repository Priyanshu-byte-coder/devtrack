import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { useKeepInViewport, viewportShift } from "@/hooks/useKeepInViewport";

describe("viewportShift", () => {
  it("leaves a box that fits alone", () => {
    expect(viewportShift(20, 300, 360)).toBe(0);
  });

  it("pulls a box hanging off the left edge back in", () => {
    // The export menu on a 360px phone: right-aligned to a button on the left.
    expect(viewportShift(-36, 140, 360)).toBe(44);
  });

  it("pushes a box hanging off the right edge back in", () => {
    expect(viewportShift(200, 400, 360)).toBe(-48);
  });

  it("never pushes the left edge off-screen to fit the right", () => {
    // Wider than the screen: keep the start visible.
    expect(viewportShift(10, 500, 360)).toBe(-2);
  });
});

function Popover({ open }: { open: boolean }) {
  const ref = useKeepInViewport<HTMLDivElement>(open);
  return <div ref={ref} data-testid="pop" />;
}

describe("useKeepInViewport", () => {
  it("caps the width and slides an off-screen popover when open", () => {
    const original = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = () =>
      ({
        left: -36,
        right: 140,
        top: 0,
        bottom: 0,
        width: 176,
        height: 0,
      }) as DOMRect;
    try {
      const { getByTestId } = render(<Popover open />);
      const el = getByTestId("pop");
      expect(el.style.translate).toBe("44px 0");
      expect(el.style.maxWidth).toBe("calc(100vw - 16px)");
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original;
    }
  });

  it("does nothing while closed", () => {
    const { getByTestId } = render(<Popover open={false} />);
    expect(getByTestId("pop").style.translate).toBe("");
  });
});
