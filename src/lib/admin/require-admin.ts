import "server-only";
import { notFound } from "next/navigation";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "@/lib/server-session";
import { isAdminId } from "./access";

export interface Admin {
  githubId: string;
  login: string;
}

async function currentAdmin(): Promise<Admin | null> {
  const session = await getServerSession(authOptions);
  if (!isAdminId(session?.githubId)) return null;
  return { githubId: session.githubId, login: session.githubLogin ?? "" };
}

/**
 * First line of every page under /admin. The proxy checks too, but a layout
 * or proxy check alone doesn't protect a page's data.
 */
export async function requireAdminPage(): Promise<Admin> {
  return (await currentAdmin()) ?? notFound();
}

/**
 * Runs an /api/admin handler for admins only. Everyone else gets a 404, like
 * any address that doesn't exist. The proxy does not guard these routes.
 */
export async function withAdmin(
  handler: (admin: Admin) => Promise<Response>
): Promise<Response> {
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return handler(admin);
}
