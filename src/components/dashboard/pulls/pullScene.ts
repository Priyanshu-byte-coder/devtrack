import { createSceneStore } from "@/components/dashboard/stage/sceneStore";
import type { PullRequestSummary } from "@/lib/pull-requests";

/** What PRMetrics loaded, for the train and the page's top. */
export const pullScene = createSceneStore<PullRequestSummary>();
