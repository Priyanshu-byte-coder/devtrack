import type { Metadata } from "next";
import Link from "@/components/Link";
import DocPage, { type DocSection } from "@/components/doc/DocPage";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "The terms for using DevTrack: GitHub sign-in, public profiles and the leaderboard, acceptable use, and the open-source licence.",
  alternates: { canonical: "/terms" },
};

const UPDATED = "2026-11-10";

const SECTIONS: DocSection[] = [
  {
    title: "1. Using DevTrack",
    body: (
      <>
        DevTrack (&quot;we&quot;, devtrack.live) is a free, open-source
        dashboard that turns your GitHub activity into stats, streaks, a score
        and a rank. By signing in or otherwise using the site you agree to these
        terms and to our <Link href="/privacy-policy">Privacy Policy</Link>. If
        you don&apos;t agree, please don&apos;t use DevTrack.
      </>
    ),
  },
  {
    title: "2. Signing in with GitHub",
    body: (
      <>
        You sign in through GitHub&apos;s own OAuth page on github.com. DevTrack
        never sees or stores your GitHub password. GitHub shows the exact
        permissions DevTrack asks for before you approve, and you can revoke
        access at any time in your GitHub settings under Applications. You are
        responsible for activity on your GitHub account.
      </>
    ),
  },
  {
    title: "3. Your public profile and the leaderboard",
    body: (
      <>
        When you sign in for the first time, DevTrack creates a public profile
        and lists you on the public leaderboard, showing your score, tier,
        level, streak and contribution totals. Totals can include private
        contributions, but private repository names and code are never shown.
        You can make your profile private and leave the leaderboard at any time
        in Settings. Separately, pages for any GitHub user can be built from
        their public GitHub data, as GitHub itself shows it.
      </>
    ),
  },
  {
    title: "4. Weekly email digest",
    body: (
      <>
        If your GitHub account shares an email address with DevTrack, you get a
        weekly email summarising your own coding activity. It is on by default.
        Unsubscribe from any digest email or turn it off in Settings at any
        time.
      </>
    ),
  },
  {
    title: "5. Acceptable use",
    body: (
      <>
        Don&apos;t use DevTrack to break the law, harass people, scrape or
        overload the service or GitHub&apos;s API, try to get around rate limits
        or security, impersonate others, or game the leaderboard with automated
        or fake activity. We may hide profiles, remove leaderboard entries or
        suspend access that breaks these rules.
      </>
    ),
  },
  {
    title: "6. Your data and content",
    body: (
      <>
        Your GitHub data stays yours. You let DevTrack process it to provide the
        service, including the public profile, leaderboard, badges and share
        cards you choose to use. You can export your data and delete your
        account from Settings.
      </>
    ),
  },
  {
    title: "7. Open source",
    body: (
      <>
        DevTrack&apos;s source code is available under the MIT licence at{" "}
        <a
          href="https://github.com/Priyanshu-byte-coder/devtrack"
          target="_blank"
          rel="noopener noreferrer"
        >
          github.com/Priyanshu-byte-coder/devtrack
        </a>
        . These terms cover the hosted service at devtrack.live; the licence
        covers the code.
      </>
    ),
  },
  {
    title: "8. No warranty",
    body: (
      <>
        DevTrack is provided &quot;as is&quot;, without warranties of any kind.
        Stats, scores and ranks are estimates built from GitHub data and can be
        delayed, incomplete or wrong. The service may change or be unavailable
        at times.
      </>
    ),
  },
  {
    title: "9. Limitation of liability",
    body: (
      <>
        To the extent the law allows, DevTrack and its contributors are not
        liable for indirect or consequential losses, or for anything arising
        from your use of, or inability to use, the service.
      </>
    ),
  },
  {
    title: "10. Changes and contact",
    body: (
      <>
        We may update these terms; the date at the top shows the latest version,
        and continued use after a change means you accept it. Questions?{" "}
        <Link href="/contact">Contact us</Link>.
      </>
    ),
  },
];

export default function TermsPage() {
  return (
    <DocPage
      title="Terms of Service"
      intro={
        <>
          Last updated <time dateTime={UPDATED}>November 10, 2026</time>
        </>
      }
      color="var(--c-gold)"
      art={[
        "..############..",
        ".##############.",
        ".##oooooooooo##.",
        ".##oooooooooo##.",
        ".##o######ooo##.",
        ".##oooooooooo##.",
        ".##o########o##.",
        ".##oooooooooo##.",
        ".##o#####oooo##.",
        ".##oooooooooo##.",
        ".##o########o##.",
        ".##oooooooooo##.",
        ".##oooooooooo##.",
        ".##o###oo###o##.",
        ".##oooooooooo##.",
        ".##############.",
      ]}
      sections={SECTIONS}
    />
  );
}
