import type * as THREE from "three";

/**
 * Frees the renderer and hands its WebGL context back at once: browsers allow
 * only a few, and otherwise keep a left page's until garbage collection. A
 * canvas that is still in the page may be mounted again (Fast Refresh) and
 * would get the lost context back, so that one keeps it.
 */
export function releaseRenderer(renderer: THREE.WebGLRenderer) {
  renderer.dispose();
  if (!renderer.domElement.isConnected) renderer.forceContextLoss();
}
