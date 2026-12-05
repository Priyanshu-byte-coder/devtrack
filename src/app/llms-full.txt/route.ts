import { llmsFullTxt } from "@/lib/seo/llms";

/**
 * The full version of /llms.txt: every page, guide and answer in one fetch,
 * for AI crawlers that don't run JavaScript. Built once per deploy.
 */
export const dynamic = "force-static";

export function GET() {
  return new Response(llmsFullTxt(), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
