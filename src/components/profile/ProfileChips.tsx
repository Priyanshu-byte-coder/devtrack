import type { ReactNode } from "react";

function Chip({
  href,
  line,
  children,
}: {
  href: string;
  /** One of the pf-line-* classes. */
  line: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`nd-line nd-chip ${line}`}
    >
      {children}
    </a>
  );
}

/** Where else to find them, then a few facts in plain text. */
export default function ProfileChips({
  login,
  gists = 0,
  hasSponsorsListing,
  facts,
}: {
  login: string;
  gists?: number;
  hasSponsorsListing?: boolean;
  facts: Array<string | false | null | undefined>;
}) {
  const shown = facts.filter(Boolean);
  return (
    <>
      <Chip href={`https://github.com/${login}`} line="pf-line-white">
        View on GitHub
      </Chip>
      {gists > 0 && (
        <Chip href={`https://gist.github.com/${login}`} line="pf-line-blue">
          {gists} Gist{gists === 1 ? "" : "s"}
        </Chip>
      )}
      {hasSponsorsListing && (
        <Chip
          href={`https://github.com/sponsors/${encodeURIComponent(login)}`}
          line="pf-line-red"
        >
          Sponsor me
        </Chip>
      )}
      {shown.length > 0 && <span>{shown.join(" · ")}</span>}
    </>
  );
}
