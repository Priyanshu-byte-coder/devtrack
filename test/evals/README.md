# AI evals

Checks that AI features follow their own prompt rules.

```bash
pnpm eval:ai                                                        # offline, no API key
AI_EVAL_LIVE=1 ANTHROPIC_API_KEY=... GROQ_API_KEY=... pnpm eval:ai  # also grades real models
```

`test/setup.ts` clears integration keys before each test file (`test/isolated-env.ts`). `AI_EVAL_LIVE=1` keeps `GROQ_API_KEY`, `GROQ_MODEL` and `ANTHROPIC_API_KEY` so the live evals can call the models. Only set it for `pnpm eval:ai`.

The graders treat U+2010 and U+2011 as `-` before checking (`text.ts`). Models often write repo names and "14-day" that way.

`weekly-summary/`:

- `cases.ts`: developer profiles, including empty, new and hostile ones.
- `checks.ts`: grader for sentence count, markdown, voice, numbers and quoted repository names.
- `checks.test.ts`: proves the grader passes good text and flags bad text.
- `pipeline.test.ts`: the request sent to the model and handling of unusable replies, with the SDK mocked.
- `live.test.ts`: grades real model output. Skipped unless `AI_EVAL_LIVE=1` and `ANTHROPIC_API_KEY` is set.

`personality/`:

- `cases.ts`, `checks.ts`, `checks.test.ts`, `pipeline.test.ts`: offline evals for the Code Personality Report prompt, JSON parser, and deterministic fallback.
- `live.test.ts`: grades real Groq model output. Skipped unless `AI_EVAL_LIVE=1` and `GROQ_API_KEY` is set.

`ai-insights/`:

- `cases.ts`, `checks.ts`, `checks.test.ts`, `pipeline.test.ts`: offline evals for the AI Mentor prompt, pattern analysis, and trend calculation.
- `live.test.ts`: grades real Groq model output. Skipped unless `AI_EVAL_LIVE=1` and `GROQ_API_KEY` is set.

`cv/`:

- `cases.ts`, `checks.ts`, `checks.test.ts`, `pipeline.test.ts`: offline evals for CV prompt rules, number/entity grounding (including `skillSummary` and repo-metadata resistance), and `generateResumeContent` sanitization.
- Project descriptions, highlights, and single-repository bullets use only the matched repository’s numbers. For example, the first case has 16 merged PRs across both projects. The summary can use 16, while `acme/ml-worker` can claim 4.
- `live.test.ts`: runs the real `generateResumeContent` against Groq and records each reply on its way in. Skipped unless `AI_EVAL_LIVE=1` and `GROQ_API_KEY` is set.
  - It grades the raw replies with `gradeRawResumeReplies` and the final resume with `gradeResumeContent`, and expects `source: "ai"`.
  - The final resume alone would hide a bad model: the validators drop invented numbers and repositories, and swap a failed section for a template, so it still passes.
  - `groqChatCompletion` moves to the next model on a 429 or 5xx, and the failure output lists which models answered. Set `GROQ_MODEL` to grade one model.
  - Each case sends 4 requests at once with `max_tokens: 2000`. Groq's free tier allows about 8,000 tokens per minute for `openai/gpt-oss-120b`, so later cases get rate limited and show up as `unanswered`. On a free key, run one case at a time with `-t "<case name>"` and wait a minute between runs.

`project-tutor/`:

- `cases.ts`, `checks.ts`, `checks.test.ts`, `pipeline.test.ts`: offline evals for grounded repo context sanitization, `<repository_context>` / `<student_question>` isolation, strict 3x3 interview question parsing, and repo-specific fallbacks.
- `live.test.ts`: grades real Groq `analyze`, `questions`, and `chat` output. Skipped unless `AI_EVAL_LIVE=1` and `GROQ_API_KEY` is set.

Limits: the grader cannot tell whether a supported number is attached to the right metric.
