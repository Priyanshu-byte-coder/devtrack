import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createRoomLight } from "@/components/nd/stage/roomLight";

describe("createRoomLight", () => {
  it("starts with a stand-in shaped like the light three makes", () => {
    const scene = new THREE.Scene();
    createRoomLight(scene);
    const generator = new THREE.PMREMGenerator(
      {} as THREE.WebGLRenderer
    ) as unknown as {
      _setSize(size: number): void;
      _allocateTarget(): THREE.WebGLCubeRenderTarget;
    };
    generator._setSize(256);
    const real = generator._allocateTarget().texture;
    const standIn = scene.environment!;

    // Another shape would mean building every shader twice.
    expect(standIn.mipmaps).toEqual(real.mipmaps);
    expect(standIn.mapping).toBe(real.mapping);
    expect(standIn.isPMREMTexture).toBe(true);
  });
});
