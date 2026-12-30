import { useTranslations } from "next-intl";
import KartLoader from "@/components/kart/KartLoader";

export default function Loading() {
  const t = useTranslations("hq");
  return <KartLoader label={t("loading")} />;
}
