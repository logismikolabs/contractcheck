import { readFile } from 'node:fs/promises';
import { isObject } from './openapi.js';
import type { JsonObject, TrafficEntry } from './types.js';

function headerValue(headers: unknown, name: string): string | undefined {
  if (!Array.isArray(headers)) return undefined;
  const lower = name.toLowerCase();
  for (const header of headers) {
    if (!isObject(header)) continue;
    if (typeof header.name === 'string' && header.name.toLowerCase() === lower && typeof header.value === 'string') {
      return header.value;
    }
  }
  return undefined;
}

function cleanEntry(raw: unknown): TrafficEntry | undefined {
  if (!isObject(raw)) return undefined;
  const method = typeof raw.method === 'string' ? raw.method.toUpperCase() : undefined;
  const url = typeof raw.url === 'string' ? raw.url : undefined;
  const status = typeof raw.status === 'number' ? raw.status : undefined;
  if (!method || !url || status === undefined) return undefined;
  if (!/^https?:/i.test(url)) return undefined;
  const entry: TrafficEntry = { method, url, status };
  if (typeof raw.responseContentType === 'string') entry.responseContentType = raw.responseContentType;
  if (typeof raw.responseBody === 'string') entry.responseBody = raw.responseBody;
  if (typeof raw.requestBody === 'string') entry.requestBody = raw.requestBody;
  return entry;
}

/** Convert a HAR 1.2 document into traffic entries. JSON response bodies are kept. */
export function parseHar(doc: unknown): TrafficEntry[] {
  if (!isObject(doc) || !isObject(doc.log) || !Array.isArray(doc.log.entries)) {
    throw new Error('HAR file must contain a log.entries array');
  }
  const entries: TrafficEntry[] = [];

  for (const raw of doc.log.entries) {
    if (!isObject(raw) || !isObject(raw.request) || !isObject(raw.response)) continue;
    const request = raw.request;
    const response = raw.response;
    const url = typeof request.url === 'string' ? request.url : undefined;
    const method = typeof request.method === 'string' ? request.method.toUpperCase() : undefined;
    const status = typeof response.status === 'number' ? response.status : undefined;
    if (!url || !method || status === undefined || !/^https?:/i.test(url)) continue;

    const entry: TrafficEntry = { method, url, status };
    const contentType = headerValue(response.headers, 'content-type');
    if (contentType) entry.responseContentType = contentType;

    const content = isObject(response.content) ? (response.content as JsonObject) : undefined;
    if (content && typeof content.text === 'string') {
      const mime = typeof content.mimeType === 'string' ? content.mimeType : contentType ?? '';
      if (mime.includes('json')) {
        let text = content.text;
        if (content.encoding === 'base64') {
          try {
            text = Buffer.from(text, 'base64').toString('utf8');
          } catch {
            text = '';
          }
        }
        if (text !== '') entry.responseBody = text;
      }
    }

    if (isObject(request.postData) && typeof request.postData.text === 'string') {
      entry.requestBody = request.postData.text;
    }
    entries.push(entry);
  }

  return entries;
}

/** Load a native contractcheck traffic file or a HAR 1.2 file. */
export async function loadTraffic(file: string): Promise<TrafficEntry[]> {
  const text = await readFile(file, 'utf8');
  let doc: unknown;
  try {
    doc = JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`Cannot parse ${file} as JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (isObject(doc) && isObject(doc.log)) return parseHar(doc);
  if (isObject(doc) && Array.isArray(doc.entries)) {
    const entries: TrafficEntry[] = [];
    for (const raw of doc.entries) {
      const entry = cleanEntry(raw);
      if (entry) entries.push(entry);
    }
    return entries;
  }
  throw new Error(`${file} is neither a HAR file nor a contractcheck traffic file (expected "entries")`);
}
