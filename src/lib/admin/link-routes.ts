import "server-only";
import { NextResponse } from "next/server";
import { createLink, setLinkArchived } from "./data";
import { LINK_CODE, parseLinkInput, type LinkField } from "./links";
import { withAdmin } from "./require-admin";
import { siteOrigin } from "./site-origin";

/** `errors` has a message per form field. */
const fail = (
  error: string,
  status: number,
  errors?: Partial<Record<LinkField, string>>
) => NextResponse.json({ error, errors }, { status });

/** POST /api/admin/links, with the fields of LinkInput as JSON. */
export const createLinkRoute = (request: Request): Promise<Response> =>
  withAdmin(async (admin) => {
    const body: unknown = await request.json().catch(() => null);
    const parsed = parseLinkInput(body, siteOrigin());
    if (!parsed.ok) return fail("Check the marked fields.", 400, parsed.errors);
    try {
      const result = await createLink(parsed.link, admin);
      if (!result.ok)
        return fail("This short code is already used.", 409, {
          code: "Already used, maybe by an archived link. Pick another.",
        });
      return NextResponse.json({ link: result.link }, { status: 201 });
    } catch (error) {
      console.error("[admin] Could not create a link:", error);
      return fail("Something went wrong. No link was created.", 500);
    }
  });

/** POST /api/admin/links/[code]/archive and /restore. No body. */
export function archiveLinkRoute(archived: boolean) {
  return (
    _request: Request,
    { params }: { params: Promise<{ code: string }> }
  ): Promise<Response> =>
    withAdmin(async (admin) => {
      const { code } = await params;
      try {
        const link = LINK_CODE.test(code)
          ? await setLinkArchived(code, archived, admin)
          : null;
        return link
          ? NextResponse.json({ link })
          : fail("This link doesn't exist.", 404);
      } catch (error) {
        console.error("[admin] Could not archive or restore a link:", error);
        return fail("Something went wrong. Nothing was changed.", 500);
      }
    });
}
