import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import PersonalityReport from "@/components/personality/PersonalityReport";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hq.titles");
  return { title: t("personality") };
}

export default async function PersonalityPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/");
  return <PersonalityReport />;
}
