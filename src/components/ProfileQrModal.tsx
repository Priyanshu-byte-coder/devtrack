"use client";

import { useEffect, useRef, useCallback } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { keepFocusInside } from "@/components/shell/keepFocusInside";

interface ProfileQrModalProps {
  /** The full public profile URL to encode, e.g. https://devtrack.live/u/johndoe */
  profileUrl: string;
  /** Display name shown in the modal header */
  username: string;
  /** Called when the user dismisses the modal */
  onClose: () => void;
}

/** A scannable QR code for a profile, with a button that saves it as a PNG. */
export function ProfileQrCode({
  profileUrl,
  username,
}: Omit<ProfileQrModalProps, "onClose">) {
  const t = useTranslations("settings.qrModal");
  const qrContainerRef = useRef<HTMLDivElement>(null);

  const handleDownload = useCallback(() => {
    // QRCodeCanvas renders a <canvas>, so the pixels are already there — read
    // them straight off it. A previous version looked for a <svg> here, which
    // this component has never rendered, so the button silently did nothing.
    const source = qrContainerRef.current?.querySelector("canvas");
    if (!source) return;

    const padding = 24; // px of white border around the QR code
    const canvas = document.createElement("canvas");
    canvas.width = source.width + padding * 2;
    canvas.height = source.height + padding * 2;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // White background so the code still scans when saved on a dark theme.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, padding, padding);

    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `devtrack-${username}-qr.png`;
    link.click();
  }, [username]);

  return (
    <>
      {/* On white, so phones can read it */}
      <div ref={qrContainerRef} className="pf-qr__code">
        <QRCodeCanvas
          value={profileUrl}
          size={220}
          level="H"
          bgColor="#ffffff"
          fgColor="#05070f"
        />
      </div>
      <p title={profileUrl} className="pf-qr__url">
        {profileUrl}
      </p>
      <button type="button" onClick={handleDownload} className="nd-btn">
        {t("download")}
      </button>
    </>
  );
}

/** The code in a dialog. */
export function ProfileQrModal({
  profileUrl,
  username,
  onClose,
}: ProfileQrModalProps) {
  const t = useTranslations("settings.qrModal");
  const dialog = useRef<HTMLDivElement>(null);
  // Escape closes it, and Tab stays inside.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      keepFocusInside(e, dialog.current);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  // Focus starts on the close button and goes back to where it was.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector("button")?.focus();
    return () => opener?.focus();
  }, []);

  // Prevent background scroll while modal is open. Restore the previous
  // inline overflow instead of hardcoding "" so we don't clobber a value
  // that was already set before this modal mounted.
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const handleBackdropClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.target === e.currentTarget) onClose();
    },
    [onClose]
  );

  return (
    <div
      ref={dialog}
      className="pf-qr"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
      onClick={handleBackdropClick}
    >
      <div className="nd-panel">
        <button
          type="button"
          onClick={onClose}
          aria-label={t("closeLabel")}
          className="nd-line nd-chip"
        >
          <X size={22} aria-hidden="true" />
        </button>
        <h2 id="qr-modal-title" className="nd-h3">
          {t("title")}
        </h2>
        <p>
          {t.rich("scanDescription", {
            username,
            handle: (chunks) => <b>{chunks}</b>,
          })}
        </p>
        <ProfileQrCode username={username} profileUrl={profileUrl} />
      </div>
    </div>
  );
}
