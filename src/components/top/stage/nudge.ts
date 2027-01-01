/** What the page does when Bit lands on it. */

const soft = "cubic-bezier(0.3, 0, 0.3, 1)";

const middle = (element: Element) => {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

/** Gives way under him and springs back. */
export function press(element: Element) {
  element.animate(
    [
      { transform: "translateY(9px) scale(1.03, 0.9)", offset: 0.18 },
      { transform: "translateY(-4px) scale(0.99, 1.03)", offset: 0.5 },
      { transform: "translateY(2px)", offset: 0.76 },
      { transform: "none" },
    ],
    { duration: 460, easing: soft }
  );
}

/** Everything but what he landed on makes way. Call the result to undo it. */
export function clear(elements: Iterable<Element>, keep: Element) {
  const gone = Array.from(elements)
    .filter((element) => element !== keep)
    .map((element) =>
      element.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 240,
        easing: "steps(5)",
        fill: "forwards",
      })
    );
  return () => gone.forEach((animation) => animation.cancel());
}

/** The tiles come up from below, the ones he's about to land on first. */
export function deal(list: Element, x: number, y: number) {
  for (const tile of list.children) {
    const at = middle(tile);
    tile.animate(
      [
        { transform: "translateY(90px) scale(0.86)", opacity: 0 },
        { transform: "translateY(-8px)", opacity: 1, offset: 0.7 },
        { transform: "none", opacity: 1 },
      ],
      {
        duration: 340,
        delay: Math.hypot(at.x - x, at.y - y) * 0.24,
        easing: soft,
        fill: "backwards",
      }
    );
  }
}

/** A wave through the tiles, starting where he came down. */
export function ripple(list: Element, x: number, y: number) {
  for (const tile of list.children) {
    const at = middle(tile);
    tile.animate(
      [
        { transform: "none" },
        { transform: "translateY(11px)", offset: 0.35 },
        { transform: "translateY(-7px)", offset: 0.68 },
        { transform: "none" },
      ],
      {
        duration: 520,
        delay: Math.hypot(at.x - x, at.y - y) * 0.42,
        easing: soft,
      }
    );
  }
}

/** The tiles around the one he hit are knocked back a little. */
export function scatter(list: Element, hit: Element) {
  const from = middle(hit);
  for (const tile of list.children) {
    if (tile === hit) continue;
    const at = middle(tile);
    const away = Math.hypot(at.x - from.x, at.y - from.y) || 1;
    const push = 26 * Math.exp(-away / 260);
    if (push < 1) continue;
    const x = ((at.x - from.x) / away) * push;
    const y = ((at.y - from.y) / away) * push;
    tile.animate(
      [
        { transform: "none" },
        { transform: `translate(${x}px, ${y}px)`, offset: 0.25 },
        { transform: "none" },
      ],
      { duration: 620, easing: soft }
    );
  }
}
