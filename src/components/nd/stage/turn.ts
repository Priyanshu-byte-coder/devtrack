/**
 * Who gets the graphics card first while a page loads: the page's own scene,
 * then the corner Bit and the top developers' guide. Building everything at
 * once made it all late.
 */
let current: Promise<void> = Promise.resolve();

/** Called by a page's scene as it starts. Call the result once it draws. */
export function takeTurn(): () => void {
  let done = () => {};
  current = new Promise((resolve) => (done = resolve));
  return done;
}

/** Resolves once the page's scene draws, or takes too long to wait for. */
export function pageStageSettled(): Promise<void> {
  return Promise.race([
    current,
    new Promise<void>((resolve) => setTimeout(resolve, 4000)),
  ]);
}
