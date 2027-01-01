"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

import { Bell, X } from "lucide-react";
import { useNotifications } from "@/hooks/useNotifications";
import { toast } from "sonner";

const EMPTY_NOTIFICATIONS: any[] = [];
const PANEL_WIDTH_PX = 400;
const EDGE_GAP_PX = 8;

export default function NotificationBell() {
  const t = useTranslations("navigation.notifications");
  const { data, loading, error, refetch } = useNotifications();
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [dropdownPos, setDropdownPos] = useState<{
    top: number;
    right: number;
    width: number;
  } | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const notifications = data?.notifications ?? EMPTY_NOTIFICATIONS;
  const unreadCountFromApi = data?.unreadCount ?? 0;

  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    setUnreadCount(unreadCountFromApi);
  }, [unreadCountFromApi]);

  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 150);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  // Recompute anchor position whenever the dropdown opens or window resizes
  useEffect(() => {
    if (!open || !triggerRef.current) return;
    const calculate = () => {
      const rect = triggerRef.current!.getBoundingClientRect();
      const viewport = window.innerWidth;
      // 320px wide under the bell, but never past either edge of a phone
      // screen: shrink to fit, and slide left of the bell only as far as it
      // can while keeping an 8px margin.
      const width = Math.min(PANEL_WIDTH_PX, viewport - 2 * EDGE_GAP_PX);
      setDropdownPos({
        top: rect.bottom + 8,
        right: Math.max(
          EDGE_GAP_PX,
          Math.min(viewport - rect.right, viewport - width - EDGE_GAP_PX)
        ),
        width,
      });
    };
    calculate();
    window.addEventListener("resize", calculate);
    window.addEventListener("scroll", calculate, true);
    return () => {
      window.removeEventListener("resize", calculate);
      window.removeEventListener("scroll", calculate, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      // Small delay to ensure it's rendered before focus
      setTimeout(() => searchInputRef.current?.focus(), 10);
    } else {
      setSearchQuery("");
      setDebouncedSearchQuery("");
    }
  }, [open]);

  const filteredNotifications = notifications.filter((n) =>
    debouncedSearchQuery
      ? n.message.toLowerCase().includes(debouncedSearchQuery.toLowerCase())
      : true
  );

  useEffect(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("devtrack:unread-notification-count");
      if (stored !== null) {
        const parsed = parseInt(stored, 10);
        if (!isNaN(parsed) && parsed >= 0) {
          setUnreadCount(parsed);
        }
      }
    }

    // Loaded once per page view and again after marking read. Nothing polls:
    // every background refetch was a function invocation on Vercel.
    void refetch();
  }, [refetch]);

  // Escape closes the panel and hands focus back to the bell, the way the
  // account and leaderboard menus already do.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", handleClickOutside);
    return () =>
      document.removeEventListener("pointerdown", handleClickOutside);
  }, []);

  const handleOpen = useCallback(async () => {
    setOpen((prev) => {
      const next = !prev;

      if (!prev && unreadCount > 0) {
        const previousUnreadCount = unreadCount;

        setUnreadCount(0);
        if (typeof window !== "undefined") {
          localStorage.setItem("devtrack:unread-notification-count", "0");
        }
        fetch("/api/notifications", { method: "PATCH" })
          .then((res) => {
            if (!res.ok)
              throw new Error(
                `Failed to mark notifications as read (${res.status})`
              );
          })
          .catch(() => {
            setUnreadCount(previousUnreadCount);

            if (typeof window !== "undefined") {
              localStorage.setItem(
                "devtrack:unread-notification-count",
                previousUnreadCount.toString()
              );
            }

            toast.error(t("failedToMarkRead"));
          })
          .finally(() => {
            void refetch();
          });
      }

      return next;
    });
  }, [unreadCount, refetch, t]);

  function timeAgo(iso: string): string {
    const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);

    if (mins < 1) return t("timeJustNow");
    if (mins < 60) return t("timeMinutesAgo", { count: mins });

    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return t("timeHoursAgo", { count: hrs });

    return t("timeDaysAgo", { count: Math.floor(hrs / 24) });
  }

  const [clearing, setClearing] = useState(false);

  const handleClearAll = useCallback(async () => {
    if (clearing || notifications.length === 0) return;

    setClearing(true);
    try {
      const res = await fetch("/api/notifications", { method: "DELETE" });
      if (!res.ok)
        throw new Error(`Failed to clear notifications (${res.status})`);

      setUnreadCount(0);
      if (typeof window !== "undefined") {
        localStorage.setItem("devtrack:unread-notification-count", "0");
      }
    } catch (e) {
      console.error("Failed to clear notifications:", e);
    } finally {
      setClearing(false);
      void refetch();
    }
  }, [clearing, notifications.length, refetch]);

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Dynamic announcement live region */}
      <div
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {unreadCount > 0
          ? t("statusUnread", { count: unreadCount })
          : t("statusNoUnread")}
      </div>

      {/* Bell button */}
      <button
        ref={triggerRef}
        type="button"
        onClick={handleOpen}
        className="nd-line dash-key ![--line:#ffbe2e]"
        aria-label={t("bellAria")}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={t("bellTitle")}
        suppressHydrationWarning
      >
        <Bell aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="dash-badge">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {/* dropdown via portal so it escapes overflow:hidden ancestors */}
      {open &&
        mounted &&
        createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: "fixed",
              top: dropdownPos?.top ?? 64,
              right: dropdownPos?.right ?? 16,
              zIndex: 9999,
              width: dropdownPos?.width ?? PANEL_WIDTH_PX,
            }}
            className="nd-panel dash-bell ![--line:#ffbe2e]"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="nd-h3">{t("title")}</h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="dash-close"
                aria-label={t("closeAria")}
              >
                <X aria-hidden="true" />
              </button>
            </div>
            <div className="flex min-h-7 items-center justify-between gap-3">
              {unreadCount === 0 && <span>{t("allCaughtUp")}</span>}
              {notifications.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  disabled={clearing}
                  className="nd-link ml-auto disabled:opacity-60"
                  aria-label={t("clearAllAria")}
                  title={t("clearAllAria")}
                >
                  {clearing ? t("clearing") : t("clearAll")}
                </button>
              )}
            </div>

            <div className="nd-field my-4">
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("searchPlaceholder")}
                aria-label={t("searchAria")}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="dash-close"
                  aria-label={t("clearSearchAria")}
                >
                  <X aria-hidden="true" />
                </button>
              )}
            </div>

            <ul className="max-h-[55vh] overflow-y-auto">
              {loading ? (
                <li className="py-6">{t("loading")}</li>
              ) : error ? (
                <li className="py-6">
                  <p className="text-[var(--destructive)]">
                    {t("failedToLoad")}
                  </p>

                  <button
                    type="button"
                    onClick={() => void refetch()}
                    className="nd-link mt-2"
                  >
                    {t("retry")}
                  </button>
                </li>
              ) : filteredNotifications.length === 0 ? (
                <li className="py-6">
                  {debouncedSearchQuery
                    ? t("noResults", { query: debouncedSearchQuery })
                    : t("noNotificationsYet")}
                </li>
              ) : (
                filteredNotifications.map((n) => (
                  <li key={n.id} data-unread={!n.read || undefined}>
                    <p className="text-[var(--foreground)]">
                      {debouncedSearchQuery
                        ? (() => {
                            const escapedQuery = debouncedSearchQuery.replace(
                              /[/\-\\^$*+?.()|[\]{}]/g,
                              "\\$&"
                            );
                            return n.message
                              .split(new RegExp(`(${escapedQuery})`, "gi"))
                              .map((part: string, i: number) =>
                                part.toLowerCase() ===
                                debouncedSearchQuery.toLowerCase() ? (
                                  <mark
                                    key={i}
                                    className="bg-[var(--c-gold)] text-[#05070f]"
                                  >
                                    {part}
                                  </mark>
                                ) : (
                                  <span key={i}>{part}</span>
                                )
                              );
                          })()
                        : n.message}
                    </p>
                    <p className="text-[15px]">{timeAgo(n.created_at)}</p>
                  </li>
                ))
              )}
            </ul>
          </div>,
          document.body
        )}
    </div>
  );
}
