import type { Scene, SceneId } from "./scenes";

/** What the page tells the 3D stage: which story is on, and its scenes. */
interface ShowState {
  id: SceneId;
  scenes: Record<SceneId, Scene> | null;
  /**
   * Pixels kept clear at the bottom of a narrow stage, where buttons lie over
   * it. The picture moves up; the floor runs on behind them.
   */
  foot: number;
}

let state: ShowState = { id: "intro", scenes: null, foot: 0 };

export const getShow = () => state;

export function setShow(next: Partial<ShowState>) {
  state = { ...state, ...next };
}
