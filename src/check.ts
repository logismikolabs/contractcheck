import { isObject, matchOperation, resolveRef, urlPath } from './openapi.js';
import type { OpenApiDocument } from './openapi.js';
import { validateSchema } from './schema.js';
import type { ContractViolation, JsonObject, TrafficEntry } from './types.js';

export interface CheckOptions {
  /** Regular expressions of URL paths to leave out of the check. */
  ignore?: string[];
}

export interface ContractCheckResult {
  entries: number;
  skipped: number;
  violations: ContractViolation[];
}

const HTTP_METHODS = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']);

function firstJsonContent(content: JsonObject): unknown {
  for (const [type, value] of Object.entries(content)) {
    if (type.includes('json') && isObject(value)) return value;
  }
  return undefined;
}

function findResponse(
  doc: OpenApiDocument,
  responses: JsonObject,
  status: number,
): { key: string; response: unknown } | undefined {
  const candidates = [String(status), `${Math.floor(status / 100)}XX`, `${Math.floor(status / 100)}xx`, 'default'];
  for (const key of candidates) {
    if (key in responses) return { key, response: resolveRef(doc, responses[key]) };
  }
  return undefined;
}

/** Validate recorded traffic against an OpenAPI 3.x document. */
export function checkTraffic(
  doc: OpenApiDocument,
  entries: TrafficEntry[],
  options: CheckOptions = {},
): ContractCheckResult {
  const ignore = (options.ignore ?? []).map((pattern) => new RegExp(pattern));
  const violations: ContractViolation[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  const add = (violation: ContractViolation): void => {
    const key = `${violation.rule}|${violation.method}|${violation.path}|${violation.status ?? ''}|${violation.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    violations.push(violation);
  };

  for (const entry of entries) {
    if (!/^https?:/i.test(entry.url)) {
      skipped += 1;
      continue;
    }
    const path = urlPath(entry.url);
    if (ignore.some((pattern) => pattern.test(path))) {
      skipped += 1;
      continue;
    }

    const method = entry.method.toUpperCase();
    if (!HTTP_METHODS.has(method.toLowerCase())) {
      skipped += 1;
      continue;
    }

    const match = matchOperation(doc, method, path);
    if (!match) {
      add({
        rule: 'undocumented-endpoint',
        severity: 'error',
        method,
        url: entry.url,
        path,
        status: entry.status,
        message: `${method} ${path} is not described in the OpenAPI spec`,
      });
      continue;
    }

    const responses = isObject(match.operation.responses) ? match.operation.responses : undefined;
    if (!responses) {
      add({
        rule: 'undocumented-status',
        severity: 'error',
        method,
        url: entry.url,
        path,
        status: entry.status,
        message: `${method} ${match.template} declares no responses in the spec`,
      });
      continue;
    }

    const found = findResponse(doc, responses, entry.status);
    if (!found) {
      add({
        rule: 'undocumented-status',
        severity: 'error',
        method,
        url: entry.url,
        path,
        status: entry.status,
        message: `${method} ${path} returned status ${entry.status}, which is not declared for ${match.template}`,
      });
      continue;
    }

    if (!isObject(found.response) || !isObject(found.response.content)) continue;
    const jsonContent = found.response.content['application/json'] ?? firstJsonContent(found.response.content);
    const schema = isObject(jsonContent) ? jsonContent.schema : undefined;
    if (schema === undefined) continue;

    const body = entry.responseBody;
    if (body === undefined || body.trim() === '') continue;
    const contentType = (entry.responseContentType ?? '').toLowerCase();
    const looksJson = contentType.includes('json') || /^\s*[[{]/.test(body);
    if (!looksJson) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(body) as unknown;
    } catch {
      add({
        rule: 'response-schema',
        severity: 'error',
        method,
        url: entry.url,
        path,
        status: entry.status,
        message: `${method} ${path} returned a body that is not valid JSON`,
      });
      continue;
    }

    for (const error of validateSchema(doc, schema, parsed)) {
      add({
        rule: 'response-schema',
        severity: 'error',
        method,
        url: entry.url,
        path,
        status: entry.status,
        message: `${method} ${path}: ${error.path} ${error.message}`,
      });
    }
  }

  return { entries: entries.length, skipped, violations };
}
