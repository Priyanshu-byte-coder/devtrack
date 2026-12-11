import { llmsTxt } from "@/lib/seo/llms";

/**
 * A plain-text index of the site for AI assistants, generated from the same
 * data as the pages (see lib/seo/llms.ts). Built once per deploy.
 */
export const dynamic = "force-static";

export function GET() {
  return new Response(llmsTxt(), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
