"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useNoteHeight } from "@/components/shell/useNoteHeight";

export default function OfflineBanner() {
  const t = useTranslations("common");
  const [isOffline, setIsOffline] = useState(false);
  const note = useNoteHeight("--offline-note");

  useEffect(() => {
    setIsOffline(!navigator.onLine);

    const registerServiceWorker = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((registration) => {
          // Some environments (e.g. Playwright with serviceWorkers: "block")
          // resolve register() without a registration.
          if (!registration) {
            console.warn(
              "DevTrack service worker registration returned no registration"
            );
          }
        })
        .catch((error) => {
          console.error("DevTrack service worker registration failed", error);
        });
    };

    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      if (document.readyState === "complete") {
        registerServiceWorker();
      } else {
        window.addEventListener("load", registerServiceWorker, { once: true });
      }
    }

    const refreshCachedDashboardData = () => {
      navigator.serviceWorker?.controller?.postMessage({
        type: "DEVTRACK_REFRESH_CACHES",
      });
    };

    const handleOnline = () => {
      setIsOffline(false);
      refreshCachedDashboardData();

      window.setTimeout(() => {
        window.location.reload();
      }, 750);
    };

    const handleOffline = () => setIsOffline(true);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("load", registerServiceWorker);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <p ref={note} role="status" className="offline-pill">
      <i aria-hidden="true" />
      {t("offline")}
    </p>
  );
}
