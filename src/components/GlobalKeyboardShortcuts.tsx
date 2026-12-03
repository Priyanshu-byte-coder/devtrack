"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useRef } from "react";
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

export default function GlobalKeyboardShortcuts() {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const { theme, themeDefinition, toggleTheme } = useTheme();
  const keyboardToggleRef = useRef(false);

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
    let gPressed = false;
    let gTimeout: ReturnType<typeof setTimeout> | undefined;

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

      if (e.key === "?") {
        setIsOpen(true);
        e.preventDefault();
        return;
      }

      if (e.altKey && e.key.toLowerCase() === "t") {
        keyboardToggleRef.current = true;
        toggleTheme();
        e.preventDefault();
        return;
      }

      if (e.key.toLowerCase() === "b") {
        window.dispatchEvent(new Event("toggleChart"));
        e.preventDefault();
        return;
      }

      if (e.key.toLowerCase() === "g") {
        gPressed = true;

        if (gTimeout) {
          clearTimeout(gTimeout);
        }

        gTimeout = setTimeout(() => {
          gPressed = false;
        }, 1000);

        e.preventDefault();
        return;
      }

      if (gPressed && e.key.toLowerCase() === "d") {
        gPressed = false;
        if (gTimeout) clearTimeout(gTimeout);

        router.push("/dashboard");
        e.preventDefault();
        return;
      }

      if (gPressed && e.key.toLowerCase() === "p") {
        gPressed = false;
        if (gTimeout) clearTimeout(gTimeout);

        document
          .getElementById("goals-section")
          ?.scrollIntoView({ behavior: "smooth", block: "center" });

        e.preventDefault();
        return;
      }

      if (e.key === "Escape") {
        setIsOpen(false);
        window.dispatchEvent(new Event("closeModal"));
        e.preventDefault();
        return;
      }

      if (e.key.toLowerCase() === "r") {
        window.location.reload();
        e.preventDefault();
        return;
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);

      if (gTimeout) {
        clearTimeout(gTimeout);
      }
    };
  }, [toggleTheme, router]);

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
        onClose={() => setIsOpen(false)}
        onShortcutSelect={handleShortcutSelect}
      />
    </>
  );
}
