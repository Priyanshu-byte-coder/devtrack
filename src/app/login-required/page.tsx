import GithubSignInButton from "@/components/GithubSignInButton";

export default function LoginRequiredPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--background)] px-4 py-10 text-[var(--foreground)]">
      {/* Main Interactive Card */}
      <div className="w-full max-w-md">
        <div className="px-frame bg-[var(--card)] p-6 text-center text-[var(--card-foreground)] sm:p-10">
          {/* Square Arcade Icon Container */}
          <div
            aria-hidden="true"
            className="mx-auto mb-6 inline-flex h-16 w-16 items-center justify-center border-2 border-[var(--border)] bg-[var(--control)] text-3xl sm:h-20 sm:w-20 sm:text-4xl"
          >
            <span>🚀</span>
          </div>

          {/* Title */}
          <h1 className="mb-3 break-words font-pixel text-[clamp(1.25rem,5vw,1.75rem)] uppercase leading-snug tracking-[0.04em] text-[var(--card-foreground)]">
            Unlock DevTrack Features
          </h1>

          {/* Description */}
          <p className="mx-auto mb-8 max-w-sm text-sm leading-relaxed text-[var(--muted-foreground)]">
            Sign in with your GitHub account to access premium features like{" "}
            <span className="font-medium text-[var(--card-foreground)]">
              streak tracking
            </span>
            ,{" "}
            <span className="font-medium text-[var(--card-foreground)]">
              PR analytics
            </span>
            , and custom coding goals.
          </p>

          {/* Primary Action Button (Sign In) */}
          <GithubSignInButton />

          {/* Secondary Action (GitHub Link) */}
          <a
            href="https://github.com/Priyanshu-byte-coder/devtrack"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-6 inline-flex items-center gap-1 text-xs font-medium text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card)]"
          >
            View project on GitHub
            <span aria-hidden="true">→</span>
          </a>
        </div>
      </div>
    </main>
  );
}
