import React from "react";
import { render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useNoteHeight } from "@/components/shell/useNoteHeight";

class FakeResizeObserver {
  static all = new Set<FakeResizeObserver>();
  constructor(readonly measure: () => void) {}
  observe() {
    FakeResizeObserver.all.add(this);
  }
  disconnect() {
    FakeResizeObserver.all.delete(this);
  }
}

let height = 0;
const room = () => document.body.style.getPropertyValue("--some-note");

function Note({ open }: { open: boolean }) {
  const note = useNoteHeight("--some-note");
  return open ? <p ref={note}>Text</p> : null;
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    () => height
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("tells the page how much room the note takes, as long as it is there", () => {
  height = 180;
  const { rerender } = render(<Note open={false} />);
  expect(room()).toBe("");

  rerender(<Note open />);
  expect(room()).toBe("180px");

  // The phone is turned and the text wraps differently.
  height = 96;
  FakeResizeObserver.all.forEach((observer) => observer.measure());
  expect(room()).toBe("96px");

  rerender(<Note open={false} />);
  expect(room()).toBe("");
  expect(FakeResizeObserver.all.size).toBe(0);
});
