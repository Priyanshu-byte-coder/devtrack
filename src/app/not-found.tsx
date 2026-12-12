import Link from "@/components/Link";

export default function NotFound() {
  return (
    <main className="relative flex min-h-[calc(100svh-4rem)] items-center justify-center overflow-x-clip bg-[var(--background)] px-4 py-10 text-center">
      <div aria-hidden="true" className="px-grid-bg absolute inset-0" />

      <div className="relative w-full max-w-lg">
        <div className="px-frame px-scanlines bg-[var(--card)] px-5 py-7 sm:px-9 sm:py-9">
          {/* HUD header */}
          <div className="flex items-center justify-between font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
            <span>
              <span className="text-[var(--accent)]">▲</span> DevTrack
            </span>
            <span>ERR // 404</span>
          </div>

          {/* 404 readout */}
          <div className="mt-7">
            <span className="inline-block border-2 border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-1 font-pixel text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">
              Page Not Found
            </span>
            <h1 className="mt-4 select-none font-pixel text-[clamp(3.75rem,20vw,6.5rem)] leading-none tracking-[0.06em] text-[var(--accent)]">
              404
            </h1>
          </div>

          {/* Message */}
          <h2 className="mt-4 font-pixel text-lg uppercase leading-snug tracking-[0.04em] text-[var(--card-foreground)] sm:text-2xl">
            Oops! This page doesn&apos;t exist.
          </h2>
          <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-[var(--muted-foreground)]">
            The page you&apos;re looking for may have been moved, renamed, or
            never existed. Let&apos;s get you back on track.
          </p>

          {/* Actions */}
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row sm:flex-wrap">
            <Link
              href="/dashboard"
              className="px-btn w-[calc(100%-8px)] text-xs sm:w-auto sm:text-sm"
            >
              Go Back to Dashboard
            </Link>
            <Link
              href="/"
              className="px-btn px-btn-ghost w-[calc(100%-8px)] text-xs sm:w-auto sm:text-sm"
            >
              Go Home
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
