# Contributing to contractcheck

Thank you for your interest in contributing to `contractcheck`!

## Development Setup

1. Ensure Node.js `>= 20.11.0` is installed.
2. Run:

```bash
npm install
npx playwright install chromium
npm run typecheck
npm run typecheck:tests
npm run build
npm test
```

## Adding a Feature or Fix

- **Spec matching and schema validation:** OpenAPI parsing and path matching live in `src/openapi.ts`; the schema subset validator lives in `src/schema.ts`. Unsupported keywords are ignored deliberately: document the subset in the README when it changes.
- **Traffic formats and checks:** HAR and native traffic parsing live in `src/traffic.ts`; the violation rules live in `src/check.ts`. Keep violation deduplication intact.
- **Recorder:** `src/record.ts` drives Chromium; changes there need the Playwright browser installed locally.
- **Docs site:** update `docs/index.html` when behaviour changes; keep version strings and install commands in sync with `package.json` and the published npm release.
- **Style:** never use em dashes (`U+2014`) in prose, comments, or documentation. Always run `npm run typecheck`, `npm run build`, and `npm test` before opening a PR.
