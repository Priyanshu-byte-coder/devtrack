/** On Tab, goes from the last control of an open menu or dialog to the first. */
export function keepFocusInside(
  event: KeyboardEvent,
  ...parts: Array<HTMLElement | null>
) {
  if (event.key !== "Tab") return;
  const stops = parts
    .flatMap((part) =>
      part?.matches("a, button, input")
        ? [part]
        : [...(part?.querySelectorAll<HTMLElement>("a, button, input") ?? [])]
    )
    .filter((el) => !el.matches(":disabled, [tabindex='-1']"));
  if (stops.length === 0) return;
  const first = stops[0];
  const last = stops[stops.length - 1];
  const here = document.activeElement as HTMLElement | null;
  const inside = here !== null && stops.includes(here);
  if (inside && here !== (event.shiftKey ? first : last)) {
    // Between two parts the page's own order may lead elsewhere.
    const next = stops[stops.indexOf(here) + (event.shiftKey ? -1 : 1)];
    if (parts.some((part) => part?.contains(here) && part.contains(next)))
      return;
    event.preventDefault();
    next.focus();
    return;
  }
  event.preventDefault();
  (event.shiftKey ? last : first).focus();
}
