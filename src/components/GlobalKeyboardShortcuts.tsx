"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useRef } from "react";
import { useTheme } from "@/components/ThemeContext";
import ShortcutsModal from "./ShortcutsModal";

export default function GlobalKeyboardShortcuts() {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const { theme, themeDefinition, toggleTheme } = useTheme();
  const keyboardToggleRef = useRef(false);

  // Track G-key sequence and its timeout
  const gPressedRef = useRef(false);
  const gTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (keyboardToggleRef.current && theme !== undefined) {
      setAnnouncement(`${themeDefinition?.name ?? "Theme"} enabled`);
    }
    keyboardToggleRef.current = false;
  }, [theme, themeDefinition]);

  useEffect(() => {
    const handleOpenShortcuts = () => {
      setIsOpen(true);
    };

    window.addEventListener("openShortcuts", handleOpenShortcuts);

    return () => {
      window.removeEventListener("openShortcuts", handleOpenShortcuts);
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeElement = document.activeElement;

      if (activeElement) {
        const tagName = activeElement.tagName.toLowerCase();

        if (
          tagName === "input" ||
          tagName === "textarea" ||
          tagName === "select"
        ) {
          return;
        }

        if (activeElement.getAttribute("contenteditable") === "true") {
          return;
        }
      }

      // Show shortcuts modal
      if (e.key === "?") {
        setIsOpen(true);
        e.preventDefault();
        return;
      }

      // Alt+T / Option+T to toggle theme
      if (e.altKey && e.key.toLowerCase() === "t") {
        keyboardToggleRef.current = true;
        toggleTheme();
        e.preventDefault();
        return;
      }

      // Toggle chart
      if (e.key.toLowerCase() === "b") {
        window.dispatchEvent(new Event("toggleChart"));
        e.preventDefault();
        return;
      }

      // G key handling (chord detection)
      if (e.key.toLowerCase() === "g") {
        gPressedRef.current = true;

        if (gTimeoutRef.current) {
          clearTimeout(gTimeoutRef.current);
        }

        gTimeoutRef.current = setTimeout(() => {
          gPressedRef.current = false;
          gTimeoutRef.current = null;
        }, 1000);

        e.preventDefault();
        return;
      }

      // G + D -> Dashboard
      if (gPressedRef.current && e.key.toLowerCase() === "d") {
        gPressedRef.current = false;

        if (gTimeoutRef.current) {
          clearTimeout(gTimeoutRef.current);
          gTimeoutRef.current = null;
        }

        router.push("/dashboard");
        e.preventDefault();
        return;
      }

      // G + P -> Goals (scroll to goals section)
      if (gPressedRef.current && e.key.toLowerCase() === "p") {
        gPressedRef.current = false;

        if (gTimeoutRef.current) {
          clearTimeout(gTimeoutRef.current);
          gTimeoutRef.current = null;
        }

        const goalSection = document.getElementById("goals-section");

        if (goalSection) {
          goalSection.scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
        }

        e.preventDefault();
        return;
      }

      // ESC -> close modal
      if (e.key === "Escape") {
        setIsOpen(false);
        window.dispatchEvent(new Event("closeModal"));
        e.preventDefault();
        return;
      }

      // Reload page
      if (e.key.toLowerCase() === "r") {
        window.location.reload();
        e.preventDefault();
        return;
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);

      if (gTimeoutRef.current) {
        clearTimeout(gTimeoutRef.current);
        gTimeoutRef.current = null;
      }

      gPressedRef.current = false;
    };
  }, [toggleTheme, router]);

  return (
    <>
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <ShortcutsModal isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
}
