/**
 * The player card. Opening it lifts the block off somebody's pillar, turns it
 * over in the air and sets it down as their portrait. A duel plays inside.
 */
import { duelPath } from "@/lib/duel";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";
import { BANDS, face, indexOf, nth, type Fighter } from "./fighters";
import { calm, clamp, format } from "./motion";

export interface Place {
  /** Where the top of the pillar is on screen, now and once the view is in. */
  now: [number, number];
  then: [number, number];
  /** How wide the block is on screen, in pixels. */
  size: number;
}

interface Options {
  fighters: Fighter[];
  /** Who is looking, or -1. */
  me: () => number;
  setMe: (index: number) => void;
  /** Turns the view to a pillar, or back for -1, and says where it is. */
  aim: (index: number) => Place;
  /** A click outside the card: whose pillar is there, or -1. */
  under: (event: MouseEvent) => number;
  /** Opens another page. */
  go: (path: string) => void;
}

type Stat = "score" | "commits" | "prs" | "reviews" | "streak";

const OUT = "cubic-bezier(0.16, 1, 0.3, 1)";
const ROUNDS: [Stat, string][] = [
  ["score", "Score"],
  ["commits", "Commits"],
  ["prs", "Pull requests"],
  ["reviews", "Reviews"],
  ["streak", "Day streak"],
];
const BACK = "translateZ(calc(var(--slot) / -2))";

/** Keeps the page behind an open card from scrolling. */
export function holdPage(on: boolean) {
  document.documentElement.style.overflow = on ? "hidden" : "";
}

const rolling = new WeakMap<HTMLElement, number>();
/** Counts an element's number to a new value. */
function roll(el: HTMLElement, to: number, ms: number) {
  const from = Number(el.dataset.value ?? 0);
  el.dataset.value = String(to);
  cancelAnimationFrame(rolling.get(el) ?? 0);
  if (calm() || from === to) {
    el.textContent = format(to);
    return;
  }
  const start = performance.now();
  const tick = (now: number) => {
    const t = clamp((now - start) / ms);
    el.textContent = format(
      Math.round(from + (to - from) * (1 - (1 - t) ** 4))
    );
    if (t < 1) rolling.set(el, requestAnimationFrame(tick));
  };
  rolling.set(el, requestAnimationFrame(tick));
}

export function playerCard(
  dialog: HTMLDialogElement,
  { fighters, me, setMe, aim, under, go }: Options,
  signal: AbortSignal
) {
  const get = <T extends HTMLElement>(name: string) =>
    dialog.querySelector<T>(`[data-${name}]`)!;
  const sheet = get("sheet");
  const fly = get("fly");
  const cube = get("cube");
  const slot = get("slot");
  let index = -1;
  let place: Place;
  let fight = 0;
  let closing = false;

  const portrait = (el: HTMLElement, fighter: Fighter, size: number) => {
    el.style.backgroundImage = `url("${face(fighter.avatar, size)}")`;
  };

  /** The way between a pillar and the portrait's place, as keyframes. */
  const path = () => {
    const box = slot.getBoundingClientRect();
    const size = place.size / box.width;
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    const at = ([x, y]: [number, number], up: number, scale: number) =>
      `translate(${(x - cx).toFixed(1)}px, ${(y - cy - up).toFixed(1)}px) scale(${scale.toFixed(3)})`;
    return {
      rest: at(place.now, -place.size / 2, size),
      up: at(place.then, box.height * 1.5, 1.35),
      low: at(place.then, 0, size * 1.5),
    };
  };

  function lift(first: boolean) {
    if (calm()) return;
    const { rest, up } = path();
    fly.animate(
      [
        { transform: rest, easing: "cubic-bezier(0.3, 0, 0.2, 1)" },
        { transform: up, offset: 0.52, easing: "cubic-bezier(0.6, 0, 0.2, 1)" },
        { transform: "none" },
      ],
      { duration: 1250 }
    );
    cube.animate(
      [
        {
          transform: `${BACK} rotateX(-20deg) rotateY(41deg)`,
          easing: "cubic-bezier(0.4, 0, 0.6, 1)",
        },
        {
          transform: `${BACK} rotateX(-24deg) rotateY(236deg)`,
          offset: 0.52,
          easing: "cubic-bezier(0.3, 0, 0.2, 1)",
        },
        { transform: `${BACK} rotateX(0deg) rotateY(360deg)` },
      ],
      { duration: 1250 }
    );
    if (!first) return;
    sheet.animate(
      [
        { clipPath: "inset(0 100% 100% 0 round 8px)" },
        { clipPath: "inset(0 0 0 0 round 8px)" },
      ],
      { duration: 620, delay: 560, easing: OUT, fill: "backwards" }
    );
  }

  function view(name: "stats" | "ask" | "fight") {
    fight++;
    for (const each of ["stats", "ask", "fight"])
      get(each).hidden = each !== name;
    dialog.dataset.view = name;
    sheet.scrollTop = 0;
  }

  function fill() {
    const f = fighters[index];
    const mine = index === me();
    const tier = BANDS[f.tier];
    const ahead = fighters[index - 1];
    dialog.style.setProperty("--tier", tier.color);
    for (const side of dialog.querySelectorAll<HTMLElement>("[data-side]"))
      portrait(side, f, 216);
    get("name").textContent = f.name;
    get("rank").textContent =
      `${nth(index + 1)} of ${format(fighters.length)}, ${tier.name} tier${mine ? ". This is you" : ""}`;
    get("gap").textContent = ahead
      ? `points, ${ahead.score - f.score + 1} more to pass ${ahead.name}`
      : `points, ${1000 - f.score} short of 1,000`;
    for (const dd of dialog.querySelectorAll<HTMLElement>("[data-stat]"))
      roll(dd, f[dd.dataset.stat as Stat], 1500);
    roll(get("score"), f.score, 1500);
    get("bar").animate(
      [{ transform: "scaleX(0)" }, { transform: `scaleX(${f.score / 1000})` }],
      {
        duration: calm() ? 0 : 900,
        delay: calm() ? 0 : 750,
        easing: OUT,
        fill: "both",
      }
    );
    const rival = mine ? ahead : f;
    get("duel").hidden = !rival;
    get("duel").textContent = rival ? `Duel ${rival.name}` : "";
    get<HTMLAnchorElement>("profile").href = `/u/${f.name.toLowerCase()}`;
    get<HTMLAnchorElement>("github").href = `https://github.com/${f.name}`;
    get("copy").textContent = "Copy duel link";
    for (const [name, at] of [
      ["up", index - 1],
      ["down", index + 1],
    ] as const) {
      const button = get<HTMLButtonElement>(name);
      const next = fighters[at];
      button.disabled = !next;
      button.querySelector("small")!.textContent = next ? nth(at + 1) : "";
      button.querySelector("b")!.textContent = next?.name ?? "";
    }
    view("stats");
  }

  function open(next: number) {
    if (!fighters[next] || closing || (dialog.open && next === index)) return;
    const first = !dialog.open;
    index = next;
    // First, because without its scrollbar the page is a little wider.
    holdPage(true);
    place = aim(index);
    fill();
    if (first) dialog.showModal();
    lift(first);
  }

  async function close() {
    if (!dialog.open || closing) return;
    closing = true;
    fight++;
    if (calm()) dialog.close();
    else {
      const { low } = path();
      const timing = {
        duration: 460,
        easing: "cubic-bezier(0.5, 0, 0.3, 1)",
        fill: "forwards",
      } as const;
      const away = [
        fly.animate(
          [
            { transform: "none" },
            { transform: low, opacity: 1, offset: 0.9 },
            { transform: low, opacity: 0 },
          ],
          timing
        ),
        cube.animate(
          [{}, { transform: `${BACK} rotateX(-20deg) rotateY(-139deg)` }],
          timing
        ),
        sheet.animate(
          [
            { clipPath: "inset(0 0 0 0 round 8px)" },
            { clipPath: "inset(0 100% 100% 0 round 8px)" },
          ],
          { ...timing, duration: 300 }
        ),
      ];
      await Promise.allSettled(away.map((a) => a.finished));
      dialog.close();
      away.forEach((a) => a.cancel());
    }
    closing = false;
    index = -1;
    holdPage(false);
    aim(-1);
  }

  async function duel() {
    if (me() < 0) {
      get("ask-title").textContent = `Who is fighting ${fighters[index].name}?`;
      get("ask-error").textContent = "";
      view("ask");
      get("ask-name").focus();
      return;
    }
    // On your own card the rival is whoever is just ahead.
    if (index === me()) open(index - 1);
    view("fight");
    const run = fight;
    const mine = fighters[me()];
    const them = fighters[index];
    portrait(get("my-face"), mine, 80);
    portrait(get("their-face"), them, 80);
    get("my-name").textContent = mine.name;
    get("their-name").textContent = them.name;
    get("verdict").textContent = "";
    get<HTMLAnchorElement>("full").href = duelPath(mine.name, them.name);
    const wins = [0, 0];
    const tally = () =>
      ["mine", "theirs"].forEach((name, i) => {
        const el = get(name);
        if (el.textContent === String(wins[i])) return;
        el.textContent = String(wins[i]);
        if (wins[i] && !calm())
          el.animate([{ transform: "scale(1.7)" }, { transform: "none" }], {
            duration: 420,
            easing: OUT,
          });
      });
    tally();
    const rows = ROUNDS.map(([key, name]) => {
      const [x, y] = [mine[key], them[key]];
      const most = Math.max(x, y, 1);
      const row = document.createElement("li");
      const cell = (tag: string, text = "") =>
        Object.assign(document.createElement(tag), { textContent: text });
      const left = [cell("b", format(x)), cell("i")];
      const right = [cell("i"), cell("b", format(y))];
      const bar = (el: HTMLElement, value: number, fighter: Fighter) => {
        el.style.setProperty("--v", String(Math.max(0.02, value / most)));
        el.style.setProperty("--c", BANDS[fighter.tier].color);
      };
      bar(left[1], x, mine);
      bar(right[0], y, them);
      if (x > y) left.forEach((el) => (el.dataset.won = ""));
      if (y > x) right.forEach((el) => (el.dataset.won = ""));
      row.append(...left, cell("span", name), ...right);
      return { row, won: Math.sign(x - y) };
    });
    get("rounds").replaceChildren(...rows.map(({ row }) => row));
    for (const { row, won } of rows) {
      if (!calm()) await new Promise((done) => setTimeout(done, 480));
      if (run !== fight) return;
      row.dataset.on = "";
      if (won) wins[won > 0 ? 0 : 1]++;
      setTimeout(() => run === fight && tally(), calm() ? 0 : 300);
    }
    setTimeout(
      () => {
        if (run !== fight) return;
        const [x, y] = wins;
        get("verdict").textContent =
          x === y
            ? `A draw, ${x} each.`
            : x > y
              ? `${mine.name} wins ${x} to ${y}.`
              : `${them.name} wins ${y} to ${x}.`;
      },
      calm() ? 0 : 520
    );
  }

  const on = (name: string, call: () => void) =>
    get(name).addEventListener("click", call, { signal });
  on("duel", duel);
  on("again", duel);
  on("back", () => view("stats"));
  on("cancel", () => view("stats"));
  on("close", close);
  on("up", () => open(index - 1));
  on("down", () => open(index + 1));
  on("copy", async () => {
    const name = encodeURIComponent(fighters[index].name.toLowerCase());
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/compare?vs=${name}`
      );
      get("copy").textContent = "Copied";
    } catch {
      get("copy").textContent = "Couldn't copy";
    }
  });
  get("ask").addEventListener(
    "submit",
    (event) => {
      event.preventDefault();
      const them = fighters[index];
      const login = parseGitHubLookup(get<HTMLInputElement>("ask-name").value);
      if (!login || login.toLowerCase() === them.name.toLowerCase()) {
        get("ask-error").textContent = login
          ? "Pick two different developers."
          : "That isn't a valid GitHub username.";
        return;
      }
      const known = indexOf(fighters, login);
      if (known < 0) return go(duelPath(login, them.name));
      setMe(known);
      duel();
    },
    { signal }
  );
  dialog.addEventListener(
    "cancel",
    (event) => {
      event.preventDefault();
      close();
    },
    { signal }
  );
  dialog.addEventListener(
    "click",
    (event) => {
      if (event.target !== dialog) return;
      const next = under(event);
      if (next >= 0 && next !== index) open(next);
      else close();
    },
    { signal }
  );
  // The block lies on top of the sheet, so that it can fly in from outside.
  // It goes along when the sheet scrolls, and disappears at the sheet's edge.
  sheet.addEventListener(
    "scroll",
    () => {
      const by = sheet.scrollTop;
      slot.style.transform = by ? `translateY(${-by}px)` : "";
      slot.style.clipPath = by
        ? `inset(${Math.max(0, by - slot.offsetTop)}px -40px -40px)`
        : "";
    },
    { signal, passive: true }
  );
  // The block leans towards the pointer.
  dialog.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType !== "mouse" || calm()) return;
      const box = slot.getBoundingClientRect();
      const lean = (v: number, most: number) =>
        `${clamp(v / 9, -most, most).toFixed(1)}deg`;
      cube.style.setProperty(
        "--ry",
        lean(event.clientX - box.left - box.width / 2, 16)
      );
      cube.style.setProperty(
        "--rx",
        lean(box.top + box.height / 2 - event.clientY, 12)
      );
    },
    { signal }
  );

  return { open };
}
