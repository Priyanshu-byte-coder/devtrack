"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { Film } from "./film/film";
import { FINALE_END, FINALE_START, STORY_END } from "./film/script";
import { SCORE_EVENT } from "./types";

/** Mounts the drawing code on a section once it's on the page. */
function useFilm(from: number, to: number) {
  const track = useRef<HTMLElement>(null);
  useEffect(() => {
    const root = track.current;
    const part = (name: string) =>
      root?.querySelector<HTMLElement>(`[data-film="${name}"]`) ?? undefined;
    const view = part("view");
    const canvas = root?.querySelector("canvas");
    if (!root || !view || !canvas) return;
    let film: Film | null = null;
    let cancelled = false;
    void import("./film/film")
      .then(({ mountFilm }) => {
        if (cancelled) return;
        film = mountFilm({
          track: root,
          view,
          canvas,
          from,
          to,
          hero: part("hero"),
          subtitle: part("subtitle"),
          duel: part("duel"),
          title: part("title"),
          ending: part("ending"),
        });
      })
      .catch(() => {
        // The chunk didn't load: the first screen still works on its own.
      });
    const play = (event: MouseEvent) => {
      if ((event.target as Element).closest("[data-play]")) film?.play();
    };
    const cheer = () => film?.cheer();
    root.addEventListener("click", play);
    window.addEventListener(SCORE_EVENT, cheer);
    return () => {
      cancelled = true;
      root.removeEventListener("click", play);
      window.removeEventListener(SCORE_EVENT, cheer);
      film?.dispose();
    };
  }, [from, to]);
  return track;
}

/** One commit, its streak, a friend and their duel, told by scrolling. */
export function Story({
  hero,
  duel,
  children,
}: {
  hero: ReactNode;
  duel: ReactNode;
  /** The same story in words, for screen readers and search engines. */
  children: ReactNode;
}) {
  const track = useFilm(0, STORY_END);
  return (
    <section
      ref={track}
      id="story"
      aria-labelledby="hero-heading"
      className="lp-film"
      style={{ height: `${(STORY_END + 1) * 100}vh` }}
    >
      <div data-film="view" className="lp-view">
        <canvas aria-hidden="true" />
        <div data-film="hero" className="lp-hero night">
          {hero}
        </div>
        <p data-film="subtitle" className="lp-subtitle" aria-hidden="true" />
        <div data-film="duel" className="lp-duel">
          {duel}
        </div>
      </div>
      <div className="sr-only">{children}</div>
    </section>
  );
}

/** Everyone drops into the footer's letters; the footer goes on below. */
export function Finale({ children }: { children: ReactNode }) {
  const track = useFilm(FINALE_START, FINALE_END);
  return (
    <section
      ref={track}
      id="play"
      aria-labelledby="play-heading"
      className="lp-film lp-finale"
      style={{ height: `${(FINALE_END - FINALE_START + 1) * 100}vh` }}
    >
      <div data-film="view" className="lp-view">
        <canvas aria-hidden="true" />
        <h2 id="play-heading" className="lp-title">
          <span className="sr-only">Everyone makes DevTrack</span>
          <span data-film="title" aria-hidden="true" />
        </h2>
        <div data-film="ending" className="lp-ending lp-row">
          {children}
        </div>
      </div>
    </section>
  );
}
