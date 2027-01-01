import type { ReactNode } from "react";
import PageHero from "@/components/nd/PageHero";
import StillWheel from "./StillWheel";
import "./profile.css";

/** A profile address with nothing to show: missing, private or not loading. */
export default function ProfileNotice({
  title,
  children,
  actions,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  actions: ReactNode;
  /** Tells the page cache to keep this copy only briefly. */
  busy?: boolean;
}) {
  return (
    <main
      className="nd-frame pf pf-notice"
      data-tier="none"
      data-github-busy={busy ? "" : undefined}
    >
      <PageHero title={title} stage={<StillWheel />}>
        {children}
        <div className="nd-row">{actions}</div>
      </PageHero>
    </main>
  );
}
