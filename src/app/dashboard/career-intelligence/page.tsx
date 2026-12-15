import type { Metadata } from "next";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import CareerIntelligence from "@/components/career-intelligence/CareerIntelligence";

export const metadata: Metadata = { title: "Career intelligence" };

export default async function CareerIntelligencePage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/");
  return <CareerIntelligence />;
}
