import { useTranslations } from "next-intl";
import type { RankMovement } from "@/lib/gamification/ranking";

/** ▲3 / ▼1 / NEW beside a rank. Renders nothing when there is no baseline. */
export default function RankMovementBadge({
  movement,
}: {
  movement: RankMovement;
}) {
  const t = useTranslations("hq.movement");
  switch (movement.kind) {
    case "up":
      return (
        <span
          title={t("up", { places: movement.places })}
          aria-label={t("up", { places: movement.places })}
          className="font-mono text-[10px] font-bold leading-none tabular-nums text-[var(--success)]"
        >
          ▲{movement.places}
        </span>
      );
    case "down":
      return (
        <span
          title={t("down", { places: movement.places })}
          aria-label={t("down", { places: movement.places })}
          className="font-mono text-[10px] font-bold leading-none tabular-nums text-[var(--destructive)]"
        >
          ▼{movement.places}
        </span>
      );
    case "new":
      return (
        <span
          title={t("newOnBoard")}
          aria-label={t("newOnBoard")}
          className="font-mono text-[10px] font-bold uppercase leading-none tracking-wide text-[var(--accent)]"
        >
          {t("new")}
        </span>
      );
    case "same":
      return (
        <span
          // hq.css hides this one beside the big rank number.
          data-movement="same"
          title={t("same")}
          aria-label={t("same")}
          className="font-mono text-[10px] leading-none text-[var(--muted-foreground)]"
        >
          –
        </span>
      );
    default:
      return null;
  }
}
