"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ShortcutItem {
  key: string;
  actionKey:
    | "toggleTheme"
    | "toggleChart"
    | "reloadData"
    | "goToDashboard"
    | "goToGoals"
    | "closeModal"
    | "showShortcuts";
}

const SHORTCUTS: ShortcutItem[] = [
  { key: "Alt + T", actionKey: "toggleTheme" },
  { key: "B", actionKey: "toggleChart" },
  { key: "R", actionKey: "reloadData" },
  { key: "G + D", actionKey: "goToDashboard" },
  { key: "G + P", actionKey: "goToGoals" },
  { key: "Esc", actionKey: "closeModal" },
  { key: "?", actionKey: "showShortcuts" },
];
export default function ShortcutsModal({
  isOpen,
  onClose,
  anchorRef,
}: ShortcutsModalProps & { anchorRef?: React.RefObject<HTMLElement | null> }) {
  const t = useTranslations("navigation.shortcuts");
  const modalRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [isMac, setIsMac] = useState(false);
  const [position, setPosition] = useState<{
    top: number;
    right: number;
  } | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    if (typeof window !== "undefined" && typeof navigator !== "undefined") {
      setIsMac(/Mac|iPod|iPhone|iPad/.test(navigator.userAgent));
    }
  }, []);

  // Recalculate position whenever the modal opens or the window resizes
  useEffect(() => {
    if (!isOpen || !anchorRef?.current) {
      setPosition(null);
      return;
    }

    const calculate = () => {
      const el = anchorRef.current;
      if (!el) {
        setPosition(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      // Hidden elements (e.g., desktop-only button on mobile viewports) have a
      // zero-sized rect; fall back to the default viewport corner position.
      if (rect.width === 0 && rect.height === 0) {
        setPosition(null);
        return;
      }
      setPosition({
        top: rect.bottom + 8,
        right: window.innerWidth - rect.right,
      });
    };

    calculate();
    window.addEventListener("resize", calculate);
    window.addEventListener("scroll", calculate, true);
    return () => {
      window.removeEventListener("resize", calculate);
      window.removeEventListener("scroll", calculate, true);
    };
  }, [isOpen, anchorRef]);

  useEffect(() => {
    if (!isOpen) {
      // Restore focus on close
      if (previousFocusRef.current) {
        previousFocusRef.current.focus();
        previousFocusRef.current = null;
      }
      return;
    }

    // The modal renders null until `mounted` flips true, so on the first pass
    // closeBtnRef is still empty. Wait for the DOM to exist, otherwise focus
    // never enters the dialog and a keyboard user is left outside it.
    if (!mounted) return;

    // Save previous active element to restore later, only on initial open
    if (!previousFocusRef.current) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      closeBtnRef.current?.focus();
    }

    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (anchorRef?.current?.contains(target)) {
        return;
      }
      if (modalRef.current && !modalRef.current.contains(target)) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }

      if (e.key === "Tab") {
        if (!modalRef.current) return;

        const focusableElements =
          modalRef.current.querySelectorAll<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
          );

        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey && document.activeElement === firstElement) {
          lastElement.focus();
          e.preventDefault();
        } else if (!e.shiftKey && document.activeElement === lastElement) {
          firstElement.focus();
          e.preventDefault();
        }
      }
    };

    // Prevent focus from escaping the modal programmatically or via browser UI interactions
    const handleFocusIn = (e: FocusEvent) => {
      if (modalRef.current && !modalRef.current.contains(e.target as Node)) {
        closeBtnRef.current?.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    document.addEventListener("focusin", handleFocusIn);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
      document.removeEventListener("focusin", handleFocusIn);
    };
  }, [isOpen, onClose, mounted, anchorRef]);

  if (!isOpen || !mounted) return null;

  const style: React.CSSProperties = position
    ? { position: "fixed", top: position.top, right: position.right }
    : { position: "fixed", top: 64, right: 16 };

  const modal = (
    <div
      ref={modalRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-title"
      style={{ ...style, zIndex: 9999, width: 360 }}
      className="nd-panel max-w-[calc(100vw-1rem)] text-base ![--line:#b061ff]"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="shortcuts-title" className="nd-h3">
          {t("modalTitle")}
        </h2>
        <button
          ref={closeBtnRef}
          type="button"
          onClick={onClose}
          className="dash-close"
          aria-label={t("closeAria")}
        >
          <X aria-hidden="true" />
        </button>
      </div>

      {SHORTCUTS.map((item) => (
        <div
          key={item.key}
          className="flex min-h-12 items-center justify-between gap-4"
        >
          <span>{t(`actions.${item.actionKey}`)}</span>
          <kbd className="dash-kbd">
            {item.actionKey === "toggleTheme" && isMac
              ? "Option + T"
              : item.key}
          </kbd>
        </div>
      ))}

      <button type="button" onClick={onClose} className="nd-btn mt-4 w-full">
        {t("gotIt")}
      </button>
    </div>
  );

  return createPortal(modal, document.body);
}
