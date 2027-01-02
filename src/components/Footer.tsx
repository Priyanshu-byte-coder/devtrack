"use client";

import Link from "@/components/Link";
import {
  DISCORD_INVITE_URL,
  WHATSAPP_COMMUNITY_URL,
} from "@/lib/community-links";
import { CONTACT_EMAIL, LINKEDIN_URL, REPO_URL } from "@/lib/seo/json-ld";
import { signInHref } from "@/lib/sign-in-href";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useId, useState, type CSSProperties, type ReactNode } from "react";
import {
  ChevronDown,
  Github,
  Linkedin,
  Mail,
  MessageCircle,
  MessagesSquare,
} from "lucide-react";
import "./footer.css";

const year = new Date().getFullYear();

/** Pages that are one screen and don't scroll. */
const FULL_SCREENS = new Set([
  "/wrapped",
  "/top",
  "/top/languages",
  "/top/countries",
]);

const PRODUCT_LINKS = [
  { label: "Leaderboard", href: "/leaderboard" },
  { label: "Compare developers", href: "/compare" },
  { label: "Most followed", href: "/top" },
  { label: "Guides", href: "/guides" },
  { label: "Year in Code", href: "/wrapped" },
  { label: "Dashboard", href: "/dashboard" },
  { label: "Contact", href: "/contact" },
];

const COMMUNITY_LINKS = [
  {
    label: "Discussions",
    href: "https://github.com/Priyanshu-byte-coder/devtrack/discussions",
  },
  { label: "WhatsApp community", href: WHATSAPP_COMMUNITY_URL },
  { label: "Discord", href: DISCORD_INVITE_URL },
  {
    label: "Issues",
    href: "https://github.com/Priyanshu-byte-coder/devtrack/issues",
  },
  {
    label: "GitHub Repository",
    href: "https://github.com/Priyanshu-byte-coder/devtrack",
  },
  { label: "Sponsor DevTrack", href: "/sponsor" },
  {
    label: "Contributing Guide",
    href: "https://github.com/Priyanshu-byte-coder/devtrack/blob/main/CONTRIBUTING.md",
  },
];

const LEGAL_LINKS = [
  { label: "Privacy Policy", href: "/privacy-policy" },
  { label: "Terms of Service", href: "/terms" },
  { label: "Guidelines", href: "/guidelines" },
  { label: "Documentation", href: "/api-docs" },
];

// Project links only: nothing personal goes on the site.
const SOCIAL_LINKS = [
  {
    label: "GitHub",
    color: "var(--c-purple)",
    href: REPO_URL,
    icon: Github,
  },
  {
    label: "LinkedIn",
    color: "var(--c-blue)",
    href: LINKEDIN_URL,
    icon: Linkedin,
  },
  {
    label: "Discord",
    color: "var(--c-cyan)",
    href: DISCORD_INVITE_URL,
    icon: MessageCircle,
  },
  {
    label: "WhatsApp",
    color: "var(--c-green)",
    href: WHATSAPP_COMMUNITY_URL,
    icon: MessagesSquare,
  },
  {
    label: "Email",
    color: "var(--c-gold)",
    href: `mailto:${CONTACT_EMAIL}`,
    icon: Mail,
  },
];

/** The name's letters, up through the tiers and back. */
const NAME: Array<[string, string]> = [
  ["D", "#ff7a2b"],
  ["E", "#ffbe2e"],
  ["V", "#2fdc6c"],
  ["T", "#2fe0cd"],
  ["R", "#22d8ff"],
  ["A", "#4b86ff"],
  ["C", "#b061ff"],
  ["K", "#ff4f6d"],
];

const line = (color: string) => ({ "--line": color }) as CSSProperties;

function FooterLink({ href, children }: { href: string; children: ReactNode }) {
  return href.startsWith("http") ? (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="ft-link"
    >
      {children}
    </a>
  ) : (
    <Link href={href} className="ft-link">
      {children}
    </Link>
  );
}

/**
 * One column of footer links. On phones it folds behind a tappable heading,
 * so the footer is a few rows instead of two screens of links.
 */
function FooterGroup({
  title,
  label,
  color,
  children,
}: {
  title: string;
  label: string;
  color: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="ft-group" style={line(color)}>
      <h3>{title}</h3>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={id}
      >
        {title}
        <ChevronDown aria-hidden="true" />
      </button>
      <nav id={id} aria-label={label}>
        {children}
      </nav>
    </div>
  );
}

export default function Footer() {
  const pathname = usePathname();
  const { status } = useSession();

  if (FULL_SCREENS.has(pathname) || /^\/(dashboard|admin)(\/|$)/.test(pathname))
    return null;

  return (
    <footer className="site-footer" aria-label="Site footer">
      <h2 className="sr-only">DevTrack</h2>
      <div className="ft-name" aria-hidden="true">
        {NAME.map(([letter, color]) => (
          <span key={letter} style={{ color }}>
            {letter}
          </span>
        ))}
      </div>

      <div className="ft-cols">
        <FooterGroup title="Play" label="Product links" color="var(--c-green)">
          {PRODUCT_LINKS.map(({ label, href }) => (
            <FooterLink
              key={label}
              href={
                href === "/dashboard" && status !== "authenticated"
                  ? signInHref(href)
                  : href
              }
            >
              {label}
            </FooterLink>
          ))}
        </FooterGroup>

        <FooterGroup
          title="Community"
          label="Community links"
          color="var(--c-gold)"
        >
          {COMMUNITY_LINKS.map(({ label, href }) => (
            <FooterLink key={label} href={href}>
              {label}
            </FooterLink>
          ))}
        </FooterGroup>

        <FooterGroup title="Legal" label="Legal links" color="var(--c-cyan)">
          {LEGAL_LINKS.map(({ label, href }) => (
            <FooterLink key={label} href={href}>
              {label}
            </FooterLink>
          ))}
        </FooterGroup>

        <div className="ft-social">
          {SOCIAL_LINKS.map(({ label, href, color, icon: Icon }) => (
            <a
              key={label}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={label}
              className="nd-line"
              style={line(color)}
            >
              <Icon aria-hidden="true" />
            </a>
          ))}
        </div>
      </div>

      <div className="ft-small">
        <p>
          © {year} DevTrack. Open source, MIT License, self-hostable.
          {process.env.NEXT_PUBLIC_HOSTED_ON === "netlify" && (
            <>
              {" "}
              <a href="https://www.netlify.com">
                This site is powered by Netlify
              </a>
              .
            </>
          )}
        </p>
        <p>
          DevTrack is an independent open-source project and is not affiliated
          with, endorsed by or sponsored by GitHub, Inc. Stats are built from
          GitHub&apos;s public API; sign-in happens on github.com.
        </p>
      </div>
    </footer>
  );
}
