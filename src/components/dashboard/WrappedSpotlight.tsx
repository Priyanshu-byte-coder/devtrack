import { useTranslations } from "next-intl";
import Link from "@/components/Link";

/** A strip of tape across the page that opens Year in Code (Wrapped). */
export default function WrappedSpotlight() {
  const t = useTranslations("hq.wrapped");
  const year = String(new Date().getFullYear());
  return (
    <Link href="/wrapped" className="hq-tape nd-bleed">
      <span>{t("ready", { year })}</span>
      <b>{t("play")}</b>
    </Link>
  );
}
