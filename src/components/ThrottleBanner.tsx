"use client";

import { useEffect, useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { useNoteHeight } from "@/components/shell/useNoteHeight";

const THRESHOLD = 3;
const WINDOW_MS = 30_000;

export default function ThrottleBanner() {
  const t = useTranslations("dashboard.throttleBanner");
  const [visible, setVisible] = useState(false);
  const note = useNoteHeight("--throttle-note");
  const timestamps = useRef<number[]>([]);

  useEffect(() => {
    const originalFetch = window.fetch;

    window.fetch = async (...args) => {
      const res = await originalFetch(...args);

      if (res.status === 429 || res.status === 502 || res.status === 503) {
        const now = Date.now();
        timestamps.current = timestamps.current.filter(
          (t) => now - t < WINDOW_MS
        );
        timestamps.current.push(now);

        if (timestamps.current.length >= THRESHOLD) {
          setVisible(true);
        }
      }

      return res;
    };

    return () => {
      window.fetch = originalFetch;
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      ref={note}
      role="status"
      className="flex items-center justify-between gap-4 bg-[var(--c-gold)] py-3 pl-5 pr-2 text-[17px] font-semibold text-[#05070f]"
    >
      <p>{t("message")}</p>
      <button
        type="button"
        onClick={() => setVisible(false)}
        className="dash-close"
        aria-label={t("dismissAria")}
      >
        <X aria-hidden="true" />
      </button>
    </div>
  );
}
