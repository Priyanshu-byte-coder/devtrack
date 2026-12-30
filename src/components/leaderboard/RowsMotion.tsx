"use client";

import { Component, createRef, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "@/components/Link";
import css from "@/components/leaderboard/board.module.css";

/** Where everybody was before the board changed. */
type Before = Map<string, { top: number | null; rank: number }>;

/** The furthest a row slides, in pixels: further away it would only be a blur. */
const FAR = 420;

const rowsOf = (list: HTMLElement) =>
  Array.from(list.querySelectorAll<HTMLElement>(":scope > li[data-who]"));

/**
 * The rows of a board. When another board comes in, everybody who is on both
 * slides from their old rank to the new one and says how far they moved; the
 * others fade in. A lamp follows the pointer. With a finger, a tap opens the row
 * for its profile and a duel instead of leaving at once.
 */
export default class RowsMotion extends Component<
  {
    children: ReactNode;
    /** The rows are developers: a tap offers their profile and a duel. */
    quick?: boolean;
  },
  { open: HTMLElement | null }
> {
  state = { open: null as HTMLElement | null };
  private list = createRef<HTMLUListElement>();
  private timer = 0;
  private finger = false;

  // The only moment that still has the old places: right before the change.
  getSnapshotBeforeUpdate(was: { children: ReactNode }): Before | null {
    const list = this.list.current;
    if (!list || was.children === this.props.children) return null;
    return new Map(
      rowsOf(list).map((row) => [
        row.dataset.who!,
        {
          // Behind "Show more" they have a rank, but no place on the page.
          top: row.offsetParent ? row.offsetTop : null,
          rank: Number(row.dataset.rank),
        },
      ])
    );
  }

  componentDidUpdate(
    _: unknown,
    last: { open: HTMLElement | null },
    before: Before | null
  ) {
    const list = this.list.current;
    // A screen reader follows the focus to what the tap opened.
    const { open } = this.state;
    if (open && open !== last.open)
      open
        .querySelector<HTMLElement>(`.${css.quick} a`)
        ?.focus({ preventScroll: true });
    if (!before || !list) return;
    if (this.state.open) this.setState({ open: null });
    window.clearTimeout(this.timer);
    const rows = rowsOf(list);
    const ranks = rows.map((row) => row.firstElementChild as HTMLElement);
    ranks.forEach((rank) => rank.removeAttribute("data-moved"));
    // The same people in the same places: nothing happened.
    const same = rows.every(
      (row) => before.get(row.dataset.who!)?.rank === Number(row.dataset.rank)
    );
    if (
      same ||
      typeof list.animate !== "function" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;

    const screen = window.innerHeight;
    let turn = 0;
    rows.forEach((row, i) => {
      if (!row.offsetParent) return;
      const { top } = row.getBoundingClientRect();
      if (top > screen * 1.5 || top < -screen * 0.5) return;
      const old = before.get(row.dataset.who!);
      const from = old?.top ?? null;
      const slide =
        from === null
          ? 18
          : Math.max(-FAR, Math.min(FAR, from - row.offsetTop));
      row.animate(
        [
          {
            transform: `translateY(${slide}px)`,
            opacity: from === null || Math.abs(slide) === FAR ? 0 : 1,
          },
          { transform: "none", opacity: 1 },
        ],
        {
          duration: from === null ? 420 : 700,
          delay: Math.min(260, turn++ * 14),
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          fill: "backwards",
        }
      );
      const moved = old ? old.rank - Number(row.dataset.rank) : 0;
      if (moved)
        ranks[i].dataset.moved = `${moved > 0 ? "▲" : "▼"} ${Math.abs(moved)}`;
    });
    this.timer = window.setTimeout(
      () => ranks.forEach((rank) => rank.removeAttribute("data-moved")),
      5200
    );
  }

  componentWillUnmount() {
    window.clearTimeout(this.timer);
  }

  private tap = (event: MouseEvent) => {
    // Enter, or a reader's click, comes without a finger of its own.
    const { finger } = this;
    this.finger = false;
    if (!this.props.quick || !finger) return;
    const target = event.target as Element;
    const row = target.closest<HTMLElement>("li[data-who]");
    // Only the link that covers the row, not the buttons on it.
    if (!row || !target.closest(`.${css.dev} > a`)) return;
    event.preventDefault();
    this.setState(({ open }) => ({ open: open === row ? null : row }));
  };

  render() {
    const { open } = this.state;
    const who = open?.dataset.who ?? "";
    return (
      <ul
        ref={this.list}
        className={css.motion}
        onPointerDown={(event) => {
          this.finger = event.pointerType === "touch";
        }}
        onKeyDown={() => {
          this.finger = false;
        }}
        onPointerMove={(event) => {
          if (event.pointerType !== "mouse") return;
          const row = (event.target as Element).closest<HTMLElement>(
            "li[data-who]"
          );
          if (!row) return;
          const x = event.clientX - row.getBoundingClientRect().left;
          row.style.setProperty("--px", `${Math.round(x)}px`);
        }}
        onClickCapture={this.tap}
      >
        {this.props.children}
        {open?.isConnected &&
          createPortal(
            <div className={css.quick}>
              {open.dataset.gap && <p>{open.dataset.gap}</p>}
              <Link href={`/u/${who.toLowerCase()}`}>Profile</Link>
              {open.id !== "you" && (
                <Link
                  href={`/compare?vs=${encodeURIComponent(who)}`}
                  rel="nofollow"
                >
                  Duel
                </Link>
              )}
            </div>,
            open
          )}
      </ul>
    );
  }
}
