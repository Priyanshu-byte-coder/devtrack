/** Pauses before asking again for a file that didn't arrive. */
const RETRY_MS = [600, 2500];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One dropped connection must not cost the visitor the whole 3D scene. */
async function persist<T>(load: () => Promise<T>): Promise<T> {
  for (const pause of RETRY_MS) {
    try {
      return await load();
    } catch {
      await wait(pause);
    }
  }
  return load();
}

/**
 * Starts a scene's download as soon as the module that names it runs, instead
 * of once React has worked through the whole page: on a slow phone that is
 * about half a second. Asking again later costs nothing, because the browser
 * keeps what it has. Only where 3D is drawn at all.
 */
export function early<T>(load: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | undefined;
  const start = () =>
    (running ??= persist(load).catch((error: unknown) => {
      running = undefined; // The next page visit may try again.
      throw error;
    }));
  if (
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("stage-on")
  )
    start().catch(() => {}); // Asked for again, and handled, by the scene.
  return start;
}
