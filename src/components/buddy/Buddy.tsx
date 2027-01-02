"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { fillLine, scriptFor } from "@/lib/buddy-lines";
import BitCanvas from "./BitCanvas";
import type { BuddyPose } from "./bitStage";
import {
  FLIGHT_MS,
  bringBuddyHome,
  getServerTrip,
  getTrip,
  setBuddyPresent,
  subscribeTrip,
} from "./flight";
import PixelSprite from "./PixelSprite";
import type { FrameName } from "./sprites";
import "./buddy.css";

const HIDDEN_KEY = "devtrack:buddy-hidden";
/** Lets e2e tests opt in; automated browsers don't see Bit otherwise. */
export const BUDDY_FORCE_KEY = "devtrack:buddy-force";
const GREETED_PREFIX = "devtrack:buddy-greeted:";

/** How long a finished line stays, plus a bit more for longer ones. */
const HOLD_MS = 1400;
const HOLD_PER_CHARACTER_MS = 15;

type Mode = "idle" | "run" | "jump";

function readStorage(storage: "local" | "session", key: string) {
  try {
    return (storage === "local" ? localStorage : sessionStorage).getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(
  storage: "local" | "session",
  key: string,
  value: string | null
) {
  try {
    const target = storage === "local" ? localStorage : sessionStorage;
    if (value === null) target.removeItem(key);
    else target.setItem(key, value);
  } catch {
    // Storage blocked: Bit just forgets.
  }
}

/**
 * Bit, the mascot in the corner of every page: a 3D block figure, or a flat
 * pixel one in browsers that can't draw it. He runs while you
 * scroll, jumps when you stop hard, finds a coin at the bottom of the page
 * and, when clicked, says something about the page you're on (the copy is
 * in lib/buddy-lines.ts). What he says goes away by itself. On the leaderboard he's less helpful, and first has
 * to come down from the pyramid (see flight.ts).
 */
export default function Buddy() {
  const t = useTranslations("buddy");
  const pathname = usePathname() ?? "/";
  // The landing has its own Bit, and on /admin he stood in front of buttons.
  const offDuty = pathname === "/" || /^\/admin(\/|$)/.test(pathname);
  const { data: session } = useSession();
  const login = session?.githubLogin;
  const script = scriptFor(pathname);

  const [enabled, setEnabled] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [mode, setMode] = useState<Mode>("idle");
  const [facingLeft, setFacingLeft] = useState(false);
  const [tick, setTick] = useState(0);
  const [blink, setBlink] = useState(false);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [typed, setTyped] = useState(0);
  /** The pointer or the focus is on the bubble, so it waits. */
  const [held, setHeld] = useState(false);
  const [coins, setCoins] = useState(0);
  /** Whether he's drawn in 3D: null until that's known. */
  const [solid, setSolid] = useState<boolean | null>(null);
  const [canvasOn, setCanvasOn] = useState(false);
  const lineIndex = useRef(0);
  const button = useRef<HTMLButtonElement>(null);
  const pose = useRef<BuddyPose>({
    mode: "idle",
    facingLeft: false,
    talking: false,
    flownAt: 0,
  });
  const trip = useSyncExternalStore(subscribeTrip, getTrip, getServerTrip);
  const away = trip.away;
  /** The flat sprite, which needs its frames picked here; the 3D Bit doesn't. */
  const flat = !canvasOn || solid === false;

  const typing = open && typed < text.length;

  useEffect(() => {
    const forced = readStorage("local", BUDDY_FORCE_KEY) === "1";
    if (window.navigator.webdriver && !forced) return;
    setEnabled(true);
    // The same rule as every 3D scene, decided by the root layout.
    const stage = document.documentElement.classList.contains("stage-on");
    setCanvasOn(stage);
    if (!stage) setSolid(false);
    setHidden(readStorage("local", HIDDEN_KEY) === "1");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(motion.matches);
    const onChange = () => setReduced(motion.matches);
    motion.addEventListener("change", onChange);
    return () => motion.removeEventListener("change", onChange);
  }, []);

  const shown = enabled && !hidden && !offDuty;
  useEffect(() => {
    setBuddyPresent(shown && solid === true);
    return () => setBuddyPresent(false);
  }, [shown, solid]);

  useEffect(() => {
    Object.assign(pose.current, { mode, facingLeft, talking: typing });
  }, [mode, facingLeft, typing]);

  // Once the scene has scrolled away there's nobody left up there.
  useEffect(() => {
    if (!away || trip.borrowed) return;
    const check = () => {
      if (window.scrollY > window.innerHeight * 0.6) bringBuddyHome();
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, [away, trip.borrowed]);

  // Coming home: an arc from where the scene let go of him to the corner.
  const wasAway = useRef(false);
  useLayoutEffect(() => {
    const cameHome = wasAway.current && !away;
    wasAway.current = away;
    if (!cameHome || trip.landed || !button.current) return;
    if (!trip.from) {
      button.current.animate(
        [{ transform: "scale(0.2)" }, { transform: "scale(1)" }],
        { duration: 260, easing: "cubic-bezier(0.3, 1.6, 0.5, 1)" }
      );
      return;
    }
    const box = button.current.getBoundingClientRect();
    const dx = trip.from.x - (box.x + box.width / 2);
    const dy = trip.from.y - box.bottom;
    const size = trip.from.height / box.height;
    const steps = 32;
    pose.current.flownAt = performance.now();
    button.current.animate(
      Array.from({ length: steps + 1 }, (_, i) => {
        const p = i / steps;
        const y = dy * (1 - p * p) - 190 * 4 * p * (1 - p);
        return {
          transform: `translate(${dx * (1 - p)}px, ${y}px) scale(${size + (1 - size) * p})`,
        };
      }),
      { duration: FLIGHT_MS }
    );
  }, [away, trip]);

  const say = useCallback(
    (line: string) => {
      const filled = fillLine(line, login);
      setText(filled);
      setHeld(false);
      setTyped(reduced ? filled.length : 0);
      setOpen(true);
    },
    [login, reduced]
  );

  // A new page: close the box and start that page's script from the top.
  useEffect(() => {
    setOpen(false);
    lineIndex.current = 0;
  }, [pathname]);

  // Some pages get an unprompted line, once per session.
  useEffect(() => {
    const greeting = script.greeting;
    if (!enabled || hidden || away || !greeting) return;
    // On a phone the box would cover what they came for.
    if (window.matchMedia("(max-width: 767px)").matches) return;
    const key = GREETED_PREFIX + script.stage;
    if (readStorage("session", key)) return;
    const timer = window.setTimeout(() => {
      writeStorage("session", key, "1");
      say(greeting);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [enabled, hidden, away, script, say]);

  // Scrolling: run, face the way the page moves, jump on a hard stop, and
  // find a coin at the very bottom.
  useEffect(() => {
    if (!enabled || hidden || reduced) return;
    let lastY = window.scrollY;
    let lastT = performance.now();
    let peak = 0;
    let stopTimer: number | undefined;
    let landTimer: number | undefined;

    const onScroll = () => {
      const y = window.scrollY;
      const now = performance.now();
      const dy = y - lastY;
      if (dy !== 0) setFacingLeft(dy < 0);
      peak = Math.max(peak, Math.abs(dy) / Math.max(now - lastT, 1));
      lastY = y;
      lastT = now;
      setMode("run");
      window.clearTimeout(stopTimer);
      stopTimer = window.setTimeout(() => {
        const atBottom =
          window.innerHeight + window.scrollY >=
          document.documentElement.scrollHeight - 4;
        if (atBottom) setCoins((c) => c + 1);
        if (peak > 2.5 || atBottom) {
          setMode("jump");
          landTimer = window.setTimeout(() => setMode("idle"), 420);
        } else {
          setMode("idle");
        }
        peak = 0;
      }, 180);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(stopTimer);
      window.clearTimeout(landTimer);
    };
  }, [enabled, hidden, reduced]);

  // Animation clock, only while there's something to animate.
  useEffect(() => {
    if (!flat || reduced || (mode !== "run" && !typing)) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 120);
    return () => window.clearInterval(id);
  }, [flat, mode, typing, reduced]);

  // Blink now and then.
  useEffect(() => {
    if (!flat || !enabled || hidden || reduced) return;
    let off: number | undefined;
    const id = window.setInterval(() => {
      setBlink(true);
      off = window.setTimeout(() => setBlink(false), 140);
    }, 3400);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(off);
    };
  }, [flat, enabled, hidden, reduced]);

  // Typewriter.
  useEffect(() => {
    if (!typing) return;
    const id = window.setTimeout(() => setTyped((n) => n + 1), 22);
    return () => window.clearTimeout(id);
  }, [typing, typed]);

  // Said and read: the bubble goes away.
  useEffect(() => {
    if (!open || typing || held) return;
    const id = window.setTimeout(
      () => setOpen(false),
      HOLD_MS + text.length * HOLD_PER_CHARACTER_MS
    );
    return () => window.clearTimeout(id);
  }, [open, typing, held, text]);

  // Escape closes it sooner.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const hop = () => {
    if (reduced) return;
    setMode("jump");
    window.setTimeout(() => setMode("idle"), 420);
  };

  // One line per click. Once he has said them all he only hops.
  const onBuddyClick = () => {
    hop();
    const line = script.lines[lineIndex.current];
    if (!line) return;
    lineIndex.current += 1;
    say(line);
  };

  const hide = () => {
    setOpen(false);
    setHidden(true);
    writeStorage("local", HIDDEN_KEY, "1");
  };

  const unhide = () => {
    setHidden(false);
    writeStorage("local", HIDDEN_KEY, null);
  };

  // The landing page has its own, bigger Bit.
  if (!enabled || offDuty) return null;

  if (hidden) {
    return (
      <button
        type="button"
        onClick={unhide}
        aria-label={t("bringBack")}
        title={t("bringBack")}
        className="buddy-peek fixed bottom-0 right-24 z-40 flex h-11 min-w-11 items-start justify-center overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
      >
        <PixelSprite frame="idle" scale={2} />
      </button>
    );
  }

  let frame: FrameName = "idle";
  if (mode === "run") frame = tick % 2 ? "runA" : "runB";
  else if (mode === "jump") frame = "jump";
  else if (typing) frame = tick % 2 ? "talk" : "idle";
  else if (blink) frame = "blink";

  const motionClass =
    mode === "jump"
      ? "buddy-jump"
      : mode === "idle" && !open
        ? "buddy-bob"
        : "";

  return (
    <div
      className="buddy-dock fixed bottom-4 right-24 z-40 flex flex-col items-end"
      data-solid={flat ? undefined : ""}
      data-away={away ? "" : undefined}
    >
      <p role="status" className="sr-only">
        {open ? text : ""}
      </p>
      {open && (
        <div
          className="buddy-bubble"
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
        >
          <div className="buddy-bubble__plate">
            {/* The whole line holds the space, so the bubble doesn't grow. */}
            <p aria-hidden="true">
              {text.slice(0, typed)}
              <span className="invisible">{text.slice(typed)}</span>
            </p>
            <button type="button" onClick={hide}>
              {t("hide")}
            </button>
          </div>
        </div>
      )}

      <button
        ref={button}
        type="button"
        onClick={onBuddyClick}
        aria-label={t("buttonAria", { stage: script.stage })}
        className="buddy-button relative block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
      >
        {coins > 0 && (
          <span key={coins} className="buddy-coin" aria-hidden="true">
            +1
          </span>
        )}
        <span className={`block ${motionClass}`}>
          {flat ? (
            <PixelSprite frame={frame} scale={3} flip={facingLeft} />
          ) : (
            <BitCanvas pose={pose} away={away} onReady={setSolid} />
          )}
        </span>
        {mode === "run" && <span className="buddy-dust" aria-hidden="true" />}
        <span className="buddy-shadow" aria-hidden="true" />
      </button>
    </div>
  );
}
