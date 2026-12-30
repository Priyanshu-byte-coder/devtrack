// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import BoardBusy, {
  markOpening,
  openingBoard,
  withPending,
} from "../../src/components/leaderboard/BoardBusy";

let address = { path: "/leaderboard", query: "" };
const push = vi.fn();
const router = { push: (...args: unknown[]) => push(...args) };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => address.path,
  useSearchParams: () => new URLSearchParams(address.query),
}));

const go = (path: string, query = "") => {
  address = { path, query };
  window.history.replaceState(null, "", query ? `${path}?${query}` : path);
};
// Not a <Link>: the component only sees the clicks.
const elsewhere = "/u/ada";
const page = () => (
  <main>
    <BoardBusy />
    <a href="/leaderboard?tab=commits">Commits</a>
    <a href="/leaderboard">Overall</a>
    <a href={elsewhere}>ada</a>
  </main>
);

beforeEach(() => go("/leaderboard"));
afterEach(cleanup);

describe("BoardBusy", () => {
  it("marks the page while another board loads, until its address is there", () => {
    const { getByText, container, rerender } = render(page());
    const busy = () => container.querySelector("[data-busy]") !== null;
    getByText("Commits").addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(getByText("Commits"));
    expect(busy()).toBe(true);
    go("/leaderboard", "tab=commits");
    rerender(page());
    expect(busy()).toBe(false);
  });

  it("is not busy for the open board, and no longer after going back to it", () => {
    const { getByText, container } = render(page());
    const busy = () => container.querySelector("[data-busy]") !== null;
    for (const name of ["Commits", "Overall"])
      getByText(name).addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(getByText("Overall"));
    expect(busy()).toBe(false);
    fireEvent.click(getByText("Commits"));
    fireEvent.click(getByText("Overall"));
    expect(busy()).toBe(false);
  });

  it("leaves links away from the leaderboard alone", () => {
    const { getByText, container } = render(page());
    getByText("ada").addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(getByText("ada"));
    expect(container.querySelector("[data-busy]")).toBeNull();
  });

  it("remembers what is being opened, so a second filter keeps the first", () => {
    render(page());
    expect(openingBoard()).toBeNull();
    act(() => markOpening("/leaderboard?lang=rust"));
    expect(openingBoard()?.searchParams.get("lang")).toBe("rust");
    act(() => markOpening("/leaderboard"));
    expect(openingBoard()).toBeNull();
  });

  it("takes a filter that is still loading along to the next link", () => {
    const { getByText } = render(page());
    act(() => markOpening("/leaderboard?lang=rust"));
    fireEvent.click(getByText("Commits"));
    expect(push).toHaveBeenCalledWith("/leaderboard?tab=commits&lang=rust", {
      scroll: false,
    });
    // A link that sets the filter itself keeps its own.
    expect(withPending("/leaderboard?lang=go")).toBe("/leaderboard?lang=go");
  });
});
