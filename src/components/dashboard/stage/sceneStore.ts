import { useEffect, useSyncExternalStore } from "react";

/**
 * Hands what a widget loaded to the page's 3D scene and its hero, so the same
 * request feeds all of them. `null` until the widget has something.
 */
export function createSceneStore<T>() {
  let value: T | null = null;
  let waiting = true;
  const listeners = new Set<() => void>();
  const get = () => value;
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  const set = (next: T | null, loading: boolean) => {
    value = next;
    waiting = loading;
    listeners.forEach((listener) => listener());
  };
  return {
    get,
    /** For the widget: keeps the scene up to date until it unmounts. */
    useShare(next: T | null, loading = false) {
      useEffect(() => set(next, loading), [next, loading]);
      useEffect(() => () => set(null, true), []);
    },
    /** True while there's nothing to show yet, but it's on its way. */
    useWaiting: () =>
      useSyncExternalStore(
        subscribe,
        () => waiting && value === null,
        () => true
      ),
    use: () => useSyncExternalStore(subscribe, get, () => null),
  };
}
