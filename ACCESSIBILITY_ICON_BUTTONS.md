# Icon-Only Button Accessibility (Issue #2249)

## Summary

Audited every icon-only button in DevTrack for missing accessible names (`aria-label` / `aria-labelledby`), per [GitHub Issue #2249](https://github.com/Priyanshu-byte-coder/devtrack/issues/2249) (WCAG 2.1 Level A, 1.1.1 Non-text Content).

## Finding

**No source code changes were needed.** All icon-only buttons already have descriptive `aria-label` attributes that describe the button's action (not the icon's appearance). Examples:

| Component                   | `aria-label`                                                  |
| --------------------------- | ------------------------------------------------------------- |
| `BackToTopButton`           | `"Back to top"`                                               |
| `ThemeToggle` (compact)     | `"Choose theme"`                                              |
| `NotificationBell`          | `"Notifications"`                                             |
| `Buddy` peek / close / main | `"Bring back Bit"`, `"Close"`, `"Bit, the DevTrack guide..."` |
| `CopyLinkButton`            | `"Copy profile link"`                                         |
| `KeyboardShortcuts`         | `"Show keyboard shortcuts"`                                   |

Decorative icons are marked `aria-hidden="true"`.

## What was added

One regression test file to lock in this behavior:

- `test/components/IconButtonAccessibility.test.tsx` — 6 tests verifying icon-only buttons announce accessible names and that existing functionality (scroll-to-top, theme toggle open/close, bell open/close) is unchanged.

## Files changed

- Added: `test/components/IconButtonAccessibility.test.tsx`
- Modified: none (no production source files were changed)

## How to verify

```bash
pnpm run lint          # ESLint
pnpm run type-check    # TypeScript
pnpm test              # Vitest (includes the new accessibility tests)
```

Or run just the new test:

```bash
pnpm vitest run test/components/IconButtonAccessibility.test.tsx
```
