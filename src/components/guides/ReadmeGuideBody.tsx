"use client";

import { useSession } from "next-auth/react";
import { findGuide } from "@/content/guides";

export default function ReadmeGuideBody() {
  const { data: session } = useSession();
  const guide = findGuide("github-stats-readme");

  if (!guide) return null;

  return <>{guide.body({ login: session?.githubLogin ?? null })}</>;
}
