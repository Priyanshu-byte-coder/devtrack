# AI evals

Checks that AI features follow their own prompt rules.

```bash
pnpm eval:ai                                   # offline, no API key
AI_EVAL_LIVE=1 ANTHROPIC_API_KEY=... pnpm eval:ai   # also grades the real model
```

`weekly-summary/`:

- `cases.ts`: developer profiles, including empty, new and hostile ones.
- `checks.ts`: grader for sentence count, markdown, voice, numbers and quoted repository names.
- `checks.test.ts`: proves the grader passes good text and flags bad text.
- `pipeline.test.ts`: the request sent to the model and handling of unusable replies, with the SDK mocked.
- `live.test.ts`: grades real model output. Skipped unless `AI_EVAL_LIVE=1`.

Limits: the grader cannot tell whether a supported number is attached to the right metric.

`personality/`:

- `cases.ts`: developer profiles covering working styles, zero-PR accounts, digits in repo names, and prompt-injection repo names.
- `checks.ts`: grader for raw JSON compliance, archetype length, description sentences, second-person voice, strengths count, markdown, and supported numbers.
- `checks.test.ts`: proves the grader passes valid AI/fallback reports and flags violations.
- `pipeline.test.ts`: verifies prompt dimension/metric injection and `readGroqReply` + `parsePersonalityAiReport` error handling with Groq mocked.
- `live.test.ts`: grades real Groq model output when `AI_EVAL_LIVE=1` and `GROQ_API_KEY` are set.
