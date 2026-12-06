# AI evals

Checks that AI features follow their own prompt rules.

```bash
pnpm eval:ai                                                # offline, no API key
AI_EVAL_LIVE=1 ANTHROPIC_API_KEY=... GROQ_API_KEY=... pnpm eval:ai   # also grades the real models
```

`weekly-summary/`:

- `cases.ts`: developer profiles, including empty, new and hostile ones.
- `checks.ts`: grader for sentence count, markdown, voice, numbers and quoted repository names.
- `checks.test.ts`: proves the grader passes good text and flags bad text.
- `pipeline.test.ts`: the request sent to the model and handling of unusable replies, with the SDK mocked.
- `live.test.ts`: grades real model output. Skipped unless `AI_EVAL_LIVE=1`.

`ai-mentor/` and `personality/`:

- Same structure for the Groq-powered `/api/ai-insights` and `/api/personality` pipelines (`cases.ts`, `checks.ts`, `checks.test.ts`, `pipeline.test.ts`, `live.test.ts`).
- Offline pipeline tests also verify `activeDays90d` alignment, newline sanitization against hostile repository names, and graceful fallback when `checkAiQuota` denies.

Limits: the graders cannot tell whether a supported number is attached to the right metric.
