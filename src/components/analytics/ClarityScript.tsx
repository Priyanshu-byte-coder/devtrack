import Script from "next/script";
import { isProductionDeploy } from "@/lib/deploy-env";

/** Microsoft Clarity project for devtrack.live. Public: it ships to every visitor. */
const DEVTRACK_CLARITY_PROJECT_ID = "z873vus4yx";

/** Clarity project ids are short lowercase alphanumerics; anything else is ignored. */
const PROJECT_ID_PATTERN = /^[a-z0-9]{6,20}$/;

/**
 * Picks the Clarity project for this deployment.
 *
 * A self-hosted instance can set NEXT_PUBLIC_CLARITY_PROJECT_ID to report into
 * its own project. Without it, devtrack.live's project is used, and the inline
 * guard below keeps it from reporting anywhere but devtrack.live.
 */
export function resolveClarityProject(
  configured = process.env.NEXT_PUBLIC_CLARITY_PROJECT_ID
): { id: string; onlyOnHost: string | null } {
  const id = configured?.trim().toLowerCase();
  if (id && PROJECT_ID_PATTERN.test(id)) return { id, onlyOnHost: null };
  return { id: DEVTRACK_CLARITY_PROJECT_ID, onlyOnHost: "devtrack.live" };
}

/**
 * Microsoft Clarity (heatmaps and session replays) for the production site.
 *
 * Loads once the page is idle, so it stays off the critical path. Previews and
 * local builds never load it. Clarity masks form inputs by default; the
 * signed-in dashboard is masked entirely (`data-clarity-mask` in AppShell)
 * because it shows private repository names.
 */
export default function ClarityScript({ nonce }: { nonce?: string }) {
  if (!isProductionDeploy()) return null;
  const { id, onlyOnHost } = resolveClarityProject();
  const hostGuard = onlyOnHost
    ? `\n  if (l.location.hostname !== ${JSON.stringify(onlyOnHost)}) return;`
    : "";
  return (
    // Not id="clarity": an element id becomes window.clarity, which the
    // snippet would mistake for its own queue.
    <Script id="ms-clarity-tag" strategy="lazyOnload" nonce={nonce}>
      {`(function(c,l,a,r,i,t,y){${hostGuard}
  c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
  t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
  y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
})(window, document, "clarity", "script", ${JSON.stringify(id)});`}
    </Script>
  );
}
