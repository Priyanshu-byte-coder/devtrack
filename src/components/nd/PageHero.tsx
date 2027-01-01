import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The top of a redesigned page: a huge title with the page's 3D object next
 * to it, or above it on narrow screens. Keep the copy short; `children` is
 * for what people come to do (a form, buttons, key numbers).
 */
export default function PageHero({
  title,
  stage,
  children,
  compact = false,
  className,
}: {
  title: ReactNode;
  /** The page's <PropStage>. */
  stage?: ReactNode;
  children?: ReactNode;
  /** Shorter, for pages whose content matters more than the entrance. */
  compact?: boolean;
  className?: string;
}) {
  return (
    <header
      className={cn("nd-hero", className)}
      data-compact={compact || undefined}
      data-plain={!stage || undefined}
    >
      {stage}
      <div className="nd-hero__copy">
        <h1>{title}</h1>
        {children}
      </div>
    </header>
  );
}
