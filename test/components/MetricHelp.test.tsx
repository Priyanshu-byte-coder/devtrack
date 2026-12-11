import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MetricHelp } from "@/components/ui/MetricHelp";

const description = "Share of decided pull requests that were merged.";

function renderHelp() {
  render(
    <>
      <MetricHelp label="Merge rate">{description}</MetricHelp>
      <button type="button">Outside</button>
    </>
  );
  return screen.getByRole("button", { name: "Merge rate" });
}

describe("MetricHelp", () => {
  it("shows the explanation on mouse hover and hides it on leave", () => {
    const trigger = renderHelp();
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    const pointerOver = new MouseEvent("pointerover", { bubbles: true });
    Object.defineProperty(pointerOver, "pointerType", { value: "mouse" });
    fireEvent(trigger, pointerOver);
    expect(screen.getByRole("tooltip")).toHaveTextContent(description);

    fireEvent.pointerOut(trigger);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("describes the trigger, opens on focus, and dismisses with Escape", () => {
    const trigger = renderHelp();
    expect(trigger).toHaveAccessibleDescription(description);

    act(() => trigger.focus());
    expect(screen.getByRole("tooltip")).toBeVisible();

    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("toggles with a tap and closes on an outside pointer press", () => {
    const trigger = renderHelp();
    fireEvent.click(trigger);
    expect(screen.getByRole("tooltip")).toBeVisible();
    fireEvent.click(trigger);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Outside" }));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});
