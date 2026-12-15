# Husky Troubleshooting

DevTrack uses [Husky](https://typicode.github.io/husky/) v9 to run a Git hook before each commit. This guide covers the problems contributors hit most often.

## What the hook does

There is one hook, `.husky/pre-commit`. It runs:

```bash
pnpm exec lint-staged
```

[lint-staged](https://github.com/lint-staged/lint-staged) (configured in `package.json`) runs only on the files you staged:

| Files               | Commands                                |
| ------------------- | --------------------------------------- |
| `*.{js,jsx,ts,tsx}` | `eslint --fix`, then `prettier --write` |
| `*.{json,css,md}`   | `prettier --write`                      |

Fixes are applied to your files and added to the commit. The commit fails only when ESLint or Prettier hits an error it can't fix, such as a lint rule violation or a syntax error.

There is no pre-push hook. Type-check and tests run in CI, so run them yourself before pushing:

```bash
pnpm run type-check
pnpm test
```

Husky is installed by the `prepare` script (`husky`), which runs on `pnpm install`. It points Git's `core.hooksPath` at `.husky/_`.

## Common errors

### `husky - pre-commit script failed (code 1)`

ESLint or Prettier found an error it can't fix automatically. The output above this line names the file and the rule or syntax error. To see all lint errors:

```bash
pnpm run lint
```

Fix them, stage the files again and commit.

### `husky - command not found in PATH=...`

`pnpm` or a dependency isn't available to the hook. Make sure dependencies are installed and pnpm is on your PATH:

```bash
corepack enable
corepack prepare pnpm@11.13.1 --activate
pnpm install
```

If you commit from a GUI client (VS Code, GitHub Desktop), it may not see the PATH from your shell profile. Restart the client after installing, or commit from a terminal.

### The hook doesn't run at all

Check that Git points at Husky's hook folder:

```bash
git config core.hooksPath
```

It should print `.husky/_`. If it doesn't, reinstall the hooks:

```bash
pnpm run prepare
```

Also check that `HUSKY` isn't set to `0` in your environment; that disables all hooks.

### `\r: command not found` or `bad interpreter` (Windows)

The hook file has CRLF line endings. The repo's `.gitattributes` forces LF on checkout, so deleting the file and checking it out again fixes it:

```bash
rm .husky/pre-commit
git checkout -- .husky/pre-commit
```

If it keeps happening, set `git config core.autocrlf input` for this repo.

### `pnpm: command not found` in Git Bash (Windows)

Run `corepack enable` from a terminal opened as administrator, then open a new Git Bash window. Or commit from PowerShell.

## Full reset

If nothing else works:

```bash
rm -rf node_modules
pnpm install
pnpm run prepare
git config core.hooksPath   # should print .husky/_
```

On Windows PowerShell, use `Remove-Item -Recurse -Force node_modules` for the first line.

## Skipping the hook

`git commit --no-verify` skips the hook. Use it only when the hook itself is broken, and run `pnpm run lint` before pushing: CI runs the same checks and will fail the PR otherwise.

## Still stuck?

- [CONTRIBUTING.md](../CONTRIBUTING.md) and [DEVELOPMENT.md](../DEVELOPMENT.md) cover setup.
- Ask in [GitHub Discussions](https://github.com/Priyanshu-byte-coder/devtrack/discussions) or the [DevTrack Discord](https://discord.gg/zpWbS2Aajs).
