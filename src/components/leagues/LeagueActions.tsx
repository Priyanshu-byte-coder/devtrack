"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

const inputClass =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-2 text-sm text-[var(--card-foreground)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]";
const primaryBtn =
  "rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] transition-opacity hover:opacity-90 disabled:opacity-60";
const cardClass = "px-frame bg-[var(--card)] p-6";

function inviteLink(token: string): string {
  return `${window.location.origin}/dashboard/leagues?token=${token}`;
}

function CopyLink({ url }: { url: string }) {
  return (
    <div className="flex gap-2">
      <input
        readOnly
        aria-label="Invite link"
        value={url}
        className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-2 text-sm text-[var(--card-foreground)]"
      />
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard
            .writeText(url)
            .then(() => toast.success("Copied"))
            .catch(() =>
              toast.error(
                "Could not copy. Select the link and copy it manually."
              )
            );
        }}
        className="rounded-lg border border-[var(--border)] bg-[var(--card-muted)] px-4 py-2 text-sm font-medium text-[var(--card-foreground)] transition-colors"
      >
        Copy
      </button>
    </div>
  );
}

// Accept either a bare token or a full invite link pasted by the user.
function extractToken(value: string): string {
  const trimmed = value.trim();
  const match = trimmed.match(/[?&]token=([^&\s]+)/);
  return match ? match[1] : trimmed;
}

export default function LeagueActions({
  initialToken = "",
}: {
  initialToken?: string;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [token, setToken] = useState(initialToken);
  const [busy, setBusy] = useState(false);
  const [newInvite, setNewInvite] = useState<string | null>(null);

  async function handleCreate() {
    setBusy(true);
    try {
      const res = await fetch("/api/leagues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        inviteToken?: string;
        error?: string;
      };
      if (!res.ok || !body.inviteToken) {
        toast.error(body.error || "Could not create the league.");
        return;
      }
      setNewInvite(inviteLink(body.inviteToken));
      setName("");
      toast.success("League created. Share the invite link below.");
      router.refresh();
    } catch {
      toast.error("Could not create the league.");
    } finally {
      setBusy(false);
    }
  }

  async function handleJoin() {
    setBusy(true);
    try {
      const res = await fetch("/api/leagues/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: extractToken(token) }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        leagueId?: string;
        error?: string;
      };
      if (!res.ok || !body.leagueId) {
        toast.error(body.error || "Could not join the league.");
        return;
      }
      router.push(`/dashboard/leagues/${body.leagueId}`);
    } catch {
      toast.error("Could not join the league.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className={cardClass}>
        <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
          Create a league
        </h2>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          A private board for friends. You get an invite link once — anyone with
          it can join.
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            aria-label="League name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            placeholder="e.g. Weekend Warriors"
            className={inputClass}
          />
          <button
            type="button"
            onClick={() => void handleCreate()}
            disabled={busy || !name.trim()}
            className={primaryBtn}
          >
            Create league
          </button>
        </div>
        {newInvite ? (
          <div className="mt-4">
            <CopyLink url={newInvite} />
          </div>
        ) : null}
      </div>

      <div className={cardClass}>
        <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
          Join with an invite
        </h2>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Paste an invite link or token.
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            aria-label="Invite link or token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="https://devtrack.live/dashboard/leagues?token=…"
            className={inputClass}
          />
          <button
            type="button"
            onClick={() => void handleJoin()}
            disabled={busy || !token.trim()}
            className={primaryBtn}
          >
            Join league
          </button>
        </div>
      </div>
    </div>
  );
}

export function RotateInviteButton({ leagueId }: { leagueId: string }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  async function handleRotate() {
    setBusy(true);
    try {
      const res = await fetch(`/api/leagues/${leagueId}/invite`, {
        method: "POST",
      });
      const body = (await res.json().catch(() => ({}))) as {
        inviteToken?: string;
        error?: string;
      };
      if (!res.ok || !body.inviteToken) {
        toast.error(body.error || "Could not rotate the invite link.");
        return;
      }
      setLink(inviteLink(body.inviteToken));
      toast.success("New invite link generated. The old one no longer works.");
    } catch {
      toast.error("Could not rotate the invite link.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => void handleRotate()}
        disabled={busy}
        className="rounded-lg border border-[var(--border)] bg-[var(--card-muted)] px-4 py-2 text-sm font-medium text-[var(--card-foreground)] transition-colors disabled:opacity-60"
      >
        Rotate invite link
      </button>
      {link ? <CopyLink url={link} /> : null}
    </div>
  );
}
