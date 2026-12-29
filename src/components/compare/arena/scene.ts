/**
 * The pyramid: a pillar for every developer, lit in the browser, with a flag
 * on whoever is pointed at and a card for whoever is clicked.
 */
import { playerCard } from "./card";
import { lightField, type Field } from "./field";
import { face, nth, type Fighter } from "./fighters";
import { calm, clamp } from "./motion";
import tall from "./tall.json";
import wide from "./wide.json";

export interface Scene {
  /** Keeps a flag on somebody's pillar, or takes it down for -1. */
  mark: (index: number) => void;
  setMe: (index: number) => void;
  open: (index: number) => void;
  stop: () => void;
}

export function runScene(
  root: HTMLElement,
  fighters: Fighter[],
  viewer: number,
  go: (path: string) => void
): Scene {
  const off = new AbortController();
  const { signal } = off;
  const get = <T extends HTMLElement>(name: string) =>
    root.querySelector<T>(`[data-${name}]`)!;
  const scene = get("scene");
  const over = get("over");
  const host = get("field");
  // The same width as in arena.module.css.
  const isSmall = () => root.clientWidth <= 1100;
  let small = isSmall();
  const map = () => (small ? tall : wide);
  /** Somebody with a pillar in the picture. */
  const has = (index: number) =>
    index >= 0 && index < Math.min(fighters.length, wide.tops.length);
  let me = viewer;

  // Things pinned to the picture. They move with it when the view turns.
  let turn = [0, 0];
  const pin = (el: HTMLElement, [x, y, near]: number[]) => {
    el.style.setProperty(
      "--x",
      ((x - turn[0] * (near - 0.5)) * 100).toFixed(3)
    );
    el.style.setProperty(
      "--y",
      ((y - turn[1] * (near - 0.5)) * 100).toFixed(3)
    );
  };
  const flags = [...root.querySelectorAll<HTMLElement>("[data-flag]")];
  let shown = -1;
  let found = -1;

  /** A pillar outside the window gets its flag at the edge, on that side. */
  const pinOver = () => {
    const [x, y, near] = map().tops[shown];
    const box = scene.getBoundingClientRect();
    const view = root.getBoundingClientRect();
    const inside = (
      v: number,
      from: number,
      size: number,
      low: number,
      high: number
    ) => clamp(v, (low - from) / size, (high - from) / size);
    pin(over, [
      inside(x, box.left, box.width, view.left + 12, view.right - 12),
      inside(y, box.top, box.height, view.top + 120, view.bottom - 4),
      near,
    ]);
    // A long name slides along its pole to stay in the window.
    const card = over.firstElementChild as HTMLElement;
    const pole = over.getBoundingClientRect().left;
    const from = over.hasAttribute("data-left")
      ? pole - card.offsetWidth
      : pole;
    const to = Math.max(
      view.left + 12,
      Math.min(view.right - 12 - card.offsetWidth, from)
    );
    card.style.transform = `translateX(${Math.round(to - from)}px)`;
  };
  /** A planted flag whose card would leave the window slides back in. */
  const keepIn = (el: HTMLElement) => {
    const card = el.firstElementChild as HTMLElement;
    card.style.transform = "";
    const box = card.getBoundingClientRect();
    const view = root.getBoundingClientRect();
    const [min, max] = [view.left + 12, view.right - 12];
    const shift =
      box.left < min ? min - box.left : box.right > max ? max - box.right : 0;
    if (shift) card.style.transform = `translateX(${Math.round(shift)}px)`;
  };
  const pinAll = () => {
    const { tops, frame } = map();
    for (const el of flags) {
      pin(el, tops[Number(el.dataset.flag)]);
      keepIn(el);
    }
    pin(
      get("mark"),
      frame.reduce((a, b) => (b[0] < a[0] ? b : a))
    );
    if (shown >= 0) pinOver();
  };

  function show(next: number) {
    const index = has(next) ? next : -1;
    if (index === shown) return;
    shown = index;
    field?.pick(index);
    const known = flags.some((el) => Number(el.dataset.flag) === index);
    over.toggleAttribute("data-up", index >= 0 && !known);
    root.toggleAttribute("data-busy", index >= 0);
    for (const el of flags)
      el.toggleAttribute("data-me", Number(el.dataset.flag) === index);
    if (index < 0 || known) return;
    const f = fighters[index];
    const [x] = map().tops[index];
    over.toggleAttribute("data-left", x > (small ? 0.5 : 0.84));
    get("over-face").style.backgroundImage = `url("${face(f.avatar, 80)}")`;
    get("over-name").textContent = f.name;
    get("over-note").textContent =
      `${nth(index + 1)}, ${f.score} points${f.streak > 1 ? `, ${f.streak} day streak` : ""}`;
    pinOver();
  }

  let field: Field | undefined;
  let load = 0;
  let ready = 0;
  async function build() {
    const mine = ++load;
    field?.stop();
    field = undefined;
    root.removeAttribute("data-lit");
    const canvas = document.createElement("canvas");
    host.replaceChildren(canvas);
    pinAll();
    try {
      const made = await lightField(
        canvas,
        small ? "tall" : "wide",
        (i) => (i === 0 ? 6 : (fighters[i]?.tier ?? 0)),
        calm
      );
      if (mine !== load) return made.stop();
      field = made;
      canvas.addEventListener("turn", (event) => {
        turn = (event as CustomEvent<number[]>).detail;
        pinAll();
      });
      made.start();
      if (shown >= 0) made.pick(shown);
      root.dataset.lit = "";
      ready = window.setTimeout(() => (root.dataset.ready = ""), 3500);
    } catch {
      if (mine !== load) return;
      // Without WebGL the finished picture is shown, and the rest still works.
      const still = document.createElement("img");
      still.src = `/assets/duel/${small ? "tall" : "wide"}.avif`;
      still.alt = "";
      host.replaceChildren(still);
      root.dataset.lit = root.dataset.ready = "";
    }
  }
  const resized = new ResizeObserver(() => {
    if (isSmall() === small) return;
    small = isSmall();
    build();
  });
  resized.observe(root);
  build();

  const under = (event: MouseEvent) => {
    const box = scene.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    let hit = field?.at(x, y) ?? -1;
    // The view may be turned: look again where that pillar's part is drawn.
    if (hit >= 0) {
      const near = map().tops[hit][2] - 0.5;
      hit = field!.at(x + turn[0] * near, y + turn[1] * near);
    }
    return has(hit) ? hit : -1;
  };
  const onText = (event: Event) =>
    (event.target as Element).closest("[data-solid]") !== null;

  root.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType !== "mouse") return;
      const box = root.getBoundingClientRect();
      if (!calm())
        field?.look(
          ((event.clientX - box.left) / box.width) * 2 - 1,
          ((event.clientY - box.top) / box.height) * 2 - 1
        );
      const index = onText(event) ? -1 : under(event);
      root.toggleAttribute("data-hit", index >= 0);
      show(index >= 0 ? index : found);
    },
    { signal }
  );
  root.addEventListener(
    "pointerleave",
    () => {
      field?.look(0, 0);
      show(found);
    },
    { signal }
  );
  root.addEventListener(
    "click",
    (event) => {
      const at = event.target as Element;
      if (at.closest("dialog")) return;
      const flag = at.closest<HTMLElement>("[data-flag]");
      if (flag) card.open(Number(flag.dataset.flag));
      else if (!onText(event)) card.open(under(event));
    },
    { signal }
  );

  // Somebody's card: the view moves in on their pillar.
  const dialog = root.querySelector("dialog")!;
  let scrolled: number | null = null;
  const card = playerCard(
    dialog,
    {
      fighters,
      under,
      go,
      me: () => me,
      setMe: (index) => (me = index),
      aim(index) {
        const before = scene.getBoundingClientRect();
        // Somebody without a pillar comes from the foot of the pyramid.
        const [x, y] = has(index) ? map().tops[index] : [0.7, 1];
        const now: [number, number] = [
          before.left + x * before.width,
          before.top + y * before.height,
        ];
        root.toggleAttribute("data-open", index >= 0);
        field?.fine(index >= 0);
        found = -1;
        show(index);
        if (index < 0) {
          scene.style.transform = "";
          if (scrolled !== null) {
            window.scrollTo({ top: scrolled, behavior: "instant" });
            scrolled = null;
          }
          return { now, then: now, size: 0 };
        }
        // On a phone the pillars are further down the page. The page goes
        // back where it was when the card shuts.
        if (small) {
          if (scrolled === null) scrolled = window.scrollY;
          window.scrollTo({
            top: before.top + window.scrollY - 57,
            behavior: "instant",
          });
        }
        const view = root.getBoundingClientRect();
        dialog.style.setProperty("--edge", `${view.left}px`);
        const [w, h] = [scene.offsetWidth, scene.offsetHeight];
        const close = small ? 1.7 : 1.85;
        const goal = small
          ? [view.width / 2, window.innerHeight * 0.17 - view.top]
          : [view.width * 0.66, view.height * 0.56];
        let left = goal[0] - x * w * close;
        let top = goal[1] - y * h * close;
        if (!small) {
          // The picture still has to cover the window.
          left = clamp(left, view.width - w * close, 0);
          top = clamp(top, view.height - h * close, 0);
        }
        scene.style.transform = `translate(${left - scene.offsetLeft}px, ${top - scene.offsetTop}px) scale(${close})`;
        return {
          now: [
            clamp(now[0], 0, window.innerWidth),
            clamp(now[1], 0, window.innerHeight + 40),
          ],
          then: [
            clamp(view.left + left + x * w * close, 0, window.innerWidth - 90),
            clamp(view.top + top + y * h * close, 0, window.innerHeight + 40),
          ],
          size: w * (small ? 0.032 : 0.024),
        };
      },
    },
    signal
  );

  for (const button of root.querySelectorAll<HTMLElement>("[data-tier]")) {
    const lit = () =>
      field?.light(
        { [button.dataset.tier!]: 1.5, ambient: 0.8, crown: 0.25 },
        0.07
      );
    const rest = () => field?.light({});
    button.addEventListener("pointerenter", lit, { signal });
    button.addEventListener("pointerleave", rest, { signal });
    button.addEventListener("focus", lit, { signal });
    button.addEventListener("blur", rest, { signal });
  }

  return {
    mark(index) {
      found = index;
      show(index);
    },
    setMe: (index) => (me = index),
    open: card.open,
    stop() {
      load++;
      off.abort();
      resized.disconnect();
      window.clearTimeout(ready);
      field?.stop();
      if (dialog.open) dialog.close();
    },
  };
}
