import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import CareerIntelligence from "@/components/career-intelligence/CareerIntelligence";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hq.titles");
  return { title: t("career") };
}

export default async function CareerIntelligencePage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/");
  return <CareerIntelligence />;
}
