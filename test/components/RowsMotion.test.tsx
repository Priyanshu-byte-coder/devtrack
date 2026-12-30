// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  cleanup,
  createEvent,
  fireEvent,
  render,
} from "@testing-library/react";
import RowsMotion from "../../src/components/leaderboard/RowsMotion";
import css from "../../src/components/leaderboard/board.module.css";

afterEach(cleanup);

const rows = (names: string[], quick = true, you?: string) => (
  <RowsMotion quick={quick}>
    {names.map((name, i) => (
      <li
        key={name}
        id={name === you ? "you" : undefined}
        data-who={name}
        data-rank={i + 4}
        data-gap={`gap ${name}`}
      >
        <span>{i + 4}</span>
        <div className={css.dev}>
          <a href={`/u/${name}`}>@{name}</a>
        </div>
      </li>
    ))}
  </RowsMotion>
);

/** A click the way a finger or a mouse makes one; true when it went through. */
function press(link: HTMLElement, pointerType: string) {
  const down = createEvent.pointerDown(link);
  Object.defineProperty(down, "pointerType", { value: pointerType });
  fireEvent(link, down);
  return fireEvent.click(link);
}

describe("RowsMotion", () => {
  it("opens a row on a tap instead of leaving, and closes it on the next", () => {
    const { getByText, getByRole, queryByRole } = render(rows(["ada", "Bob"]));
    expect(press(getByText("@Bob"), "touch")).toBe(false);
    expect(getByText("gap Bob")).toBeTruthy();
    expect(getByRole("link", { name: "Profile" }).getAttribute("href")).toBe(
      "/u/bob"
    );
    expect(getByRole("link", { name: "Duel" }).getAttribute("href")).toBe(
      "/compare?vs=Bob"
    );
    press(getByText("@Bob"), "touch");
    expect(queryByRole("link", { name: "Duel" })).toBeNull();
  });

  it("leaves a mouse, the keyboard and boards without duels alone", () => {
    const { getByText, queryByText, rerender } = render(rows(["ada"]));
    press(getByText("@ada"), "mouse");
    expect(queryByText("gap ada")).toBeNull();
    rerender(rows(["ada"], false));
    press(getByText("@ada"), "touch");
    expect(queryByText("gap ada")).toBeNull();
  });

  it("takes Enter after a touch for Enter", () => {
    const { getByText, queryByText } = render(rows(["ada"]));
    const link = getByText("@ada");
    const down = createEvent.pointerDown(link);
    Object.defineProperty(down, "pointerType", { value: "touch" });
    // The finger only scrolled; the keyboard follows the link.
    fireEvent(link, down);
    fireEvent.keyDown(link, { key: "Enter" });
    fireEvent.click(link);
    expect(queryByText("gap ada")).toBeNull();
  });

  it("offers no duel with yourself", () => {
    const { getByText, queryByRole } = render(rows(["ada"], true, "ada"));
    press(getByText("@ada"), "touch");
    expect(queryByRole("link", { name: "Profile" })).not.toBeNull();
    expect(queryByRole("link", { name: "Duel" })).toBeNull();
  });

  it("closes the open row when another board comes in", () => {
    const { getByText, queryByText, rerender } = render(rows(["ada", "bob"]));
    press(getByText("@ada"), "touch");
    expect(getByText("gap ada")).toBeTruthy();
    rerender(rows(["bob", "ada"]));
    expect(queryByText("gap ada")).toBeNull();
  });
});
