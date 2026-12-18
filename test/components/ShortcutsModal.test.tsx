import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../messages/en.json";
import ShortcutsModal from "@/components/ShortcutsModal";

function renderWithIntl(ui: React.ReactElement) {
  const result = render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>
  );
  return {
    ...result,
    rerender: (newUi: React.ReactElement) =>
      result.rerender(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          {newUi}
        </NextIntlClientProvider>
      ),
  };
}

describe("ShortcutsModal Accessibility", () => {
  const onCloseMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should have role='dialog' and aria-modal='true'", () => {
    renderWithIntl(<ShortcutsModal isOpen={true} onClose={onCloseMock} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute("aria-modal", "true");
  });

  it("calls the toggle theme action when clicked", () => {
    const onShortcutSelectMock = vi.fn();

    renderWithIntl(
      <ShortcutsModal
        isOpen={true}
        onClose={onCloseMock}
        onShortcutSelect={onShortcutSelectMock}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /toggle theme/i }));

    expect(onShortcutSelectMock).toHaveBeenCalledWith("toggleTheme");
    expect(onShortcutSelectMock).toHaveBeenCalledTimes(1);
  });

  it("calls the go to dashboard action when clicked", () => {
    const onShortcutSelectMock = vi.fn();

    renderWithIntl(
      <ShortcutsModal
        isOpen={true}
        onClose={onCloseMock}
        onShortcutSelect={onShortcutSelectMock}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /go to dashboard/i }));

    expect(onShortcutSelectMock).toHaveBeenCalledWith("goToDashboard");
    expect(onShortcutSelectMock).toHaveBeenCalledTimes(1);
  });

  it("renders outside a clipped dashboard stacking context", () => {
    const { container } = renderWithIntl(
      <div
        style={{
          position: "relative",
          zIndex: 1,
          overflow: "hidden",
          transform: "translateZ(0)",
        }}
      >
        <ShortcutsModal isOpen={true} onClose={onCloseMock} />
      </div>
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.parentElement).toBe(document.body);
    expect(container).not.toContainElement(dialog);
    expect(dialog).toHaveStyle({ position: "fixed", zIndex: "9999" });
  });

  it("should close when Escape key is pressed", () => {
    renderWithIntl(<ShortcutsModal isOpen={true} onClose={onCloseMock} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCloseMock).toHaveBeenCalledTimes(1);
  });

  it("should restore focus to the previous active element when closed", () => {
    const buttonOutside = document.createElement("button");
    document.body.appendChild(buttonOutside);
    buttonOutside.focus();

    const { rerender } = renderWithIntl(
      <ShortcutsModal isOpen={true} onClose={onCloseMock} />
    );

    // Focus should move to the close button inside the modal
    const closeBtn = screen.getByLabelText("Close shortcuts");
    expect(document.activeElement).toBe(closeBtn);

    // Close the modal
    rerender(<ShortcutsModal isOpen={false} onClose={onCloseMock} />);

    // Focus should be restored to the button outside
    expect(document.activeElement).toBe(buttonOutside);
    document.body.removeChild(buttonOutside);
  });

  it("should trap focus and cycle forward when Tab is pressed", () => {
    renderWithIntl(<ShortcutsModal isOpen={true} onClose={onCloseMock} />);

    const focusableElements = screen
      .getByRole("dialog")
      .querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
    expect(focusableElements.length).toBeGreaterThan(0);

    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];

    // Focus last element
    lastElement.focus();
    expect(document.activeElement).toBe(lastElement);

    // Press Tab
    fireEvent.keyDown(window, { key: "Tab", shiftKey: false });

    // Should cycle to first element
    expect(document.activeElement).toBe(firstElement);
  });

  it("should trap focus and cycle backward when Shift+Tab is pressed", () => {
    renderWithIntl(<ShortcutsModal isOpen={true} onClose={onCloseMock} />);

    const focusableElements = screen
      .getByRole("dialog")
      .querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
    expect(focusableElements.length).toBeGreaterThan(0);

    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];

    // Focus first element
    firstElement.focus();
    expect(document.activeElement).toBe(firstElement);

    // Press Shift+Tab
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });

    // Should cycle to last element
    expect(document.activeElement).toBe(lastElement);
  });

  it("should recover focus if moved outside programmatically", () => {
    renderWithIntl(<ShortcutsModal isOpen={true} onClose={onCloseMock} />);

    const outsideElement = document.createElement("input");
    document.body.appendChild(outsideElement);

    // Attempt to focus outside
    outsideElement.focus();

    // The handleFocusIn listener should intercept and pull focus back to the close button
    const closeBtn = screen.getByLabelText("Close shortcuts");
    expect(document.activeElement).toBe(closeBtn);

    document.body.removeChild(outsideElement);
  });

  it("displays Option + T on macOS and Alt + T on other platforms", () => {
    const originalUA = navigator.userAgent;
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      configurable: true,
    });

    const { unmount } = renderWithIntl(
      <ShortcutsModal isOpen={true} onClose={onCloseMock} />
    );
    expect(screen.getByText("Option + T")).toBeInTheDocument();
    unmount();

    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      configurable: true,
    });
    renderWithIntl(<ShortcutsModal isOpen={true} onClose={onCloseMock} />);
    expect(screen.getByText("Alt + T")).toBeInTheDocument();

    Object.defineProperty(navigator, "userAgent", {
      value: originalUA,
      configurable: true,
    });
  });

  it("ignores outside mousedown on the anchor trigger button", () => {
    const anchor = document.createElement("button");
    document.body.appendChild(anchor);
    const anchorRef = { current: anchor };

    renderWithIntl(
      <ShortcutsModal
        isOpen={true}
        onClose={onCloseMock}
        anchorRef={anchorRef}
      />
    );

    fireEvent.mouseDown(anchor);
    expect(onCloseMock).not.toHaveBeenCalled();

    document.body.removeChild(anchor);
  });

  it("falls back to default position when anchor has a zero-sized rect", () => {
    const anchor = document.createElement("button");
    anchor.getBoundingClientRect = () =>
      ({
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => {},
      }) as DOMRect;
    document.body.appendChild(anchor);

    renderWithIntl(
      <ShortcutsModal
        isOpen={true}
        onClose={onCloseMock}
        anchorRef={{ current: anchor }}
      />
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveStyle({ top: "64px", right: "16px" });

    document.body.removeChild(anchor);
  });
});
