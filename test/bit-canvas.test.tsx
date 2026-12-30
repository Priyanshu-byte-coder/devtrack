import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BuddyPose } from "@/components/buddy/bitStage";

const renderFrame = vi.fn();
vi.mock("three", async (importOriginal) => ({
  ...(await importOriginal<typeof import("three")>()),
  WebGLRenderer: class {
    domElement: HTMLCanvasElement;
    constructor({ canvas }: { canvas: HTMLCanvasElement }) {
      this.domElement = canvas;
    }
    setPixelRatio() {}
    setSize() {}
    render = renderFrame;
    dispose() {}
    forceContextLoss() {}
  },
}));

const pose = {
  current: {
    mode: "idle",
    facingLeft: false,
    talking: false,
    flownAt: -9999,
  } as BuddyPose,
};

let frames: FrameRequestCallback[] = [];
let idle: Array<() => void> = [];
let clock = 0;
/** Runs one animation frame, late enough for the idle Bit to be redrawn. */
const nextFrame = () => {
  const due = frames;
  frames = [];
  clock += 40;
  due.forEach((callback) => callback(clock));
};

beforeEach(() => {
  frames = [];
  idle = [];
  clock = 0;
  renderFrame.mockClear();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    frames.push(callback)
  );
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("requestIdleCallback", (callback: () => void) =>
    idle.push(callback)
  );
  vi.stubGlobal("cancelIdleCallback", () => {});
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
});
afterEach(() => vi.unstubAllGlobals());

async function show(away: boolean) {
  const { default: BitCanvas } = await import("@/components/buddy/BitCanvas");
  const onReady = vi.fn();
  const view = render(<BitCanvas pose={pose} away={away} onReady={onReady} />);
  return {
    onReady,
    setAway: (value: boolean) =>
      view.rerender(<BitCanvas pose={pose} away={value} onReady={onReady} />),
  };
}

describe("the corner Bit's canvas", () => {
  it("starts at once when he's in his corner, and draws every turn", async () => {
    const { onReady } = await show(false);
    await vi.waitFor(() => expect(onReady).toHaveBeenCalledWith(true));
    expect(idle).toHaveLength(0);
    nextFrame();
    nextFrame();
    nextFrame();
    expect(renderFrame).toHaveBeenCalledTimes(3);
  });

  it("waits for a quiet moment, then draws once, while he's away", async () => {
    const { onReady, setAway } = await show(true);
    expect(idle).toHaveLength(1);
    expect(onReady).not.toHaveBeenCalled();
    act(() => idle[0]());
    await vi.waitFor(() => expect(onReady).toHaveBeenCalledWith(true));
    nextFrame();
    nextFrame();
    nextFrame();
    expect(renderFrame).toHaveBeenCalledTimes(1);

    // Drawn before the browser shows the corner again, and from then on.
    setAway(false);
    expect(renderFrame).toHaveBeenCalledTimes(2);
    nextFrame();
    expect(renderFrame).toHaveBeenCalledTimes(3);
  });

  it("doesn't wait any longer once he's called home", async () => {
    const { onReady, setAway } = await show(true);
    setAway(false);
    await vi.waitFor(() => expect(onReady).toHaveBeenCalledWith(true));
  });
});
