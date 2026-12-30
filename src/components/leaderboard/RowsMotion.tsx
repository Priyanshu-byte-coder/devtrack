"use client";

import { Component, createRef, type ReactNode } from "react";
import "./motion.css";

/** Where everybody was before the board changed. */
type Before = Map<string, { top: number | null; rank: number }>;

/** The furthest a row slides, in pixels: further away it would only be a blur. */
const FAR = 420;

const rowsOf = (list: HTMLElement) =>
  Array.from(list.querySelectorAll<HTMLElement>(":scope > li[data-who]"));

/**
 * The list of a board's rows. When another board comes in, everybody who is on
 * both slides from their old rank to the new one and says how far they moved;
 * the others fade in. Each row needs `data-who` and `data-rank`, and its rank
 * as its first child.
 */
export default class RowsMotion extends Component<{
  className?: string;
  children: ReactNode;
}> {
  private list = createRef<HTMLUListElement>();
  private timer = 0;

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

  componentDidUpdate(_: unknown, __: unknown, before: Before | null) {
    const list = this.list.current;
    if (!before || !list) return;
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

  render() {
    return (
      <ul ref={this.list} className={this.props.className}>
        {this.props.children}
      </ul>
    );
  }
}
