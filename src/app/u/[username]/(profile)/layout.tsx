import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getProfileForPage } from "@/lib/public-profile-cache";

/**
 * Returns a real 404 for a missing profile. loading.tsx starts the stream, so
 * by the time the page calls notFound() a 200 has already been sent; a layout
 * renders before that. The page reuses this lookup through React's cache().
 *
 * It sits in a route group so shared goals, which stay available when the
 * profile is private, don't go through this check.
 */
export default async function ProfileLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  // A failed lookup is not a missing profile: the page handles that case.
  const lookup = await getProfileForPage(username).catch(() => undefined);
  if (lookup === null) notFound();

  return children;
}
