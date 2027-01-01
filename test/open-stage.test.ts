import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// What the fake browser does with each WebGL request, in order.
let requests: Array<"ok" | "fail">;
let gpuName: string;
const made: Array<{ options: Record<string, unknown>; dispose: () => void }> =
  [];

vi.mock("three", () => {
  class WebGLRenderer {
    debug = { checkShaderErrors: true };
    toneMapping = 0;
    toneMappingExposure = 1;
    shadowMap = { enabled: false, type: 0 };
    dispose = vi.fn();
    constructor(options: Record<string, unknown>) {
      if (requests.shift() === "fail")
        throw new Error("Error creating WebGL context.");
      made.push({ options, dispose: this.dispose });
    }
    getContext() {
      return {
        getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }),
        getParameter: () => gpuName,
      };
    }
  }
  return { WebGLRenderer, NeutralToneMapping: 7, PCFShadowMap: 1 };
});

const { openStage } = await import("@/components/nd/stage/openStage");
const canvas = {} as HTMLCanvasElement;

describe("openStage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("devicePixelRatio", 2);
    localStorage.clear();
    made.length = 0;
    gpuName = "NVIDIA GeForce RTX 3060";
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("uses the GPU at full quality when the browser offers one", () => {
    requests = ["ok"];
    const stage = openStage(canvas);
    expect(made).toHaveLength(1);
    expect(made[0].options.failIfMajorPerformanceCaveat).toBe(true);
    expect(stage.software).toBe(false);
    expect(stage.light).toBe(false);
    expect(stage.renderer.shadowMap.enabled).toBe(true);
    expect(stage.ratio).toBe(1.5);
    expect(stage.minRatio).toBe(0.65);
  });

  it("falls back to the CPU at its lightest when the GPU is refused", () => {
    requests = ["fail", "ok"];
    const stage = openStage(canvas);
    expect(made).toHaveLength(1);
    expect(made[0].options.failIfMajorPerformanceCaveat).toBe(false);
    expect(stage.software).toBe(true);
    expect(stage.light).toBe(true);
    expect(stage.renderer.shadowMap.enabled).toBe(false);
    expect(stage.ratio).toBe(0.75);
    expect(stage.minRatio).toBe(0.5);
  });

  it("treats a software renderer the browser didn't flag as software", () => {
    requests = ["ok"];
    gpuName = "llvmpipe (LLVM 18.1.8, 256 bits)";
    const stage = openStage(canvas);
    expect(stage.software).toBe(true);
    expect(stage.renderer.shadowMap.enabled).toBe(false);
  });

  it("still throws without any WebGL", () => {
    requests = ["fail", "fail"];
    expect(() => openStage(canvas)).toThrow();
  });

  it("gives a slow software renderer up once, and remembers it", () => {
    requests = ["fail", "ok"];
    const onTooSlow = vi.fn();
    const stage = openStage(canvas, onTooSlow);
    stage.tooSlow();
    stage.tooSlow();
    expect(onTooSlow).not.toHaveBeenCalled(); // not inside the frame
    vi.runAllTimers();
    expect(onTooSlow).toHaveBeenCalledOnce();

    // The next visit goes straight to the flat page.
    requests = ["fail", "ok"];
    expect(() => openStage(canvas)).toThrow(/too slow/);
    expect(made).toHaveLength(1);

    // Unflagged software is dropped too, after its context is released.
    requests = ["ok"];
    gpuName = "SwiftShader Device";
    expect(() => openStage(canvas)).toThrow(/too slow/);
    expect(made[1].dispose).toHaveBeenCalledOnce();
  });

  it("never gives a GPU up, and a slow CPU doesn't block a GPU", () => {
    localStorage.setItem("devtrack:stage-software-slow", "1");
    requests = ["ok"];
    const onTooSlow = vi.fn();
    const stage = openStage(canvas, onTooSlow);
    stage.tooSlow();
    vi.runAllTimers();
    expect(onTooSlow).not.toHaveBeenCalled();
    expect(stage.software).toBe(false);
  });
});
