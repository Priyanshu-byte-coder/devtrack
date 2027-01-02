import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { isCanonicalHost } from "@/lib/canonical-host";
import { isProductionDeploy } from "@/lib/deploy-env";
import { getServerSession } from "@/lib/server-session";
import { signInHref } from "@/lib/sign-in-href";
import { isAdminId, isFreshAdmin } from "./access";

export interface Admin {
  githubId: string;
  login: string;
}

/** Old deploys stay reachable on their own address, with the admins of then. */
async function onOwnAddress(): Promise<boolean> {
  if (!isProductionDeploy()) return true;
  const host = (await headers()).get("host");
  if (isCanonicalHost(host)) return true;
  console.warn("[admin] Refused on another address:", host);
  return false;
}

/**
 * First line of every page under /admin. The proxy checks too, but a layout
 * or proxy check alone doesn't protect a page's data.
 */
export async function requireAdminPage(): Promise<Admin> {
  if (!(await onOwnAddress())) notFound();
  const session = await getServerSession(authOptions);
  if (session && !isAdminId(session.githubId)) notFound();
  // The proxy normally does this first, and keeps the full address.
  if (!isFreshAdmin(session)) redirect(signInHref("/admin"));
  return { githubId: session.githubId, login: session.githubLogin ?? "" };
}

const nothingHere = () =>
  NextResponse.json({ error: "Not found" }, { status: 404 });

/**
 * Runs an /api/admin handler for admins only. Everyone else gets a 404, like
 * any address that doesn't exist. The proxy does not guard these routes.
 */
export async function withAdmin(
  handler: (admin: Admin) => Promise<Response>
): Promise<Response> {
  if (!(await onOwnAddress())) return nothingHere();
  const session = await getServerSession(authOptions);
  if (!isAdminId(session?.githubId)) return nothingHere();
  if (!isFreshAdmin(session))
    return NextResponse.json(
      { error: "Sign in again to continue", code: "sign_in_again" },
      { status: 401 }
    );
  return handler({
    githubId: session.githubId,
    login: session.githubLogin ?? "",
  });
}
