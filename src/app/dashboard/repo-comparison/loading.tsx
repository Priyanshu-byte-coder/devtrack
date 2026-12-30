import { getTranslations } from "next-intl/server";
import KartLoader from "@/components/kart/KartLoader";

export default async function Loading() {
  const t = await getTranslations("repoComparison.loading");
  return <KartLoader label={t("label")} />;
}
