<p align="center">
  <img src="./assets/social-preview.svg" alt="contractcheck by Logismiko Labs: OpenAPI contract checks from real browser traffic" width="100%" />
</p>

# contractcheck

> API contract checks driven by real browser traffic: record responses, match them against an OpenAPI 3.x spec, flag undocumented endpoints, undeclared status codes and schema drift.

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-7.0-3178C6?logo=typescript&logoColor=white" alt="TypeScript 7.0" />
  <img src="https://img.shields.io/badge/Playwright-1.66-2EAD33?logo=playwright&logoColor=white" alt="Playwright 1.66" />
  <img src="https://img.shields.io/badge/Rules-3-0D9488" alt="3 violation rules" />
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A520-339933?logo=node.js&logoColor=white" alt="Node.js >= 20" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-0D9488" alt="License: MIT" /></a>
  <a href="https://github.com/logismikolabs"><img src="https://img.shields.io/badge/by-Logismiko_Labs-0B1220?logo=github&logoColor=2DD4BF" alt="by Logismiko Labs" /></a>
  <a href="https://github.com/logismikolabs/contractcheck/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/logismikolabs/contractcheck/ci.yml?branch=main" alt="CI" /></a>
  <a href="https://www.npmjs.com/package/@logismikolabs/contractcheck"><img src="https://img.shields.io/npm/v/@logismikolabs/contractcheck?label=npm" alt="npm version" /></a>
  <a href="https://github.com/logismikolabs/contractcheck/releases"><img src="https://img.shields.io/github/v/release/logismikolabs/contractcheck" alt="Latest release" /></a>
</p>

<p align="center">
  <a href="https://logismikolabs.github.io/contractcheck/"><img src="https://img.shields.io/badge/Documentation-334155?style=for-the-badge" alt="Documentation" /></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/Quick_Start-0F766E?style=for-the-badge" alt="Quick Start" /></a>
  <a href="#schema-subset"><img src="https://img.shields.io/badge/Schema_Subset-334155?style=for-the-badge" alt="Schema Subset" /></a>
  <a href="#library"><img src="https://img.shields.io/badge/Library-334155?style=for-the-badge" alt="Library" /></a>
</p>

`contractcheck` is a TypeScript CLI and library that checks what your API actually returns against what your OpenAPI document says it returns. Record traffic from a real browser session with the `record` command (or export a HAR file from any browser's developer tools), then run `check` against your spec in CI. It validates path templates, declared status codes, and JSON response bodies against the schema subset OpenAPI uses most.

## What it checks

| Rule | Meaning |
| --- | --- |
| `undocumented-endpoint` | The recorded method and path match no operation in the spec |
| `undocumented-status` | The operation exists but the response status code is not declared (including `2XX` ranges and `default`) |
| `response-schema` | The JSON response body violates the response schema, or is not valid JSON when a schema is expected |

Violations are de-duplicated by rule, method, path, status and message so a repeated request does not flood the report.

## Installation

Install from npm (Playwright comes from the npm registry), then install Chromium once for `record`:

```bash
npm install -D @logismikolabs/contractcheck
npx playwright install chromium
```

Or run it without installing it first:

```bash
npx @logismikolabs/contractcheck --help
```

Or run directly from source:

```bash
git clone https://github.com/logismikolabs/contractcheck.git
cd contractcheck
npm install
npx playwright install chromium
npm run build
node dist/cli.js --help
```

The package publishes a `contractcheck` bin when installed. `record` uses Playwright's Chromium; `check` needs no browser.

## GitHub Actions

```yaml
- uses: logismikolabs/contractcheck@v0.1.0
  with:
    args: check --spec openapi.yaml --traffic traffic.json --report contractcheck-report.md
```

`args` is passed straight to the `contractcheck` CLI, and `version` selects the npm release to run (default `latest`). Record traffic outside CI, or set `install-chromium: 'true'` to use `record` in a workflow.

## Quick start

Record traffic from pages you care about:

```bash
contractcheck record https://app.example.com/checkout \
  --header "Authorization: Bearer $TOKEN" \
  --out traffic.json
```

Check it against the spec:

```bash
contractcheck check \
  --spec openapi.yaml \
  --traffic traffic.json \
  --ignore '^/health$' \
  --report contractcheck-report.md
```

Or use a HAR file exported from browser devtools in place of `traffic.json`. Both HAR 1.2 (`log.entries`) and contractcheck's own `{ "version": 1, "entries": [...] }` format are accepted; JSON response bodies are extracted from either.

The command exits `1` when violations exist, `0` when the traffic matches, and `2` on usage or file errors. `--fail-on warning` or `--fail-on info` tightens the gate if you add warning-level rules later.

## How matching works

1. The request URL is reduced to its pathname (query string and hash are ignored) and normalised (trailing slash removed).
2. Every `paths` template in the spec is tested segment by segment; `{param}` matches any single non-empty segment. Exact templates are preferred over templated ones, and fewer parameters wins between templates.
3. The response status is looked up as exact code, then `NXX`, then `default`.
4. The response's JSON content schema (`application/json`, or the first `*json*` content type) is validated when the recorded body is JSON.

## Schema subset

`validateSchema` supports `type` (including arrays of types), `nullable`, `enum`, `required`, `properties`, `additionalProperties` (false or a schema), `pattern`, `minLength`/`maxLength`, `minimum`/`maximum` with numeric or boolean `exclusiveMinimum`/`exclusiveMaximum`, `multipleOf`, `minItems`/`maxItems`, `minProperties`/`maxProperties`, `allOf`, `anyOf`, `oneOf`, and local `$ref` values (`#/components/...`, including the `~0` and `~1` escapes).

## Library

```ts
import { parseOpenApi, loadTraffic, checkTraffic } from '@logismikolabs/contractcheck';

const spec = parseOpenApi(await readFile('openapi.yaml', 'utf8'), 'openapi.yaml');
const entries = await loadTraffic('traffic.json');
const result = checkTraffic(spec, entries, { ignore: ['^/health$'] });
console.log(result.violations);
```

Exports: `parseOpenApi`, `matchOperation`, `pathMatches`, `normalizePath`, `urlPath`, `resolveRef`, `validateSchema`, `parseHar`, `loadTraffic`, `recordTraffic`, `checkTraffic`, `formatText`, `formatMarkdown`, `countByRule`, plus the `TrafficEntry`, `ContractViolation`, `ContractCheckResult`, and `OpenApiDocument` types.

## Limits, stated plainly

- **OpenAPI 3.x only.** Swagger 2.0 documents are rejected with a clear message instead of being partially parsed.
- **Responses only.** Request bodies are recorded but not validated.
- **JSON responses only.** Bodies are validated when the content type includes `json` (or the body starts with `{` or `[`). XML, forms, and binary responses are checked for endpoint and status only.
- **The schema subset above is what runs.** `format`, discriminators, `not`, and `if`/`then`/`else` are not evaluated. Unknown keywords are ignored rather than guessed at.
- **`additionalProperties: false` is enforced** when present in a schema, which can surface extra fields real servers add; remove it from the spec if the API intentionally returns them.
- **`record` captures XHR, fetch, and document responses** whose content type includes `json`; it does not record WebSocket frames, server-sent events, or request timing. Authenticated flows that need clicks are limited to what the given URLs render.
- **No test of whether a spec is good.** It checks traffic against the spec you give it, not the spec against your intent.

## Ecosystem

- [Documentation site](https://logismikolabs.github.io/contractcheck/): features, workflow, and quick start.
- Writing: [The technical spec](https://logismikolabs.com/writing/technical-spec.html) and [The architecture review checklist](https://logismikolabs.com/writing/architecture-review-checklist.html).
- [Logismiko Labs](https://github.com/logismikolabs): the other open-source tools and standards from this studio.
- Need help fixing what these checks find? See [Logismiko Labs services](https://logismikolabs.com/#services).

## Development

```bash
npm run typecheck
npm run typecheck:tests
npm run build
npm test
```

## Changelog

See [CHANGELOG.md](./CHANGELOG.md) for release history.

## License

MIT © [logismikolabs](https://github.com/logismikolabs)

---

<p align="center">
  <a href="https://github.com/logismikolabs">
    <img src="./assets/logismikolabs.jpg" alt="Logismiko Labs: Measured tools for shipping software." width="560" />
  </a>
</p>
<p align="center">
  Built and maintained by <a href="https://github.com/logismikolabs"><strong>Logismiko Labs</strong></a> · <a href="mailto:logismikolabs@gmail.com">logismikolabs@gmail.com</a>
</p>
