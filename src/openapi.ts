import { parse } from 'yaml';
import type { JsonObject } from './types.js';

export type OpenApiDocument = JsonObject & {
  openapi: string;
  paths: JsonObject;
};

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parse an OpenAPI 3.x document from JSON or YAML text. */
export function parseOpenApi(text: string, source = 'spec'): OpenApiDocument {
  let parsed: unknown;
  try {
    parsed = parse(text) as unknown;
  } catch (error) {
    throw new Error(`Cannot parse ${source}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isObject(parsed)) throw new Error(`${source} must be a JSON or YAML object`);
  if (typeof parsed.swagger === 'string') {
    throw new Error(`${source} is Swagger ${parsed.swagger}; convert it to OpenAPI 3.x`);
  }
  if (typeof parsed.openapi !== 'string' || !parsed.openapi.startsWith('3.')) {
    throw new Error(`${source} is not an OpenAPI 3.x document (missing "openapi": "3.x")`);
  }
  if (!isObject(parsed.paths)) throw new Error(`${source} has no "paths" object`);
  return parsed as OpenApiDocument;
}

/** Follow local JSON pointer $ref values (for example #/components/responses/Error). */
export function resolveRef(doc: OpenApiDocument, value: unknown, depth = 0): unknown {
  if (depth > 20 || !isObject(value) || typeof value.$ref !== 'string') return value;
  const ref = value.$ref;
  if (!ref.startsWith('#/')) return value;
  let node: unknown = doc;
  for (const part of ref.slice(2).split('/')) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!isObject(node) || !(key in node)) return value;
    node = node[key];
  }
  return resolveRef(doc, node, depth + 1);
}

export interface OperationMatch {
  method: string;
  template: string;
  operation: JsonObject;
}

export function normalizePath(pathname: string): string {
  if (pathname === '') return '/';
  const withoutTrailing = pathname.replace(/\/+$/, '');
  return withoutTrailing === '' ? '/' : withoutTrailing;
}

export function pathMatches(template: string, path: string): boolean {
  const expected = normalizePath(template).split('/');
  const actual = normalizePath(path).split('/');
  if (expected.length !== actual.length) return false;
  return expected.every((segment, index) => {
    const candidate = actual[index]!;
    if (segment.startsWith('{') && segment.endsWith('}')) return candidate.length > 0;
    return segment === candidate;
  });
}

/**
 * Find the operation matching a method and concrete path. Exact templates win
 * over templated ones; between templates, the one with fewer parameters wins.
 */
export function matchOperation(doc: OpenApiDocument, method: string, path: string): OperationMatch | undefined {
  const paths = doc.paths;
  if (!isObject(paths)) return undefined;
  const lowerMethod = method.toLowerCase();
  const normalized = normalizePath(path);
  let best: OperationMatch | undefined;
  let bestParams = Number.POSITIVE_INFINITY;

  for (const [template, pathItemValue] of Object.entries(paths)) {
    const pathItem = resolveRef(doc, pathItemValue);
    if (!isObject(pathItem)) continue;
    if (!pathMatches(template, normalized)) continue;
    const operation = resolveRef(doc, pathItem[lowerMethod]);
    if (!isObject(operation)) continue;
    const params = (template.match(/\{/g) ?? []).length;
    if (params < bestParams) {
      best = { method: lowerMethod, template, operation };
      bestParams = params;
    }
  }

  return best;
}

/** Return the pathname of an absolute or relative URL, without query or hash. */
export function urlPath(url: string): string {
  if (/^https?:\/\//i.test(url)) {
    try {
      return normalizePath(new URL(url).pathname);
    } catch {
      return normalizePath(url.split(/[?#]/)[0] ?? '/');
    }
  }
  return normalizePath(url.split(/[?#]/)[0] ?? '/');
}
