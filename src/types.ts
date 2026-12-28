export type Severity = 'error' | 'warning' | 'info';

export type JsonObject = Record<string, unknown>;

export interface TrafficEntry {
  method: string;
  url: string;
  status: number;
  responseContentType?: string;
  responseBody?: string;
  requestBody?: string;
}

export interface TrafficFile {
  version: 1;
  recordedAt: string;
  entries: TrafficEntry[];
}

export interface ContractViolation {
  rule: string;
  severity: Severity;
  method: string;
  url: string;
  path: string;
  status?: number;
  message: string;
}
