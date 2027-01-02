import "server-only";
import { NextResponse } from "next/server";

/** An error for the admin to read. `errors` has a message per form field. */
export const fail = (
  error: string,
  status: number,
  errors?: Partial<Record<string, string>>
) => NextResponse.json({ error, errors }, { status });

/** A request's JSON object, or an empty one when it isn't that. */
export async function readBody(
  request: Request
): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  return body && typeof body === "object" ? { ...body } : {};
}
