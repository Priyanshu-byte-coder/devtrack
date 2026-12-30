import Link from "@/components/Link";
import PixelSprite from "@/components/buddy/PixelSprite";
import type { LucideIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface MenuStrip {
  href: string;
  label: string;
  blurb?: string;
  icon: LucideIcon;
  /** Sets --stage-c, the strip's colour. */
  tone: string;
  active: boolean;
}

/**
 * The redesign's phone menu: every page is a wide strip of tape across the
 * screen, with Bit waiting below. Styles: `nd-strips` in new-design.css.
 */
export default function StripMenu({
  label,
  strips,
  onNavigate,
  children,
}: {
  label: string;
  strips: MenuStrip[];
  onNavigate: (e: MouseEvent<HTMLAnchorElement>, href: string) => void;
  /** The buttons under the strips. */
  children: ReactNode;
}) {
  return (
    <>
      <nav aria-label={label} className="nd-strips">
        <ul>
          {strips.map(({ href, label, blurb, icon: Icon, tone, active }, i) => (
            <li key={href} style={{ animationDelay: `${i * 45}ms` }}>
              <Link
                href={href}
                onClick={(e) => onNavigate(e, href)}
                aria-current={active ? "page" : undefined}
                className={cn(tone)}
              >
                <Icon aria-hidden="true" />
                <b>{label}</b>
                {blurb && <span>{blurb}</span>}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="nd-strips-foot">
        <div>{children}</div>
        <PixelSprite frame="idle" scale={7} />
      </div>
    </>
  );
}
