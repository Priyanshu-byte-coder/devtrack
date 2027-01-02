import type { Metadata } from "next";
import DocPage, { type DocSection } from "@/components/doc/DocPage";
import { PERMISSIONS, READ_ONLY_NOTE } from "@/content/permissions";

export const metadata: Metadata = {
  title: "Privacy policy",
  description:
    "Learn how DevTrack collects, uses, and protects user information.",
  alternates: { canonical: "/privacy-policy" },
};

const SECTIONS: DocSection[] = [
  {
    title: "Information We Collect",
    body: "DevTrack may collect information required for authentication, account management, and platform functionality. This can include GitHub profile information, contribution statistics, repository activity, and user preferences.",
  },
  {
    title: "GitHub Permissions",
    body: `${PERMISSIONS.map(({ name, scope, use }) => `${name} (${scope}): ${use}`).join("\n\n")}\n\n${READ_ONLY_NOTE} You can revoke access at any time in your GitHub settings.`,
  },
  {
    title: "Public Profile and Leaderboard",
    body: "When you sign in for the first time, DevTrack creates a public profile for you and lists you on the public leaderboard. These show your score, tier, level, streak and contribution totals. Totals can include private contributions, but private repository names and code are never shown.\n\nYou can make your profile private and leave the leaderboard at any time in Settings; accounts created before this default keep the visibility they chose.",
  },
  {
    title: "How Information Is Used",
    body: "Information is used to provide dashboard features, generate analytics, improve user experience, and maintain platform reliability and security.",
  },
  {
    title: "Weekly Email Digest",
    body: "If your GitHub account shares an email address with DevTrack, we send you a weekly summary of your own coding activity. It is on by default, including for accounts created before this change.\n\nEach email has an unsubscribe link, and you can turn it off at any time in Settings.\n\nWe use your email only for this digest and account messages, never for advertising, and we never sell or share it. Emails are delivered through Resend, which processes your address to send them.",
  },
  {
    title: "Third-Party Services",
    body: "DevTrack integrates with services such as GitHub, Supabase, Resend (email delivery), the AI providers Groq, Anthropic and Google Gemini (see AI Features below), and other tools required for authentication, data storage, and analytics. These services operate under their own privacy policies.",
  },
  {
    title: "AI Features",
    body: "DevTrack's AI Mentor, Code Personality Report, Project Tutor and AI resume generator send data to Groq, and the weekly AI summary sends data to Anthropic. A separate AI roast endpoint uses Google Gemini and is not reachable from the interface.\n\nEach feature calls its provider only when you use it and only when the operator has configured that provider's API key; without the key the feature either falls back to output DevTrack computes itself or is unavailable.\n\nAI Mentor, the Code Personality Report and the weekly summary send activity statistics such as commit and pull request counts, active days, streaks, merge times and the times of day you commit, together with your top repository's name.\n\nThe Project Tutor only works with public repositories: it sends the name, description, languages, topics, star count, a README excerpt, file names, recent commit messages and excerpts of a few files from the public repository you ask about, read with your own GitHub token, along with the questions you type.\n\nThe AI resume generator sends the target role you choose and, for public repositories you own or contribute to, their names (including the owner), descriptions, URLs, languages, topics, merged pull request counts and lines changed.\n\nYour email address and access tokens are not sent to these providers, which process what they receive under their own terms.\n\nAI Mentor, Code Personality and AI resume results are stored with your account and reused for up to 24 hours; Project Tutor replies, roasts and the weekly summary text are not stored.",
  },
  {
    title: "Analytics",
    body: "To see which pages work and where people get stuck, devtrack.live uses Vercel Analytics and Microsoft Clarity.\n\nClarity records how visitors use the site (clicks, scrolling and anonymised session replays) and sets cookies to recognise a returning browser.\n\nForm inputs are masked, and the signed-in dashboard is masked entirely, so private repository names are never recorded. Microsoft processes this data under the Microsoft Privacy Statement (privacy.microsoft.com). Blocking cookies or using a tracker blocker turns Clarity off without affecting DevTrack.",
  },
  {
    title: "How You Found DevTrack",
    body: "We want to know which posts and pages bring people here. If you arrive through a link we tagged, from another website, or on a member's page or personal link, we keep a cookie named dt_src for up to 30 days. It holds the link's campaign names, the other website's address (not the page you were on), which part of DevTrack you opened, and that member's username.\n\nIf you create an account, we save this with it, then delete the cookie. If you don't, nothing is saved on our side and the cookie expires. We never use it for advertising or share it. The cookie is not set if your browser sends a Global Privacy Control signal or your device is set to a European time zone.\n\nOur short links (devtrack.live/go/...) count how many times they are opened each day, without recording who opened them.",
  },
  {
    title: "Days You Use DevTrack",
    body: "While you are signed in, we note the days on which you open DevTrack, to see whether people come back. We save only the date, not the time, the page or your device, and remove dates older than 400 days.",
  },
  {
    title: "Leaderboard Moderation",
    body: "An admin can take an account off the public leaderboard, for example when its activity looks automated. We then keep a record with the GitHub ID, username, reason and date, and who decided. When an account's numbers look unusual, an admin can also mark them as checked, with an optional note; we record this in the same way.\n\nThese records stay after the account is deleted, so that deleting an account and signing up again doesn't undo a decision, and so that we can see what admins did.",
  },
  {
    title: "Export and Deletion",
    body: "You can export your data and delete your account in Settings. The export includes how you found DevTrack, the days you used it, the reason while you are off the leaderboard by an admin's decision, and the note from the last check of your numbers.\n\nDeleting your account removes these too, except for the moderation records described above. We also keep a count of deleted accounts, with the dates they were created and deleted but nothing that says whose they were.",
  },
  {
    title: "Data Protection",
    body: "Reasonable technical and organizational measures are implemented to protect user information from unauthorized access, disclosure, or misuse.",
  },
  {
    title: "Open Source Transparency",
    body: "DevTrack is an open-source project. While source code is publicly available, personal information is handled separately and is not intentionally exposed through public repositories.",
  },
  {
    title: "Contact",
    body: "Questions regarding privacy or data handling may be directed to the project maintainers through the official GitHub repository.",
  },
];

export default function PrivacyPolicyPage() {
  return (
    <DocPage
      title="Privacy Policy"
      intro="DevTrack respects your privacy and is committed to protecting information shared through the platform. This policy outlines what information may be collected and how it may be used."
      color="var(--c-cyan)"
      art={[
        "....########....",
        "...##########...",
        "..####....####..",
        "..###......###..",
        "..###......###..",
        "..###......###..",
        "..###......###..",
        "################",
        "################",
        "######oooo######",
        "######oooo######",
        "#######oo#######",
        "#######oo#######",
        "######oooo######",
        "################",
        "################",
      ]}
      sections={SECTIONS}
    />
  );
}
