"use client";

import { useEffect, useState } from "react";

export default function OfflineBanner() {
  const [isOffline, setIsOffline] = useState(false);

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
    <div className="fixed bottom-4 left-1/2 z-[100] -translate-x-1/2">
      <div className="flex items-center gap-3 rounded-full border border-warning/30 bg-warning/10 px-6 py-2.5 backdrop-blur-md shadow-lg shadow-warning/10 transition-[opacity,transform] animate-in slide-in-from-bottom-4 duration-300">
        <div className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-warning opacity-75"></span>
          <span className="relative inline-flex h-2 w-2 rounded-full bg-warning"></span>
        </div>
        <p className="text-sm font-semibold text-warning">
          Offline — showing cached data
        </p>
      </div>
    </div>
  );
}
