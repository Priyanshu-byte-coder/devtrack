"use client";

import Link from "@/components/Link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { X } from "lucide-react";
import Notice from "@/components/dashboard/Notice";

const DISMISSED_KEY = "devtrack:board-welcome-dismissed";
/** Only accounts that went public this recently see the banner. */
const NEW_PLAYER_DAYS = 14;

export function isNewPlayer(publicSince: string | null, now = Date.now()) {
  if (!publicSince) return false;
  const since = Date.parse(publicSince);
  return Number.isFinite(since) && now - since < NEW_PLAYER_DAYS * 86_400_000;
}

/** Whether the welcome banner will show (so other banners can wait). */
export function boardWelcomePending(publicSince: string | null) {
  if (!isNewPlayer(publicSince)) return false;
  try {
    return !localStorage.getItem(DISMISSED_KEY);
  } catch {
    return true;
  }
}

/**
 * New accounts start on the public leaderboard. This tells them once, on
 * the dashboard, with a one-click way out.
 */
export default function BoardWelcome({
  publicSince,
  onHidden,
}: {
  publicSince: string | null;
  onHidden: () => void;
}) {
  const [visible, setVisible] = useState(false);
  const [hiding, setHiding] = useState(false);

  useEffect(() => {
    if (!isNewPlayer(publicSince)) return;
    try {
      if (localStorage.getItem(DISMISSED_KEY)) return;
    } catch {
      // Storage blocked: show it; dismissing just won't stick.
    }
    setVisible(true);
  }, [publicSince]);

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Ignore.
    }
  };

  const hide = async () => {
    setHiding(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_public: false, leaderboard_opt_in: false }),
      });
      if (!res.ok) throw new Error(String(res.status));
      toast.success("You're hidden. Rejoin any time in Settings.");
      dismiss();
      onHidden();
    } catch {
      toast.error("Couldn't hide your profile. Try again from Settings.");
    } finally {
      setHiding(false);
    }
  };

  if (!visible) return null;

  return (
    <Notice
      label="You're on the leaderboard"
      title="New challenger!"
      actions={
        <>
          <Link href="/leaderboard" className="nd-btn">
            See the board
          </Link>
          <button
            type="button"
            onClick={hide}
            disabled={hiding}
            className="nd-btn nd-btn-alt"
          >
            {hiding ? "Hiding…" : "Hide me"}
          </button>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss"
            className="dash-close"
          >
            <X aria-hidden="true" />
          </button>
        </>
      }
    >
      <p>
        Everyone can see your score, tier, streak and contribution totals on the
        leaderboard. Private repository names and code stay private.
      </p>
    </Notice>
  );
}
