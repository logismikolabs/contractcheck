#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { listFlag, numberFlag, parseCli, stringFlag } from './args.js';
import type { FlagKind } from './args.js';
import { checkTraffic } from './check.js';
import { parseOpenApi } from './openapi.js';
import { recordTraffic } from './record.js';
import { formatMarkdown, formatText } from './report.js';
import { loadTraffic } from './traffic.js';
import type { TrafficFile } from './types.js';

const USAGE = `contractcheck <command> [options]

Commands:
  check    Validate recorded traffic against an OpenAPI 3.x spec
  record   Drive Chromium through URLs and record API responses

check options:
  --spec <file>        OpenAPI 3.x JSON or YAML spec (required)
  --traffic <file>     contractcheck traffic JSON or HAR 1.2 file (required)
  --ignore <regex>     URL path patterns to skip (repeatable)
  --report <file>      Write a Markdown report
  --json <file>        Write machine-readable violations
  --fail-on <level>    error (default), warning, or info

record options:
  --out <file>         Output traffic JSON file (required)
  --header <name:value> Extra request header (repeatable)
  --timeout <ms>       Per-page navigation timeout (default: 30000)`;

const SPEC: Record<string, FlagKind> = {
  help: 'boolean',
  spec: 'string',
  traffic: 'string',
  ignore: 'list',
  report: 'string',
  json: 'string',
  'fail-on': 'string',
  out: 'string',
  header: 'list',
  timeout: 'string',
};

function parseHeaders(values: string[]): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const value of values) {
    const index = value.indexOf(':');
    if (index <= 0) throw new Error(`--header must be written as "Name: value" (got ${value})`);
    headers[value.slice(0, index).trim()] = value.slice(index + 1).trim();
  }
  return headers;
}

export async function main(argv: string[]): Promise<number> {
  const parsed = parseCli(argv, SPEC);
  const flags = parsed.flags;
  const command = parsed.command;
  if (!command || flags.help === true) {
    console.log(USAGE);
    return 0;
  }

  if (command === 'record') {
    const urls = parsed.positional;
    if (urls.length === 0) throw new Error('record needs at least one URL');
    const out = stringFlag(flags, 'out');
    if (!out) throw new Error('record needs --out <file>');
    const headers = parseHeaders(listFlag(flags, 'header'));
    const timeoutMs = numberFlag(flags, 'timeout');
    const entries = await recordTraffic({
      urls,
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    });
    const file: TrafficFile = { version: 1, recordedAt: new Date().toISOString(), entries };
    await writeFile(resolve(process.cwd(), out), `${JSON.stringify(file, null, 2)}\n`, 'utf8');
    console.log(`recorded ${entries.length} responses from ${urls.length} page(s) to ${out}`);
    return 0;
  }

  if (command === 'check') {
    const specFile = stringFlag(flags, 'spec');
    if (!specFile) throw new Error('check needs --spec <file>');
    const trafficFile = stringFlag(flags, 'traffic');
    if (!trafficFile) throw new Error('check needs --traffic <file>');

    const spec = parseOpenApi(await readFile(resolve(process.cwd(), specFile), 'utf8'), specFile);
    const entries = await loadTraffic(resolve(process.cwd(), trafficFile));
    const ignore = listFlag(flags, 'ignore');

    const ignorePatterns: string[] = [];
    for (const pattern of ignore) {
      try {
        new RegExp(pattern);
      } catch (error) {
        throw new Error(`Invalid --ignore regex "${pattern}": ${error instanceof Error ? error.message : String(error)}`);
      }
      ignorePatterns.push(pattern);
    }

    const result = checkTraffic(spec, entries, ignorePatterns.length > 0 ? { ignore: ignorePatterns } : {});
    console.log(formatText(result));

    const reportFile = stringFlag(flags, 'report');
    if (reportFile) {
      await writeFile(resolve(process.cwd(), reportFile), formatMarkdown(result), 'utf8');
      console.log(`report written to ${reportFile}`);
    }
    const jsonFile = stringFlag(flags, 'json');
    if (jsonFile) {
      await writeFile(resolve(process.cwd(), jsonFile), `${JSON.stringify(result, null, 2)}\n`, 'utf8');
    }

    const failOn = stringFlag(flags, 'fail-on') ?? 'error';
    if (failOn !== 'error' && failOn !== 'warning' && failOn !== 'info') {
      throw new Error(`--fail-on must be error, warning, or info (got ${failOn})`);
    }
    const failing = result.violations.filter((violation) => {
      if (failOn === 'info') return true;
      if (failOn === 'warning') return violation.severity === 'error' || violation.severity === 'warning';
      return violation.severity === 'error';
    });
    return failing.length > 0 ? 1 : 0;
  }

  throw new Error(`Unknown command ${command}. Run contractcheck --help for usage.`);
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(`contractcheck: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  });
