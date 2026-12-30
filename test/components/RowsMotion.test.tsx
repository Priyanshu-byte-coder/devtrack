// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import RowsMotion from "../../src/components/leaderboard/RowsMotion";

const HEIGHT = 86;
const animate = vi.fn();
let reduced = false;

/** jsdom has no layout: every row is as tall as the last. */
beforeEach(() => {
  reduced = false;
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  Object.defineProperties(HTMLElement.prototype, {
    animate: { configurable: true, value: animate },
    offsetParent: {
      configurable: true,
      get(this: HTMLElement) {
        return this.hidden ? null : this.parentElement;
      },
    },
    offsetTop: {
      configurable: true,
      get(this: HTMLElement) {
        return [...this.parentElement!.children].indexOf(this) * HEIGHT;
      },
    },
  });
});

afterEach(() => {
  cleanup();
  animate.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const name of ["animate", "offsetParent", "offsetTop"])
    Reflect.deleteProperty(HTMLElement.prototype, name);
});

const board = (names: string[], hidden: string[] = []) => (
  <RowsMotion className="lb-rows">
    {names.map((name, i) => (
      <li
        key={name}
        data-who={name}
        data-rank={i + 4}
        hidden={hidden.includes(name)}
      >
        <span>{i + 4}</span>
        {name}
      </li>
    ))}
  </RowsMotion>
);
const moved = (container: HTMLElement) =>
  [...container.querySelectorAll("li")].map(
    (row) => (row.firstElementChild as HTMLElement).dataset.moved
  );
const starts = () =>
  animate.mock.calls.map(([[from]]) => [from.transform, from.opacity]);

describe("RowsMotion", () => {
  it("slides everybody to their new rank and says how far they moved", () => {
    const { container, rerender } = render(board(["ada", "bob", "cleo"]));
    expect(container.querySelector("ul")!.className).toBe("lb-rows");
    rerender(board(["cleo", "ada", "bob"]));
    expect(starts()).toEqual([
      [`translateY(${2 * HEIGHT}px)`, 1],
      [`translateY(${-HEIGHT}px)`, 1],
      [`translateY(${-HEIGHT}px)`, 1],
    ]);
    expect(moved(container)).toEqual(["▲ 2", "▼ 1", "▼ 1"]);
    vi.advanceTimersByTime(5200);
    expect(moved(container)).toEqual([undefined, undefined, undefined]);
  });

  it("fades in who is new, or was behind Show more", () => {
    const { container, rerender } = render(board(["ada", "bob"], ["bob"]));
    rerender(board(["bob", "dee", "ada"]));
    expect(starts()).toEqual([
      ["translateY(18px)", 0],
      ["translateY(18px)", 0],
      [`translateY(${-2 * HEIGHT}px)`, 1],
    ]);
    // Bob had a rank before, just no place on the page.
    expect(moved(container)).toEqual(["▲ 1", undefined, "▼ 2"]);
  });

  it("stays still for the same ranks, and with reduced motion", () => {
    const { container, rerender } = render(board(["ada", "bob"]));
    rerender(board(["ada", "bob"]));
    reduced = true;
    rerender(board(["bob", "ada"]));
    expect(animate).not.toHaveBeenCalled();
    expect(moved(container)).toEqual([undefined, undefined]);
  });
});
