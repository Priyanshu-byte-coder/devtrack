"use client";

import { useRouter } from "next/navigation";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { useTheme } from "@/components/ThemeContext";
import ShortcutsModal from "./ShortcutsModal";

type ShortcutAction =
  | "toggleTheme"
  | "toggleChart"
  | "reloadData"
  | "goToDashboard"
  | "goToGoals"
  | "closeModal"
  | "showShortcuts";

interface ShortcutsContextValue {
  isOpen: boolean;
  setIsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  toggle: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  registerAnchor: (el: HTMLElement | null) => () => void;
}

const ShortcutsContext = createContext<ShortcutsContextValue | null>(null);

/** Shared state so the navbar button and global '?' shortcut control one modal. */
export function ShortcutsProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const anchorRef = useRef<HTMLElement | null>(null);

  const toggle = useCallback(() => {
    setIsOpen((prev) => !prev);
  }, []);

  const registerAnchor = useCallback((el: HTMLElement | null) => {
    anchorRef.current = el;
    return () => {
      if (anchorRef.current === el) {
        anchorRef.current = null;
      }
    };
  }, []);

  const value = useMemo(
    () => ({ isOpen, setIsOpen, toggle, anchorRef, registerAnchor }),
    [isOpen, toggle, registerAnchor]
  );

  return (
    <ShortcutsContext.Provider value={value}>
      {children}
    </ShortcutsContext.Provider>
  );
}

export function useShortcuts() {
  return useContext(ShortcutsContext);
}

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;

  const tagName = el.tagName.toLowerCase();

  if (tagName === "input" || tagName === "textarea" || tagName === "select") {
    return true;
  }

  if ((el as HTMLElement).isContentEditable) {
    return true;
  }

  const contentEditable = el.getAttribute("contenteditable");

  return contentEditable !== null && contentEditable !== "false";
}

export default function GlobalKeyboardShortcuts() {
  const t = useTranslations("navigation.shortcuts");
  const router = useRouter();
  const shortcutsCtx = useShortcuts();

  const [localOpen, setLocalOpen] = useState(false);

  const isOpen = shortcutsCtx ? shortcutsCtx.isOpen : localOpen;
  const setIsOpen = shortcutsCtx ? shortcutsCtx.setIsOpen : setLocalOpen;
  const anchorRef = shortcutsCtx?.anchorRef;

  const [announcement, setAnnouncement] = useState("");
  const { theme, themeDefinition, toggleTheme } = useTheme();

  const keyboardToggleRef = useRef(false);

  useEffect(() => {
    if (keyboardToggleRef.current && theme !== undefined) {
      setAnnouncement(
        t("themeAnnouncement", { name: themeDefinition?.name ?? "Theme" })
      );
    }

    keyboardToggleRef.current = false;
  }, [theme, themeDefinition, t]);

  useEffect(() => {
    const handleOpenShortcuts = () => {
      setIsOpen(true);
    };

    window.addEventListener("openShortcuts", handleOpenShortcuts);

    return () => {
      window.removeEventListener("openShortcuts", handleOpenShortcuts);
    };
  }, [setIsOpen]);

  useEffect(() => {
    let gPressed = false;
    let gTimer: ReturnType<typeof setTimeout> | null = null;

    const resetChord = () => {
      gPressed = false;

      if (gTimer !== null) {
        clearTimeout(gTimer);
        gTimer = null;
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || isEditableElement(document.activeElement)) {
        return;
      }

      const hasCommandModifier = e.ctrlKey || e.metaKey || e.altKey;

      // Show shortcuts modal
      if (!hasCommandModifier && e.key === "?") {
        resetChord();
        setIsOpen(true);
        e.preventDefault();
        return;
      }

      // Alt+T / Option+T to toggle theme (Option+T produces a special character in e.key on macOS)
      if (
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        (e.key.toLowerCase() === "t" || e.code === "KeyT")
      ) {
        resetChord();
        keyboardToggleRef.current = true;
        toggleTheme();
        e.preventDefault();
        return;
      }

      // ESC -> close modal
      if (!hasCommandModifier && e.key === "Escape") {
        resetChord();
        setIsOpen(false);
        window.dispatchEvent(new Event("closeModal"));
        return;
      }

      // Ignore browser/system shortcuts (Ctrl+R, Cmd+B, Cmd+G, Shift+R, etc.)
      if (hasCommandModifier || e.shiftKey) {
        return;
      }

      const key = e.key.toLowerCase();

      // Toggle chart
      if (key === "b") {
        resetChord();
        window.dispatchEvent(new Event("toggleChart"));
        e.preventDefault();
        return;
      }

      // G key handling (chord detection)
      if (key === "g") {
        resetChord();
        gPressed = true;

        gTimer = setTimeout(() => {
          gPressed = false;
          gTimer = null;
        }, 1000);

        return;
      }

      // G + D -> Dashboard
      if (gPressed && key === "d") {
        resetChord();
        router.push("/dashboard");
        e.preventDefault();
        return;
      }

      // G + P -> Goals
      if (gPressed && key === "p") {
        resetChord();
        document
          .getElementById("goals-section")
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
        e.preventDefault();
        return;
      }

      // Any other key cancels a pending G chord
      resetChord();

      // Reload page
      if (key === "r") {
        window.location.reload();
        e.preventDefault();
        return;
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      resetChord();
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [toggleTheme, router, setIsOpen]);

  const handleClose = useCallback(() => setIsOpen(false), [setIsOpen]);

  const handleShortcutSelect = (actionKey: ShortcutAction) => {
    switch (actionKey) {
      case "toggleTheme":
        toggleTheme();
        break;

      case "toggleChart":
        window.dispatchEvent(new Event("toggleChart"));
        break;

      case "reloadData":
        window.location.reload();
        break;

      case "goToDashboard":
        router.push("/dashboard");
        setIsOpen(false);
        break;

      case "goToGoals":
        document
          .getElementById("goals-section")
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
        setIsOpen(false);
        break;

      case "closeModal":
        setIsOpen(false);
        break;

      case "showShortcuts":
        setIsOpen(true);
        break;
    }
  };

  return (
    <>
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <ShortcutsModal
        isOpen={isOpen}
        onClose={handleClose}
        onShortcutSelect={handleShortcutSelect}
        anchorRef={anchorRef}
      />
    </>
  );
}
