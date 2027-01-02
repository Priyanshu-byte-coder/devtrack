export const MAX_REPOS = 5;

const LANES = ["cyan", "orange", "gold", "purple", "red"];

export const laneColor = (lane: number) => `var(--c-${LANES[lane]})`;
