/**
 * Starts a scene's download as soon as the module that names it runs, instead
 * of once React has worked through the whole page: on a slow phone that is
 * about half a second. Asking again later costs nothing, because the browser
 * keeps what it has. Only where 3D is drawn at all.
 */
export function early<T>(load: () => Promise<T>): () => Promise<T> {
  if (
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("stage-on")
  )
    load().catch(() => {}); // Asked for again, and handled, by the scene.
  return load;
}
