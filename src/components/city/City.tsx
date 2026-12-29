"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/Link";
import { TIERS, type Tier } from "@/lib/gamification/scoring";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";
import type { ScorePreview } from "@/lib/score-preview";
import {
  drawCity,
  drawFlag,
  plan,
  ROOM,
  type Building,
  type Roof,
} from "./draw";
import css from "./city.module.css";

const fmt = new Intl.NumberFormat("en-US");
const GROW_MS = 1300;
const RISE_MS = 900;

const ERRORS: Record<string, string> = {
  invalid: "That isn't a valid GitHub username.",
  "not-found": "No public GitHub user by that name.",
  "slow-down": "That's a lot of lookups. Try again in a minute.",
};
const FAILED = "GitHub is busy for a moment. Try again in a minute.";

/** Whose building is orange. */
interface Resident {
  login: string;
  rank: number;
  total: number;
  /** Not on the board: a building added where they would rank. */
  tier?: number;
}

/**
 * The city, drawn on a canvas. It goes up from the middle when the page opens.
 * Point at a building to see whose it is, press it to go there, or search for
 * a name to raise that person's in orange. The board's names are also links
 * further down each page, so the picture is one image to a screen reader.
 */
export default function City({
  buildings,
  total = buildings.length,
  label,
  you,
  estimate = false,
  note,
}: {
  buildings: Building[];
  /** Everyone ranked, when that's more than the city has room for. */
  total?: number;
  /** What the picture shows, for screen readers. */
  label: string;
  /** The signed-in viewer's login, when they have a building. */
  you?: string;
  /**
   * Whether someone who isn't here can be shown where they would rank. When
   * not, searching for them opens their profile.
   */
  estimate?: boolean;
  note: { title: string; text: string };
}) {
  const router = useRouter();
  const inputId = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const roofs = useRef<Roof[]>([]);
  const redraw = useRef<(hover: number) => void>(() => {});
  const hovered = useRef(-1);
  const grown = useRef(0);
  const request = useRef(0);
  const [status, setStatus] = useState<{ busy?: boolean; error?: string }>({});

  const residentOf = (login: string): Resident | null => {
    const index = buildings.findIndex(
      ([name]) => name.toLowerCase() === login.toLowerCase()
    );
    return index < 0
      ? null
      : { login: buildings[index][0], rank: index + 1, total };
  };
  const [resident, setResident] = useState(() =>
    you ? residentOf(you) : null
  );

  // Room for one more, so a building added by a search doesn't move the city.
  const layout = useMemo(() => plan(buildings.length + 1), [buildings.length]);
  const mine = resident
    ? Math.min(
        resident.rank - 1,
        resident.tier === undefined ? buildings.length - 1 : ROOM - 1,
        buildings.length
      )
    : -1;
  const all = useMemo((): Building[] => {
    if (resident?.tier === undefined) return buildings;
    const share = buildings[Math.min(mine, buildings.length - 1)][1];
    return [
      ...buildings.slice(0, mine),
      [resident.login, share, resident.tier],
      ...buildings.slice(mine),
    ];
  }, [buildings, resident, mine]);

  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext("2d");
    if (!el || !g) return;
    // The city is slow to draw and a flag isn't: keep the picture, and put it
    // back under each new flag.
    const picture = document.createElement("canvas");
    const under = picture.getContext("2d");
    if (!under) return;
    let frame = 0;
    let risen = 0;

    const flags = (hover: number) => {
      const w = el.clientWidth;
      const density = picture.width / w;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, el.width, el.height);
      g.drawImage(picture, 0, 0);
      g.setTransform(density, 0, 0, density, 0, 0);
      if (grown.current < 1 || risen < 1) return;
      const roof = (index: number) =>
        roofs.current.find((item) => item.index === index);
      const text = (index: number) => `${index + 1}  @${all[index][0]}`;
      const own = roof(mine);
      if (!own)
        [104, 78, 34].forEach((mast, index) => {
          const spot = roof(index);
          if (spot)
            drawFlag(g, w, spot.at, text(index), {
              mast,
              side: index ? 1 : -1,
            });
        });
      const pointed = roof(hover);
      if (pointed && hover !== mine && (own || hover > 2))
        drawFlag(g, w, pointed.at, text(hover), { mast: 40, ink: "#ffffff" });
      if (own && resident)
        drawFlag(
          g,
          w,
          own.at,
          `${fmt.format(resident.rank)}  @${resident.login}`,
          { mast: 56, color: "#ff7a45", ink: "#12291b" }
        );
    };
    const paint = () => {
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      const density = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
      for (const target of [el, picture]) {
        target.width = Math.round(w * density);
        target.height = Math.round(h * density);
      }
      under.setTransform(density, 0, 0, density, 0, 0);
      roofs.current = drawCity(under, w, h, layout, all, {
        grown: grown.current,
        you: mine,
        risen,
      });
      flags(hovered.current);
    };
    redraw.current = flags;

    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const started = performance.now();
    const from = grown.current;
    const step = (now: number) => {
      const passed = still ? Infinity : Math.max(0, now - started);
      // The city goes up once; after that a search only raises one building.
      if (from < 1) grown.current = Math.min(1, passed / GROW_MS);
      risen = Math.min(1, passed / (from < 1 ? GROW_MS : RISE_MS));
      paint();
      if (risen < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // A running animation repaints anyway.
    const resized = new ResizeObserver(() => risen === 1 && paint());
    resized.observe(el);
    void document.fonts?.ready.then(() => risen === 1 && paint());
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      // Stopped halfway: start over rather than stay half built.
      if (grown.current < 1) grown.current = 0;
    };
  }, [all, layout, mine, resident]);

  /** The building whose roof is nearest the pointer, or -1. */
  const nearest = (event: MouseEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    let found = -1;
    let distance = 26;
    for (const { index, at } of roofs.current) {
      const d = Math.hypot(at[0] - x, at[1] + 4 - y);
      if (d < distance) {
        distance = d;
        found = index;
      }
    }
    return found;
  };
  const point = (index: number) => {
    if (index === hovered.current) return;
    hovered.current = index;
    if (canvas.current)
      canvas.current.style.cursor = index < 0 ? "" : "pointer";
    redraw.current(index);
  };
  const hrefOf = (login: string) => `/u/${login.toLowerCase()}`;

  const find = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = new FormData(event.currentTarget).get("login");
    const login = parseGitHubLookup(String(typed));
    const id = ++request.current;
    if (!login) return setStatus({ error: ERRORS.invalid });
    const here = residentOf(login);
    if (here) {
      setStatus({});
      return setResident(here);
    }
    if (!estimate) return router.push(hrefOf(login));

    setStatus({ busy: true });
    try {
      const response = await fetch(
        `/api/score-preview?user=${encodeURIComponent(login)}`
      );
      const body = (await response.json()) as ScorePreview & { error?: string };
      if (id !== request.current) return;
      if (!response.ok || body.error)
        return setStatus({ error: ERRORS[body.error ?? ""] ?? FAILED });
      setStatus({});
      // A member who keeps off the board has no rank to show.
      if (body.rank === null) return router.push(hrefOf(login));
      setResident({
        login: body.login,
        rank: body.rank,
        total: body.players,
        tier: Math.max(0, TIERS.indexOf(body.tier as Tier)),
      });
    } catch {
      if (id === request.current) setStatus({ error: FAILED });
    }
  };

  return (
    <>
      <canvas
        ref={canvas}
        role="img"
        aria-label={label}
        className={css.canvas}
        onPointerMove={(event) => point(nearest(event))}
        onPointerLeave={() => point(-1)}
        onClick={(event) => {
          const building = all[nearest(event)];
          if (building) router.push(hrefOf(building[0]));
        }}
      />
      <div className={css.find}>
        <form onSubmit={find} role="search">
          <label htmlFor={inputId}>GitHub username</label>
          <div>
            <input
              id={inputId}
              name="login"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={status.error ? true : undefined}
              className={css.input}
            />
            <button
              type="submit"
              disabled={status.busy}
              className={`${css.button} ${css.primary}`}
            >
              Find my building
            </button>
          </div>
        </form>
        <div aria-live="polite" className={css.answer}>
          {status.busy ? (
            <b>Looking them up…</b>
          ) : status.error ? (
            <b>{status.error}</b>
          ) : resident ? (
            <>
              <b>
                @{resident.login}{" "}
                {resident.tier === undefined ? "is" : "would be about"}{" "}
                {fmt.format(resident.rank)} of {fmt.format(resident.total)}.
              </b>
              <Link href={hrefOf(resident.login)} className={css.underline}>
                Open their profile
              </Link>
            </>
          ) : (
            <>
              <b>{note.title}</b>
              {note.text}
            </>
          )}
        </div>
      </div>
    </>
  );
}
