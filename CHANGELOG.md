# Changelog

All notable changes to this project will be documented in this file.

## 0.1.0 - 2026-12-28

- Initial release of `contractcheck`: Playwright traffic recording (XHR, fetch, and document responses with JSON bodies) and HAR 1.2 import.
- OpenAPI 3.x path matching (exact templates first, then fewer parameters), status lookup (exact, NXX, default), and JSON response schema validation with local `$ref` support.
- Violation rules `undocumented-endpoint`, `undocumented-status`, and `response-schema` with de-duplication, ignore patterns, Markdown and JSON reports, and a typed library surface.
