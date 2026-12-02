import Link from "@/components/Link";
import GithubSignInButton from "@/components/GithubSignInButton";
export default function LoginRequiredPage() {
  return (
    <main className="relative min-h-screen flex items-center justify-center bg-[var(--background)] px-4 overflow-hidden">
      {/* Main Interactive Card */}
      <div className="px-frame relative max-w-md w-full bg-[var(--card)] p-8 text-center">
        <div className="flex items-center justify-between font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
          <span>
            <span className="text-[var(--accent)]">▲</span> DevTrack
          </span>
          <span>Credits: free play</span>
        </div>

        {/* Icon */}
        <div className="mt-8 flex justify-center">
          <span className="buddy-bob block text-4xl">🚀</span>
        </div>

        {/* Title */}
        <h1 className="mt-4 font-pixel text-[clamp(1.6rem,6vw,2.2rem)] uppercase leading-none text-[var(--card-foreground)]">
          Unlock DevTrack Features
        </h1>

        {/* Description */}
        <p className="mx-auto mt-4 max-w-sm text-sm leading-6 text-[var(--muted-foreground)]">
          Sign in with your GitHub account to access premium features like{" "}
          <span className="text-[var(--foreground)] font-medium">
            streak tracking
          </span>
          ,{" "}
          <span className="text-[var(--foreground)] font-medium">
            PR analytics
          </span>
          , and custom coding goals.
        </p>

        {/* Primary Action Button (Sign In) */}
        <div className="mt-7">
          <GithubSignInButton />
        </div>

        {/* Secondary Action (GitHub Link) */}
        <a
          href="https://github.com/Priyanshu-byte-coder/devtrack"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-6 inline-flex items-center gap-1 font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--muted-foreground)] hover:text-[var(--accent)] transition-colors duration-200 group/link"
        >
          View project on GitHub
          <span className="inline-block transform group-hover/link:translate-x-1 transition-transform duration-200">
            →
          </span>
        </a>
      </div>
    </main>
  );
}