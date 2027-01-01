import Link from "@/components/Link";
import { cn } from "@/lib/utils";

export default function Brand({ className }: { className?: string }) {
  return (
    <Link
      href="/dashboard"
      className={cn(
        "nd-title inline-flex items-center gap-2.5 text-[var(--foreground)]",
        className
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a 4 KB SVG */}
      <img src="/favicon.svg" alt="" width={32} height={32} />
      DEVTRACK
    </Link>
  );
}
