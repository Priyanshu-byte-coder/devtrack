import React from "react";
import { useTranslations } from "next-intl";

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
  const hq = useTranslations("hq");
  const common = useTranslations("common");
  return (
    <div
      className={`border-t-8 border-[var(--control-hover)] pt-5 ${className}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">
        {title ? hq("loadingItem", { title }) : common("loading")}
      </span>
      {children}
    </div>
  );
}

export function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse bg-[var(--control)] ${className}`} />;
}
