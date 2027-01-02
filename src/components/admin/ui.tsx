import { AlertTriangle, Check, EyeOff, Minus } from "lucide-react";
import type { ReactNode } from "react";
import Link from "@/components/Link";
import {
  FLAG_TEXT,
  STATUS_LABEL,
  type Flag,
  type PlayerStatus,
} from "@/lib/admin/types";
import { formatNumber } from "@/lib/admin/format";
import type { Tier } from "@/lib/gamification/scoring";

export function PageHead({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="adm-head">
      <div>
        {/* ModerateButton moves the focus here when it is done. */}
        <h1 tabIndex={-1}>{title}</h1>
        {note && <p>{note}</p>}
      </div>
      {children && <div className="adm-head__actions">{children}</div>}
    </header>
  );
}

export function Panel({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="adm-panel">
      <h2>{title}</h2>
      {note && <p className="adm-note">{note}</p>}
      {children}
    </section>
  );
}

/** A count next to the one of the period before it. */
export function Change({
  now,
  before,
  period,
}: {
  now: number;
  before: number;
  period: string;
}) {
  const change = now - before;
  return (
    <span className="adm-change" data-up={change > 0 || undefined}>
      {change === 0
        ? `Same as the previous ${period}`
        : `${change > 0 ? "+" : "−"}${formatNumber(Math.abs(change))} vs the previous ${period}`}
    </span>
  );
}

/** Horizontal bars with their numbers written out, longest = `most`. */
export function Bars({
  rows,
  most = Math.max(1, ...rows.map(({ count }) => count)),
  share = false,
}: {
  rows: { key: string; label: string; count: number; href?: string }[];
  most?: number;
  /** Adds the count as a part of `most`. */
  share?: boolean;
}) {
  return (
    <ul className="adm-bars" data-share={share || undefined}>
      {rows.map(({ key, label, count, href }) => {
        const part = most > 0 ? count / most : 0;
        const bar = (
          <>
            <span title={label}>{label}</span>
            <span className="adm-bars__bar" aria-hidden="true">
              <i style={{ width: `${part * 100}%` }} />
            </span>
            <b>{formatNumber(count)}</b>
            {share && <small>{Math.round(part * 100)}%</small>}
          </>
        );
        return (
          <li key={key}>
            {href ? <Link href={href}>{bar}</Link> : <div>{bar}</div>}
          </li>
        );
      })}
    </ul>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="adm-empty">{children}</p>;
}

const STATUS_ICON = { listed: Check, opted_out: Minus, hidden: EyeOff };

/** Shape and word as well as colour. */
export function StatusTag({ status }: { status: PlayerStatus }) {
  const Icon = STATUS_ICON[status];
  return (
    <span className="adm-tag" data-status={status}>
      <Icon aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function TierTag({ tier }: { tier: Tier | null }) {
  if (!tier) return <>–</>;
  return (
    <span className="adm-tier" data-tier={tier}>
      {tier}
    </span>
  );
}

export function FlagTags({ flags }: { flags: readonly Flag[] }) {
  return flags.map((flag) => (
    <span
      key={flag}
      className="adm-tag"
      data-status="flagged"
      title={FLAG_TEXT[flag].rule}
    >
      <AlertTriangle aria-hidden="true" />
      {FLAG_TEXT[flag].label}
    </span>
  ));
}

export function Avatar({ id, size = 24 }: { id: string; size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL
    <img
      className="adm-avatar"
      src={`https://avatars.githubusercontent.com/u/${encodeURIComponent(id)}?s=${size * 2}`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
    />
  );
}

export function Pager({
  page,
  pageSize,
  total,
  href,
}: {
  page: number;
  pageSize: number;
  total: number;
  href: (page: number) => string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages === 1 && page === 1) return null;
  return (
    <nav className="adm-pager" aria-label="Pages">
      {page > 1 && (
        <Link className="adm-btn" href={href(Math.min(page - 1, pages))}>
          Previous
        </Link>
      )}
      <span>
        Page {page} of {pages}
      </span>
      {page < pages && (
        <Link className="adm-btn" href={href(page + 1)}>
          Next
        </Link>
      )}
    </nav>
  );
}
