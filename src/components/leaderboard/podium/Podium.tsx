"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties as Style,
  type ReactNode,
} from "react";
import Link from "@/components/Link";
import type { Crowd } from "@/components/leaderboard/people";
import Counter from "./Counter";
import FindPlace from "./FindPlace";
import css from "./podium.module.css";
import type { PodiumStage } from "./stage";

/** Somebody, or somewhere, on one of the three towers. */
export interface PodiumPlace {
  name: string;
  href: string;
  /** Portraits: one developer's, or up to four from a place. */
  faces: string[];
  value: string;
  /** What the value counts: "points", "days". */
  unit: string;
  /** Up to three stats; the lower cards have room for two. */
  facts?: Array<{ label: string; value: string }>;
  /** Across the top: the tier, or the kind of place, and its colour. */
  title?: string;
  tint?: string;
  level?: string;
  /** "You", "Following", "Yours". */
  note?: string;
  /** Its rank, which two can share. */
  rank: number;
}

const NTH = ["1st", "2nd", "3rd"];

/** The names don't wait longer than this for the 3D stage, in milliseconds. */
const PATIENCE = 3500;

/** The opening is for arriving; after that the towers already stand. */
let opened = false;

/**
 * What is left of it. Opened directly, the page has been on screen since long
 * before this code runs; arriving from another page starts afresh.
 */
function patienceLeft() {
  const [loaded] = performance.getEntriesByType("navigation");
  const [shown] = performance.getEntriesByName("first-contentful-paint");
  const direct = !opened && loaded?.name === window.location.href && shown;
  return direct
    ? Math.max(500, PATIENCE - (performance.now() - shown.startTime))
    : PATIENCE;
}

/** How long a card takes to close before the next person's opens. */
const SWAP = 240;

/** Up to this many letters a name goes on one line of a card. */
const ONE_LINE = 21;

/** How many letters a line needs room for: the whole name, or for a long one
    its longest part. */
const letters = (name: string) =>
  name.length <= ONE_LINE
    ? name.length
    : Math.max(
        13,
        Math.ceil(name.length / 2) + 2,
        ...name.split(/[\s-]+/).map((part) => part.length + 1)
      );

/**
 * The top three. In 3D (stage.ts) the lamps come on, blocks build the towers and
 * the cards open from third place to first, which gets a crown. The cards are
 * ordinary HTML that follows the camera. Without the stage (no WebGL, data
 * saver, automated browsers, a slow connection) the same cards stand on flat
 * towers. On another board the cards turn over to whoever leads that one.
 */
export default function Podium({
  label,
  places,
  tape,
  line,
  crowd,
  children,
}: {
  /** The accessible name: "Top three". */
  label: string;
  places: PodiumPlace[];
  /** What the tape round the towers says. */
  tape: string;
  /** What Bit says while nobody is asking him anything. */
  line?: string;
  crowd?: Crowd;
  /** Said beside the podium, such as how to get up there. */
  children?: ReactNode;
}) {
  const scene = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const bitButton = useRef<HTMLButtonElement>(null);
  const cards = useRef<Array<HTMLLIElement | null>>([]);
  const stage = useRef<PodiumStage | null>(null);
  /** The stage is for browsers marked `stage-on` before first paint (the root
      layout); "flat" once it turns out it can't come after all. */
  const [state, setState] = useState<"waiting" | "live" | "flat">("waiting");
  /** Which cards are open, and whether first place has been announced. */
  const [open, setOpen] = useState([false, false, false]);
  const [gold, setGold] = useState(false);
  /** Who is on the cards: the last board's three until those have closed. */
  const [shown, setShown] = useState(places);
  const print = useRef(tape);

  useEffect(() => {
    let gone = false;
    let made: PodiumStage | undefined;
    const finish = () => {
      setOpen([true, true, true]);
      setGold(true);
    };
    const flat = () => {
      if (gone) return;
      gone = true;
      window.clearTimeout(patience);
      made?.dispose();
      stage.current = null;
      // Where the stage had put the cards means nothing on the flat podium.
      cards.current.forEach((card) => card?.removeAttribute("style"));
      setState("flat");
      finish();
    };
    // The names don't wait for a slow connection: they stand on the flat
    // towers until the stage is there.
    let tired = false;
    const patience = window.setTimeout(() => {
      tired = true;
      setState("flat");
      finish();
    }, patienceLeft());
    // Whoever scrolls, taps or types has seen enough of the opening.
    const hurry = () => made?.hurry();
    const hurries = ["wheel", "touchmove", "keydown", "pointerdown"] as const;
    const el = canvas.current!;
    el.addEventListener("webglcontextlost", flat);

    const start = async () => {
      if (!document.documentElement.classList.contains("stage-on"))
        return flat();
      try {
        const hero = scene.current!;
        const font = getComputedStyle(hero).getPropertyValue("--font-game");
        const [{ mountPodium }] = await Promise.all([
          import("./stage"),
          // The tape is drawn with this font, so it has to be there first.
          document.fonts.load(`40px ${font}`),
        ]);
        if (gone) return;
        made = stage.current = mountPodium({
          hero,
          canvas: el,
          bubble: bubble.current!,
          bitButton: bitButton.current!,
          tape: print.current,
          late: opened || tired,
          onMove: (boxes) =>
            boxes.forEach(({ x, y, width, height }, i) => {
              const card = cards.current[i];
              if (!card) return;
              card.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
              card.style.width = `${width.toFixed(1)}px`;
              card.style.height = `${height.toFixed(1)}px`;
            }),
          onCue: (cue) => {
            if (gone) return;
            if (cue === "gold") {
              opened = true;
              setGold(true);
            } else setOpen((now) => now.map((is, i) => is || i === cue));
          },
        });
        window.clearTimeout(patience);
        hurries.forEach((name) =>
          window.addEventListener(name, hurry, { passive: true })
        );
        setState("live");
      } catch {
        // No WebGL after all, or the chunk didn't load.
        flat();
      }
    };
    void start();
    return () => {
      gone = true;
      window.clearTimeout(patience);
      hurries.forEach((name) => window.removeEventListener(name, hurry));
      el.removeEventListener("webglcontextlost", flat);
      made?.dispose();
      stage.current = null;
    };
  }, []);

  useEffect(() => {
    print.current = tape;
    stage.current?.print(tape);
  }, [tape]);

  // Another board: a card whose person changes closes, and opens on the next.
  useEffect(() => {
    if (places === shown) return;
    const changed = [2, 1, 0].filter((i) => places[i]?.href !== shown[i]?.href);
    if (!gold || changed.length === 0) {
      setShown(places);
      return;
    }
    const flip = (i: number, on: boolean) => {
      stage.current?.card(i, on);
      setOpen((now) => now.map((was, k) => (k === i ? on : was)));
    };
    changed.forEach((i) => flip(i, false));
    const timers = [
      window.setTimeout(() => setShown(places), SWAP),
      ...changed.map((i, turn) =>
        window.setTimeout(() => flip(i, true), SWAP + 60 + turn * 120)
      ),
    ];
    if (changed.includes(0)) stage.current?.cheer();
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      changed.forEach((i) => flip(i, true));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new board starts this
  }, [places]);

  const pick = (i: number) => stage.current?.pick(i);

  return (
    <section
      aria-label={label}
      className={css.podium}
      data-state={state}
      data-gold={gold ? "" : undefined}
    >
      {/* Bit reads his line from here (stage.ts). */}
      <div ref={scene} className={css.scene} data-line={line}>
        <canvas ref={canvas} className={css.canvas} aria-hidden="true" />
        <button
          ref={bitButton}
          type="button"
          className={css.bit}
          aria-label="Bit, the DevTrack mascot. Click to make him jump."
        />
        <div ref={bubble} className={css.bubble} aria-hidden="true" />
        <ol className={css.cards}>
          {NTH.map((nth, i) => {
            const place = shown[i];
            const own = place ? (NTH[place.rank - 1] ?? nth) : nth;
            const note =
              place?.note ?? (!place || own === nth ? null : `Joint ${own}`);
            return (
              <li
                key={nth}
                ref={(el) => {
                  cards.current[i] = el;
                }}
                data-open={open[i] ? "" : undefined}
                data-free={place ? undefined : ""}
                onPointerEnter={() => pick(i)}
                onPointerLeave={() => pick(-1)}
              >
                <div
                  className={css.card}
                  data-long={
                    place && place.name.length > ONE_LINE ? "" : undefined
                  }
                >
                  {place ? (
                    <>
                      <p className={css.title}>
                        <span style={{ color: place.tint }}>{place.title}</span>
                        {note ? (
                          <strong>{note}</strong>
                        ) : (
                          <span>{place.level}</span>
                        )}
                      </p>
                      <span
                        className={css.faces}
                        data-faces={place.faces.length}
                        aria-hidden="true"
                      >
                        {place.faces.map((src) => (
                          // eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, already sized by the URL
                          <img key={src} src={src} alt="" />
                        ))}
                      </span>
                      <p className={css.name}>
                        <Link
                          href={place.href}
                          title={place.name}
                          onFocus={() => pick(i)}
                          onBlur={() => pick(-1)}
                          style={{ "--letters": letters(place.name) } as Style}
                        >
                          <span className="sr-only">{`${own} place,`}</span>{" "}
                          {place.name}
                        </Link>
                      </p>
                      <p
                        className={css.value}
                        style={{ "--digits": place.value.length } as Style}
                      >
                        <Counter
                          value={place.value}
                          run={open[i] || state === "waiting"}
                          calm={state === "waiting"}
                        />{" "}
                        {place.unit}
                      </p>
                      {place.facts && (
                        <dl>
                          {place.facts.map((fact) => (
                            <div key={fact.label}>
                              <dt>{fact.label}</dt>
                              <dd>{fact.value}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </>
                  ) : (
                    <p>Open spot</p>
                  )}
                </div>
                {/* Only without the 3D stage. */}
                <div className={css.tower} aria-hidden="true">
                  {i + 1}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      {(children || crowd) && (
        <div data-beside="">
          {children}
          {crowd && crowd.people.length > 3 && (
            <FindPlace
              crowd={crowd}
              onFind={(said) => stage.current?.cheer(said)}
            />
          )}
        </div>
      )}
    </section>
  );
}
