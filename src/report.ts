import type { ContractCheckResult } from './check.js';
import type { ContractViolation } from './types.js';

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

export function formatText(result: ContractCheckResult): string {
  const lines: string[] = [];
  lines.push(
    `contractcheck: ${result.entries} responses checked, ${result.skipped} skipped, ` +
      `${result.violations.length} violations`,
  );
  for (const violation of result.violations) {
    lines.push(`  ${violation.severity.toUpperCase().padEnd(7)} ${violation.rule}  ${violation.message}`);
  }
  if (result.violations.length === 0) lines.push('  No violations.');
  return lines.join('\n');
}

export function formatMarkdown(result: ContractCheckResult): string {
  const lines: string[] = [];
  lines.push('# contractcheck report', '');
  lines.push(`- Responses checked: ${result.entries}`);
  lines.push(`- Skipped (non-HTTP or ignored): ${result.skipped}`);
  lines.push(`- Violations: ${result.violations.length}`);
  lines.push('');

  if (result.violations.length === 0) {
    lines.push('No violations.');
    return lines.join('\n');
  }

  lines.push('| Rule | Method | Path | Status | Message |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const violation of result.violations) {
    lines.push(
      `| \`${violation.rule}\` | ${escapeCell(violation.method)} | \`${escapeCell(violation.path)}\` | ` +
        `${violation.status ?? '-'} | ${escapeCell(violation.message)} |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

export function countByRule(violations: ContractViolation[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const violation of violations) counts[violation.rule] = (counts[violation.rule] ?? 0) + 1;
  return counts;
}
