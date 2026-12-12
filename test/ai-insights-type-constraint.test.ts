import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every insight_type the app stores in ai_insights: the three AI Insights
 * types (src/app/api/ai-insights/route.ts) and the personality report
 * (src/app/api/personality/route.ts).
 */
const STORED_INSIGHT_TYPES = [
  "weekly_summary",
  "pattern",
  "recommendation",
  "personality",
];

/** The allowed values in the most recent ai_insights.insight_type CHECK. */
function allowedInsightTypesInSchema(): string[] {
  const dir = join(__dirname, "..", "supabase", "migrations");
  let allowed: string[] = [];
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    const sql = readFileSync(join(dir, file), "utf8");
    for (const match of sql.matchAll(/insight_type\s+IN\s*\(([^)]*)\)/gi)) {
      allowed = [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    }
  }
  return allowed;
}

describe("ai_insights.insight_type constraint", () => {
  it("allows every insight type the app stores", () => {
    // A new insight type also needs a migration widening this CHECK, or its
    // upsert is rejected and the result is never cached.
    const allowed = allowedInsightTypesInSchema();
    for (const type of STORED_INSIGHT_TYPES) expect(allowed).toContain(type);
  });
});
