"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import AccountToggle from "@/components/AccountToggle";
import StripMenu from "@/components/StripMenu";
import Brand from "@/components/shell/Brand";
import DevLookup from "@/components/shell/DevLookup";
import { APP_NAV, isNavItemActive } from "@/components/shell/nav";
import ThemeSwitch from "@/components/theme/ThemeSwitch";

/** The whole menu on phones and tablets: the public site's strips of tape. */
export default function PhoneMenu({
  pathname,
  onClose,
}: {
  pathname: string;
  onClose: () => void;
}) {
  const t = useTranslations("navigation");
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  // The page behind can't scroll, focus stays inside, Escape closes, and
  // focus goes back to the button that opened it.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLElement>("button")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
      if (event.key !== "Tab" || !panel.current) return;
      const stops = [
        ...panel.current.querySelectorAll<HTMLElement>("a, button, input"),
      ];
      const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
      if (document.activeElement !== edge) return;
      event.preventDefault();
      (event.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
      opener?.focus();
    };
  }, []);

  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label={t("shell.navigationDialogAria")}
      className="dash-phone-menu"
    >
      <div className="dash-top">
        <Brand />
        <button
          type="button"
          onClick={onClose}
          aria-label={t("shell.closeNavAria")}
          className="nd-line nd-menu-btn ml-auto inline-flex items-center gap-2 uppercase"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          <span aria-hidden="true">{t("mobileMenu.closeButton")}</span>
        </button>
      </div>
      <StripMenu
        label={t("dashboard")}
        // Going to the page you're on doesn't change the path.
        onNavigate={onClose}
        strips={APP_NAV.flatMap((section) =>
          section.items.map((item) => ({
            href: item.href,
            label: item.key ? t(`items.${item.key}`) : item.label,
            icon: item.icon,
            tone: `${section.accent} [--stage-c:var(--nav-c)]`,
            active: isNavItemActive(item, pathname),
          }))
        )}
      >
        <DevLookup />
        <ThemeSwitch label />
        <AccountToggle />
      </StripMenu>
    </div>
  );
}
