import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy policy",
  description:
    "Learn how DevTrack collects, uses, and protects user information.",
  alternates: { canonical: "/privacy-policy" },
};

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-[var(--background)]">
      <div className="max-w-5xl mx-auto py-8 px-4">
        <h1 className="text-4xl font-bold mb-3 text-[var(--foreground)]">
          Privacy Policy
        </h1>
        <p className="text-[var(--muted-foreground)] mb-8">
          DevTrack respects your privacy and is committed to protecting
          information shared through the platform. This policy outlines what
          information may be collected and how it may be used.
        </p>

        <div className="space-y-6">
          {[
            {
              title: "Information We Collect",
              content:
                "DevTrack may collect information required for authentication, account management, and platform functionality. This can include GitHub profile information, contribution statistics, repository activity, and user preferences.",
            },
            {
              title: "Public Profile and Leaderboard",
              content:
                "When you sign in for the first time, DevTrack creates a public profile for you and lists you on the public leaderboard. These show your score, tier, level, streak and contribution totals. Totals can include private contributions, but private repository names and code are never shown. You can make your profile private and leave the leaderboard at any time in Settings; accounts created before this default keep the visibility they chose.",
            },
            {
              title: "How Information Is Used",
              content:
                "Information is used to provide dashboard features, generate analytics, improve user experience, and maintain platform reliability and security.",
            },
            {
              title: "Weekly Email Digest",
              content:
                "If your GitHub account shares an email address with DevTrack, we send you a weekly summary of your own coding activity. It is on by default, including for accounts created before this change. Each email has an unsubscribe link, and you can turn it off at any time in Settings. We use your email only for this digest and account messages, never for advertising, and we never sell or share it. Emails are delivered through Resend, which processes your address to send them.",
            },
            {
              title: "Third-Party Services",
              content:
                "DevTrack integrates with services such as GitHub, GitLab (only when you connect a GitLab token in Settings; the token is stored encrypted), Supabase, Resend (email delivery), the AI providers Groq, Anthropic and Google Gemini (see AI Features below), and other tools required for authentication, data storage, and analytics. These services operate under their own privacy policies.",
            },
            {
              title: "AI Features",
              content:
                "DevTrack's AI Mentor, Code Personality Report, Project Tutor and AI resume generator send data to Groq, and the weekly AI summary sends data to Anthropic. A separate AI roast endpoint uses Google Gemini and is not reachable from the interface. Each feature calls its provider only when you use it and only when the operator has configured that provider's API key; without the key the feature either falls back to output DevTrack computes itself or is unavailable. AI Mentor, the Code Personality Report and the weekly summary send activity statistics such as commit and pull request counts, active days, streaks, merge times and the times of day you commit, together with your top repository's name. The Project Tutor only works with public repositories: it sends the name, description, languages, topics, star count and a README excerpt for the public repository you ask about, read with your own GitHub token, along with the questions you type. The AI resume generator sends the target role you choose and, for public repositories you own or contribute to, their names (including the owner), descriptions, URLs, languages, topics, merged pull request counts and lines changed. Your email address and access tokens are not sent to these providers, which process what they receive under their own terms. AI Mentor, Code Personality and AI resume results are stored with your account and reused for up to 24 hours; Project Tutor replies, roasts and the weekly summary text are not stored.",
            },
            {
              title: "Analytics",
              content:
                "To see which pages work and where people get stuck, devtrack.live uses Vercel Analytics and Microsoft Clarity. Clarity records how visitors use the site (clicks, scrolling and anonymised session replays) and sets cookies to recognise a returning browser. Form inputs are masked, and the signed-in dashboard is masked entirely, so private repository names are never recorded. Microsoft processes this data under the Microsoft Privacy Statement (privacy.microsoft.com). Blocking cookies or using a tracker blocker turns Clarity off without affecting DevTrack.",
            },
            {
              title: "Data Protection",
              content:
                "Reasonable technical and organizational measures are implemented to protect user information from unauthorized access, disclosure, or misuse.",
            },
            {
              title: "Open Source Transparency",
              content:
                "DevTrack is an open-source project. While source code is publicly available, personal information is handled separately and is not intentionally exposed through public repositories.",
            },
            {
              title: "Contact",
              content:
                "Questions regarding privacy or data handling may be directed to the project maintainers through the official GitHub repository.",
            },
          ].map((section) => (
            <div
              key={section.title}
              className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-6"
            >
              <h2 className="text-xl font-semibold text-[var(--foreground)]">
                {section.title}
              </h2>

              <p className="mt-3 text-[var(--muted-foreground)] leading-7">
                {section.content}
              </p>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
