import type { Scene, SceneId } from "./scenes";

/** What the page tells the 3D stage: which story is on, and its scenes. */
interface ShowState {
  id: SceneId;
  scenes: Record<SceneId, Scene> | null;
}

let state: ShowState = { id: "intro", scenes: null };

export const getShow = () => state;

export function setShow(next: Partial<ShowState>) {
  state = { ...state, ...next };
}
