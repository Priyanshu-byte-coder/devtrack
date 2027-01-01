import { useCallback, useRef } from "react";

/**
 * Ref for a note at the bottom of the screen. While the note is there, `name`
 * on <body> says how much room it takes, so overlays.css can put the next one
 * above it however many lines its text needs.
 */
export function useNoteHeight(name: `--${string}`) {
  const observer = useRef<ResizeObserver | null>(null);

  return useCallback(
    (note: HTMLElement | null) => {
      const { style } = document.body;
      observer.current?.disconnect();
      if (!note) {
        style.removeProperty(name);
        return;
      }
      const measure = () => style.setProperty(name, `${note.offsetHeight}px`);
      measure();
      observer.current = new ResizeObserver(measure);
      observer.current.observe(note);
    },
    [name]
  );
}
