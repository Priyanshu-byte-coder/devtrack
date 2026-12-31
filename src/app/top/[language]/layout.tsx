import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { findTopLanguage } from "@/lib/top-developers";

/** A real 404 for an unknown language: once loading.tsx is sent, it's too late. */
export default async function TopLanguageLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ language: string }>;
}) {
  if (!findTopLanguage((await params).language)) notFound();
  return children;
}
