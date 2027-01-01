import { getTranslations } from "next-intl/server";
import RunLoader from "@/components/run/RunLoader";

export default async function Loading() {
  const t = await getTranslations("repoComparison.loading");
  return <RunLoader label={t("label")} />;
}
