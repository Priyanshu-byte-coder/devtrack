import { describe, it, expect, vi, afterEach, onTestFinished } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { usePersistentState } from "@/hooks/usePersistentState";

describe("usePersistentState", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("reads an existing value from localStorage on first render", () => {
    window.localStorage.setItem("k", JSON.stringify({ a: 1 }));
    const { result } = renderHook(() => usePersistentState("k", { a: 0 }));
    expect(result.current[0]).toEqual({ a: 1 });
  });

  it("falls back to the initial value when nothing is stored", () => {
    const { result } = renderHook(() => usePersistentState("missing", 42));
    expect(result.current[0]).toBe(42);
  });

  it("persists direct and functional updates", () => {
    const { result } = renderHook(() => usePersistentState("count", 0));

    act(() => result.current[1](5));
    expect(result.current[0]).toBe(5);
    expect(window.localStorage.getItem("count")).toBe("5");

    act(() => result.current[1]((prev) => prev + 1));
    expect(result.current[0]).toBe(6);
    expect(window.localStorage.getItem("count")).toBe("6");
  });

  it("does not throw when localStorage.setItem fails during a queued update", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { result } = renderHook(() => usePersistentState("quota", 0));

    // jsdom's Storage methods can't be spied on, so swap in a fake store.
    const original = window.localStorage;
    const failing = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("quota exceeded", "QuotaExceededError");
      },
      removeItem: () => {},
      clear: () => {},
      key: () => null,
      length: 0,
    };
    Object.defineProperty(window, "localStorage", {
      value: failing,
      configurable: true,
    });
    onTestFinished(() => {
      Object.defineProperty(window, "localStorage", {
        value: original,
        configurable: true,
      });
    });

    // Two updates in one batch: the second one is not computed eagerly, so
    // the functional updater runs during render. A storage failure there must
    // be caught by the hook instead of crashing the component.
    expect(() =>
      act(() => {
        result.current[1](1);
        result.current[1]((prev) => prev + 1);
      })
    ).not.toThrow();

    expect(warn).toHaveBeenCalled();
  });
});
