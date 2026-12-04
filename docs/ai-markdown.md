# Rendering AI-generated text

DevTrack's AI features return text written by a language model. Models often answer in Markdown
(`## headings`, `**bold**`, `- lists`), and some prompts ask for it. This page explains how that text
is displayed, why it is done this way, and how to reuse it in other AI features.

---

## The problem it fixes

Project Tutor's analyze prompt asks the model to _"format your response with clear headings using
markdown"_ (`src/app/api/project-tutor/route.ts`). The client used to put the reply in a plain
`whitespace-pre-wrap` div, so users saw the raw markers instead of formatted text:

```text
## 1. Project Summary
Built with **Next.js** and Supabase.
- Auth with NextAuth
```

The server was producing Markdown, but the client had nothing to render it.

---

## The fix

`src/components/AiMarkdown.tsx` turns a Markdown string into sanitized, theme-styled React elements.
Project Tutor uses it for the overview and for the tutor's chat replies:

```tsx
import AiMarkdown from "@/components/AiMarkdown";

<AiMarkdown text={analysis} className="text-sm leading-relaxed" />;
```

The user's own chat messages are **not** passed through it. What a person types is shown exactly as
typed.

---

## Why this approach

| Decision                                                       | Reason                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Render on the client, keep the prompt as it is                 | Headings and lists make a five-part analysis easier to read, and models don't always follow format instructions anyway. The display has to handle Markdown either way.                                                                                           |
| `react-markdown` + `rehype-sanitize`                           | Already dependencies, and already used together in `MarkdownBio.tsx`. No new package and no new pattern to review.                                                                                                                                               |
| No `dangerouslySetInnerHTML`                                   | `react-markdown` builds React elements, which React escapes, so the reply is never injected as an HTML string.                                                                                                                                                   |
| An allow-list of elements                                      | Model output is **untrusted**: it is partly built from a repository README that anyone can write. Only `p`, `br`, `strong`, `em`, headings, lists, `blockquote`, `code`, `pre`, `hr` and `a` render. An allow-list is safer than trying to block every bad case. |
| `unwrapDisallowed`                                             | Elements outside the list are removed but their text is kept, so a stray tag doesn't delete a sentence. Images have no text, so they are dropped and **no URL chosen by the model is ever loaded**.                                                              |
| Headings demoted to `h3`/`h4`                                  | The page already has its `h1`. Keeping the outline valid helps screen-reader users, who navigate by heading level.                                                                                                                                               |
| Ordered lists keep `start`                                     | A list the model continues at `3.` must not restart at 1.                                                                                                                                                                                                        |
| Links: `target="_blank"`, `rel="noopener noreferrer nofollow"` | Keeps the user on DevTrack, stops the opened page controlling this tab, doesn't leak the referrer, and doesn't vouch for links a model invented. `javascript:` URLs are removed.                                                                                 |
| Theme variables, `font-pixel` only on headings, no `rounded-*` | Follows the arcade design system in `CONTRIBUTING.md`, so every theme works.                                                                                                                                                                                     |

### Not supported

GitHub-style tables and strikethrough need `remark-gfm`, which is not installed. Their text still shows,
just without table formatting. Add the plugin only if a feature truly needs tables.

---

## How it helps

- **Users** get a readable overview and readable tutor replies instead of symbols.
- **Security:** one sanitized component for AI text, instead of each feature choosing its own way to
  display untrusted output.
- **Reuse:** AI Mentor, the personality report or the AI resume can use the same component if they
  start returning Markdown.

---

## Tests

- `test/components/AiMarkdown.test.tsx`: headings, emphasis, code, lists and `start`; raw HTML,
  `javascript:` links and images are never rendered; plain text such as `2 * 3 = 6, in my_repo.` is
  left unchanged.
- `test/components/ProjectTutorClient.test.tsx`: the overview shows a real heading, bold text and list
  items with no `##`/`**`; a tutor reply is formatted while the user's own `**text**` stays literal.

```bash
pnpm vitest run test/components/AiMarkdown.test.tsx test/components/ProjectTutorClient.test.tsx
```
