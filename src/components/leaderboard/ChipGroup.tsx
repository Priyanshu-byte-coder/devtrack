import Link from "@/components/Link";

export type Chip = {
  key: string;
  label: string;
  active: boolean;
} & ({ href: string } | { onSelect: () => void });

/**
 * One filter with every choice in view. Choices are links where they are a
 * page of their own (crawlable, and they work before hydration), or buttons
 * where they are a client-side change.
 */
export default function ChipGroup({
  label,
  color,
  items,
}: {
  /** The group's accessible name, e.g. "Ranking". */
  label: string;
  color: string;
  items: Chip[];
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="lb-chips"
      style={{ "--chip": color } as React.CSSProperties}
    >
      {items.map((item) =>
        "href" in item ? (
          <Link
            key={item.key}
            href={item.href}
            scroll={false}
            aria-current={item.active ? "page" : undefined}
            className="nd-line nd-chip"
          >
            {item.label}
          </Link>
        ) : (
          <button
            key={item.key}
            type="button"
            aria-pressed={item.active}
            onClick={item.onSelect}
            className="nd-line nd-chip"
          >
            {item.label}
          </button>
        )
      )}
    </div>
  );
}
