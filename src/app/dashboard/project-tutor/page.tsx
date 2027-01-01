import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import ProjectTutorClient from "@/components/ProjectTutorClient";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("projectTutor");
  return { title: t("title") };
}

export default async function ProjectTutorPage() {
  const session = await getServerSession(authOptions);
  if (!session)
    redirect("/api/auth/signin/github?callbackUrl=/dashboard/project-tutor");

  return <ProjectTutorClient />;
}
