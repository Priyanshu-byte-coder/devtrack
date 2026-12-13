"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { useShortcuts } from "@/components/GlobalKeyboardShortcuts";
import ShortcutsModal from "@/components/ShortcutsModal";

export default function KeyboardShortcuts() {
  const t = useTranslations("navigation.shortcuts");
  const shortcutsCtx = useShortcuts();
  const [localOpen, setLocalOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const isOpen = shortcutsCtx ? shortcutsCtx.isOpen : localOpen;
  const toggle = shortcutsCtx
    ? shortcutsCtx.toggle
    : () => setLocalOpen((prev) => !prev);

  const registerAnchor = shortcutsCtx?.registerAnchor;

  useEffect(() => {
    if (!registerAnchor) return;
    return registerAnchor(triggerRef.current);
  }, [registerAnchor]);

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card)] px-3 text-xs font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--control)] hover:text-[var(--card-foreground)]"
        aria-label={t("buttonAria")}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        suppressHydrationWarning
      >
        <kbd className="rounded bg-[var(--control)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--card-foreground)]">
          ?
        </kbd>
        <span>{t("buttonLabel")}</span>
      </button>
      {!shortcutsCtx && (
        <ShortcutsModal
          isOpen={localOpen}
          onClose={() => setLocalOpen(false)}
          anchorRef={triggerRef}
        />
      )}
    </div>
  );
}
