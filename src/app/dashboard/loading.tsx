import { useTranslations } from "next-intl";
import RunLoader from "@/components/run/RunLoader";

export default function Loading() {
  const t = useTranslations("hq");
  return <RunLoader label={t("loading")} />;
}
