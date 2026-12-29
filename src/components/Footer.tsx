"use client";

import Link from "@/components/Link";
import { DISCORD_INVITE_URL } from "@/lib/community-links";
import { usePathname } from "next/navigation";
import { useSession, signIn } from "next-auth/react";
import { useId, useState } from "react";
import {
  ChevronDown,
  Github,
  Linkedin,
  Mail,
  ExternalLink,
} from "lucide-react";
import s from "@/components/shell/site/site.module.css";

const year = new Date().getFullYear();

const PRODUCT_LINKS = [
  { label: "Leaderboard", href: "/leaderboard" },
  { label: "Compare developers", href: "/compare" },
  { label: "Top developers", href: "/top" },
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

const SOCIAL_LINKS = [
  {
    label: "GitHub",
    href: "https://github.com/Priyanshu-byte-coder",
    icon: Github,
  },
  {
    label: "LinkedIn",
    href: "https://www.linkedin.com/in/priyanshu-doshi-21a54230a/",
    icon: Linkedin,
  },
  {
    label: "Email",
    href: "mailto:doshipriyanshu3@gmail.com",
    icon: Mail,
  },
  {
    label: "Portfolio",
    href: "https://portfolio-eta-gilt-84.vercel.app/",
    icon: ExternalLink,
  },
];

function FooterLink({
  href,
  children,
  external = false,
  onClick,
}: {
  href?: string;
  children: React.ReactNode;
  external?: boolean;
  onClick?: () => void;
}) {
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={s.link}>
        {children}
      </button>
    );
  }

  if (external && href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={s.link}
      >
        {children}
      </a>
    );
  }

  return (
    <Link href={href || "#"} className={s.link}>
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
  children,
}: {
  title: string;
  label: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={s.group}>
      <h3 className={`${s.groupTitle} ${s.groupHeading}`}>{title}</h3>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={id}
        className={s.groupToggle}
      >
        <span className={s.groupTitle}>{title}</span>
        <ChevronDown aria-hidden="true" className={s.chev} />
      </button>
      <nav
        id={id}
        aria-label={label}
        className={s.links}
        data-closed={open ? undefined : ""}
      >
        {children}
      </nav>
    </div>
  );
}

/** The footer of every public page, night in every theme. */
export default function Footer() {
  const pathname = usePathname();
  const { status } = useSession();
  const isAuthenticated = status === "authenticated";

  if (pathname === "/wrapped" || pathname.startsWith("/dashboard")) return null;

  return (
    <footer className={`site-footer ${s.footer}`} aria-label="Site footer">
      <div className={s.footInner}>
        <div className={s.footGrid}>
          <div className={s.brandCol}>
            <p className={s.pitchKicker}>Open source · MIT licensed</p>
            <h2 className={s.pitch}>Your code has a high score.</h2>
            <p className={s.pitchLead}>
              Streaks, XP, tiers and a global leaderboard, built from the GitHub
              activity you already have.
            </p>

            <div className={s.social}>
              {SOCIAL_LINKS.map(({ label, href, icon: Icon }) => (
                <a
                  key={label}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={label}
                  className={s.socialLink}
                >
                  <Icon className={s.icon} aria-hidden="true" />
                </a>
              ))}
            </div>
          </div>

          <FooterGroup title="Play" label="Product links">
            {PRODUCT_LINKS.map(({ label, href }) => {
              if (label === "Dashboard" && !isAuthenticated) {
                return (
                  <FooterLink
                    key={label}
                    onClick={() =>
                      signIn("github", { callbackUrl: "/dashboard" })
                    }
                  >
                    {label}
                  </FooterLink>
                );
              }
              return (
                <FooterLink key={label} href={href}>
                  {label}
                </FooterLink>
              );
            })}
          </FooterGroup>

          <FooterGroup title="Community" label="Community links">
            {COMMUNITY_LINKS.map(({ label, href }) => (
              <FooterLink
                key={label}
                href={href}
                external={href.startsWith("http")}
              >
                {label}
              </FooterLink>
            ))}
          </FooterGroup>

          <FooterGroup title="Legal" label="Legal links">
            {LEGAL_LINKS.map(({ label, href }) => (
              <FooterLink key={label} href={href}>
                {label}
              </FooterLink>
            ))}
          </FooterGroup>
        </div>

        <div className={s.legal}>
          <p>© {year} DevTrack. Built for open-source contributors.</p>
          <p>
            MIT License · Self-hostable
            {process.env.NEXT_PUBLIC_HOSTED_ON === "netlify" && (
              <>
                {" · "}
                <a href="https://www.netlify.com">
                  This site is powered by Netlify
                </a>
              </>
            )}
          </p>
        </div>
        <p className={s.disclaimer}>
          DevTrack is an independent open-source project and is not affiliated
          with, endorsed by or sponsored by GitHub, Inc. Stats are built from
          GitHub&apos;s public API; sign-in happens on github.com.
        </p>
      </div>

      <div aria-hidden="true" className={s.floor}>
        DevTrack
      </div>
    </footer>
  );
}
