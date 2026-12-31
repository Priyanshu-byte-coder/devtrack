import { createSceneStore } from "@/components/dashboard/stage/sceneStore";

/** One repository as the port and the page's top show it. */
export interface PortRepo {
  id: string | number;
  name: string;
  language: string | null;
  commits: number;
  /** Commits on each of the last seven days. */
  week: number[];
}

/** Filled by RepoAnalyticsExplorer. */
export const repoScene = createSceneStore<PortRepo[]>();
