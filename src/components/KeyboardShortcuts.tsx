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
        className="nd-line dash-key ![--line:#b061ff]"
        title={t("buttonLabel")}
        aria-label={t("buttonAria")}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        suppressHydrationWarning
      >
        <kbd>?</kbd>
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
