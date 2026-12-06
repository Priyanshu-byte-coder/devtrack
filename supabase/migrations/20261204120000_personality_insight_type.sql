-- The baseline only allowed 'weekly_summary', 'pattern' and 'recommendation'
-- in ai_insights.insight_type, so /api/personality's upsert of its report
-- (insight_type 'personality') failed the CHECK and nothing was cached: every
-- visit regenerated the report with Groq and spent the 5-per-hour limit.
-- Allow 'personality'. test/ai-insights-type-constraint.test.ts keeps this
-- list in step with the types the app stores. Safe to run more than once.
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.ai_insights'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%insight_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.ai_insights DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.ai_insights
  ADD CONSTRAINT ai_insights_insight_type_check
  CHECK (insight_type IN ('weekly_summary', 'pattern', 'recommendation', 'personality'));
