import { chromium } from 'playwright';
import type { TrafficEntry } from './types.js';

export interface RecordOptions {
  urls: string[];
  /** Extra request headers sent on every request, for example an Authorization header. */
  headers?: Record<string, string>;
  timeoutMs?: number;
}

/**
 * Drive a headless Chromium page through the given URLs and record XHR, fetch,
 * and document responses. JSON response bodies are stored for contract checks.
 */
export async function recordTraffic(options: RecordOptions): Promise<TrafficEntry[]> {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    if (options.headers) await context.setExtraHTTPHeaders(options.headers);
    const page = await context.newPage();

    const entries: TrafficEntry[] = [];
    const seen = new Set<string>();
    const pending: Array<Promise<void>> = [];

    page.on('response', (response) => {
      pending.push(
        (async () => {
          try {
            const request = response.request();
            const type = request.resourceType();
            if (type !== 'xhr' && type !== 'fetch' && type !== 'document') return;
            const url = response.url();
            if (!/^https?:/i.test(url)) return;
            const method = request.method().toUpperCase();
            const status = response.status();
            const key = `${method} ${url} ${status}`;
            if (seen.has(key)) return;
            seen.add(key);

            const entry: TrafficEntry = { method, url, status };
            const contentType = response.headers()['content-type'];
            if (contentType) entry.responseContentType = contentType;
            if (contentType && contentType.includes('json')) {
              const text = await response.text();
              if (text !== '') entry.responseBody = text;
            }
            const postData = request.postData();
            if (postData !== null) entry.requestBody = postData;
            entries.push(entry);
          } catch {
            // Redirects and aborted requests can lack a readable body; skip them.
          }
        })(),
      );
    });

    for (const url of options.urls) {
      await page.goto(url, { waitUntil: 'networkidle', timeout: options.timeoutMs ?? 30000 });
      await page.waitForTimeout(500);
      await Promise.allSettled(pending);
    }

    return entries;
  } finally {
    await browser.close();
  }
}
