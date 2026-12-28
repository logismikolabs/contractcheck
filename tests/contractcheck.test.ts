import { describe, expect, it } from 'vitest';
import { checkTraffic } from '../src/check.js';
import { matchOperation, parseOpenApi, urlPath } from '../src/openapi.js';
import { countByRule, formatMarkdown, formatText } from '../src/report.js';
import { validateSchema } from '../src/schema.js';
import { parseHar } from '../src/traffic.js';
import type { TrafficEntry } from '../src/types.js';

const specText = `openapi: 3.1.0
info:
  title: Test API
  version: 1.0.0
paths:
  /users:
    get:
      responses:
        '200':
          description: Users
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: '#/components/schemas/User'
  /users/{id}:
    get:
      responses:
        '200':
          description: One user
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/User'
        '404':
          description: Missing
components:
  schemas:
    User:
      type: object
      required: [id, name]
      properties:
        id:
          type: integer
        name:
          type: string
        role:
          type: string
          enum: [admin, member]
      additionalProperties: false
`;

function entry(partial: Partial<TrafficEntry> & { method: string; url: string; status: number }): TrafficEntry {
  return { ...partial };
}

describe('OpenAPI parsing and matching', () => {
  const doc = parseOpenApi(specText, 'spec.yaml');

  it('matches exact paths before templated ones', () => {
    expect(matchOperation(doc, 'GET', '/users')?.template).toBe('/users');
    expect(matchOperation(doc, 'GET', '/users/42')?.template).toBe('/users/{id}');
    expect(matchOperation(doc, 'GET', '/users/42/orders')).toBeUndefined();
    expect(matchOperation(doc, 'POST', '/users')).toBeUndefined();
  });

  it('normalises URL paths', () => {
    expect(urlPath('https://api.test/users/42?include=roles#top')).toBe('/users/42');
    expect(urlPath('/users/')).toBe('/users');
    expect(urlPath('https://api.test/')).toBe('/');
  });

  it('rejects non-OpenAPI 3 documents', () => {
    expect(() => parseOpenApi('swagger: "2.0"\npaths: {}\n', 'swagger.yaml')).toThrow('Swagger 2.0');
    expect(() => parseOpenApi('openapi: 3.1.0\n', 'bad.yaml')).toThrow('no "paths"');
    expect(() => parseOpenApi('openapi: 3.1.0\npaths: {}\n', 'ok.yaml')).not.toThrow();
  });
});

describe('schema validation', () => {
  const doc = parseOpenApi(specText, 'spec.yaml');
  const userSchema = { $ref: '#/components/schemas/User' };

  it('reports missing fields, wrong types, enums and undeclared properties', () => {
    const errors = validateSchema(doc, userSchema, { id: 'x', role: 'owner', extra: true });
    expect(errors.some((error) => error.path === '$.name' && error.message.includes('missing required'))).toBe(true);
    expect(errors.some((error) => error.path === '$.id' && error.message.includes('expected integer'))).toBe(true);
    expect(errors.some((error) => error.path === '$.role' && error.message.includes('enum'))).toBe(true);
    expect(errors.some((error) => error.path === '$.extra' && error.message.includes('not declared'))).toBe(true);
    expect(validateSchema(doc, userSchema, { id: 1, name: 'Ada' })).toEqual([]);
  });

  it('validates arrays and nullable values', () => {
    const listSchema = {
      type: 'array',
      items: { $ref: '#/components/schemas/User' },
      minItems: 1,
    };
    const errors = validateSchema(doc, listSchema, []);
    expect(errors[0]?.message).toContain('minItems');
    const itemErrors = validateSchema(doc, listSchema, [{ id: 1 }]);
    expect(itemErrors[0]?.path).toBe('$[0].name');

    expect(validateSchema(doc, { type: 'string', nullable: true }, null)).toEqual([]);
    expect(validateSchema(doc, { type: 'string' }, null)[0]?.message).toContain('null');
    expect(validateSchema(doc, { oneOf: [{ type: 'string' }, { type: 'integer' }] }, 'x')).toEqual([]);
    expect(validateSchema(doc, { oneOf: [{ type: 'string' }, { type: 'string', minLength: 1 }] }, 'x')[0]?.message).toContain(
      'oneOf',
    );
  });

  it('validates patterns, numeric bounds, multipleOf and object limits', () => {
    expect(validateSchema(doc, { type: 'string', pattern: '^[a-z]+$' }, 'abc')).toEqual([]);
    expect(validateSchema(doc, { type: 'string', pattern: '^[a-z]+$' }, 'ABC')[0]?.message).toContain('pattern');
    expect(validateSchema(doc, { type: 'number', multipleOf: 0.1 }, 0.3)).toEqual([]);
    expect(validateSchema(doc, { type: 'number', multipleOf: 5 }, 7)[0]?.message).toContain('multiple');
    expect(validateSchema(doc, { type: 'number', exclusiveMinimum: 0 }, 0)[0]?.message).toContain('exclusiveMinimum');
    expect(validateSchema(doc, { type: 'number', minimum: 1, exclusiveMinimum: true }, 1)[0]?.message).toContain(
      'greater than minimum',
    );
    expect(validateSchema(doc, { type: 'number', exclusiveMaximum: 10 }, 10)[0]?.message).toContain('exclusiveMaximum');
    const limited = { type: 'object', minProperties: 1, maxProperties: 2 };
    expect(validateSchema(doc, limited, {})[0]?.message).toContain('minProperties');
    expect(validateSchema(doc, limited, { a: 1, b: 2, c: 3 })[0]?.message).toContain('maxProperties');
    const extraSchema = { type: 'object', properties: { name: { type: 'string' } }, additionalProperties: { type: 'number' } };
    expect(validateSchema(doc, extraSchema, { name: 'a', count: 2 })).toEqual([]);
    expect(validateSchema(doc, extraSchema, { name: 'a', count: 'two' })[0]?.path).toBe('$.count');
    expect(validateSchema(doc, { type: 'object', required: ['toString'] }, {})[0]?.message).toContain('toString');
  });
});

describe('traffic parsing', () => {
  it('converts HAR entries, keeping JSON bodies and decoding base64', () => {
    const har = {
      log: {
        entries: [
          {
            request: { method: 'GET', url: 'https://api.test/users', headers: [] },
            response: {
              status: 200,
              headers: [{ name: 'Content-Type', value: 'application/json; charset=utf-8' }],
              content: { mimeType: 'application/json', text: '[{"id":1}]' },
            },
          },
          {
            request: { method: 'POST', url: 'https://api.test/users', headers: [], postData: { text: '{"name":"Ada"}' } },
            response: {
              status: 201,
              headers: [],
              content: { mimeType: 'application/json', text: 'eyJpZCI6MX0=', encoding: 'base64' },
            },
          },
          {
            request: { method: 'GET', url: 'https://api.test/logo.png', headers: [] },
            response: { status: 200, headers: [], content: { mimeType: 'image/png', text: 'binary' } },
          },
        ],
      },
    };
    const entries = parseHar(har);
    expect(entries).toHaveLength(3);
    expect(entries[0]?.responseBody).toBe('[{"id":1}]');
    expect(entries[1]?.responseBody).toBe('{"id":1}');
    expect(entries[1]?.requestBody).toBe('{"name":"Ada"}');
    expect(entries[2]?.responseBody).toBeUndefined();
  });

  it('rejects documents that are not HAR', () => {
    expect(() => parseHar({})).toThrow('log.entries');
  });
});

describe('contract checks', () => {
  const doc = parseOpenApi(specText, 'spec.yaml');

  it('passes traffic that matches the spec and flags drift', () => {
    const entries: TrafficEntry[] = [
      entry({
        method: 'GET',
        url: 'https://api.test/users',
        status: 200,
        responseContentType: 'application/json',
        responseBody: '[{"id":1,"name":"Ada","role":"admin"}]',
      }),
      entry({
        method: 'GET',
        url: 'https://api.test/users/42',
        status: 200,
        responseContentType: 'application/json',
        responseBody: '{"id":1,"role":"owner"}',
      }),
      entry({ method: 'GET', url: 'https://api.test/users/42', status: 500 }),
      entry({ method: 'DELETE', url: 'https://api.test/users/42', status: 204 }),
      entry({ method: 'GET', url: 'https://api.test/health', status: 200 }),
      entry({ method: 'GET', url: 'data:image/png;base64,AAAA', status: 200 }),
    ];

    const result = checkTraffic(doc, entries);
    expect(result.entries).toBe(6);
    expect(result.skipped).toBe(1);
    const counts = countByRule(result.violations);
    expect(counts['undocumented-endpoint']).toBe(2);
    expect(counts['undocumented-status']).toBe(1);
    expect(counts['response-schema']).toBeGreaterThanOrEqual(2);

    const ignoreHealth = checkTraffic(doc, entries, { ignore: ['^/health$'] });
    expect(ignoreHealth.skipped).toBe(2);
    expect(ignoreHealth.violations.some((violation) => violation.path === '/health')).toBe(false);
  });

  it('de-duplicates repeated identical violations', () => {
    const failed: TrafficEntry = { method: 'GET', url: 'https://api.test/users/42', status: 500 };
    const result = checkTraffic(doc, [failed, failed, failed]);
    expect(result.violations).toHaveLength(1);
  });

  it('flags a response body that is not valid JSON', () => {
    const entries: TrafficEntry[] = [
      {
        method: 'GET',
        url: 'https://api.test/users/42',
        status: 200,
        responseContentType: 'application/json',
        responseBody: 'not json',
      },
    ];
    const result = checkTraffic(doc, entries);
    expect(result.violations[0]?.message).toContain('not valid JSON');
  });
});

describe('reports', () => {
  it('renders text and markdown reports', () => {
    const doc = parseOpenApi(specText, 'spec.yaml');
    const result = checkTraffic(doc, [{ method: 'GET', url: 'https://api.test/nope', status: 200 }]);
    expect(formatText(result)).toContain('GET /nope is not described');
    const markdown = formatMarkdown(result);
    expect(markdown).toContain('# contractcheck report');
    expect(markdown).toContain('| Rule | Method | Path | Status | Message |');
    expect(markdown).toContain('`undocumented-endpoint`');
  });
});
