# Contributing to DevHub

Thanks for your interest in improving DevHub! This is a small, personal open-source project, so contributions are handled on a best-effort basis — but bug reports, ideas, and pull requests are all welcome.

## Licensing of contributions

DevHub is licensed under **GPL-3.0-only**. By submitting a contribution, you agree that it will be licensed under the same terms.

## Development setup

You'll need **Node.js 18+** and npm, on **Windows** (DevHub depends on Windows-specific features).

```bash
npm install     # installs deps; postinstall rebuilds better-sqlite3 for Electron
npm run dev     # start the app in development
```

Useful scripts:

| Command | What it does |
| ------- | ------------ |
| `npm run typecheck` | TypeScript type-check (no emit) |
| `npm test` | Run the Vitest suite |
| `npm run build` | Type-check + bundle into `out/` |
| `npm run dist` | Build a Windows x64 NSIS installer into `dist/` |

> `better-sqlite3` is a native module rebuilt against Electron's ABI. After changing Node or Electron versions, re-run `npm install`.

## Before you open a pull request

1. **Branch** off `main` (e.g. `feature/short-description` or `fix/short-description`). Don't commit directly to `main`.
2. **Keep it focused** — one logical change per PR is much easier to review.
3. **Type-check and test:** make sure `npm run typecheck` and `npm test` both pass.
4. **Match the surrounding code** — follow the existing TypeScript style, naming, and structure in the files you touch.

## Commit messages

This repo uses short, prefixed, imperative commit subjects. Common prefixes:

- `feature:` — new functionality
- `fix:` — bug fix
- `polish:` — UI/UX or visual refinement
- `refactor:` — internal restructuring with no behavior change

Example: `fix: prevent crash when importing a backup with malformed JSON`

## Pull request process

- Describe **what** changed and **why**. Link any related issue.
- Note how you tested the change (manual steps and/or automated tests).
- Be responsive to review feedback; maintainers may request changes before merging.

## Reporting bugs and requesting features

Use the GitHub **issue templates**. For anything security-sensitive, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

Please also follow our [Code of Conduct](CODE_OF_CONDUCT.md).
