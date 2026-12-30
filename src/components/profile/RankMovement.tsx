import type { RankMovement as Movement } from "@/lib/gamification/ranking";

/** ▲3, ▼1 or New beside the rank; nothing when it hasn't moved. */
export default function RankMovement({ movement }: { movement: Movement }) {
  if (movement.kind === "new")
    return (
      <span className="pf-move" data-kind="up">
        New
      </span>
    );
  if (movement.kind !== "up" && movement.kind !== "down") return null;
  const places = `${movement.places} ${movement.places === 1 ? "place" : "places"}`;
  return (
    <span className="pf-move" data-kind={movement.kind}>
      <span aria-hidden="true">
        {movement.kind === "up" ? "▲" : "▼"}
        {movement.places}
      </span>
      <span className="sr-only">
        {movement.kind === "up" ? "Up" : "Down"} {places}
      </span>
    </span>
  );
}
