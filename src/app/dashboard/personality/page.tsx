import type { Metadata } from "next";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import PersonalityReport from "@/components/personality/PersonalityReport";

export const metadata: Metadata = { title: "Code personality" };

export default async function PersonalityPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/");
  return <PersonalityReport />;
}
