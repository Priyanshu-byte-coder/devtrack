import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { findTopCountry } from "@/lib/top-developers";

/** A real 404 for an unknown country: once loading.tsx is sent, it's too late. */
export default async function TopCountryLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ country: string }>;
}) {
  if (!findTopCountry((await params).country)) notFound();
  return children;
}
