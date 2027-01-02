import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import RepoHealthExplorer from "@/components/repo-health/RepoHealthExplorer";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hq.titles");
  return { title: t("repoHealth"), description: t("repoHealthDescription") };
}

export default async function RepoHealthPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/");
  return <RepoHealthExplorer />;
}
