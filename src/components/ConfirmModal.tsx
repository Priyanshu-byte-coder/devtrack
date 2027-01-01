"use client";

import { useEffect, useRef } from "react";

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmVariant?: "default" | "destructive";
  onConfirm: () => void;
  onCancel: () => void;
  disabled?: boolean;
}

export default function ConfirmModal({
  isOpen,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  confirmVariant = "default",
  onConfirm,
  onCancel,
  disabled = false,
}: ConfirmModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);

  // Focus goes into the dialog, and back to the button that opened it.
  useEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement as HTMLElement | null;
    modalRef.current?.focus();
    return () => opener?.focus?.();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !disabled) {
        onCancel();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    // Lock scroll
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "unset";
    };
  }, [isOpen, onCancel, disabled]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/75"
        onClick={disabled ? undefined : onCancel}
        aria-hidden="true"
      />
      <div
        ref={modalRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        className="nd-panel w-full max-w-lg transition-[opacity,transform] animate-in fade-in zoom-in duration-200 ![--line:var(--c-gold)]"
      >
        <h3 id="confirm-modal-title" className="nd-h2 !text-[40px]">
          {title}
        </h3>
        <p className="mb-7 mt-4 text-lg leading-snug">{message}</p>
        <div className="nd-row">
          <button
            type="button"
            onClick={onConfirm}
            className="nd-btn"
            data-danger={confirmVariant === "destructive" || undefined}
          >
            {confirmLabel}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="nd-btn nd-btn-alt"
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
