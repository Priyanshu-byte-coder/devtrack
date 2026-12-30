import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../messages/en.json";
import GlobalKeyboardShortcuts, {
  ShortcutsProvider,
} from "@/components/GlobalKeyboardShortcuts";
import KeyboardShortcuts from "@/components/KeyboardShortcuts";

const pushMock = vi.fn();
const toggleThemeMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
  }),
}));

vi.mock("@/components/ThemeContext", () => ({
  useTheme: () => ({
    theme: "arcade",
    themeDefinition: { id: "arcade", name: "Arcade" },
    toggleTheme: toggleThemeMock,
  }),
}));

function renderShortcutsSetup() {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <ShortcutsProvider>
        <KeyboardShortcuts />
        <GlobalKeyboardShortcuts />
      </ShortcutsProvider>
    </NextIntlClientProvider>
  );
}

describe("GlobalKeyboardShortcuts and KeyboardShortcuts integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens only one ShortcutsModal when '?' is pressed with KeyboardShortcuts mounted", () => {
    renderShortcutsSetup();

    fireEvent.keyDown(document, { key: "?" });

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Show keyboard shortcuts" })
    ).toHaveAttribute("aria-expanded", "true");
  });

  it("toggles the single ShortcutsModal cleanly when clicking the trigger button", () => {
    renderShortcutsSetup();

    const trigger = screen.getByRole("button", {
      name: "Show keyboard shortcuts",
    });

    fireEvent.mouseDown(trigger);
    fireEvent.click(trigger);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    fireEvent.mouseDown(trigger);
    fireEvent.click(trigger);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("dispatches toggleChart exactly once when 'b' is pressed", () => {
    renderShortcutsSetup();

    const listener = vi.fn();
    window.addEventListener("toggleChart", listener);

    fireEvent.keyDown(document, { key: "b" });
    expect(listener).toHaveBeenCalledTimes(1);

    window.removeEventListener("toggleChart", listener);
  });

  it("requires Alt/Option + T to toggle theme and ignores plain 't'", () => {
    renderShortcutsSetup();

    fireEvent.keyDown(document, { key: "t" });
    expect(toggleThemeMock).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: "t", altKey: true });
    expect(toggleThemeMock).toHaveBeenCalledTimes(1);

    // macOS Option+T produces key="†" with code="KeyT"
    fireEvent.keyDown(document, { key: "†", code: "KeyT", altKey: true });
    expect(toggleThemeMock).toHaveBeenCalledTimes(2);
  });

  it("does not hijack browser shortcuts with Ctrl, Meta, or Shift modifiers", () => {
    renderShortcutsSetup();

    const toggleChartListener = vi.fn();
    window.addEventListener("toggleChart", toggleChartListener);

    const shortcuts = [
      { key: "b", ctrlKey: true },
      { key: "b", metaKey: true },
      { key: "g", ctrlKey: true },
      { key: "g", metaKey: true },
      { key: "t", ctrlKey: true },
      { key: "t", metaKey: true },
      { key: "r", ctrlKey: true },
      { key: "r", metaKey: true },
      { key: "R", shiftKey: true },
    ];

    for (const init of shortcuts) {
      const event = new KeyboardEvent("keydown", {
        ...init,
        bubbles: true,
        cancelable: true,
      });
      document.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }

    expect(toggleChartListener).not.toHaveBeenCalled();
    expect(toggleThemeMock).not.toHaveBeenCalled();

    window.removeEventListener("toggleChart", toggleChartListener);
  });

  it("handles G+D and G+P chords and resets chord state after completion", () => {
    renderShortcutsSetup();

    const goalsSection = document.createElement("div");
    goalsSection.id = "goals-section";
    goalsSection.scrollIntoView = vi.fn();
    document.body.appendChild(goalsSection);

    fireEvent.keyDown(document, { key: "g" });
    fireEvent.keyDown(document, { key: "d" });
    expect(pushMock).toHaveBeenCalledWith("/dashboard");
    expect(pushMock).toHaveBeenCalledTimes(1);

    // Pressing 'p' right after G+D must NOT trigger G+P because the chord reset
    fireEvent.keyDown(document, { key: "p" });
    expect(goalsSection.scrollIntoView).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: "g" });
    fireEvent.keyDown(document, { key: "p" });

    expect(goalsSection.scrollIntoView).toHaveBeenCalledWith({
      behavior: "smooth",
      block: "center",
    });
    expect(pushMock).toHaveBeenCalledTimes(1);

    document.body.removeChild(goalsSection);
  });

  it("ignores shortcuts while typing in inputs or contenteditable elements", () => {
    renderShortcutsSetup();

    const toggleChartListener = vi.fn();
    window.addEventListener("toggleChart", toggleChartListener);

    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();

    fireEvent.keyDown(input, { key: "b" });
    fireEvent.keyDown(input, { key: "?" });

    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    editable.tabIndex = 0;
    document.body.appendChild(editable);
    editable.focus();

    fireEvent.keyDown(editable, { key: "b" });

    expect(toggleChartListener).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    document.body.removeChild(input);
    document.body.removeChild(editable);
    window.removeEventListener("toggleChart", toggleChartListener);
  });
});
