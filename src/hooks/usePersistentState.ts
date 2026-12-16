import { useState, useEffect, useCallback, useRef } from "react";

/**
 * A custom hook that behaves like useState but persists the state in localStorage.
 * It reads synchronously on the first render, preventing FOUC for components
 * that are strictly rendered on the client side (e.g., dynamic components with ssr: false).
 */
export function usePersistentState<T>(
  key: string,
  initialValue: T
): [T, (value: T | ((val: T) => T)) => void] {
  const [state, setState] = useState<T>(() => {
    if (typeof window === "undefined") {
      return initialValue;
    }
    try {
      const item = window.localStorage.getItem(key);
      return item ? JSON.parse(item) : initialValue;
    } catch (error) {
      console.warn(`Error reading localStorage key "${key}":`, error);
      return initialValue;
    }
  });

  // Set when the value changes through setValue, so the persist effect below
  // writes only real updates (not the initial/stored value on mount).
  const dirtyRef = useRef(false);

  // The state updater must stay pure: React may run it during render, where a
  // thrown storage error would escape the try/catch and crash the component.
  const setValue = useCallback((value: T | ((val: T) => T)) => {
    dirtyRef.current = true;
    setState((prevState) =>
      value instanceof Function ? value(prevState) : value
    );
  }, []);

  useEffect(() => {
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(key, JSON.stringify(state));
    } catch (error) {
      console.warn(`Error setting localStorage key "${key}":`, error);
    }
  }, [key, state]);

  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === key && e.newValue) {
        try {
          setState(JSON.parse(e.newValue));
        } catch {
          // ignore parsing error
        }
      }
    };
    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, [key]);

  return [state, setValue];
}
