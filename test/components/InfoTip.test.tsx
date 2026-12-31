import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InfoTip } from "@/components/ui/info-tip";

function renderTip() {
  render(
    <div>
      <InfoTip label="How it works">
        <span>Explanation</span>
      </InfoTip>
      <button type="button">Elsewhere</button>
    </div>
  );
  const button = screen.getByRole("button", { name: "How it works" });
  const panel = document.getElementById(button.getAttribute("aria-controls")!)!;
  return { button, panel, root: button.parentElement! };
}

function hover(element: Element, type: "pointerEnter" | "pointerLeave") {
  fireEvent[type](element, { pointerType: "mouse" });
}

describe("InfoTip", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("starts closed, with the explanation hidden", () => {
    const { button, panel } = renderTip();

    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(panel).toHaveClass("invisible");
    expect(panel).toHaveTextContent("Explanation");
  });

  it("opens on click or tap and closes on a second one", () => {
    const { button, panel } = renderTip();

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(panel).not.toHaveClass("invisible");

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("closes on Escape and gives focus back to the button", () => {
    const { button } = renderTip();
    fireEvent.click(button);

    fireEvent.keyDown(document, { key: "Escape" });

    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveFocus();
  });

  it("closes when you tap or click outside it", () => {
    const { button, panel } = renderTip();
    fireEvent.click(button);

    fireEvent.pointerDown(panel);
    expect(button).toHaveAttribute("aria-expanded", "true");

    fireEvent.pointerDown(screen.getByRole("button", { name: "Elsewhere" }));
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("opens on mouse hover and closes shortly after the mouse leaves", () => {
    vi.useFakeTimers();
    const { button, root } = renderTip();

    hover(root, "pointerEnter");
    expect(button).toHaveAttribute("aria-expanded", "true");

    hover(root, "pointerLeave");
    expect(button).toHaveAttribute("aria-expanded", "true");
    act(() => vi.advanceTimersByTime(200));
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("stays open after the mouse leaves when it was clicked open", () => {
    vi.useFakeTimers();
    const { button, root } = renderTip();

    hover(root, "pointerEnter");
    fireEvent.click(button);
    hover(root, "pointerLeave");
    act(() => vi.advanceTimersByTime(200));

    expect(button).toHaveAttribute("aria-expanded", "true");
  });

  it("exposes role=tooltip and shifts horizontally when overflowing the right viewport edge", () => {
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", {
      value: 390,
      configurable: true,
    });
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        left: 200,
        right: 450,
        top: 0,
        bottom: 100,
        width: 250,
        height: 100,
        x: 200,
        y: 0,
        toJSON: () => ({}),
      });

    try {
      const { button, panel } = renderTip();
      expect(panel).toHaveAttribute("role", "tooltip");
      expect(panel).toHaveAttribute("aria-hidden", "true");

      fireEvent.click(button);
      expect(panel).toHaveAttribute("aria-hidden", "false");
      // 390 - 16 - 450 = -76px
      expect(panel.style.getPropertyValue("--tip-shift-x")).toBe("-76px");
    } finally {
      rectSpy.mockRestore();
      Object.defineProperty(window, "innerWidth", {
        value: originalInnerWidth,
        configurable: true,
      });
    }
  });
});
