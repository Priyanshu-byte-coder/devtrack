import React from "react";

interface WidgetSkeletonProps {
  children?: React.ReactNode;
  className?: string;
  title?: string;
}

export default function WidgetSkeleton({
  children,
  className = "",
  title,
}: WidgetSkeletonProps) {
  return (
    <div
      className={`border-t-8 border-[var(--control-hover)] pt-5 ${className}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">Loading {title || "widget"}…</span>
      {children}
    </div>
  );
}

export function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse bg-[var(--control)] ${className}`} />;
}
